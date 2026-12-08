"""Test helpers: stand in for Firebase token verification with explicit test users."""
import os, shutil
from fastapi import Header, HTTPException
from fastapi.testclient import TestClient

import api.main as main
from api import accounts, state_store
from api.database import LOCAL_DB_PATH

USERS = {
    "platform": dict(uid="u_platform", email="admin@lantern.test", email_verified=True, name="Platform Admin"),
    "alice": dict(uid="u_alice", email="alice@city.test", email_verified=True, name="Alice"),
    "bob": dict(uid="u_bob", email="bob@city.test", email_verified=True, name="Bob"),
    "carol": dict(uid="u_carol", email="carol@corp.test", email_verified=True, name="Carol"),
    "unverified": dict(uid="u_unv", email="bob@city.test", email_verified=False, name="Not Bob"),
}


async def fake_current_user(authorization: str = Header(default=None)):
    key = (authorization or "").removeprefix("Bearer ").strip()
    if key not in USERS:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    user = accounts.CurrentUser(**USERS[key])
    accounts._touch_user(user)
    return user


class AccountsTestMixin:
    def setUp(self):
        self._bak = LOCAL_DB_PATH + ".acctbak"
        self._had = os.path.exists(LOCAL_DB_PATH)
        if self._had:
            shutil.move(LOCAL_DB_PATH, self._bak)
        accounts.reset_for_tests()
        state_store.reset_for_tests()
        self._env = os.environ.get("LANTERN_PLATFORM_ADMIN_EMAILS")
        os.environ["LANTERN_PLATFORM_ADMIN_EMAILS"] = "admin@lantern.test"
        main.app.dependency_overrides[accounts.current_user] = fake_current_user
        self.client = TestClient(main.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        main.app.dependency_overrides.pop(accounts.current_user, None)
        if self._env is None:
            os.environ.pop("LANTERN_PLATFORM_ADMIN_EMAILS", None)
        else:
            os.environ["LANTERN_PLATFORM_ADMIN_EMAILS"] = self._env
        accounts.reset_for_tests()
        state_store.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self._had:
            shutil.move(self._bak, LOCAL_DB_PATH)

    def as_(self, who):
        return {"Authorization": f"Bearer {who}"}

    def make_org(self, name="Demo City", type_="municipality", area=None):
        body = {"name": name, "type": type_}
        if type_ == "municipality":
            body["area"] = area or {"lat": 28.6139, "lon": 77.2090, "radius_km": 15}
        r = self.client.post("/api/orgs", json=body, headers=self.as_("platform"))
        assert r.status_code == 200, r.text
        return r.json()

    def invite_and_accept(self, org_id, who, role="member", inviter="platform"):
        r = self.client.post(f"/api/orgs/{org_id}/invites", json={"email": USERS[who]["email"], "role": role}, headers=self.as_(inviter))
        assert r.status_code == 200, r.text
        a = self.client.post("/api/invites/accept", json={"token": r.json()["token"]}, headers=self.as_(who))
        assert a.status_code == 200, a.text
        return a.json()
