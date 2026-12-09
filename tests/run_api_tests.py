"""
Runs all backend and browser tests with a throwaway database, so your api/lantern_local.db is never
read or changed. (`pnpm test:api` uses this.)

    python tests/run_api_tests.py            # all tests
    python tests/run_api_tests.py -k quorum  # extra arguments go to unittest
"""
import os
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def main() -> int:
    tmp = tempfile.mkdtemp(prefix="lantern-tests-")
    # Must be set before any api module is imported.
    os.environ["LANTERN_DB_PATH"] = os.path.join(tmp, "lantern_test.db")
    sys.path[:0] = [ROOT, HERE]
    try:
        argv = [sys.argv[0], "discover", "-s", HERE, "-t", HERE, "-p", "test_*.py"] + sys.argv[1:]
        prog = unittest.main(module=None, argv=argv, exit=False)
        ok = prog.result.wasSuccessful()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
