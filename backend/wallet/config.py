"""Application configuration loaded from environment variables."""
from __future__ import annotations

import os
import re
from datetime import timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = BACKEND_DIR.parent
CATALOGUE_PATH = BACKEND_DIR / "data" / "reference_products.json"
MIGRATIONS_DIR = BACKEND_DIR / "migrations"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

load_dotenv(BACKEND_DIR / ".env")

IST = timezone(timedelta(hours=5, minutes=30))
SUPPORTED_CITIES = [
    "Mumbai",
    "Delhi",
    "Jaipur",
    "Ahmedabad",
    "Surat",
    "Indore",
    "Bhopal",
    "Udaipur",
    "Chittorgarh",
    "Jodhpur",
]
TOKEN_FIELDS = ["denomination", "serial", "holder", "mobile", "city", "amount", "remarks"]
PRODUCT_META = {
    "usdt": ("USDT", "Tether", "Digital asset"),
    "aed": ("AED", "UAE Dirham", "Fiat currency"),
    "london-thumka": ("GBP", "British Pound", "Fiat currency"),
    "thai-mango": ("THB", "Thai Baht", "Fiat currency"),
}

MAX_CONTENT_LENGTH = 5 * 1024 * 1024
SESSION_IDLE_SECONDS = 1800
SESSION_MAX_SECONDS = 8 * 3600
PIN_IDLE_LOCK_SECONDS = 300


def get_origin() -> str:
    origin = os.environ.get("SSTW_ORIGIN", "").strip().rstrip("/")
    if origin and not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?", origin):
        raise RuntimeError("SSTW_ORIGIN must be a public HTTPS origin.")
    return origin


def get_cors_origins() -> list[str]:
    origin = get_origin()
    if origin:
        return [origin]
    raw = os.environ.get("SSTW_CORS_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173")
    return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]


def get_trusted_hosts() -> list[str]:
    hosts = ["localhost", "127.0.0.1", "[::1]", "testserver"]
    origin = get_origin()
    if origin:
        host = urlsplit(origin).hostname
        if host:
            hosts.append(host)
    render_host = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip()
    if render_host:
        hosts.append(render_host)
    return list(dict.fromkeys(hosts))


def is_cross_origin_https() -> bool:
    origin = get_origin()
    if not origin:
        return False
    cors = get_cors_origins()
    return any(c != origin and c.startswith("https://") for c in cors)


def get_data_dir() -> Path:
    custom = os.environ.get("SSTW_DATA", "").strip()
    path = Path(custom) if custom else (BACKEND_DIR / "instance")
    path.mkdir(parents=True, exist_ok=True)
    return path


def get_database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip()


def get_supabase_config() -> tuple[str, str, str]:
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = os.environ.get("SUPABASE_STORAGE_BUCKET", "sstw-private-proofs").strip() or "sstw-private-proofs"
    return url, key, bucket
