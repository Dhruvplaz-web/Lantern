"""Batch 8A: server-verified accounts, organisations, invites and roles."""
import os, sys, sqlite3, unittest
from unittest import mock

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)
sys.path.insert(0, os.path.dirname(__file__))
from accounts_testkit import AccountsTestMixin, USERS  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
import api.main as main  # noqa: E402
from api import accounts  # noqa: E402
from api import database as _database  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_sandbox import TempDatabase  # noqa: E402



_MODULE_DB = None


def setUpModule():
    """Use a throwaway database for this whole file (never api/lantern_local.db)."""
    global _MODULE_DB
    _MODULE_DB = TempDatabase()
    _MODULE_DB.start()


def tearDownModule():
    _MODULE_DB.stop()

class TestAccountsUnconfigured(unittest.TestCase):
    def test_without_firebase_credentials_accounts_are_off(self):
        accounts.reset_for_tests()
        with mock.patch.dict(os.environ, {"FIREBASE_SERVICE_ACCOUNT_JSON": "", "FIREBASE_SERVICE_ACCOUNT_FILE": "", "GOOGLE_APPLICATION_CREDENTIALS": ""}):
            with TestClient(main.app) as c:
                self.assertEqual(c.get("/api/accounts/status").json(), {"configured": False})
                self.assertEqual(c.get("/api/me", headers={"Authorization": "Bearer x"}).status_code, 503)

    def test_bad_token_is_rejected_when_configured(self):
        accounts.reset_for_tests()
        with mock.patch.object(accounts, "accounts_configured", return_value=True), \
             mock.patch.object(accounts, "_verify", side_effect=ValueError("bad")):
            with TestClient(main.app) as c:
                self.assertEqual(c.get("/api/me").status_code, 401)
                self.assertEqual(c.get("/api/me", headers={"Authorization": "Bearer forged"}).status_code, 401)


class TestAccounts(AccountsTestMixin, unittest.TestCase):
    def test_me_has_no_roles_until_invited(self):
        me = self.client.get("/api/me", headers=self.as_("alice")).json()
        self.assertEqual((me["platform_admin"], me["memberships"]), (False, []))
        self.assertTrue(self.client.get("/api/me", headers=self.as_("platform")).json()["platform_admin"])

    def test_only_platform_admin_creates_orgs_and_municipality_needs_area(self):
        self.assertEqual(self.client.post("/api/orgs", json={"name": "Acme Corp", "type": "employer"}, headers=self.as_("alice")).status_code, 403)
        self.assertEqual(self.client.post("/api/orgs", json={"name": "City", "type": "municipality"}, headers=self.as_("platform")).status_code, 422)
        org = self.make_org()
        self.assertEqual(org["role"], "owner")
        self.assertEqual(org["area"]["radius_km"], 15)

    def test_invite_flow_email_must_match_and_be_verified(self):
        org = self.make_org()
        inv = self.client.post(f"/api/orgs/{org['id']}/invites", json={"email": "Bob@City.test", "role": "admin"}, headers=self.as_("platform")).json()
        self.assertEqual(self.client.post("/api/invites/accept", json={"token": inv["token"]}, headers=self.as_("alice")).status_code, 403)
        self.assertEqual(self.client.post("/api/invites/accept", json={"token": inv["token"]}, headers=self.as_("unverified")).status_code, 403)
        ok = self.client.post("/api/invites/accept", json={"token": inv["token"]}, headers=self.as_("bob"))
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["role"], "admin")
        # single use
        self.assertEqual(self.client.post("/api/invites/accept", json={"token": inv["token"]}, headers=self.as_("bob")).status_code, 404)
        me = self.client.get("/api/me", headers=self.as_("bob")).json()
        self.assertEqual([(m["name"], m["role"]) for m in me["memberships"]], [("Demo City", "admin")])
        dump = "\n".join(sqlite3.connect(_database.LOCAL_DB_PATH).iterdump())
        self.assertNotIn(inv["token"], dump)

    def test_role_rules(self):
        org = self.make_org()
        self.invite_and_accept(org["id"], "bob", role="admin")
        self.invite_and_accept(org["id"], "alice", role="member")
        oid = org["id"]
        # members cannot manage; admins cannot create owners; last owner protected
        self.assertEqual(self.client.get(f"/api/orgs/{oid}/members", headers=self.as_("alice")).status_code, 403)
        self.assertEqual(self.client.post(f"/api/orgs/{oid}/invites", json={"email": "x@y.test", "role": "owner"}, headers=self.as_("bob")).status_code, 403)
        self.assertEqual(self.client.put(f"/api/orgs/{oid}/members/u_platform", json={"role": "member"}, headers=self.as_("platform")).status_code, 409)
        self.assertEqual(self.client.delete(f"/api/orgs/{oid}/members/u_platform", headers=self.as_("bob")).status_code, 403)
        # admin can remove a member; member can leave
        self.assertEqual(self.client.put(f"/api/orgs/{oid}/members/u_alice", json={"role": "admin"}, headers=self.as_("bob")).status_code, 200)
        self.assertEqual(self.client.delete(f"/api/orgs/{oid}/members/u_alice", headers=self.as_("alice")).status_code, 200)
        members = self.client.get(f"/api/orgs/{oid}/members", headers=self.as_("bob")).json()["members"]
        self.assertEqual(sorted(m["uid"] for m in members), ["u_bob", "u_platform"])
        actions = [e["action"] for e in self.client.get(f"/api/orgs/{oid}/audit", headers=self.as_("platform")).json()["entries"]]
        for a in ("org.create", "invite.create", "invite.accept", "member.role", "member.remove"):
            self.assertIn(a, actions)

    def test_outsiders_cannot_see_orgs(self):
        org = self.make_org()
        for path in (f"/api/orgs/{org['id']}/members", f"/api/orgs/{org['id']}/audit", "/api/orgs/org_doesnotexist/members"):
            self.assertEqual(self.client.get(path, headers=self.as_("carol")).status_code, 404, path)

    def test_revoked_and_expired_invites_fail(self):
        org = self.make_org()
        inv = self.client.post(f"/api/orgs/{org['id']}/invites", json={"email": "bob@city.test"}, headers=self.as_("platform")).json()
        self.assertEqual(self.client.delete(f"/api/orgs/{org['id']}/invites/{inv['id']}", headers=self.as_("platform")).status_code, 200)
        self.assertEqual(self.client.post("/api/invites/accept", json={"token": inv["token"]}, headers=self.as_("bob")).status_code, 404)
        inv2 = self.client.post(f"/api/orgs/{org['id']}/invites", json={"email": "bob@city.test"}, headers=self.as_("platform")).json()
        conn = sqlite3.connect(_database.LOCAL_DB_PATH); conn.execute("UPDATE invites SET expires_at = 1"); conn.commit()
        self.assertEqual(self.client.post("/api/invites/accept", json={"token": inv2["token"]}, headers=self.as_("bob")).status_code, 404)


if __name__ == "__main__":
    unittest.main()
