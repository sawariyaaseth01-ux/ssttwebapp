"""Core domain services: market hours, slab pricing, order pipeline, and atomic token reservation."""
from __future__ import annotations

import json
from datetime import datetime
from decimal import Decimal

from flask import abort, g

from .config import CATALOGUE_PATH, DEFAULT_SAFETY, DEFAULT_TERMS, IST, PRODUCT_META
from .database import one, rows
from .security import digest, is_admin, now

STEPS = {
    "Requested": ("Quote terms", "Quoted", "admin"),
    "Quoted": ("Accept terms", "Accepted", "client"),
    "Accepted": ("Issue token", "Token issued", "admin"),
    "Token issued": ("Upload receipt", "Receipt submitted", "client"),
    "Receipt submitted": ("Confirm receipt", "Payment confirmed", "admin"),
    "Payment confirmed": ("Submit delivery details", "Delivery details received", "client"),
    "Delivery details received": ("Notify office", "Office notified", "admin"),
    "Office notified": ("Complete delivery", "Settled", "admin"),
}


def market_status() -> tuple[bool, dict]:
    s = one("SELECT * FROM settings WHERE id=1") or {"hours": "auto", "holidays": ""}
    dt = datetime.now(IST)
    holidays = set((s.get("holidays") or "").split())
    is_open = s["hours"] == "open" or (
        s["hours"] == "auto"
        and dt.weekday() < 6
        and 690 <= dt.hour * 60 + dt.minute < 1140
        and dt.date().isoformat() not in holidays
    )
    return bool(is_open), s


def get_policies_and_sound() -> dict:
    s = one("SELECT * FROM settings WHERE id=1") or {}
    terms = DEFAULT_TERMS
    safety = DEFAULT_SAFETY
    try:
        if s.get("terms_json"):
            parsed = json.loads(s["terms_json"])
            if isinstance(parsed, list):
                terms = parsed
    except Exception:
        pass
    try:
        if s.get("safety_json"):
            parsed = json.loads(s["safety_json"])
            if isinstance(parsed, list):
                safety = parsed
    except Exception:
        pass
    return {
        "terms": terms,
        "safety": safety,
        "notifySound": s.get("notify_sound") or "chime",
    }


def get_catalog(authenticated: bool | None = None) -> list[dict]:
    use_live = bool(getattr(g, "user", None)) if authenticated is None else authenticated
    if use_live:
        order_col = "position, id" if g.db.is_postgres else "COALESCE(position, rowid), id"
        source = [
            json.loads(r["data"])
            for r in rows(f"SELECT data FROM products WHERE deleted_at IS NULL ORDER BY {order_col}")
        ]
    else:
        source = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))

    products = []
    for p in source:
        code, label, category = PRODUCT_META.get(p["id"], (p["shortName"], p["name"], "Desk product"))
        p["category"] = category
        p["code"] = p["shortName"] if p.get("customLabel") else code
        p["label"] = p["name"] if p.get("customLabel") else label
        p.setdefault("inStock", True)
        p.setdefault("notices", [])
        products.append(p)
    return products


def market_version() -> str:
    published = [p for p in get_catalog() if p.get("isLive")]
    opened, _ = market_status()
    return digest(json.dumps(published, sort_keys=True) + str(opened))


def effective_rate(product: dict, side: str, slab: dict) -> Decimal:
    base = Decimal(str(product[f"base{side.title()}Rate"]))
    if not product.get(f"{side}RobotMode") and slab.get("manualRate") not in ("", None):
        return Decimal(str(slab["manualRate"]))
    return base + Decimal(str(slab.get("offset", 0)))


def list_orders() -> list[dict]:
    if is_admin():
        return rows(
            "SELECT o.*, u.name AS client_name, u.email AS client_email "
            "FROM orders o JOIN users u ON u.id = o.uid ORDER BY o.id DESC"
        )
    return rows(
        "SELECT o.*, u.name AS client_name, u.email AS client_email "
        "FROM orders o JOIN users u ON u.id = o.uid WHERE o.uid = %s ORDER BY o.id DESC",
        (g.user["id"],),
    )


def get_accessible_order(oid: int) -> dict:
    o = one(
        "SELECT o.*, u.name AS client_name, u.email AS client_email, u.phone AS client_phone "
        "FROM orders o JOIN users u ON u.id = o.uid WHERE o.id = %s",
        (oid,),
    )
    if not o or (not is_admin() and o["uid"] != g.user["id"]):
        abort(404, "Order not found.")
    return o


def record_order_event(oid: int, action: str, note: str = "") -> None:
    g.db.execute(
        "INSERT INTO events(oid, uid, action, note, created) VALUES (%s, %s, %s, %s, %s)",
        (oid, g.user["id"], action, note, now()),
    )


def reserve_open_token(product_id: str) -> dict | None:
    if g.db.is_postgres:
        return one(
            "SELECT * FROM tokens "
            "WHERE product=%s AND deleted_at IS NULL AND assigned IS NULL AND COALESCE(used_manual, 0)=0 "
            "ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED",
            (product_id,),
        )
    return one(
        "SELECT * FROM tokens "
        "WHERE product=%s AND deleted_at IS NULL AND assigned IS NULL AND COALESCE(used_manual, 0)=0 "
        "ORDER BY id LIMIT 1",
        (product_id,),
    )
