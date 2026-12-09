"""
A throwaway database for each test, so tests never touch your real api/lantern_local.db.

The real file is never moved, copied or deleted. Each test gets a fresh SQLite file in its own
temporary folder; the server code finds it through api.database.LOCAL_DB_PATH, which every
module reads at call time. Cleanup ignores files that are still open (Windows does not allow
deleting open files); leftovers are only in the system temp folder.
"""
import gc
import os
import shutil
import tempfile
from unittest import mock

from api import database


class TempDatabase:
    def __init__(self, name: str = "lantern_test.db"):
        self.dir = tempfile.mkdtemp(prefix="lantern-test-")
        self.path = os.path.join(self.dir, name)
        self._patch = mock.patch.object(database, "LOCAL_DB_PATH", self.path)

    def start(self) -> str:
        self._patch.start()
        return self.path

    def stop(self) -> None:
        try:
            self._patch.stop()
        except RuntimeError:
            pass
        gc.collect()  # closes connections nobody references any more (needed on Windows)
        shutil.rmtree(self.dir, ignore_errors=True)

    def env(self) -> dict:
        """Environment for a server started as a separate process."""
        return {**os.environ, "LANTERN_DB_PATH": self.path}
