"""Database connection, migrations, and unified Postgres (Supabase) + SQLite adapter."""
from __future__ import annotations

import json
import os
import sqlite3
import threading
from pathlib import Path
from urllib.parse import urlsplit

import psycopg2
from psycopg2.extensions import TRANSACTION_STATUS_IDLE
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool
from flask import g

from .config import BACKEND_DIR, CATALOGUE_PATH, MIGRATIONS_DIR, get_data_dir, get_database_url


class ConflictError(Exception):
    """Raised on database unique/constraint conflicts."""


SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE COLLATE NOCASE,
    client_code TEXT UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password TEXT NOT NULL DEFAULT '',
    pin TEXT,
    rotate INTEGER DEFAULT 0,
    locked INTEGER DEFAULT 0,
    phone TEXT DEFAULT '',
    group_id INTEGER,
    referral TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS groups_(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    holder TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
    id TEXT PRIMARY KEY,
    uid INTEGER REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    created INTEGER NOT NULL,
    seen INTEGER NOT NULL,
    locked INTEGER DEFAULT 0,
    failures INTEGER DEFAULT 0,
    notice TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(uid);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(seen);
CREATE TABLE IF NOT EXISTS limits(
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    until_ INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS products(
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    position INTEGER
);
CREATE TABLE IF NOT EXISTS settings(
    id INTEGER PRIMARY KEY CHECK(id=1),
    hours TEXT DEFAULT 'auto',
    holidays TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS stars(
    uid INTEGER REFERENCES users(id) ON DELETE CASCADE,
    product TEXT REFERENCES products(id) ON DELETE CASCADE,
    PRIMARY KEY(uid, product)
);
CREATE TABLE IF NOT EXISTS orders(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid INTEGER NOT NULL REFERENCES users(id),
    product TEXT NOT NULL,
    side TEXT NOT NULL,
    qty TEXT NOT NULL,
    rate TEXT NOT NULL,
    total TEXT NOT NULL,
    phase TEXT NOT NULL,
    details TEXT NOT NULL,
    created INTEGER NOT NULL,
    nonce TEXT NOT NULL,
    UNIQUE(uid, nonce)
);
CREATE INDEX IF NOT EXISTS orders_owner_recent ON orders(uid, id DESC);
CREATE TABLE IF NOT EXISTS tokens(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product TEXT NOT NULL,
    serial TEXT UNIQUE COLLATE NOCASE NOT NULL,
    data TEXT NOT NULL,
    assigned INTEGER REFERENCES orders(id)
);
CREATE TABLE IF NOT EXISTS events(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    oid INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    uid INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    note TEXT NOT NULL,
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_order ON events(oid, id);
CREATE TABLE IF NOT EXISTS files(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    oid INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
    storage_path TEXT NOT NULL DEFAULT '',
    data BLOB
);
CREATE INDEX IF NOT EXISTS files_order ON files(oid);
CREATE TABLE IF NOT EXISTS messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender TEXT NOT NULL,
    body TEXT NOT NULL,
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(client, created, id);
CREATE TABLE IF NOT EXISTS support_wait(
    client INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    since_ INTEGER NOT NULL,
    stage INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS flyers(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    channel TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
    storage_path TEXT NOT NULL DEFAULT '',
    image BLOB,
    created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    base_buy_rate REAL NOT NULL,
    base_sell_rate REAL NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_history_product ON rate_history(product_id, id DESC);
CREATE INDEX IF NOT EXISTS rate_history_recent ON rate_history(created DESC, id DESC);
CREATE TABLE IF NOT EXISTS attendance(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attendance_recent ON attendance(created DESC, id DESC);
"""


class DBAdapter:
    """Thin adapter offering a consistent interface over psycopg2 (Supabase Postgres) and sqlite3."""

    def __init__(self, conn, backend: str, pool_ref=None):
        self.conn = conn
        self.backend = backend
        self.pool_ref = pool_ref

    @property
    def is_postgres(self) -> bool:
        return self.backend == "postgres"

    def _adapt_sql(self, sql: str) -> str:
        if self.is_postgres:
            return sql
        return sql.replace("%s", "?")

    def begin_write(self):
        if not self.is_postgres:
            self.conn.execute("BEGIN IMMEDIATE")

    def execute(self, sql: str, args=()):
        adapted = self._adapt_sql(sql)
        try:
            if self.is_postgres:
                cur = self.conn.cursor()
                cur.execute(adapted, args)
                return cur
            return self.conn.execute(adapted, args)
        except (psycopg2.IntegrityError, sqlite3.IntegrityError) as exc:
            raise ConflictError(str(exc)) from exc

    def one(self, sql: str, args=()):
        cur = self.execute(sql, args)
        row = cur.fetchone()
        if self.is_postgres:
            cur.close()
        return dict(row) if row is not None else None

    def rows(self, sql: str, args=()):
        cur = self.execute(sql, args)
        items = cur.fetchall()
        if self.is_postgres:
            cur.close()
        return [dict(r) for r in items]

    def insert_returning_id(self, sql: str, args=()) -> int:
        row = self.one(sql, args)
        if not row or "id" not in row:
            raise RuntimeError("Expected RETURNING id from insert statement.")
        return int(row["id"])

    def commit(self):
        self.conn.commit()

    def rollback(self):
        self.conn.rollback()

    def close(self):
        if self.is_postgres and self.pool_ref is not None:
            try:
                if not self.conn.closed and self.conn.info.transaction_status != TRANSACTION_STATUS_IDLE:
                    self.conn.rollback()
                self.pool_ref.putconn(self.conn, close=bool(self.conn.closed))
            except Exception:
                pass
        else:
            self.conn.close()


_pg_pools: dict[str, ThreadedConnectionPool] = {}
_pg_pool_lock = threading.Lock()


def _get_pg_pool(url: str) -> ThreadedConnectionPool:
    with _pg_pool_lock:
        pool = _pg_pools.get(url)
        if pool is not None:
            return pool
        local = urlsplit(url).hostname in {"localhost", "127.0.0.1", "::1"}
        options: dict[str, str] = {} if local else {"sslmode": "require"}
        ca_cert = os.environ.get("DATABASE_CA_CERT", "").strip()
        if not local and ca_cert:
            ca_path = Path(ca_cert)
            if not ca_path.is_absolute():
                ca_path = BACKEND_DIR / ca_path
            options["sslmode"] = "verify-full"
            options["sslrootcert"] = str(ca_path)
        pool = ThreadedConnectionPool(
            1,
            10,
            dsn=url,
            cursor_factory=RealDictCursor,
            connect_timeout=8,
            **options,
        )
        _pg_pools[url] = pool
        return pool


def _connect_postgres(url: str) -> DBAdapter:
    pool = _get_pg_pool(url)
    conn = pool.getconn()
    try:
        if conn.closed:
            pool.putconn(conn, close=True)
            conn = pool.getconn()
        with conn.cursor() as cur:
            cur.execute("SET LOCAL search_path TO wallet_private, pg_catalog; SET LOCAL statement_timeout TO '15s'; SET LOCAL lock_timeout TO '5s'")
    except Exception:
        pool.putconn(conn, close=True)
        conn = pool.getconn()
        with conn.cursor() as cur:
            cur.execute("SET LOCAL search_path TO wallet_private, pg_catalog; SET LOCAL statement_timeout TO '15s'; SET LOCAL lock_timeout TO '5s'")
    return DBAdapter(conn, "postgres", pool_ref=pool)


def _connect_sqlite(db_path: Path) -> DBAdapter:
    conn = sqlite3.connect(db_path, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return DBAdapter(conn, "sqlite")


def connect(url: str | None = None, data_dir: Path | None = None) -> DBAdapter:
    target_url = url if url is not None else get_database_url()
    if target_url:
        return _connect_postgres(target_url)
    root = data_dir or get_data_dir()
    root.mkdir(parents=True, exist_ok=True)
    return _connect_sqlite(root / "wallet.sqlite3")


def _ensure_sqlite_columns(conn: sqlite3.Connection):
    """Idempotently add newer columns if upgrading an existing local SQLite DB."""
    for table, col, ddl in [
        ("files", "mime_type", "ALTER TABLE files ADD COLUMN mime_type TEXT NOT NULL DEFAULT 'image/jpeg'"),
        ("files", "storage_path", "ALTER TABLE files ADD COLUMN storage_path TEXT NOT NULL DEFAULT ''"),
        ("flyers", "mime_type", "ALTER TABLE flyers ADD COLUMN mime_type TEXT NOT NULL DEFAULT 'image/jpeg'"),
        ("flyers", "storage_path", "ALTER TABLE flyers ADD COLUMN storage_path TEXT NOT NULL DEFAULT ''"),
        ("products", "position", "ALTER TABLE products ADD COLUMN position INTEGER"),
        ("products", "deleted_at", "ALTER TABLE products ADD COLUMN deleted_at INTEGER"),
        ("tokens", "deleted_at", "ALTER TABLE tokens ADD COLUMN deleted_at INTEGER"),
        ("tokens", "used_manual", "ALTER TABLE tokens ADD COLUMN used_manual INTEGER NOT NULL DEFAULT 0"),
        ("settings", "terms_json", "ALTER TABLE settings ADD COLUMN terms_json TEXT NOT NULL DEFAULT ''"),
        ("settings", "safety_json", "ALTER TABLE settings ADD COLUMN safety_json TEXT NOT NULL DEFAULT ''"),
        ("settings", "notify_sound", "ALTER TABLE settings ADD COLUMN notify_sound TEXT NOT NULL DEFAULT 'chime'"),
        ("users", "client_code", "ALTER TABLE users ADD COLUMN client_code TEXT"),
    ]:
        cols = {row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
        if col not in cols:
            conn.execute(ddl)
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_client_code ON users(client_code COLLATE NOCASE)")


def init_db(url: str | None = None, data_dir: Path | None = None):
    db = connect(url=url, data_dir=data_dir)
    try:
        catalogue = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))
        if db.is_postgres:
            with db.conn.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(742091831)")
                cur.execute("CREATE SCHEMA IF NOT EXISTS wallet_private")
                cur.execute("REVOKE ALL ON SCHEMA wallet_private FROM PUBLIC")
                cur.execute(
                    "CREATE TABLE IF NOT EXISTS wallet_private.schema_migrations "
                    "(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
                )
                cur.execute("SET search_path TO wallet_private, pg_catalog")
                for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
                    cur.execute("SELECT 1 FROM schema_migrations WHERE version=%s", (path.name,))
                    if cur.fetchone():
                        continue
                    cur.execute(path.read_text(encoding="utf-8"))
                    cur.execute("INSERT INTO schema_migrations(version) VALUES (%s)", (path.name,))
                # Ensure client_code column & index exist on already-migrated Supabase databases
                cur.execute("ALTER TABLE wallet_private.users ADD COLUMN IF NOT EXISTS client_code text")
                cur.execute("ALTER TABLE wallet_private.users ALTER COLUMN email DROP NOT NULL")
                cur.execute(
                    "CREATE UNIQUE INDEX IF NOT EXISTS users_client_code "
                    "ON wallet_private.users(upper(client_code)) WHERE client_code IS NOT NULL"
                )
                for product in catalogue:
                    cur.execute(
                        "INSERT INTO products(id, data) VALUES (%s, %s) ON CONFLICT (id) DO NOTHING",
                        (product["id"], json.dumps(product)),
                    )
            db.commit()
        else:
            db.conn.execute("PRAGMA journal_mode=WAL")
            db.conn.executescript(SQLITE_SCHEMA)
            _ensure_sqlite_columns(db.conn)
            db.conn.execute("INSERT OR IGNORE INTO settings(id) VALUES (1)")
            for idx, product in enumerate(catalogue, start=1):
                db.conn.execute(
                    "INSERT OR IGNORE INTO products(id, data, position) VALUES (?, ?, ?)",
                    (product["id"], json.dumps(product), idx),
                )
            db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def one(sql: str, args=()):
    return g.db.one(sql, args)


def rows(sql: str, args=()):
    return g.db.rows(sql, args)
