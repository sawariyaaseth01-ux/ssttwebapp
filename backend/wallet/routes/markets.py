"""Markets, live quotes, slab pricing, and client starred watchlist routes."""
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, abort, g, jsonify

from ..config import IST, SUPPORTED_CITIES, TOKEN_FIELDS
from ..database import one, rows
from ..security import require_auth
from ..services import effective_rate, get_catalog, get_policies_and_sound, market_status, market_version

bp = Blueprint("markets", __name__, url_prefix="/api")


def _enrich_product(p: dict) -> dict:
    enriched = dict(p)
    for side in ("buy", "sell"):
        slabs = []
        for s in p.get(f"{side}Slabs", []):
            item = dict(s)
            item["effectiveRate"] = float(effective_rate(p, side, s))
            slabs.append(item)
        enriched[f"{side}Slabs"] = slabs
    return enriched


@bp.get("/markets")
def list_markets():
    opened, settings = market_status()
    products = [_enrich_product(p) for p in get_catalog() if p.get("isLive")]
    stars = [r["product"] for r in rows("SELECT product FROM stars WHERE uid=%s", (g.user["id"],))] if g.user else []
    return jsonify(
        {
            "products": products,
            "stars": stars,
            "marketOpen": opened,
            "hoursMode": settings["hours"],
            "version": market_version(),
            "cities": SUPPORTED_CITIES,
            "tokenFields": TOKEN_FIELDS,
        }
    )


@bp.get("/market-version")
def get_market_version():
    opened, _ = market_status()
    return jsonify({"version": market_version(), "marketOpen": opened})


@bp.get("/products/<pid>")
def get_product(pid: str):
    p = next((item for item in get_catalog() if item["id"] == pid and item.get("isLive")), None)
    if not p:
        abort(404, "Product not found.")
    opened, _ = market_status()
    starred = bool(g.user and one("SELECT 1 FROM stars WHERE uid=%s AND product=%s", (g.user["id"], pid)))
    return jsonify({"product": _enrich_product(p), "marketOpen": opened, "starred": starred})


@bp.post("/products/<pid>/star")
def toggle_star(pid: str):
    uid = require_auth()
    if not one("SELECT 1 FROM products WHERE id=%s", (pid,)):
        abort(404, "Product not found.")
    exists = one("SELECT 1 FROM stars WHERE uid=%s AND product=%s", (uid, pid))
    if exists:
        g.db.execute("DELETE FROM stars WHERE uid=%s AND product=%s", (uid, pid))
        starred = False
    else:
        g.db.execute("INSERT INTO stars(uid, product) VALUES (%s, %s)", (uid, pid))
        starred = True
    return jsonify({"productId": pid, "starred": starred})


@bp.get("/rate-history")
def get_rate_history():
    require_auth()
    items = rows(
        "SELECT id, product_id, product_name, base_buy_rate, base_sell_rate, updated_by, created "
        "FROM rate_history ORDER BY id DESC LIMIT 100"
    )
    for item in items:
        item["base_buy_rate"] = float(item["base_buy_rate"])
        item["base_sell_rate"] = float(item["base_sell_rate"])
        item["createdLabel"] = datetime.fromtimestamp(item["created"], IST).strftime("%d %b %Y · %I:%M %p IST")
    return jsonify({"history": items})


@bp.get("/policies")
def get_policies():
    return jsonify(get_policies_and_sound())
