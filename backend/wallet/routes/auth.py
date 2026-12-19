"""Authentication, session lifecycle, and optional 4-digit PIN lock routes."""
from __future__ import annotations

import re
from datetime import datetime

from flask import Blueprint, abort, g, jsonify, request

from ..config import IST, SUPPORTED_CITIES
from ..database import one
from ..security import (
    clean_text,
    digest,
    get_request_data,
    hash_pin,
    now,
    rate_limit,
    renew_session,
    validate_email,
    verify_pin,
)
from ..services import market_status
from ..storage import is_supabase_storage_enabled

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _serialize_user(u: dict | None) -> dict | None:
    if not u:
        return None
    group = one("SELECT name FROM groups_ WHERE id=%s", (u["group_id"],)) if u.get("group_id") else None
    return {
        "id": u["id"],
        "name": u["name"],
        "email": u.get("email") or "",
        "clientCode": u.get("client_code") or "",
        "role": u["role"],
        "phone": u.get("phone", ""),
        "referral": u.get("referral", ""),
        "groupId": u.get("group_id"),
        "groupName": group["name"] if group else "Independent",
        "rotate": False,
        "hasPin": bool(u.get("pin")),
    }


@bp.get("/session")
def get_session():
    opened, settings = market_status()
    return jsonify(
        {
            "csrfToken": g.s["csrf"],
            "authenticated": bool(g.user),
            "locked": bool(g.s["locked"]) if g.user else False,
            "user": _serialize_user(g.user),
            "marketOpen": opened,
            "hoursMode": settings["hours"],
            "todayIst": datetime.now(IST).strftime("%d %b %Y"),
            "cities": SUPPORTED_CITIES,
            "notifySound": settings.get("notify_sound") or "chime",
            "storageBackend": "supabase" if is_supabase_storage_enabled() else "local-private",
        }
    )


@bp.post("/login")
def login():
    data = get_request_data()
    portal = str(data.get("portal") or "").strip().lower()
    raw_identifier = str(data.get("identifier") or data.get("email") or data.get("clientId") or "").strip()

    if portal == "client" and "@" in raw_identifier:
        abort(403, "Please sign in using your Client ID on this page.")
    if portal == "admin" and "@" not in raw_identifier:
        abort(403, "Please sign in using your Administrator email.")

    if "@" in raw_identifier:
        mail = validate_email(raw_identifier)
        u = one("SELECT * FROM users WHERE email=%s AND role='admin'", (mail,))
        if not u or u["locked"]:
            abort(401, "Administrator email could not be verified.")
    else:
        rate_limit(f"ip:{request.remote_addr}", 40)
        code = raw_identifier.upper()
        if not re.fullmatch(r"[A-Z0-9]{4,32}", code) or not (any(c.isalpha() for c in code) and any(c.isdigit() for c in code)):
            abort(400, "Enter a valid alphanumeric Client ID (letters and numbers only).")
        rate_limit(f"login:{digest(code)}", 12)
        u = one("SELECT * FROM users WHERE upper(client_code)=%s AND role='client'", (code,))
        if not u or u["locked"]:
            g.db.commit()
            abort(401, "Client ID is invalid or locked.")
        g.db.execute("DELETE FROM limits WHERE key=%s", (f"login:{digest(code)}",))

    s = renew_session(u["id"])
    g.db.execute(
        "INSERT INTO attendance(uid, event, ip, created) VALUES (%s, 'login', %s, %s)",
        (u["id"], (request.remote_addr or "")[:80], now()),
    )
    return jsonify(
        {
            "csrfToken": s["csrf"],
            "authenticated": True,
            "locked": False,
            "user": _serialize_user(u),
        }
    )


@bp.post("/logout")
def logout():
    if getattr(g, "user", None):
        g.db.execute(
            "INSERT INTO attendance(uid, event, ip, created) VALUES (%s, 'logout', %s, %s)",
            (g.user["id"], (request.remote_addr or "")[:80], now()),
        )
    s = renew_session()
    return jsonify({"csrfToken": s["csrf"], "authenticated": False, "user": None, "locked": False})


@bp.post("/account")
def account_action():
    if not g.user:
        abort(401, "Sign in to manage your account.")
    data = get_request_data()
    action = clean_text(data.get("action"), "action", 30)
    if action not in {"unlock", "lock", "pin"}:
        abort(400, "Choose a valid account action.")

    u = g.user
    if g.s["locked"]:
        if action != "unlock":
            abort(403, "Unlock your workspace first.")
        pin_val = clean_text(data.get("pin"), "pin", 4)
        if not verify_pin(u.get("pin"), pin_val):
            g.db.execute("UPDATE sessions SET failures = failures + 1 WHERE id=%s", (g.s["id"],))
            updated = one("SELECT failures FROM sessions WHERE id=%s", (g.s["id"],))
            if updated and updated["failures"] >= 3:
                s = renew_session()
                g.db.commit()
                return jsonify(
                    {
                        "csrfToken": s["csrf"],
                        "authenticated": False,
                        "locked": False,
                        "user": None,
                        "message": "Too many failed PIN attempts. Sign in again.",
                    }
                ), 401
            g.db.commit()
            abort(400, "Incorrect 4-digit PIN.")
        s = renew_session(u["id"])
        return jsonify({"csrfToken": s["csrf"], "authenticated": True, "locked": False, "user": _serialize_user(u)})

    if action == "lock":
        if not u.get("pin"):
            abort(400, "Set up a 4-digit PIN before locking your workspace.")
        g.db.execute("UPDATE sessions SET locked=1 WHERE id=%s", (g.s["id"],))
        return jsonify({"csrfToken": g.s["csrf"], "authenticated": True, "locked": True, "user": _serialize_user(u)})

    if action == "unlock":
        abort(400, "Workspace is already unlocked.")

    if u["role"] != "admin":
        rate_limit(f"account:{u['id']}", 10)

    pin_hashed = hash_pin(clean_text(data.get("pin"), "pin", 4))
    g.db.execute("UPDATE users SET pin=%s WHERE id=%s", (pin_hashed, u["id"]))
    return jsonify(
        {
            "csrfToken": g.s["csrf"],
            "authenticated": True,
            "locked": False,
            "user": _serialize_user(one("SELECT * FROM users WHERE id=%s", (u["id"],))),
            "message": "4-digit Quick PIN saved.",
        }
    )
