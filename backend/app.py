"""Backend entrypoint for running the API server or administrative CLI commands."""
from __future__ import annotations

import os
import re
import sys

from wallet import create_app
from wallet.database import connect, init_db

app = create_app()


def create_admin_cli() -> None:
    init_db()
    mail = input("Administrator email: ").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", mail):
        sys.exit("Enter a valid email address.")
    db = connect()
    try:
        db.execute(
            "INSERT INTO users(name, email, password, role, rotate) VALUES (%s, %s, '', 'admin', 0)",
            ("Desk administrator", mail),
        )
        db.commit()
        print("Administrator created successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    cmd = sys.argv[1:]
    if cmd == ["create-admin"]:
        create_admin_cli()
    elif cmd == ["migrate"]:
        init_db()
        print("Database schema and reference catalogue initialized.")
    else:
        app.run(
            host="127.0.0.1",
            port=int(os.environ.get("PORT", "8000")),
            debug=False,
            use_reloader=False,
            threaded=True,
        )
