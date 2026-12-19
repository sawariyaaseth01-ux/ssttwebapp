"""Administrator control center API: rates, products, tokens, clients, groups, hours, and notices."""
from __future__ import annotations

import json
import re
import secrets
from datetime import datetime
from decimal import Decimal

from flask import Blueprint, abort, g, jsonify, request

from ..config import IST, NOTIFY_SOUNDS, TOKEN_FIELDS
from ..database import one, rows
from ..security import (
    clean_decimal,
    clean_text,
    get_request_data,
    now,
    require_auth,
    sanitize_and_validate_image,
    validate_email,
)
from ..services import effective_rate, get_catalog, get_policies_and_sound, list_orders, market_status
from ..storage import delete_proof, upload_proof

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


def _validate_or_generate_client_code(raw: str | None) -> str:
    cleaned = (raw or "").strip().upper()
    if not cleaned:
        letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"
        digits = "23456789"
        pool = letters + digits
        while True:
            chars = [secrets.choice(letters), secrets.choice(digits)] + [secrets.choice(pool) for _ in range(6)]
            secrets.SystemRandom().shuffle(chars)
            candidate = "".join(chars)
            if not one("SELECT id FROM users WHERE upper(client_code)=%s", (candidate,)):
                return candidate
    if not re.fullmatch(r"[A-Z0-9]{4,32}", cleaned) or not (any(c.isalpha() for c in cleaned) and any(c.isdigit() for c in cleaned)):
        abort(400, "Client ID must be 4–32 characters using alphabets and numbers only (with at least one letter and one number).")
    return cleaned


def _serialize_products_admin() -> list[dict]:
    out = []
    for p in get_catalog(authenticated=True):
        enriched = dict(p)
        for side in ("buy", "sell"):
            slabs = []
            for s in p.get(f"{side}Slabs", []):
                item = dict(s)
                item["effectiveRate"] = float(effective_rate(p, side, s))
                slabs.append(item)
            enriched[f"{side}Slabs"] = slabs
        out.append(enriched)
    return out


@bp.get("/overview")
def admin_overview():
    require_auth(admin=True)
    opened, settings = market_status()
    clients = rows(
        "SELECT u.id, u.name, u.email, u.client_code, u.phone, u.group_id, u.referral, u.locked, u.rotate, "
        "g_.name AS group_name FROM users u LEFT JOIN groups_ g_ ON g_.id = u.group_id "
        "WHERE u.role='client' ORDER BY u.name"
    )
    groups = rows("SELECT * FROM groups_ ORDER BY name")
    tokens_raw = rows("SELECT id, product, serial, data, assigned, COALESCE(used_manual, 0) AS used_manual, deleted_at FROM tokens ORDER BY id DESC")
    tokens = []
    trashed_tokens = []
    for t in tokens_raw:
        item = {
            "id": t["id"],
            "product": t["product"],
            "serial": t["serial"],
            "assigned": t["assigned"],
            "usedManual": bool(t["used_manual"]),
            "deletedAt": t["deleted_at"],
            "fields": json.loads(t["data"]),
        }
        if t["deleted_at"] is not None:
            item["deletedLabel"] = datetime.fromtimestamp(t["deleted_at"], IST).strftime("%d %b %Y · %I:%M %p IST")
            trashed_tokens.append(item)
        else:
            tokens.append(item)
    trashed_products = []
    for tp in rows("SELECT id, data, deleted_at FROM products WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC"):
        pdata = json.loads(tp["data"])
        trashed_products.append(
            {
                "id": tp["id"],
                "name": pdata.get("name", tp["id"]),
                "shortName": pdata.get("shortName", tp["id"].upper()),
                "deletedAt": tp["deleted_at"],
                "deletedLabel": datetime.fromtimestamp(tp["deleted_at"], IST).strftime("%d %b %Y · %I:%M %p IST"),
            }
        )
    attendance = rows(
        "SELECT a.id, a.uid, a.event, a.ip, a.created, u.name AS user_name, u.client_code, u.email, u.role "
        "FROM attendance a JOIN users u ON u.id = a.uid ORDER BY a.id DESC LIMIT 150"
    )
    for att in attendance:
        att["createdLabel"] = datetime.fromtimestamp(att["created"], IST).strftime("%d %b %Y · %I:%M:%S %p IST")
    rate_history = rows(
        "SELECT id, product_id, product_name, base_buy_rate, base_sell_rate, updated_by, created "
        "FROM rate_history ORDER BY id DESC LIMIT 100"
    )
    for rh in rate_history:
        rh["base_buy_rate"] = float(rh["base_buy_rate"])
        rh["base_sell_rate"] = float(rh["base_sell_rate"])
        rh["createdLabel"] = datetime.fromtimestamp(rh["created"], IST).strftime("%d %b %Y · %I:%M %p IST")
    flyers = rows(
        "SELECT id, title, body, channel, created, (storage_path <> '' OR image IS NOT NULL) AS has_image "
        "FROM flyers ORDER BY id DESC"
    )
    for f in flyers:
        f["hasImage"] = bool(f.pop("has_image"))
        f["createdLabel"] = datetime.fromtimestamp(f["created"], IST).strftime("%d %b %Y · %H:%M IST")

    orders = []
    for o in list_orders():
        orders.append(
            {
                "id": o["id"],
                "uid": o["uid"],
                "clientName": o.get("client_name", ""),
                "product": o["product"],
                "side": o["side"],
                "qty": float(o["qty"]),
                "rate": float(o["rate"]),
                "total": float(o["total"]),
                "phase": o["phase"],
                "details": json.loads(o["details"]),
                "created": o["created"],
                "createdLabel": datetime.fromtimestamp(o["created"], IST).strftime("%d %b %Y · %H:%M IST"),
            }
        )

    return jsonify(
        {
            "marketOpen": opened,
            "settings": settings,
            "policies": get_policies_and_sound(),
            "products": _serialize_products_admin(),
            "clients": clients,
            "groups": groups,
            "tokens": tokens,
            "trashedTokens": trashed_tokens,
            "trashedProducts": trashed_products,
            "attendance": attendance,
            "rateHistory": rate_history,
            "flyers": flyers,
            "orders": orders,
        }
    )


@bp.put("/hours")
def update_hours():
    require_auth(admin=True)
    data = get_request_data()
    hours = clean_text(data.get("hours"), "hours", 16)
    if hours not in {"auto", "open", "closed"}:
        abort(400, "Choose auto, open, or closed.")
    holidays = clean_text(data.get("holidays"), "holidays", 1500, required=False)
    try:
        for d in holidays.split():
            datetime.strptime(d, "%Y-%m-%d")
    except ValueError:
        abort(400, "Use holiday dates in YYYY-MM-DD format separated by spaces.")
    g.db.execute("UPDATE settings SET hours=%s, holidays=%s WHERE id=1", (hours, holidays))
    opened, settings = market_status()
    return jsonify({"marketOpen": opened, "settings": settings})


@bp.post("/groups")
def create_group():
    require_auth(admin=True)
    data = get_request_data()
    name = clean_text(data.get("name"), "group name")
    holder = clean_text(data.get("holder"), "group holder")
    phone = clean_text(data.get("phone"), "mobile number", 40)
    mail = validate_email(data.get("email", ""))
    gid = g.db.insert_returning_id(
        "INSERT INTO groups_(name, holder, phone, email) VALUES (%s, %s, %s, %s) RETURNING id",
        (name, holder, phone, mail),
    )
    return jsonify({"group": one("SELECT * FROM groups_ WHERE id=%s", (gid,))}), 201


@bp.post("/clients")
def create_client():
    require_auth(admin=True)
    data = get_request_data()
    name = clean_text(data.get("name"), "full name")
    client_code = _validate_or_generate_client_code(data.get("clientCode"))
    raw_email = str(data.get("email") or "").strip()
    mail = validate_email(raw_email) if raw_email else None
    phone = clean_text(data.get("phone"), "phone", 40, required=False)
    referral = clean_text(data.get("referral"), "referred by", required=False)
    group_raw = str(data.get("groupId") or "").strip()
    group_id = int(group_raw) if group_raw else None
    if group_id and not one("SELECT id FROM groups_ WHERE id=%s", (group_id,)):
        abort(400, "Selected referral group does not exist.")
    cid = g.db.insert_returning_id(
        "INSERT INTO users(name, email, client_code, phone, group_id, referral, password, role, rotate) "
        "VALUES (%s, %s, %s, %s, %s, %s, '', 'client', 0) RETURNING id",
        (name, mail, client_code, phone, group_id, referral),
    )
    client = one(
        "SELECT u.id, u.name, u.email, u.client_code, u.phone, u.group_id, u.referral, u.locked, u.rotate, g_.name AS group_name "
        "FROM users u LEFT JOIN groups_ g_ ON g_.id = u.group_id WHERE u.id=%s",
        (cid,),
    )
    return jsonify({"client": client}), 201


@bp.put("/clients/<int:cid>")
def update_client(cid: int):
    require_auth(admin=True)
    if not one("SELECT id FROM users WHERE id=%s AND role='client'", (cid,)):
        abort(404, "Client not found.")
    data = get_request_data()
    name = clean_text(data.get("name"), "full name")
    client_code = _validate_or_generate_client_code(data.get("clientCode"))
    raw_email = str(data.get("email") or "").strip()
    mail = validate_email(raw_email) if raw_email else None
    phone = clean_text(data.get("phone"), "phone", 40, required=False)
    referral = clean_text(data.get("referral"), "referred by", required=False)
    group_raw = str(data.get("groupId") or "").strip()
    group_id = int(group_raw) if group_raw else None
    if group_id and not one("SELECT id FROM groups_ WHERE id=%s", (group_id,)):
        abort(400, "Selected referral group does not exist.")
    g.db.execute(
        "UPDATE users SET name=%s, email=%s, client_code=%s, phone=%s, group_id=%s, referral=%s WHERE id=%s",
        (name, mail, client_code, phone, group_id, referral, cid),
    )
    client = one(
        "SELECT u.id, u.name, u.email, u.client_code, u.phone, u.group_id, u.referral, u.locked, u.rotate, g_.name AS group_name "
        "FROM users u LEFT JOIN groups_ g_ ON g_.id = u.group_id WHERE u.id=%s",
        (cid,),
    )
    return jsonify({"client": client})


@bp.post("/clients/<int:cid>/lock")
def toggle_client_lock(cid: int):
    require_auth(admin=True)
    u = one("SELECT id, locked FROM users WHERE id=%s AND role='client'", (cid,))
    if not u:
        abort(404, "Client not found.")
    new_locked = 0 if u["locked"] else 1
    g.db.execute("UPDATE users SET locked=%s WHERE id=%s", (new_locked, cid))
    g.db.execute("DELETE FROM sessions WHERE uid=%s", (cid,))
    return jsonify({"id": cid, "locked": bool(new_locked)})


@bp.post("/tokens")
def create_token():
    require_auth(admin=True)
    data = get_request_data()
    valid_products = [p["id"] for p in get_catalog(authenticated=True)] + ["domestic"]
    pid = clean_text(data.get("product"), "product", 80)
    if pid not in valid_products:
        abort(400, "Choose a valid product.")
    fields = {k: clean_text(data.get(k), k, 250, required=(k != "remarks")) for k in TOKEN_FIELDS}
    tid = g.db.insert_returning_id(
        "INSERT INTO tokens(product, serial, data) VALUES (%s, %s, %s) RETURNING id",
        (pid, fields["serial"], json.dumps(fields)),
    )
    return jsonify({"token": {"id": tid, "product": pid, "serial": fields["serial"], "assigned": None, "fields": fields}}), 201


@bp.put("/tokens/<int:tid>")
def update_token(tid: int):
    require_auth(admin=True)
    data = get_request_data()
    valid_products = [p["id"] for p in get_catalog(authenticated=True)] + ["domestic"]
    pid = clean_text(data.get("product"), "product", 80)
    if pid not in valid_products:
        abort(400, "Choose a valid product.")
    fields = {k: clean_text(data.get(k), k, 250, required=(k != "remarks")) for k in TOKEN_FIELDS}
    cur = g.db.execute(
        "UPDATE tokens SET product=%s, serial=%s, data=%s WHERE id=%s AND assigned IS NULL",
        (pid, fields["serial"], json.dumps(fields), tid),
    )
    if cur.rowcount == 0:
        abort(409, "Token not found or already assigned to an order.")
    return jsonify({"token": {"id": tid, "product": pid, "serial": fields["serial"], "assigned": None, "usedManual": False, "fields": fields}})


@bp.post("/tokens/<int:tid>/toggle-used")
def toggle_token_used(tid: int):
    require_auth(admin=True)
    tok = one("SELECT id, assigned, COALESCE(used_manual, 0) AS used_manual FROM tokens WHERE id=%s AND deleted_at IS NULL", (tid,))
    if not tok:
        abort(404, "Token not found.")
    if tok["assigned"] is not None:
        abort(409, "Token is already assigned to an order.")
    new_used = 0 if tok["used_manual"] else 1
    g.db.execute("UPDATE tokens SET used_manual=%s WHERE id=%s", (new_used, tid))
    return jsonify({"id": tid, "usedManual": bool(new_used)})


@bp.delete("/tokens/<int:tid>")
def trash_token(tid: int):
    require_auth(admin=True)
    tok = one("SELECT id, assigned FROM tokens WHERE id=%s AND deleted_at IS NULL", (tid,))
    if not tok:
        abort(404, "Token not found.")
    if tok["assigned"] is not None:
        abort(409, "Assigned tokens cannot be moved to Trash.")
    ts = now()
    g.db.execute("UPDATE tokens SET deleted_at=%s WHERE id=%s", (ts, tid))
    return jsonify({"id": tid, "deletedAt": ts})


@bp.post("/tokens/<int:tid>/restore")
def restore_token(tid: int):
    require_auth(admin=True)
    cur = g.db.execute("UPDATE tokens SET deleted_at=NULL WHERE id=%s AND deleted_at IS NOT NULL", (tid,))
    if cur.rowcount == 0:
        abort(404, "Trashed token not found.")
    return jsonify({"id": tid, "restored": True})


@bp.delete("/tokens/<int:tid>/purge")
def purge_token(tid: int):
    require_auth(admin=True)
    cur = g.db.execute("DELETE FROM tokens WHERE id=%s AND deleted_at IS NOT NULL", (tid,))
    if cur.rowcount == 0:
        abort(404, "Trashed token not found.")
    return jsonify({"id": tid, "purged": True})


@bp.post("/products")
def save_product():
    require_auth(admin=True)
    data = get_request_data()
    products = get_catalog(authenticated=True)
    pid = str(data.get("id") or "").strip()
    existing = next((p for p in products if p["id"] == pid), None)
    if pid and not existing:
        abort(404, "Product not found.")
    if not existing:
        pid = "desk-" + secrets.token_hex(6)
        p: dict = {"id": pid}
    else:
        p = dict(existing)

    name = clean_text(data.get("name"), "product name", 70)
    symbol = clean_text(data.get("shortName") or data.get("symbol"), "symbol", 15)
    p["customLabel"] = bool(p.get("customLabel")) or name != p.get("name") or symbol != p.get("shortName")
    prev_buy = float(existing["baseBuyRate"]) if existing else None
    prev_sell = float(existing["baseSellRate"]) if existing else None
    p.update(
        {
            "name": name,
            "shortName": symbol,
            "disclaimer": clean_text(data.get("disclaimer"), "disclaimer", 800, required=False),
            "sellNote": clean_text(data.get("sellNote"), "sell note", 400, required=False),
            "directSellOpen": bool(data.get("directSellOpen")),
            "isLive": bool(data.get("isLive")),
            "inStock": bool(data.get("inStock", p.get("inStock", True))),
            "notices": [
                cleaned
                for cleaned in (
                    clean_text(n, "product notice", 300, required=False)
                    for n in (data.get("notices") if "notices" in data else p.get("notices") or [])
                )
                if cleaned
            ],
        }
    )

    for side in ("buy", "sell"):
        base_rate = clean_decimal(data.get(f"base{side.title()}Rate"), maximum=Decimal("1000000"))
        p[f"base{side.title()}Rate"] = float(base_rate)
        p[f"{side}Enabled"] = bool(data.get(f"{side}Enabled"))
        p[f"{side}Suspended"] = bool(data.get(f"{side}Suspended"))
        p[f"{side}RobotMode"] = bool(data.get(f"{side}RobotMode"))

        raw_slabs = data.get(f"{side}Slabs") or []
        parsed_slabs = []
        for idx, s in enumerate(raw_slabs, start=1):
            low = clean_decimal(s.get("min"), minimum=1, places=0)
            high = clean_decimal(s.get("max"), minimum=low, places=0)
            offset = clean_decimal(s.get("offset", 0), minimum=-base_rate + Decimal("0.01"))
            manual_raw = s.get("manualRate")
            manual = clean_decimal(manual_raw) if manual_raw not in ("", None) else None
            if any(prev["min"] <= int(high) and int(low) <= prev["max"] for prev in parsed_slabs):
                abort(400, f"{side.title()} slabs must have non-overlapping quantity ranges.")
            range_text = s.get("rangeText") or (f"{int(low):,} & ABOVE" if int(high) >= 999999999 else f"{int(low):,} – {int(high):,}")
            parsed_slabs.append(
                {
                    "id": s.get("id") or f"{side}{idx}",
                    "label": s.get("label") or f"SLAB {idx}",
                    "min": int(low),
                    "max": int(high),
                    "rangeText": range_text,
                    "offset": float(offset),
                    "manualRate": float(manual) if manual is not None else "",
                }
            )
        p[f"{side}Slabs"] = parsed_slabs

    if g.db.is_postgres:
        g.db.execute(
            "INSERT INTO products(id, data) VALUES (%s, %s) ON CONFLICT (id) DO UPDATE SET data = excluded.data",
            (pid, json.dumps(p)),
        )
    else:
        g.db.execute(
            "INSERT INTO products(id, data, position) VALUES (%s, %s, COALESCE((SELECT MAX(position) FROM products), 0) + 1) "
            "ON CONFLICT (id) DO UPDATE SET data = excluded.data",
            (pid, json.dumps(p)),
        )
    if prev_buy != p["baseBuyRate"] or prev_sell != p["baseSellRate"]:
        g.db.execute(
            "INSERT INTO rate_history(product_id, product_name, base_buy_rate, base_sell_rate, updated_by, created) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (pid, p["name"], p["baseBuyRate"], p["baseSellRate"], g.user.get("name", "Admin"), now()),
        )
    return jsonify({"product": p})


@bp.patch("/products/<pid>/rates")
def quick_update_product_rates(pid: str):
    require_auth(admin=True)
    products = get_catalog(authenticated=True)
    p = next((item for item in products if item["id"] == pid), None)
    if not p:
        abort(404, "Product not found.")
    prev_buy = float(p.get("baseBuyRate", 0))
    prev_sell = float(p.get("baseSellRate", 0))
    data = get_request_data()
    if "baseBuyRate" in data:
        p["baseBuyRate"] = float(clean_decimal(data["baseBuyRate"], maximum=Decimal("1000000")))
    if "baseSellRate" in data:
        p["baseSellRate"] = float(clean_decimal(data["baseSellRate"], maximum=Decimal("1000000")))
    if "buySuspended" in data:
        p["buySuspended"] = bool(data["buySuspended"])
    if "sellSuspended" in data:
        p["sellSuspended"] = bool(data["sellSuspended"])
    if "isLive" in data:
        p["isLive"] = bool(data["isLive"])
    if "inStock" in data:
        p["inStock"] = bool(data["inStock"])
    if "notices" in data:
        p["notices"] = [
            cleaned
            for cleaned in (clean_text(n, "product notice", 300, required=False) for n in (data.get("notices") or []))
            if cleaned
        ]

    g.db.execute("UPDATE products SET data=%s WHERE id=%s", (json.dumps(p), pid))
    if prev_buy != float(p["baseBuyRate"]) or prev_sell != float(p["baseSellRate"]):
        g.db.execute(
            "INSERT INTO rate_history(product_id, product_name, base_buy_rate, base_sell_rate, updated_by, created) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (pid, p["name"], float(p["baseBuyRate"]), float(p["baseSellRate"]), g.user.get("name", "Admin"), now()),
        )
    return jsonify({"product": p})


@bp.delete("/products/<pid>")
def trash_product(pid: str):
    require_auth(admin=True)
    ts = now()
    cur = g.db.execute("UPDATE products SET deleted_at=%s WHERE id=%s AND deleted_at IS NULL", (ts, pid))
    if cur.rowcount == 0:
        abort(404, "Product not found.")
    return jsonify({"id": pid, "deletedAt": ts})


@bp.post("/products/<pid>/restore")
def restore_product(pid: str):
    require_auth(admin=True)
    cur = g.db.execute("UPDATE products SET deleted_at=NULL WHERE id=%s AND deleted_at IS NOT NULL", (pid,))
    if cur.rowcount == 0:
        abort(404, "Trashed product not found.")
    return jsonify({"id": pid, "restored": True})


@bp.delete("/products/<pid>/purge")
def purge_product(pid: str):
    require_auth(admin=True)
    cur = g.db.execute("DELETE FROM products WHERE id=%s AND deleted_at IS NOT NULL", (pid,))
    if cur.rowcount == 0:
        abort(404, "Trashed product not found.")
    return jsonify({"id": pid, "purged": True})


@bp.put("/policies")
def update_policies():
    require_auth(admin=True)
    data = get_request_data()
    raw_terms = data.get("terms") or []
    raw_safety = data.get("safety") or []
    cleaned_terms = []
    for item in raw_terms:
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            title = clean_text(item[0], "term title", 120, required=False)
            body = clean_text(item[1], "term description", 1000, required=False)
            if title and body:
                cleaned_terms.append([title, body])
    cleaned_safety = [
        cleaned
        for cleaned in (clean_text(line, "safety rule", 400, required=False) for line in raw_safety)
        if cleaned
    ]
    g.db.execute(
        "UPDATE settings SET terms_json=%s, safety_json=%s WHERE id=1",
        (json.dumps(cleaned_terms), json.dumps(cleaned_safety)),
    )
    return jsonify(get_policies_and_sound())


@bp.put("/sound")
def update_notify_sound():
    require_auth(admin=True)
    data = get_request_data()
    sound = clean_text(data.get("notifySound"), "notification sound", 20)
    if sound not in NOTIFY_SOUNDS:
        abort(400, "Choose a valid notification sound.")
    g.db.execute("UPDATE settings SET notify_sound=%s WHERE id=1", (sound,))
    return jsonify({"notifySound": sound})


@bp.post("/notices")
def publish_notice():
    require_auth(admin=True)
    data = get_request_data()
    title = clean_text(data.get("title"), "notice title")
    body = clean_text(data.get("body"), "notice body", 2000)
    channel = clean_text(data.get("channel"), "channel", 20)
    if channel not in {"Both", "Website", "Mobile"}:
        abort(400, "Choose Both, Website, or Mobile.")

    storage_path = ""
    mime_type = "image/jpeg"
    if request.files.get("file"):
        payload, mime_type, ext = sanitize_and_validate_image(request.files.get("file"))
        storage_path = upload_proof("flyers", ext, payload, mime_type)

    fid = g.db.insert_returning_id(
        "INSERT INTO flyers(title, body, channel, mime_type, storage_path, image, created) "
        "VALUES (%s, %s, %s, %s, %s, NULL, %s) RETURNING id",
        (title, body, channel, mime_type, storage_path, now()),
    )
    return jsonify({"id": fid, "title": title, "body": body, "channel": channel, "hasImage": bool(storage_path)}), 201


@bp.delete("/notices/<int:fid>")
def delete_notice(fid: int):
    require_auth(admin=True)
    f = one("SELECT storage_path FROM flyers WHERE id=%s", (fid,))
    if not f:
        abort(404, "Notice not found.")
    delete_proof(f.get("storage_path", ""))
    g.db.execute("DELETE FROM flyers WHERE id=%s", (fid,))
    return jsonify({"deleted": fid})
