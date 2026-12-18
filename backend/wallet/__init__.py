"""Flask application factory with strict session security, CSRF verification, and SPA serving."""
from __future__ import annotations

import secrets
from pathlib import Path

from flask import Flask, abort, g, jsonify, request, send_from_directory
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

from .config import (
    FRONTEND_DIST_DIR,
    MAX_CONTENT_LENGTH,
    PIN_IDLE_LOCK_SECONDS,
    SESSION_IDLE_SECONDS,
    SESSION_MAX_SECONDS,
    get_cors_origins,
    get_data_dir,
    get_database_url,
    get_origin,
    get_trusted_hosts,
    is_cross_origin_https,
)
from .database import ConflictError, connect, init_db, one
from .routes import admin, auth, markets, notices, orders, support
from .security import digest, now, renew_session


def _load_active_session(sid: str, current_ts: int):
    row = one(
        "SELECT s.*, u.role AS user_role FROM sessions s LEFT JOIN users u ON u.id = s.uid WHERE s.id=%s",
        (sid,),
    )
    if not row:
        return None
    if row.get("user_role") == "admin":
        return row
    if row["seen"] <= current_ts - SESSION_IDLE_SECONDS or row["created"] <= current_ts - SESSION_MAX_SECONDS:
        return None
    return row


def create_app(test_config: dict | None = None) -> Flask:
    dist_dir = Path((test_config or {}).get("FRONTEND_DIST_DIR", FRONTEND_DIST_DIR))
    app = Flask(__name__, static_folder=None)

    origin = get_origin()
    cross_origin = is_cross_origin_https()
    cookie_name = "sstw_sid" if cross_origin else ("__Host-sstw" if origin else "sstw_local")
    cookie_samesite = "None" if cross_origin else "Strict"
    data_dir = Path((test_config or {}).get("SSTW_DATA", get_data_dir()))
    db_url = (test_config or {}).get("DATABASE_URL", get_database_url())

    app.config.update(
        MAX_CONTENT_LENGTH=MAX_CONTENT_LENGTH,
        TRUSTED_HOSTS=get_trusted_hosts(),
        SSTW_DATA=data_dir,
        DATABASE_URL=db_url,
        SSTW_ORIGIN=origin,
        SSTW_COOKIE=cookie_name,
        SSTW_COOKIE_SAMESITE=cookie_samesite,
    )

    CORS(
        app,
        resources={r"/api/*": {"origins": get_cors_origins()}},
        supports_credentials=True,
        allow_headers=["Content-Type", "X-CSRF-Token", "X-Desk-Poll"],
    )

    init_db(url=db_url, data_dir=data_dir)

    for blueprint in (auth.bp, markets.bp, orders.bp, support.bp, notices.bp, admin.bp):
        app.register_blueprint(blueprint)

    @app.before_request
    def before_req():
        if not request.path.startswith("/api"):
            return None

        g.db = connect(url=app.config["DATABASE_URL"], data_dir=app.config["SSTW_DATA"])
        g.cookie = None
        current_ts = now()
        raw_sid = request.cookies.get(app.config["SSTW_COOKIE"], "")
        g.s = _load_active_session(digest(raw_sid), current_ts) if raw_sid else None

        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            csrf_token = request.headers.get("X-CSRF-Token") or request.form.get("_csrf", "")
            if not g.s or not secrets.compare_digest(g.s["csrf"].encode("utf-8"), csrf_token.encode("utf-8")):
                abort(403, "Your session security token expired. Refresh and try again.")
            req_origin = request.headers.get("Origin")
            allowed_origins = set(get_cors_origins()) | {request.host_url.rstrip("/")}
            if req_origin and req_origin.rstrip("/") not in allowed_origins:
                abort(403, "Origin check failed.")

            if not g.db.is_postgres:
                g.db.begin_write()
                g.s = _load_active_session(g.s["id"], current_ts)
                if not g.s:
                    abort(403, "Session expired.")

        if not g.s:
            if request.path == "/api/auth/session" or not raw_sid:
                renew_session()
                if secrets.randbelow(20) == 0:
                    g.db.execute(
                        "DELETE FROM sessions WHERE (seen<%s OR created<%s) "
                        "AND (uid IS NULL OR uid NOT IN (SELECT id FROM users WHERE role='admin'))",
                        (current_ts - SESSION_IDLE_SECONDS, current_ts - SESSION_MAX_SECONDS),
                    )
                    g.db.execute("DELETE FROM limits WHERE until_<%s", (current_ts,))
            else:
                g.s = {"id": "", "uid": None, "csrf": "", "locked": 0}
        elif (
            request.headers.get("X-Desk-Poll") != "1"
            and g.s.get("user_role") != "admin"
            and (current_ts - g.s["seen"]) >= 60
        ):
            g.db.execute("UPDATE sessions SET seen=%s WHERE id=%s", (current_ts, g.s["id"]))

        g.user = one("SELECT * FROM users WHERE id=%s AND locked=0", (g.s["uid"],)) if g.s.get("uid") else None
        if g.s.get("uid") and not g.user:
            if request.path == "/api/auth/session":
                renew_session()
            else:
                g.user = None

        if (
            g.user
            and g.user.get("role") != "admin"
            and g.user.get("pin")
            and not g.s["locked"]
            and (current_ts - g.s["seen"]) >= PIN_IDLE_LOCK_SECONDS
        ):
            g.db.execute("UPDATE sessions SET locked=1 WHERE id=%s", (g.s["id"],))
            g.s["locked"] = 1

        return None

    @app.after_request
    def after_req(response):
        if hasattr(g, "db"):
            if response.status_code < 400:
                g.db.commit()
            else:
                g.db.rollback()
            if getattr(g, "cookie", None) and response.status_code < 400:
                is_admin_user = bool(getattr(g, "user", None) and g.user.get("role") == "admin")
                response.set_cookie(
                    app.config["SSTW_COOKIE"],
                    g.cookie,
                    max_age=(365 * 24 * 3600) if is_admin_user else SESSION_MAX_SECONDS,
                    secure=bool(app.config["SSTW_ORIGIN"]),
                    httponly=True,
                    samesite=app.config["SSTW_COOKIE_SAMESITE"],
                    path="/",
                )

        response.headers.update(
            {
                "X-Content-Type-Options": "nosniff",
                "Referrer-Policy": "same-origin",
                "X-Frame-Options": "DENY",
                "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                "Cache-Control": "no-store" if request.path.startswith("/api") else "public, max-age=3600",
                "Content-Security-Policy": (
                    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                    "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; "
                    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
                ),
            }
        )
        if app.config["SSTW_ORIGIN"]:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    @app.teardown_request
    def teardown(_exc):
        if hasattr(g, "db"):
            g.db.close()

    @app.errorhandler(ConflictError)
    def handle_conflict(_exc):
        return jsonify({"error": "That email, serial number, or reference is already in use.", "code": 409}), 409

    @app.errorhandler(HTTPException)
    def handle_http_exception(exc: HTTPException):
        if request.path.startswith("/api"):
            return jsonify({"error": exc.description, "code": exc.code}), exc.code
        return exc

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok"})

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def serve_spa(path: str):
        if path.startswith("api/"):
            abort(404, "API endpoint not found.")
        if dist_dir.is_dir():
            candidate = (dist_dir / path).resolve()
            if path and dist_dir.resolve() in candidate.parents and candidate.is_file():
                return send_from_directory(dist_dir, path)
            index = dist_dir / "index.html"
            if index.is_file():
                return send_from_directory(dist_dir, "index.html")
        return jsonify(
            {
                "service": "Sanwariya Seth Trust Wallets API",
                "status": "running",
                "hint": "Run the React frontend dev server in frontend/ or build frontend/dist.",
            }
        )

    return app
