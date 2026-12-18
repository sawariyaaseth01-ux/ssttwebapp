"""Private support chat inbox and timed escalation reminders."""
from __future__ import annotations

from datetime import datetime

from flask import Blueprint, abort, g, jsonify, request

from ..config import IST
from ..database import one, rows
from ..security import clean_text, get_request_data, is_admin, now, rate_limit, require_auth
from ..services import market_status

bp = Blueprint("support", __name__, url_prefix="/api/support")


def _format_msg(m: dict) -> dict:
    return {
        "id": m["id"],
        "clientId": m["client"],
        "sender": m["sender"],
        "body": m["body"],
        "created": m["created"],
        "createdLabel": datetime.fromtimestamp(m["created"], IST).strftime("%d %b %Y · %H:%M IST"),
    }


def _apply_wait_reminders(target: int) -> None:
    wait = one("SELECT * FROM support_wait WHERE client=%s", (target,))
    if not wait:
        return
    current = now()
    for stage, seconds, body in [
        (1, 600, "Please be patient. Your message is still in the live desk queue."),
        (2, 1200, "If you leave the chat, our representative can follow up using the mobile number on your account."),
    ]:
        if wait["stage"] < stage and current >= wait["since_"] + seconds:
            g.db.execute(
                "INSERT INTO messages(client, sender, body, created) VALUES (%s, 'bot', %s, %s)",
                (target, body, wait["since_"] + seconds),
            )
            g.db.execute("UPDATE support_wait SET stage=%s WHERE client=%s", (stage, target))


@bp.get("")
def get_support():
    uid = require_auth()
    clients = []
    target = uid

    if is_admin():
        clients = rows(
            "SELECT u.id, u.name, u.email, u.phone, MAX(m.created) AS latest, "
            "EXISTS(SELECT 1 FROM support_wait w WHERE w.client = u.id) AS waiting "
            "FROM users u LEFT JOIN messages m ON m.client = u.id "
            "WHERE u.role='client' GROUP BY u.id ORDER BY latest DESC NULLS LAST, u.name"
            if g.db.is_postgres
            else "SELECT u.id, u.name, u.email, u.phone, MAX(m.created) AS latest, "
            "EXISTS(SELECT 1 FROM support_wait w WHERE w.client = u.id) AS waiting "
            "FROM users u LEFT JOIN messages m ON m.client = u.id "
            "WHERE u.role='client' GROUP BY u.id ORDER BY (latest IS NULL), latest DESC, u.name"
        )
        req_cid = request.args.get("clientId", type=int)
        target = req_cid or (clients[0]["id"] if clients else None)
        if target and not any(c["id"] == target for c in clients):
            abort(404, "Client thread not found.")

    thread = []
    if target:
        _apply_wait_reminders(target)
        thread = [_format_msg(m) for m in rows("SELECT * FROM messages WHERE client=%s ORDER BY created, id", (target,))]

    return jsonify({"clients": clients, "targetClientId": target, "thread": thread, "marketOpen": market_status()[0]})


@bp.post("")
def post_support():
    uid = require_auth()
    data = get_request_data()
    if not is_admin():
        rate_limit(f"chat:{uid}", 60)
    body = clean_text(data.get("body"), "message", 2000)

    if is_admin():
        target = data.get("clientId")
        if not target:
            abort(400, "Choose a client thread.")
        target = int(target)
        if not one("SELECT id FROM users WHERE id=%s AND role='client'", (target,)):
            abort(404, "Client not found.")
        g.db.execute(
            "INSERT INTO messages(client, sender, body, created) VALUES (%s, 'admin', %s, %s)",
            (target, body, now()),
        )
        g.db.execute("DELETE FROM support_wait WHERE client=%s", (target,))
    else:
        target = uid
        ts = now()
        g.db.execute(
            "INSERT INTO messages(client, sender, body, created) VALUES (%s, 'client', %s, %s)",
            (target, body, ts),
        )
        opened = market_status()[0]
        if opened:
            g.db.execute(
                "INSERT INTO support_wait(client, since_, stage) VALUES (%s, %s, 0) "
                "ON CONFLICT (client) DO UPDATE SET since_ = excluded.since_, stage = 0",
                (target, ts),
            )
        if not one("SELECT 1 FROM messages WHERE client=%s AND sender='bot'", (target,)):
            reply = (
                "Welcome to S$TW. Our representatives will soon be available to help you."
                if opened
                else "Our representatives are currently offline. Your message is queued for the next working session (Mon–Sat, 11:30 AM – 7:00 PM IST)."
            )
            g.db.execute(
                "INSERT INTO messages(client, sender, body, created) VALUES (%s, 'bot', %s, %s)",
                (target, reply, ts),
            )

    thread = [_format_msg(m) for m in rows("SELECT * FROM messages WHERE client=%s ORDER BY created, id", (target,))]
    return jsonify({"targetClientId": target, "thread": thread}), 201
