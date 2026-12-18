"""Notice board flyers and authenticated flyer media endpoints."""
from __future__ import annotations

import io
from datetime import datetime

from flask import Blueprint, abort, jsonify, send_file

from ..config import IST
from ..database import one, rows
from ..security import require_auth
from ..storage import download_proof

bp = Blueprint("notices", __name__, url_prefix="/api")


@bp.get("/notices")
def list_notices():
    require_auth()
    items = rows(
        "SELECT id, title, body, channel, created, "
        "(storage_path <> '' OR image IS NOT NULL) AS has_image "
        "FROM flyers ORDER BY id DESC"
    )
    for item in items:
        item["hasImage"] = bool(item.pop("has_image"))
        item["createdLabel"] = datetime.fromtimestamp(item["created"], IST).strftime("%d %b %Y · %H:%M IST")
    return jsonify({"flyers": items})


@bp.get("/flyers/<int:fid>/image")
def flyer_image(fid: int):
    require_auth()
    f = one("SELECT mime_type, storage_path, image FROM flyers WHERE id=%s", (fid,))
    if not f:
        abort(404, "Flyer not found.")
    payload = download_proof(f.get("storage_path", ""), fallback_bytes=f.get("image"))
    if payload is None:
        abort(404, "Flyer image not found.")
    return send_file(io.BytesIO(payload), mimetype=f.get("mime_type") or "image/jpeg")
