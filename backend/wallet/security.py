"""Security primitives: hashing, session tokens, rate limits, TRON validation, and image sanitization."""
from __future__ import annotations

import hashlib
import io
import re
import secrets
import time
from decimal import Decimal, InvalidOperation

import cv2
import numpy as np
from flask import abort, g, request
from PIL import Image, ImageOps, UnidentifiedImageError
from werkzeug.security import check_password_hash, generate_password_hash

from .database import one


def now() -> int:
    return int(time.time())


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def hash_pin(raw: str) -> str:
    if not re.fullmatch(r"[0-9]{4}", raw):
        abort(400, "Enter a four-digit PIN.")
    return generate_password_hash(raw)


def verify_pin(hashed: str | None, supplied: str) -> bool:
    return bool(hashed and check_password_hash(hashed, supplied))


def validate_email(value: str) -> str:
    cleaned = value.strip().lower()
    if not cleaned or len(cleaned) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", cleaned):
        abort(400, "Enter a valid email address.")
    return cleaned


def clean_text(value: str | None, label: str, limit: int = 160, required: bool = True) -> str:
    s = (value or "").strip()
    if len(s) > limit or (required and not s):
        abort(400, f"Check the {label} field.")
    return s


def clean_decimal(
    value,
    minimum: Decimal = Decimal("0.01"),
    maximum: Decimal = Decimal("999999999"),
    places: int = 2,
) -> Decimal:
    try:
        v = Decimal(str(value))
        if not v.is_finite() or v < minimum or v > maximum or v.as_tuple().exponent < -places:
            raise ValueError
        return v
    except (InvalidOperation, ValueError):
        abort(400, "Enter an amount within the allowed range and precision.")


def rate_limit(key: str, cap: int, window_seconds: int = 900) -> None:
    current = now()
    row = one("SELECT * FROM limits WHERE key=%s", (key,))
    if row and row["until_"] > current and row["count"] >= cap:
        abort(429, "Too many attempts. Try again in 15 minutes.")
    g.db.execute(
        """
        INSERT INTO limits(key, count, until_) VALUES (%s, 1, %s)
        ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN limits.until_ <= %s THEN 1 ELSE limits.count + 1 END,
          until_ = CASE WHEN limits.until_ <= %s THEN excluded.until_ ELSE limits.until_ END
        """,
        (key, current + window_seconds, current, current),
    )


def renew_session(uid: int | None = None) -> dict:
    existing = getattr(g, "s", None)
    raw = secrets.token_urlsafe(32)
    sid = digest(raw)
    csrf = secrets.token_urlsafe(32)
    ts = now()
    updated = False
    if existing and existing.get("id"):
        cur = g.db.execute(
            "UPDATE sessions SET id=%s, uid=%s, csrf=%s, locked=0, failures=0, notice='', created=%s, seen=%s WHERE id=%s",
            (sid, uid, csrf, ts, ts, existing["id"]),
        )
        updated = getattr(cur, "rowcount", 0) > 0
        if g.db.is_postgres:
            cur.close()
    if not updated:
        g.db.execute(
            "INSERT INTO sessions(id, uid, csrf, created, seen) VALUES (%s, %s, %s, %s, %s)",
            (sid, uid, csrf, ts, ts),
        )
    g.cookie = raw
    g.s = {"id": sid, "uid": uid, "csrf": csrf, "locked": 0, "created": ts, "seen": ts}
    return g.s


def require_auth(admin: bool = False) -> int:
    if not getattr(g, "user", None):
        abort(401, "Sign in to access your workspace.")
    if g.s["locked"]:
        abort(401, "Workspace locked. Enter your 4-digit PIN to continue.")
    if admin and g.user["role"] != "admin":
        abort(403, "Administrator access required.")
    return int(g.user["id"])


def is_admin() -> bool:
    return bool(getattr(g, "user", None) and g.user["role"] == "admin")


def valid_tron_address(value: str) -> bool:
    if not re.fullmatch(r"T[1-9A-HJ-NP-Za-km-z]{33}", value):
        return False
    alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    decoded = 0
    for char in value:
        decoded = decoded * 58 + alphabet.index(char)
    raw = decoded.to_bytes((decoded.bit_length() + 7) // 8, "big")
    return (
        len(raw) == 25
        and raw[0] == 65
        and hashlib.sha256(hashlib.sha256(raw[:-4]).digest()).digest()[:4] == raw[-4:]
    )


def sanitize_and_validate_image(file_storage, expected_tron_address: str | None = None) -> tuple[bytes, str, str]:
    """Decode, strip EXIF, resize, optionally validate TRON QR, and re-encode image."""
    if not file_storage:
        abort(400, "Select an image.")
    try:
        with Image.open(file_storage.stream) as im:
            if im.format not in ("PNG", "JPEG", "WEBP") or im.width * im.height > 12_000_000 or getattr(im, "n_frames", 1) != 1:
                abort(400, "Use a still JPG, PNG, or WebP image under 12 megapixels.")
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((1600, 1600))
            is_qr = expected_tron_address is not None
            if is_qr:
                decoded = cv2.QRCodeDetector().detectAndDecode(np.array(im))[0] or ""
                addr = (expected_tron_address or "").strip()
                normalized_decoded = decoded.split(":")[-1].split("?")[0].strip()
                if not valid_tron_address(addr) or normalized_decoded != addr:
                    abort(400, "The QR code must match the entered valid TRON address.")
            buf = io.BytesIO()
            if is_qr:
                im.save(buf, "PNG")
                return buf.getvalue(), "image/png", "png"
            im.save(buf, "JPEG", quality=85)
            return buf.getvalue(), "image/jpeg", "jpg"
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        abort(400, "The image could not be read.")


def get_request_data() -> dict:
    if request.is_json:
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}
    return request.form.to_dict()
