"""Comprehensive API integration tests covering security, Supabase storage abstraction, and desk workflows."""
from __future__ import annotations

import io
import os
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import MagicMock, patch

import cv2
from PIL import Image
from werkzeug.security import generate_password_hash

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from wallet import create_app
from wallet.database import connect


def make_photo(name: str = "receipt.png"):
    stream = io.BytesIO()
    Image.new("RGB", (24, 24), "navy").save(stream, "PNG")
    stream.seek(0)
    return stream, name


def make_qr(address: str):
    qr = cv2.QRCodeEncoder_create().encode(address)
    stream = io.BytesIO()
    Image.fromarray(qr).resize((330, 330), Image.Resampling.NEAREST).save(stream, "PNG")
    stream.seek(0)
    return stream, "qr.png"


class DeskApiFlowTest(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmpdir.cleanup)
        self.data_dir = Path(self.tmpdir.name)
        env_patch = patch.dict(
            os.environ,
            {"DATABASE_URL": "", "SUPABASE_URL": "", "SUPABASE_SERVICE_ROLE_KEY": ""},
        )
        env_patch.start()
        self.addCleanup(env_patch.stop)
        self.app = create_app({"SSTW_DATA": self.data_dir, "DATABASE_URL": ""})

        db = connect(url="", data_dir=self.data_dir)
        try:
            db.execute(
                "INSERT INTO users(name, email, client_code, password, role, rotate) VALUES (%s, %s, NULL, '', 'admin', 0)",
                ("Admin", "admin@example.test"),
            )
            for name, code in [("Client", "CL101A"), ("Other", "CL102B")]:
                db.execute(
                    "INSERT INTO users(name, email, client_code, password, role, rotate) VALUES (%s, NULL, %s, '', 'client', 0)",
                    (name, code),
                )
            db.execute("UPDATE settings SET hours='open' WHERE id=1")
            db.commit()
        finally:
            db.close()

        self.admin = self.app.test_client()
        self.client = self.app.test_client()
        self.other = self.app.test_client()

        self.login(self.admin, "admin@example.test")
        self.login(self.client, "CL101A")
        self.login(self.other, "CL102B")

        # Set 4-digit Quick PIN on client account
        self.post_json(self.client, "/api/auth/account", {"action": "pin", "pin": "4572"})

    def csrf(self, agent) -> str:
        resp = agent.get("/api/auth/session")
        self.assertEqual(resp.status_code, 200)
        return resp.get_json()["csrfToken"]

    def post_json(self, agent, path: str, payload: dict, expected_status: int | tuple[int, ...] = 200, method: str = "POST"):
        fn = getattr(agent, method.lower())
        resp = fn(path, json=payload, headers={"X-CSRF-Token": self.csrf(agent)})
        allowed = (expected_status,) if isinstance(expected_status, int) else expected_status
        self.assertIn(resp.status_code, allowed, f"{method} {path} -> {resp.status_code}: {resp.data[:300]}")
        return resp

    def post_form(self, agent, path: str, data: dict, expected_status: int = 200):
        resp = agent.post(
            path,
            data=data,
            content_type="multipart/form-data",
            headers={"X-CSRF-Token": self.csrf(agent)},
        )
        self.assertEqual(resp.status_code, expected_status, f"POST {path} -> {resp.status_code}: {resp.data[:300]}")
        return resp

    def login(self, agent, identifier: str, expected_status: int = 200):
        return self.post_json(agent, "/api/auth/login", {"identifier": identifier}, expected_status)

    def token_payload(self, serial: str) -> dict:
        return {
            "denomination": "10 rupee note",
            "serial": serial,
            "holder": "Test holder",
            "mobile": "9829011223",
            "city": "Delhi",
            "amount": "Match order",
            "remarks": "Counter 1",
        }

    def test_aed_and_domestic_end_to_end(self):
        cases = [
            ("aedbuy", "/api/orders", {"product": "aed", "side": "buy", "quantity": 1000, "expectedRate": 27.40, "city": "Dubai", "paymentCity": "Delhi"}),
            ("aedsell", "/api/orders", {"product": "aed", "side": "sell", "quantity": 25000, "expectedRate": 26.68, "mode": "Cash in India", "city": "Jaipur", "proof": "INR Ref 44P"}),
            ("domestic", "/api/transfers", {"origin": "Delhi", "destination": "Mumbai", "amount": 25000, "weight": 1.5}),
        ]
        for nonce, path, fields in cases:
            with self.subTest(nonce=nonce):
                r1 = self.post_json(self.client, path, {"nonce": nonce, **fields}, 201)
                oid = r1.get_json()["order"]["id"]
                # Idempotent retry
                r_dup = self.post_json(self.client, path, {"nonce": nonce, **fields}, 200)
                self.assertEqual(r_dup.get_json()["order"]["id"], oid)

                if nonce == "aedbuy":
                    self.post_json(self.client, f"/api/orders/{oid}/action", {"action": "city", "paymentCity": "Jaipur"})

                # Client isolation
                self.assertEqual(self.other.get(f"/api/orders/{oid}").status_code, 404)
                # Out-of-order action blocked
                self.post_json(self.client, f"/api/orders/{oid}/action", {"action": "Confirm receipt"}, 409)

                steps = [
                    (self.admin, "json", {"action": "Quote terms", "charges": "1.25", "note": "Desk pickup"}),
                    (self.client, "json", {"action": "Accept terms"}),
                    (self.admin, "json", {"action": "Issue token", **self.token_payload(nonce + "-origin")}),
                    (self.client, "form", {"action": "Upload receipt", "file": make_photo()}),
                    (self.admin, "json", {"action": "Confirm receipt"}),
                    (self.client, "json", {"action": "Submit delivery details", **self.token_payload(nonce + "-dest")}),
                    (self.admin, "json", {"action": "Notify office"}),
                    (self.admin, "form", {"action": "Complete delivery", "file": make_photo()}),
                ]
                for agent, kind, payload in steps:
                    if kind == "json":
                        self.post_json(agent, f"/api/orders/{oid}/action", payload)
                    else:
                        self.post_form(agent, f"/api/orders/{oid}/action", payload)

                detail = self.client.get(f"/api/orders/{oid}").get_json()
                self.assertEqual(detail["order"]["phase"], "Settled")
                self.assertGreaterEqual(len(detail["files"]), 2)
                fid = detail["files"][0]["id"]

                self.assertEqual(self.other.get(f"/api/proofs/{fid}").status_code, 404)
                self.assertEqual(self.client.get(f"/api/proofs/{fid}/download").status_code, 200)
                self.post_form(self.admin, f"/api/orders/{oid}/action", {"action": "Complete delivery", "file": make_photo()}, 409)

        self.assertIn(b"Settled", self.client.get("/api/statement.csv").data)
        self.assertNotIn(b"Settled", self.other.get("/api/statement.csv").data)

    def test_usdt_allocation_qr_and_cancel_return(self):
        self.post_json(self.admin, "/api/admin/tokens", {"product": "usdt", **self.token_payload("Unique-1")}, 201)
        fields = {"product": "usdt", "side": "buy", "quantity": 1000, "expectedRate": 100.60, "nonce": "first"}
        self.post_json(self.client, "/api/orders", {**fields, "expectedRate": 100.00}, 409)

        oid = self.post_json(self.client, "/api/orders", fields, 201).get_json()["order"]["id"]
        self.post_json(self.other, "/api/orders", {**fields, "nonce": "second"}, 409)

        # Cancel returns token to pool
        self.post_json(self.admin, f"/api/orders/{oid}/action", {"action": "cancel", "note": "Returned"})
        oid2 = self.post_json(self.other, "/api/orders", {**fields, "nonce": "second"}, 201).get_json()["order"]["id"]

        self.post_form(self.other, f"/api/orders/{oid2}/action", {"action": "Upload receipt", "file": make_photo()})
        self.post_json(self.admin, f"/api/orders/{oid2}/action", {"action": "Confirm receipt"})

        tron_addr = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE"
        self.post_form(
            self.other,
            f"/api/orders/{oid2}/action",
            {"action": "Submit delivery details", "address": tron_addr, "file": make_photo()},
            400,
        )
        self.post_form(
            self.other,
            f"/api/orders/{oid2}/action",
            {"action": "Submit delivery details", "address": tron_addr, "file": make_qr(tron_addr)},
            200,
        )
        self.post_json(self.admin, f"/api/orders/{oid2}/action", {"action": "Notify office"})
        self.post_form(self.admin, f"/api/orders/{oid2}/action", {"action": "Complete delivery", "file": make_photo()})

        settled = self.other.get(f"/api/orders/{oid2}").get_json()["order"]
        self.assertEqual(settled["phase"], "Settled")

    def test_security_csrf_pin_hours_support_notices_and_rates(self):
        # Admin vs Client permissions
        self.assertEqual(self.admin.get("/api/admin/overview").status_code, 200)
        self.assertEqual(self.other.get("/api/admin/overview").status_code, 403)

        # Missing CSRF rejected
        self.assertEqual(self.client.post("/api/products/usdt/star").status_code, 403)
        self.post_json(self.client, "/api/products/usdt/star", {})

        # Lock & unlock via 4-digit PIN
        self.post_json(self.client, "/api/auth/account", {"action": "lock"})
        self.assertEqual(self.client.get("/api/orders").status_code, 401)
        self.post_json(self.client, "/api/auth/account", {"action": "unlock", "pin": "4572"})
        self.assertEqual(self.client.get("/api/orders").status_code, 200)

        # Desk hours
        self.post_json(self.admin, "/api/admin/hours", {"hours": "closed", "holidays": ""}, method="PUT")
        self.post_json(self.client, "/api/transfers", {"nonce": "closed", "origin": "Delhi", "destination": "Mumbai", "amount": 500}, 409)

        # Support isolation
        self.post_json(self.client, "/api/support", {"body": "Private inquiry"}, 201)
        self.assertEqual(len(self.other.get("/api/support").get_json()["thread"]), 0)
        self.post_json(self.admin, "/api/support", {"clientId": 2, "body": "Desk response"}, 201)
        client_thread = self.client.get("/api/support").get_json()["thread"]
        self.assertTrue(any(m["body"] == "Desk response" for m in client_thread))

        # Groups, clients, notices
        gid = self.post_json(
            self.admin,
            "/api/admin/groups",
            {"name": "Mewar Desk", "holder": "Holder", "phone": "9829011223", "email": "desk@example.test"},
            201,
        ).get_json()["group"]["id"]
        self.post_json(
            self.admin,
            "/api/admin/clients",
            {"groupId": gid, "name": "New Client", "phone": "9829011224", "email": "new@example.test", "referral": "Holder", "password": "new-temporary-pass"},
            201,
        )
        fid = self.post_form(
            self.admin,
            "/api/admin/notices",
            {"title": "Desk Notice", "body": "Updated timings", "channel": "Both", "file": make_photo()},
            201,
        ).get_json()["id"]
        self.assertEqual(self.client.get(f"/api/flyers/{fid}/image").status_code, 200)

        # Client lock revokes sessions
        self.post_json(self.admin, "/api/admin/clients/2/lock", {})
        self.assertEqual(self.client.get("/api/orders").status_code, 401)

        # Rate limit client login
        guest = self.app.test_client()
        for _ in range(12):
            self.login(guest, "ZZ9999", 401)
        self.login(guest, "ZZ9999", 429)

    def test_private_product_publication_and_supabase_storage_adapter(self):
        self.post_json(
            self.admin,
            "/api/admin/products",
            {
                "name": "Desk Token",
                "shortName": "DTK",
                "isLive": True,
                "directSellOpen": False,
                "baseBuyRate": 1.75,
                "baseSellRate": 1.55,
                "buyEnabled": True,
                "buySuspended": False,
                "buyRobotMode": True,
                "sellEnabled": False,
                "sellSuspended": False,
                "sellRobotMode": False,
                "buySlabs": [{"min": 1, "max": 999, "offset": 0.05}],
                "sellSlabs": [],
            },
        )
        guest_products = self.app.test_client().get("/api/markets").get_json()["products"]
        client_products = self.other.get("/api/markets").get_json()["products"]
        self.assertTrue(any(p["name"] == "Desk Token" for p in client_products))
        self.assertFalse(any(p["name"] == "Desk Token" for p in guest_products))

        # Verify Supabase storage adapter calls bucket upload/download when configured
        from wallet import storage

        fake_bucket = MagicMock()
        fake_bucket.download.return_value = b"img-bytes"
        fake_client = MagicMock()
        fake_client.storage.list_buckets.return_value = [{"name": "sstw-private-proofs"}]
        fake_client.storage.from_.return_value = fake_bucket

        with patch.dict(os.environ, {"SUPABASE_URL": "https://demo.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "service-key"}):
            storage._supabase_client = fake_client
            storage._bucket_checked = True
            path = storage.upload_proof("orders/1", "jpg", b"abc", "image/jpeg")
            self.assertTrue(path.startswith("orders/1/"))
            fake_bucket.upload.assert_called_once()
            self.assertEqual(storage.download_proof(path), b"img-bytes")
            storage._supabase_client = None
            storage._bucket_checked = False

    def test_concurrent_single_token_allocation(self):
        self.post_json(self.admin, "/api/admin/tokens", {"product": "usdt", **self.token_payload("Race-1")}, 201)

        def place(agent):
            return self.post_json(
                agent,
                "/api/orders",
                {"product": "usdt", "side": "buy", "quantity": 1000, "expectedRate": 100.60, "nonce": "concurrent"},
                (201, 409),
            ).status_code

        with ThreadPoolExecutor(2) as ex:
            results = list(ex.map(place, [self.client, self.other]))
        self.assertEqual(sorted(results), [201, 409])

    def test_health_and_spa_serving(self):
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.get_json()["status"], "ok")
        spa = self.client.get("/")
        try:
            self.assertEqual(spa.status_code, 200)
            self.assertIn(b"SSTT", spa.data)
        finally:
            spa.close()

    def test_admin_only_onboarding_and_id_only_client_login(self):
        guest = self.app.test_client()
        # Self-registration is disabled
        self.post_json(
            guest,
            "/api/auth/register",
            {"name": "Ramesh", "phone": "+91 98290 12345", "email": "ramesh@example.test", "password": "StrongPassword@2026"},
            (404, 405),
        )

        # Reject invalid client IDs (letters only, numbers only, special chars)
        for bad_code in ("ABCDEF", "123456", "ST-123", "AB1"):
            self.post_json(
                self.admin,
                "/api/admin/clients",
                {"name": "Invalid", "clientCode": bad_code},
                400,
            )

        # Admin creates client with auto-generated alphanumeric ID (mixed letters + numbers)
        created = self.post_json(
            self.admin,
            "/api/admin/clients",
            {"name": "Rameshwar Sharma", "phone": "+91 98290 12345", "referral": "Desk Holder"},
            201,
        ).get_json()["client"]
        code = created["client_code"]
        self.assertRegex(code, r"^[A-Z0-9]{8}$")
        self.assertTrue(any(c.isalpha() for c in code) and any(c.isdigit() for c in code))

        # Client logs in using ONLY the alphanumeric ID (case-insensitive) -> straight to dashboard
        login_res = self.post_json(guest, "/api/auth/login", {"identifier": code.lower()}, 200).get_json()
        self.assertTrue(login_res["authenticated"])
        self.assertFalse(login_res["user"]["rotate"])
        self.assertEqual(login_res["user"]["clientCode"], code)
        self.assertEqual(guest.get("/api/orders").status_code, 200)

        # Locking client revokes session and blocks ID login
        self.post_json(self.admin, f"/api/admin/clients/{created['id']}/lock", {})
        self.assertEqual(guest.get("/api/orders").status_code, 401)
        self.post_json(guest, "/api/auth/login", {"identifier": code}, 401)

    def test_admin_session_never_auto_expires_and_has_no_rate_limit(self):
        # Backdate admin session by 30 days -> still stays authenticated until explicit logout
        db = connect(url="", data_dir=self.data_dir)
        try:
            old_ts = 1_000_000
            db.execute(
                "UPDATE sessions SET created=%s, seen=%s WHERE uid=(SELECT id FROM users WHERE role='admin')",
                (old_ts, old_ts),
            )
            db.commit()
        finally:
            db.close()

        self.assertEqual(self.admin.get("/api/admin/overview").status_code, 200)

        # Admin login works with email only and is never rate-limited
        admin_agent = self.app.test_client()
        for _ in range(10):
            self.login(admin_agent, "unknown-admin@example.test", 401)
        self.login(admin_agent, "admin@example.test", 200)

        # Explicit sign out ends the admin session
        self.post_json(admin_agent, "/api/auth/logout", {})
        self.assertEqual(admin_agent.get("/api/admin/overview").status_code, 401)


if __name__ == "__main__":
    unittest.main()
