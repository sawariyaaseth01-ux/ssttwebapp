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
SESSION_IDLE_SECONDS = 3600
SESSION_MAX_SECONDS = 3600
PIN_IDLE_LOCK_SECONDS = 3600
NOTIFY_SOUNDS = ("none", "chime", "bell", "ping", "pulse")

DEFAULT_TERMS = [
    ["Operating Hours", "Our service operates Monday through Saturday from 11:30 AM to 7:00 PM IST. We are closed on Sundays and configured National Holidays unless opened by Admin."],
    ["After-Hours Requests", "New buy, sell, and transfer requests cannot be placed outside operating hours, though existing tickets, statements, and support remain accessible."],
    ["Token Settlements", "Use the Admin-issued 7-field token, upload your paid receipt image, wait for Admin confirmation, and submit matching QR + checksum-valid TRON address (USDT) or destination token (AED / Domestic)."],
    ["Pending Payments & Refunds", "If an order remains pending after payment due to service issues, refunds are processed within a maximum of 24 hours regardless of Sundays or holidays."],
    ["Referral-Only Access", "This platform operates strictly on a referral basis. Selling products to the desk requires upline referral confirmation unless direct sell is open."],
    ["Privacy & Disputes", "Personal details and transaction histories are strictly confidential. In the event of any dispute, the trading desk decision shall be final."],
]

DEFAULT_SAFETY = [
    "Keep your Client ID and Quick PIN completely private.",
    "Use a dedicated device for wallet operations rather than general browsing.",
    "Beware of unrealistic off-market rates that seem too good to be true.",
    "Keep wallet software updated and avoid in-person table-to-table deals with strangers.",
    "Verify the TRON address and QR image carefully before submitting delivery details.",
]


def get_origin() -> str:
    origin = os.environ.get("SSTW_ORIGIN", "").strip().rstrip("/")
    if origin and not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?", origin):
        raise RuntimeError("SSTW_ORIGIN must be a public HTTPS origin.")
    return origin


def get_cors_origins() -> list[str]:
    origins: list[str] = []
    origin = get_origin()
    if origin:
        origins.append(origin)
    raw = os.environ.get("SSTW_CORS_ORIGINS", "").strip()
    if raw:
        for item in raw.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned not in origins:
                origins.append(cleaned)
    if not origins:
        origins.extend(["http://127.0.0.1:5173", "http://localhost:5173"])
    return origins


def get_cors_patterns() -> list[str | re.Pattern[str]]:
    patterns: list[str | re.Pattern[str]] = []
    for item in get_cors_origins():
        patterns.append(item)
        match = re.fullmatch(r"https://([a-z0-9-]+)\.vercel\.app", item)
        if match:
            app_name = re.escape(match.group(1))
            patterns.append(re.compile(rf"^https://{app_name}(-[a-z0-9-]+)+\.vercel\.app$"))
    return patterns


def is_allowed_origin(req_origin: str | None, request_host_url: str = "") -> bool:
    if not req_origin:
        return True
    candidate = req_origin.strip().rstrip("/")
    if request_host_url and candidate == request_host_url.rstrip("/"):
        return True
    for rule in get_cors_patterns():
        if isinstance(rule, re.Pattern):
            if rule.fullmatch(candidate):
                return True
        elif candidate == rule:
            return True
    return False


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
    render_host = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip()
    backend_origin = f"https://{render_host}" if render_host else get_origin()
    return any(c.startswith("https://") and c != backend_origin for c in get_cors_origins())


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
