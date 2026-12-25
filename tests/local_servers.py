"""
Starting and stopping the local API and Vite servers for browser tests, on Windows and Linux/macOS.

- Readiness checks talk to 127.0.0.1 directly, ignoring any HTTP(S)_PROXY settings (sandboxes and
  company networks often set a proxy that cannot reach your own machine).
- pnpm is found on PATH the way the shell would (pnpm.cmd on Windows).
- Server output is discarded so a full pipe can never stall a server.
"""
import os
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

_DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def wait_ready(url: str, timeout: float = 90.0) -> None:
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            with _DIRECT.open(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception as e:  # not up yet
            last = e
        time.sleep(0.4)
    raise RuntimeError(f"{url} not ready after {timeout:.0f}s (last error: {last})")


def _no_proxy_env(env: dict) -> dict:
    env = dict(env)
    for k in ("NO_PROXY", "no_proxy"):
        parts = [p for p in env.get(k, "").split(",") if p]
        env[k] = ",".join(parts + ["127.0.0.1", "localhost"])
    return env


def _spawn(cmd, cwd, env):
    kwargs = dict(cwd=str(cwd), env=_no_proxy_env(env), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(cmd, **kwargs)


def start_api(root, port: int, env: dict = None):
    return _spawn([sys.executable, "-m", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", str(port)],
                  root, env or os.environ)


def start_vite(root, port: int, env: dict = None):
    vite_js = os.path.join(str(root), "node_modules", "vite", "bin", "vite.js")
    node = shutil.which("node")
    if node and os.path.exists(vite_js):
        return _spawn([node, vite_js, "--host", "127.0.0.1", "--port", str(port), "--strictPort"], root, env or os.environ)
    pnpm = shutil.which("pnpm.cmd") or shutil.which("pnpm")
    if not pnpm:
        raise RuntimeError("pnpm was not found on PATH")
    return _spawn([pnpm, "exec", "vite", "--host", "127.0.0.1", "--port", str(port), "--strictPort"], root, env or os.environ)


def stop(proc) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        else:
            os.killpg(proc.pid, signal.SIGTERM)
    except Exception:
        proc.terminate()
    try:
        proc.wait(timeout=10)
    except Exception:
        proc.kill()
