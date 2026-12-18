"""Private proof and flyer image storage using Supabase Storage with authenticated local fallback."""
from __future__ import annotations

import secrets
from pathlib import Path

from .config import get_data_dir, get_supabase_config

_supabase_client = None
_bucket_checked = False


def _get_supabase():
    global _supabase_client, _bucket_checked
    url, key, bucket = get_supabase_config()
    if not url or not key:
        return None, ""
    if _supabase_client is None:
        from supabase import create_client

        _supabase_client = create_client(url, key)
    if not _bucket_checked:
        try:
            buckets = _supabase_client.storage.list_buckets()
            existing = {getattr(b, "name", None) or (b.get("name") if isinstance(b, dict) else None) for b in buckets}
            if bucket not in existing:
                _supabase_client.storage.create_bucket(bucket, options={"public": False})
        except Exception:
            # Bucket may already exist or creation may be managed via Supabase dashboard.
            pass
        _bucket_checked = True
    return _supabase_client, bucket


def _local_storage_root(data_dir: Path | None = None) -> Path:
    root = (data_dir or get_data_dir()) / "storage"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _safe_local_path(storage_path: str, data_dir: Path | None = None) -> Path:
    root = _local_storage_root(data_dir).resolve()
    target = (root / storage_path).resolve()
    if root not in target.parents and target != root:
        raise ValueError("Invalid storage path.")
    return target


def is_supabase_storage_enabled() -> bool:
    url, key, _ = get_supabase_config()
    return bool(url and key)


def upload_proof(folder: str, ext: str, payload: bytes, mime_type: str, data_dir: Path | None = None) -> str:
    """Persist sanitized proof bytes to private Supabase Storage (or private local fallback)."""
    clean_folder = folder.strip("/").replace("..", "")
    clean_ext = ext.lstrip(".").lower() or "jpg"
    storage_path = f"{clean_folder}/{secrets.token_hex(16)}.{clean_ext}"

    client, bucket = _get_supabase()
    if client is not None:
        client.storage.from_(bucket).upload(
            path=storage_path,
            file=payload,
            file_options={"content-type": mime_type, "upsert": "false"},
        )
        return storage_path

    target = _safe_local_path(storage_path, data_dir=data_dir)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(payload)
    return storage_path


def download_proof(storage_path: str, fallback_bytes: bytes | None = None, data_dir: Path | None = None) -> bytes | None:
    """Retrieve proof bytes strictly via backend-authenticated access."""
    if storage_path:
        client, bucket = _get_supabase()
        if client is not None:
            try:
                return client.storage.from_(bucket).download(storage_path)
            except Exception:
                pass
        target = _safe_local_path(storage_path, data_dir=data_dir)
        if target.is_file():
            return target.read_bytes()
    if fallback_bytes is not None:
        return bytes(fallback_bytes)
    return None


def delete_proof(storage_path: str, data_dir: Path | None = None) -> None:
    if not storage_path:
        return
    client, bucket = _get_supabase()
    if client is not None:
        try:
            client.storage.from_(bucket).remove([storage_path])
            return
        except Exception:
            pass
    try:
        target = _safe_local_path(storage_path, data_dir=data_dir)
        if target.is_file():
            target.unlink()
    except ValueError:
        pass
