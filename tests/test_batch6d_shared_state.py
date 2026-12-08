"""Batch 6D: quota and rate limits are shared via SQLite (restart-safe, multi-process-safe, no raw IPs)."""
import os, sys, shutil, sqlite3, subprocess, unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, REPO)

from api.database import LOCAL_DB_PATH
from api import state_store

WORKER = r'''
import sys
sys.path.insert(0, %r)
from api import state_store
ok = 0
for _ in range(60):
    if state_store.consume_daily("t6d_counter", 150) is not None:
        ok += 1
    state_store.rate_limit_hit("t6d_bucket", "198.51.100.7", 60, 1000)
print(ok)
''' % REPO


class TestBatch6DSharedState(unittest.TestCase):
    def setUp(self):
        self.bak = LOCAL_DB_PATH + ".b6dbak"
        self.had = os.path.exists(LOCAL_DB_PATH)
        if self.had:
            shutil.move(LOCAL_DB_PATH, self.bak)
        state_store.reset_for_tests()

    def tearDown(self):
        state_store.reset_for_tests()
        if os.path.exists(LOCAL_DB_PATH):
            os.remove(LOCAL_DB_PATH)
        if self.had:
            shutil.move(self.bak, LOCAL_DB_PATH)

    def test_daily_counter_is_atomic_across_processes(self):
        procs = [subprocess.Popen([sys.executable, "-c", WORKER], stdout=subprocess.PIPE, text=True) for _ in range(4)]
        granted = sum(int(p.communicate(timeout=120)[0].strip()) for p in procs)
        self.assertEqual(granted, 150)  # 4 x 60 attempts, cutoff 150: never over-granted
        self.assertEqual(state_store.get_daily("t6d_counter"), 150)
        self.assertEqual(state_store.rate_hits_count("t6d_bucket"), 240)

    def test_counter_survives_restart(self):
        for _ in range(5):
            state_store.consume_daily("t6d_restart", 100)
        state_store.reset_for_tests()  # drop in-process caches, as a restart would
        self.assertEqual(state_store.get_daily("t6d_restart"), 5)

    def test_rate_limit_window_and_no_raw_ip_on_disk(self):
        allowed = [state_store.rate_limit_hit("t6d_rl", "203.0.113.99", 60, 3) for _ in range(5)]
        self.assertEqual(allowed, [True, True, True, False, False])
        self.assertTrue(state_store.rate_limit_hit("t6d_rl", "203.0.113.100", 60, 3))
        dump = "\n".join(sqlite3.connect(LOCAL_DB_PATH).iterdump())
        self.assertNotIn("203.0.113.99", dump)

    def test_mappls_quota_uses_shared_store(self):
        from api import mappls
        mappls.reset_state_for_tests()
        mappls._set_quota_used_for_tests(7)
        state_store.reset_for_tests()
        self.assertEqual(mappls.quota_used(), 7)


if __name__ == "__main__":
    unittest.main()
