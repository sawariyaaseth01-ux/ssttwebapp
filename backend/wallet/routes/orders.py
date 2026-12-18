"""Order submission, domestic transfers, 8-step settlement pipeline, CSV statement, and Supabase Storage proofs."""
from __future__ import annotations

import csv
import io
import json
from datetime import datetime

from flask import Blueprint, Response, abort, g, jsonify, request, send_file

from ..config import IST, SUPPORTED_CITIES, TOKEN_FIELDS
from ..database import one, rows
from ..security import (
    clean_decimal,
    clean_text,
    get_request_data,
    is_admin,
    now,
    require_auth,
    sanitize_and_validate_image,
)
from ..services import (
    STEPS,
    effective_rate,
    get_accessible_order,
    get_catalog,
    list_orders,
    market_status,
    record_order_event,
    reserve_open_token,
)
from ..storage import download_proof, upload_proof

bp = Blueprint("orders", __name__, url_prefix="/api")


def _serialize_order(o: dict) -> dict:
    step = STEPS.get(o["phase"])
    return {
        "id": o["id"],
        "uid": o["uid"],
        "clientName": o.get("client_name", ""),
        "clientEmail": o.get("client_email", ""),
        "clientPhone": o.get("client_phone", ""),
        "product": o["product"],
        "side": o["side"],
        "qty": float(o["qty"]),
        "rate": float(o["rate"]),
        "total": float(o["total"]),
        "phase": o["phase"],
        "details": json.loads(o["details"]),
        "created": o["created"],
        "createdLabel": datetime.fromtimestamp(o["created"], IST).strftime("%d %b %Y · %H:%M IST"),
        "nextStep": {"action": step[0], "nextPhase": step[1], "actor": step[2]} if step else None,
    }


def _extract_token_fields(data: dict) -> dict:
    return {k: clean_text(data.get(k), k, 250, required=(k != "remarks")) for k in TOKEN_FIELDS}


@bp.get("/orders")
def get_orders():
    require_auth()
    return jsonify({"orders": [_serialize_order(o) for o in list_orders()]})


@bp.post("/orders")
def create_order():
    uid = require_auth()
    if is_admin():
        abort(403, "Use a client account to submit a trade request.")
    data = get_request_data()
    nonce = clean_text(data.get("nonce"), "nonce", 80)

    existing = one("SELECT o.*, u.name AS client_name FROM orders o JOIN users u ON u.id=o.uid WHERE o.uid=%s AND o.nonce=%s", (uid, nonce))
    if existing:
        return jsonify({"order": _serialize_order(existing), "duplicate": True}), 200

    if not market_status()[0]:
        abort(409, "The trading desk is closed for new requests.")

    pid = clean_text(data.get("product"), "product", 80)
    p = next((item for item in get_catalog() if item["id"] == pid and item.get("isLive")), None)
    if not p:
        abort(404, "Product not found.")

    side = clean_text(data.get("side"), "side", 10)
    if side not in {"buy", "sell"}:
        abort(400, "Choose buy or sell.")
    if not p.get("inStock", True):
        abort(409, "This instrument is currently Out of Stock. Rates remain visible while purchasing is paused.")
    if not p.get(f"{side}Enabled") or p.get(f"{side}Suspended") or (side == "sell" and not p.get("directSellOpen")):
        abort(409, "Contact the desk about this side of the market.")

    qty = clean_decimal(data.get("quantity"), minimum=1, places=0)
    slab = next((s for s in p.get(f"{side}Slabs", []) if s["min"] <= qty <= s["max"]), None)
    if not slab:
        abort(400, "The quantity falls outside the available slabs.")

    rate = effective_rate(p, side, slab)
    expected_rate = clean_decimal(data.get("expectedRate"))
    if rate != expected_rate:
        abort(409, "The rate has changed. Review the current quote and submit again.")

    details: dict = {"slab": slab["label"]}
    phase = "Requested"
    token = None

    if pid == "aed":
        if side == "buy":
            details["Pickup city"] = clean_text(data.get("city"), "pickup city")
            details["India payment city"] = clean_text(data.get("paymentCity"), "India payment city")
        else:
            mode = clean_text(data.get("mode"), "settlement mode")
            if mode not in {"Cash in India", "Bank / UPI transfer"}:
                abort(400, "Choose a valid settlement mode.")
            details["Settlement"] = mode
            if mode == "Cash in India":
                city = clean_text(data.get("city"), "India city")
                if city not in SUPPORTED_CITIES:
                    abort(400, "Choose a supported Indian city.")
                details["India city"] = city
            else:
                details["India city"] = clean_text(data.get("city"), "India city", required=False)
            details["INR token" if mode == "Cash in India" else "Bank / UPI details"] = clean_text(
                data.get("proof"), "settlement proof", 300
            )
    elif side == "buy":
        token = reserve_open_token(pid)
        if not token:
            abort(409, "The token pool is empty. Contact the desk before retrying.")
        phase = "Token issued"
        details["Origin token"] = json.loads(token["data"])

    total = qty * rate
    oid = g.db.insert_returning_id(
        "INSERT INTO orders(uid, product, side, qty, rate, total, phase, details, created, nonce) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
        (uid, pid, side, str(qty), str(rate), str(total), phase, json.dumps(details), now(), nonce),
    )
    if token:
        g.db.execute("UPDATE tokens SET assigned=%s WHERE id=%s", (oid, token["id"]))
    record_order_event(oid, phase)
    created = get_accessible_order(oid)
    return jsonify({"order": _serialize_order(created), "duplicate": False}), 201


@bp.post("/transfers")
def create_transfer():
    uid = require_auth()
    if is_admin():
        abort(403, "Use a client account to submit a transfer request.")
    data = get_request_data()
    nonce = clean_text(data.get("nonce"), "nonce", 80)

    existing = one("SELECT o.*, u.name AS client_name FROM orders o JOIN users u ON u.id=o.uid WHERE o.uid=%s AND o.nonce=%s", (uid, nonce))
    if existing:
        return jsonify({"order": _serialize_order(existing), "duplicate": True}), 200

    if not market_status()[0]:
        abort(409, "The trading desk is closed for new requests.")

    origin = clean_text(data.get("origin"), "origin city")
    dest = clean_text(data.get("destination"), "destination city")
    if origin.casefold() == dest.casefold():
        abort(400, "Choose different origin and destination cities.")

    amount_raw = str(data.get("amount", "")).strip()
    weight_raw = str(data.get("weight", "")).strip()
    if not amount_raw and not weight_raw:
        abort(400, "Enter the transfer amount or weight.")

    amount = clean_decimal(amount_raw) if amount_raw else 0
    details = {"From": origin, "To": dest}
    if weight_raw:
        details["Weight (kg)"] = str(clean_decimal(weight_raw, places=3))

    oid = g.db.insert_returning_id(
        "INSERT INTO orders(uid, product, side, qty, rate, total, phase, details, created, nonce) "
        "VALUES (%s, 'domestic', 'transfer', 0, 0, %s, 'Requested', %s, %s, %s) RETURNING id",
        (uid, str(amount), json.dumps(details), now(), nonce),
    )
    record_order_event(oid, "Transfer requested")
    created = get_accessible_order(oid)
    return jsonify({"order": _serialize_order(created), "duplicate": False}), 201


@bp.get("/orders/<int:oid>")
def get_order(oid: int):
    require_auth()
    o = get_accessible_order(oid)
    events = rows(
        "SELECT e.*, u.name AS actor_name FROM events e JOIN users u ON u.id = e.uid WHERE e.oid=%s ORDER BY e.id",
        (oid,),
    )
    for ev in events:
        ev["createdLabel"] = datetime.fromtimestamp(ev["created"], IST).strftime("%d %b %Y · %H:%M IST")
    files = rows("SELECT id, kind, mime_type FROM files WHERE oid=%s ORDER BY id", (oid,))
    pool = (
        rows(
            "SELECT id, serial, data FROM tokens "
            "WHERE deleted_at IS NULL AND assigned IS NULL AND COALESCE(used_manual, 0)=0 AND product=%s ORDER BY id",
            (o["product"],),
        )
        if is_admin()
        else []
    )
    for tok in pool:
        tok["fields"] = json.loads(tok.pop("data"))
    return jsonify({"order": _serialize_order(o), "events": events, "files": files, "pool": pool})


@bp.post("/orders/<int:oid>/action")
def order_action(oid: int):
    require_auth()
    o = get_accessible_order(oid)
    details = json.loads(o["details"])
    role = g.user["role"]
    step = STEPS.get(o["phase"])
    data = get_request_data()
    action = clean_text(data.get("action"), "action", 60)

    if o["phase"] in ("Settled", "Cancelled"):
        abort(409, "This request is closed.")

    if action == "city" and role == "client" and o["product"] == "aed" and o["side"] == "buy" and o["phase"] in ("Requested", "Quoted"):
        details["India payment city"] = clean_text(data.get("paymentCity"), "payment city")
        details.pop("Charges (INR)", None)
        details.pop("Desk terms", None)
        g.db.execute("UPDATE orders SET details=%s, phase='Requested' WHERE id=%s", (json.dumps(details), oid))
        record_order_event(oid, "Payment city updated", details["India payment city"])
    elif action == "message":
        record_order_event(oid, "Message", clean_text(data.get("note"), "message", 2000))
    elif action == "cancel" and (is_admin() or role == "client") and o["phase"] in ("Requested", "Quoted", "Accepted", "Token issued"):
        g.db.execute("UPDATE orders SET phase='Cancelled' WHERE id=%s", (oid,))
        g.db.execute("UPDATE tokens SET assigned=NULL WHERE assigned=%s", (oid,))
        note_text = str(data.get("note", "")).strip() or ("Cancelled by client" if role == "client" else "Cancelled by desk")
        record_order_event(oid, "Cancelled", clean_text(note_text, "cancellation reason", 300))
    else:
        if not step or role != step[2] or action != step[0]:
            abort(409, "This action is unavailable at the current stage.")

        if action == "Quote terms":
            details["Charges (INR)"] = str(clean_decimal(data.get("charges"), minimum=0))
            details["Desk terms"] = clean_text(data.get("note"), "desk terms", 500)

        if action == "Issue token":
            tid = str(data.get("tokenId", "")).strip()
            if tid:
                token = one(
                    "SELECT * FROM tokens WHERE id=%s AND product=%s AND deleted_at IS NULL AND assigned IS NULL AND COALESCE(used_manual, 0)=0",
                    (int(tid), o["product"]),
                )
                if not token:
                    abort(409, "Choose an available token from the pool.")
                details["Origin token"] = json.loads(token["data"])
                g.db.execute("UPDATE tokens SET assigned=%s WHERE id=%s", (oid, int(tid)))
            else:
                t = _extract_token_fields(data)
                g.db.execute(
                    "INSERT INTO tokens(product, serial, data, assigned) VALUES (%s, %s, %s, %s)",
                    (o["product"], t["serial"], json.dumps(t), oid),
                )
                details["Origin token"] = t

        if action == "Submit delivery details" and o["product"] != "usdt":
            details["Destination token"] = _extract_token_fields(data)

        is_qr = action == "Submit delivery details" and o["product"] == "usdt"
        if is_qr or action in ("Upload receipt", "Complete delivery") or (action == "Confirm receipt" and request.files.get("file")):
            addr = clean_text(data.get("address"), "TRON wallet address", 100) if is_qr else None
            payload, mime_type, ext = sanitize_and_validate_image(request.files.get("file"), expected_tron_address=addr)
            storage_path = upload_proof(f"orders/{oid}", ext, payload, mime_type)
            g.db.execute(
                "INSERT INTO files(oid, kind, mime_type, storage_path, data) VALUES (%s, %s, %s, %s, NULL)",
                (oid, "Wallet QR" if is_qr else action, mime_type, storage_path),
            )
            if is_qr:
                details["Wallet address"] = addr

        g.db.execute("UPDATE orders SET phase=%s, details=%s WHERE id=%s", (step[1], json.dumps(details), oid))
        record_order_event(oid, step[1])

    return get_order(oid)


@bp.get("/proofs/<int:fid>")
@bp.get("/proofs/<int:fid>/download")
def get_proof(fid: int):
    require_auth()
    f = one("SELECT id, oid, kind, mime_type, storage_path, data FROM files WHERE id=%s", (fid,))
    if not f:
        abort(404, "Proof not found.")
    get_accessible_order(int(f["oid"]))
    payload = download_proof(f.get("storage_path", ""), fallback_bytes=f.get("data"))
    if payload is None:
        abort(404, "Proof file is unavailable.")
    mime = f.get("mime_type") or ("image/png" if f["kind"] == "Wallet QR" else "image/jpeg")
    resp = send_file(io.BytesIO(payload), mimetype=mime)
    if request.path.endswith("/download"):
        ext = "png" if mime == "image/png" else "jpg"
        resp.headers["Content-Disposition"] = f'attachment; filename="sstw-proof-{fid}.{ext}"'
    return resp


@bp.get("/statement.csv")
def export_statement_csv():
    require_auth()
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Reference", "Client", "Product", "Side", "Quantity", "Rate INR", "Total INR", "Status", "Date IST"])
    for o in list_orders():
        stamp = datetime.fromtimestamp(o["created"], IST).strftime("%d %b %Y · %H:%M IST")
        writer.writerow([o["id"], o.get("client_name", ""), o["product"], o["side"], o["qty"], o["rate"], o["total"], o["phase"], stamp])
    return Response(
        out.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=sstw-statement.csv"},
    )
