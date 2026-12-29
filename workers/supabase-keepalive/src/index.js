/**
 * Surakshit Path — Supabase Keep-Alive & Health Status Worker
 *
 * - Daily cron keeps free-tier Supabase from pausing after 7 days of inactivity.
 * - GET /status reports live reachability of Supabase & the backend API (no secrets exposed).
 */

async function probe(url, headers = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8000),
    });
    const ok = res.ok;
    const status = res.status;
    await res.body?.cancel();
    return { ok, status, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.name : "Error", ms: Date.now() - started };
  }
}

async function runChecks(env) {
  const sbUrl = `${String(env.SUPABASE_URL || "").replace(/\/+$/, "")}/rest/v1/sources?select=source&limit=1`;
  const sbHeaders = env.SUPABASE_PUBLISHABLE_KEY
    ? { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${env.SUPABASE_PUBLISHABLE_KEY}` }
    : {};

  const supabase = env.SUPABASE_PUBLISHABLE_KEY
    ? await probe(sbUrl, sbHeaders)
    : { ok: false, status: 0, error: "SUPABASE_PUBLISHABLE_KEY_MISSING", ms: 0 };

  const api = env.API_HEALTH_URL
    ? await probe(String(env.API_HEALTH_URL))
    : { ok: false, status: 0, error: "API_HEALTH_URL_MISSING", ms: 0 };

  return { checked_at: new Date().toISOString(), supabase, api };
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const result = await runChecks(env);
        if (result.supabase.ok) {
          console.log(JSON.stringify({ event: "keepalive_ok", ...result }));
        } else {
          console.error(JSON.stringify({ event: "keepalive_warn", ...result }));
        }
      })()
    );
  },

  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname !== "/" && pathname !== "/status") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const result = await runChecks(env);
    return Response.json(result, {
      status: result.supabase.ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    });
  },
};
