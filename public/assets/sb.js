/* کلاینت سبک Supabase (بدون کتابخانه): RPC + ورود با ایمیل/رمز. همه‌ی درخواست‌ها به همین دامنه (/api) می‌روند. */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG || {};
  const BASE = CFG.API_BASE || "/api";

  function mkErr(code, extra) { const e = new Error(code); e.code = code; return Object.assign(e, extra || {}); }

  async function http(path, { method = "POST", body, token } = {}) {
    const headers = { "content-type": "application/json", accept: "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    let res;
    try { res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" }); }
    catch (_) { throw mkErr("NETWORK"); }
    let data = null;
    const text = await res.text();
    if (text) { try { data = JSON.parse(text); } catch (_) { data = null; } }
    return { status: res.status, ok: res.ok, data };
  }

  function fromError(r) {
    const d = r.data || {};
    const msg = typeof d.message === "string" ? d.message : "";
    if (r.status === 401 || d.code === "PGRST301" || /jwt/i.test(msg)) return mkErr("UNAUTHORIZED");
    if (r.status === 429) return mkErr("RATE_LIMITED");
    if (/^[A-Z][A-Z_]+$/.test(msg)) {
      const extra = {};
      if (msg === "ITEM_UNAVAILABLE" && typeof d.details === "string") { try { extra.itemIds = JSON.parse(d.details); } catch (_) {} }
      return mkErr(msg, extra);
    }
    return mkErr(r.status >= 500 ? "SERVER_ERROR" : "BAD_REQUEST");
  }

  /* ---- نشست کارمند (مدیر/آشپز) ---- */
  function makeAuth(kind, storage, email) {
    const KEY = "resto_session_" + kind;
    let cache = null, refreshing = null;
    const load = () => { if (cache) return cache; try { cache = JSON.parse(storage.getItem(KEY) || "null"); } catch (_) { cache = null; } return cache; };
    const save = (s) => { cache = s; try { s ? storage.setItem(KEY, JSON.stringify(s)) : storage.removeItem(KEY); } catch (_) {} };
    const fromToken = (d) => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600) });

    async function refresh() {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        const s = load();
        if (!s || !s.refresh_token) { save(null); throw mkErr("UNAUTHORIZED"); }
        const r = await http("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: s.refresh_token } });
        if (!r.ok || !r.data || !r.data.access_token) { if (r.status < 500) save(null); throw mkErr(r.status < 500 ? "UNAUTHORIZED" : "NETWORK"); }
        save(fromToken(r.data));
        return load();
      })();
      try { return await refreshing; } finally { refreshing = null; }
    }
    async function token() {
      const s = load();
      if (!s) throw mkErr("UNAUTHORIZED");
      if (s.expires_at - 60 < Date.now() / 1000) return (await refresh()).access_token;
      return s.access_token;
    }
    async function rpc(name, args) {
      let t = await token();
      let r = await http("/rest/v1/rpc/" + name, { body: args || {}, token: t });
      if (r.status === 401) { t = (await refresh()).access_token; r = await http("/rest/v1/rpc/" + name, { body: args || {}, token: t }); }
      if (!r.ok) throw fromError(r);
      return r.data;
    }
    async function signIn(role, secret) {
      const r = await http("/auth/v1/token?grant_type=password", { body: { email, password: String(secret || "") } });
      if (r.status === 429) throw mkErr("RATE_LIMITED");
      if (!r.ok || !r.data || !r.data.access_token) throw mkErr(r.status >= 500 ? "SERVER_ERROR" : "BAD_CREDENTIALS");
      save(fromToken(r.data));
      let who = null;
      try { who = await rpc("whoami", {}); } catch (_) { who = null; }
      const allowed = role === "admin" ? who === "admin" : who === "kitchen" || who === "admin";
      if (!allowed) { await signOut(); throw mkErr("BAD_CREDENTIALS"); }
      return { role: who };
    }
    async function signOut() {
      const s = load();
      save(null);
      if (s && s.access_token) { try { await http("/auth/v1/logout", { token: s.access_token }); } catch (_) {} }
    }
    return { rpc, signIn, signOut, has: () => !!load() };
  }

  const safeStore = (s) => { try { const k = "__t"; s.setItem(k, "1"); s.removeItem(k); return s; } catch (_) { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; } };

  window.SB = {
    // مشتری (بدون ورود)
    async rpc(name, args) {
      const r = await http("/rest/v1/rpc/" + name, { body: args || {} });
      if (!r.ok) throw fromError(r);
      return r.data;
    },
    async startPayment(orderId) {
      const r = await http("/functions/v1/start-payment", { body: { orderId } });
      if (!r.ok) { const c = r.data && r.data.error; throw mkErr(/^[A-Z_]+$/.test(c || "") ? c : "PAYMENT_START_FAILED"); }
      return r.data;
    },
    // مدیر: نشست فقط تا بستن تب. آشپزخانه: روی همان تبلت می‌ماند.
    adminAuth: () => makeAuth("admin", safeStore(window.sessionStorage), CFG.ADMIN_EMAIL),
    kitchenAuth: () => makeAuth("kitchen", safeStore(window.localStorage), CFG.KITCHEN_EMAIL)
  };
})();
