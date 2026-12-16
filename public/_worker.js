// ============================================================================
//  Cloudflare Worker: کل بک‌اند سایت (به‌جای Supabase) + سرو فایل‌های سایت
//
//  • دیتابیس: Cloudflare D1 (binding به اسم DB)
//  • همان مسیرهای قبلی /api/... را جواب می‌دهد، پس فرانت‌اند (sb.js) دست نخورده کار می‌کند.
//  • ورود مدیر/آشپز: رمزها در Secrets کلادفلر (ADMIN_PASSWORD / KITCHEN_PASSWORD)
//  • پرداخت: همان منطق قبلی (mock یا zarinpal)؛ مبلغ همیشه از دیتابیس.
//
//  تنظیمات (wrangler.jsonc → vars، یا Secrets):
//    ADMIN_PASSWORD, KITCHEN_PASSWORD     (Secret؛ اجباری، متفاوت از هم)
//    PAYMENT_MODE                         mock (فقط تست) یا zarinpal
//    SITE_URL                             اختیاری؛ پیش‌فرض: همان دامنه‌ای که سایت با آن باز شده
//    ZARINPAL_MERCHANT_ID, ZARINPAL_SANDBOX, ZARINPAL_RELAY_URL, RELAY_SECRET
// ============================================================================
const MAX_BODY = 1_600_000;                 // ~۱٫۶MB (آپلود QR تا ۱MB به‌صورت base64)
const SESSION_MS = 30 * 24 * 3600 * 1000;   // نشست تا ۳۰ روز بی‌استفاده‌ماندن معتبر است
const MIN_TOMAN = 1000;
const QR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

class ApiError extends Error {
  constructor(code, status = 400, details) { super(code); this.status = status; this.details = details; }
}
const fail = (code, status, details) => { throw new ApiError(code, status, details); };
const now = () => new Date().toISOString();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }
  });
}

// ---------------------------------------------------------- اعتبارسنجی ورودی ---
function intOf(v, lo, hi) {
  if (!Number.isInteger(v) || v < lo || v > hi) fail("BAD_REQUEST");
  return v;
}
const textOf = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
function validQr(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || v.length > 1_400_000 || !QR_RE.test(v)) fail("BAD_QR");
  return v;
}

// ------------------------------------------------------------ تبدیل به JSON ---
const itemJson = (i, withCost) => Object.assign({
  id: i.id, categoryId: i.category_id, name_fa: i.name_fa, name_en: i.name_en,
  desc_fa: i.desc_fa, desc_en: i.desc_en, price: i.price, available: !!i.available, image: null
}, withCost ? { cost: i.cost } : {});

const tableJson = (t) => ({ id: t.id, number: t.number, label: t.label, key: t.access_key, active: !!t.active, qrImage: t.qr_image });

// سفارش‌ها + اقلامشان با دو کوئری. withPrice=false برای آشپزخانه (بدون قیمت)
async function ordersJson(db, where, binds, withPrice, kitchenTime) {
  const [os, its] = await db.batch([
    db.prepare(`SELECT * FROM orders WHERE ${where}`).bind(...binds),
    db.prepare(`SELECT * FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE ${where}) ORDER BY id`).bind(...binds)
  ]);
  const byOrder = {};
  for (const oi of its.results) {
    (byOrder[oi.order_id] ||= []).push(Object.assign(
      { itemId: oi.item_id, name_fa: oi.name_fa, name_en: oi.name_en, qty: oi.qty }, withPrice ? { price: oi.unit_price } : {}));
  }
  return os.results.map((o) => Object.assign({
    id: o.id, tableNumber: o.table_number, customerName: o.customer_name, note: o.note,
    receiptNumber: o.receipt_number, status: o.status,
    createdAt: kitchenTime ? (o.paid_at || o.created_at) : o.created_at,
    paidAt: o.paid_at, deliveredAt: o.delivered_at, items: byOrder[o.id] || []
  }, withPrice ? { total: o.total } : {}));
}
async function orderById(db, id) {
  const [o] = await ordersJson(db, "id = ?", [String(id)], true, false);
  return o || null;
}

async function menu(db, withCost) {
  const [c, i] = await db.batch([
    db.prepare("SELECT id, name_fa, name_en, sort FROM categories ORDER BY sort, name_fa"),
    db.prepare("SELECT * FROM items WHERE archived = 0 ORDER BY created_at, id")
  ]);
  return { categories: c.results, items: i.results.map((x) => itemJson(x, withCost)) };
}

// ===================================================================== RPC ===
const RPC = {
  // ---- عمومی (مشتری) ----
  pub_get_menu: ({ db }) => menu(db, false),

  async pub_verify_table({ db }, a) {
    if (!Number.isInteger(a.p_number) || typeof a.p_key !== "string") return { ok: false };
    const t = await db.prepare("SELECT 1 FROM dining_tables WHERE number = ? AND active = 1 AND access_key = ?").bind(a.p_number, a.p_key).first();
    return t ? { ok: true, tableNumber: a.p_number } : { ok: false };
  },

  async pub_create_order({ db }, a) {
    const t = Number.isInteger(a.p_table)
      ? await db.prepare("SELECT * FROM dining_tables WHERE number = ? AND active = 1").bind(a.p_table).first() : null;
    if (!t || typeof a.p_key !== "string" || t.access_key !== a.p_key) fail("INVALID_TABLE");

    const rid = a.p_request_id;
    if (typeof rid !== "string" || rid.length < 8 || rid.length > 100) fail("BAD_REQUEST");

    // idempotency: همان requestId = همان سفارش
    const existing = await db.prepare("SELECT id, table_id FROM orders WHERE client_request_id = ?").bind(rid).first();
    if (existing) {
      if (existing.table_id !== t.id) fail("BAD_REQUEST");
      return orderById(db, existing.id);
    }

    const lines = a.p_items;
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > 30) fail("BAD_REQUEST");

    // جلوگیری از اسپم: حداکثر ۱۵ سفارش پرداخت‌نشده در ۱۰ دقیقه برای هر میز
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recent = await db.prepare("SELECT count(*) AS n FROM orders WHERE table_id = ? AND status = 'pending_payment' AND created_at > ?").bind(t.id, since).first("n");
    if (recent >= 15) fail("RATE_LIMITED");

    const parsed = lines.map((l) => {
      if (!isObj(l) || typeof l.itemId !== "string" || l.itemId.length > 64) fail("BAD_REQUEST");
      return { id: l.itemId, qty: intOf(l.qty, 1, 20) };
    });
    const ids = [...new Set(parsed.map((p) => p.id))];
    const rows = (await db.prepare(`SELECT * FROM items WHERE archived = 0 AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results;
    const items = Object.fromEntries(rows.map((r) => [r.id, r]));
    if (ids.some((id) => !items[id])) fail("UNKNOWN_ITEM");
    const unavailable = ids.filter((id) => !items[id].available);
    if (unavailable.length) fail("ITEM_UNAVAILABLE", 400, JSON.stringify(unavailable));

    const total = parsed.reduce((s, p) => s + p.qty * items[p.id].price, 0);   // قیمت از دیتابیس، نه از مرورگر
    if (total <= 0) fail("BAD_REQUEST");

    const oid = crypto.randomUUID();
    const stmts = [db.prepare(
      "INSERT INTO orders (id, client_request_id, table_id, table_number, customer_name, note, total, created_at) VALUES (?,?,?,?,?,?,?,?)"
    ).bind(oid, rid, t.id, t.number, textOf(a.p_name, 40), textOf(a.p_note, 200), total, now())];
    for (const p of parsed) {
      const it = items[p.id];
      stmts.push(db.prepare("INSERT INTO order_items (order_id, item_id, name_fa, name_en, qty, unit_price, unit_cost) VALUES (?,?,?,?,?,?,?)")
        .bind(oid, it.id, it.name_fa, it.name_en, p.qty, it.price, it.cost));
    }
    try { await db.batch(stmts); }   // batch در D1 اتمیک است: یا همه یا هیچ
    catch (e) {
      // دو درخواست هم‌زمان با یک requestId: دومی همان سفارش اولی را برمی‌گرداند
      const o = await db.prepare("SELECT id FROM orders WHERE client_request_id = ? AND table_id = ?").bind(rid, t.id).first("id");
      if (o) return orderById(db, o);
      throw e;
    }
    return orderById(db, oid);
  },

  async pub_get_order({ db }, a) {
    if (typeof a.p_id !== "string") fail("BAD_REQUEST");
    return (await orderById(db, a.p_id)) || fail("NOT_FOUND");
  },

  // ---- کاربران ----
  whoami: async (ctx) => (await ctx.role()) || null,

  // ---- آشپزخانه ----
  async k_get_orders(ctx, a) {
    await ctx.need("kitchen", "admin");
    if (a.p_status === "active") return ordersJson(ctx.db, "status = 'active' ORDER BY paid_at", [], false, true);
    if (a.p_status === "delivered") return ordersJson(ctx.db, "status = 'delivered' ORDER BY delivered_at DESC LIMIT 100", [], false, true);
    fail("BAD_REQUEST");
  },
  async k_mark_delivered(ctx, a) {
    await ctx.need("kitchen", "admin");
    const r = await ctx.db.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE id = ? AND status = 'active'").bind(now(), String(a.p_id)).run();
    return r.meta.changes === 1;
  },

  // ---- مدیر ----
  async a_get_menu(ctx) { await ctx.need("admin"); return menu(ctx.db, true); },

  async a_update_item(ctx, a) {
    await ctx.need("admin");
    const p = a.p_patch;
    if (!isObj(p)) fail("BAD_REQUEST");
    const id = String(a.p_id);
    if (!(await ctx.db.prepare("SELECT 1 FROM items WHERE id = ? AND archived = 0").bind(id).first())) fail("NOT_FOUND");
    const set = [], vals = [];
    const put = (col, v) => { set.push(col + " = ?"); vals.push(v); };
    for (const [k, max] of [["name_fa", 80], ["name_en", 80], ["desc_fa", 200], ["desc_en", 200]]) if (has(p, k)) put(k, textOf(p[k], max));
    for (const k of ["price", "cost"]) if (has(p, k)) put(k, intOf(p[k], 0, 1_000_000_000));
    if (has(p, "available")) put("available", p.available === true ? 1 : 0);
    if (set.length) await ctx.db.prepare(`UPDATE items SET ${set.join(", ")} WHERE id = ?`).bind(...vals, id).run();
    return itemJson(await ctx.db.prepare("SELECT * FROM items WHERE id = ?").bind(id).first(), true);
  },

  async a_create_item(ctx, a) {
    await ctx.need("admin");
    const p = a.p_item;
    if (!isObj(p) || typeof p.categoryId !== "string") fail("BAD_REQUEST");
    if (!(await ctx.db.prepare("SELECT 1 FROM categories WHERE id = ?").bind(p.categoryId).first())) fail("BAD_REQUEST");
    const nfa = textOf(p.name_fa, 80), nen = textOf(p.name_en, 80);
    if (!nfa && !nen) fail("BAD_REQUEST");
    const id = crypto.randomUUID();
    await ctx.db.prepare("INSERT INTO items (id, category_id, name_fa, name_en, desc_fa, desc_en, price, cost, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id, p.categoryId, nfa, nen, textOf(p.desc_fa, 200), textOf(p.desc_en, 200),
        intOf(p.price, 0, 1_000_000_000), intOf(p.cost, 0, 1_000_000_000), now()).run();
    return itemJson(await ctx.db.prepare("SELECT * FROM items WHERE id = ?").bind(id).first(), true);
  },

  async a_delete_item(ctx, a) {
    await ctx.need("admin");
    const r = await ctx.db.prepare("UPDATE items SET archived = 1, available = 0 WHERE id = ? AND archived = 0").bind(String(a.p_id)).run();
    if (r.meta.changes === 0) fail("NOT_FOUND");
    return true;
  },

  async a_sales_stats(ctx) {
    await ctx.need("admin");
    const r = await ctx.db.prepare(`
      SELECT i.id AS itemId, i.name_fa, i.name_en,
             COALESCE(SUM(oi.qty * oi.unit_price), 0) AS revenue,
             COALESCE(SUM(oi.qty * (oi.unit_price - oi.unit_cost)), 0) AS profit,
             COALESCE(SUM(oi.qty), 0) AS qty
        FROM items i
        LEFT JOIN order_items oi ON oi.item_id = i.id
             AND EXISTS (SELECT 1 FROM orders o WHERE o.id = oi.order_id AND o.status IN ('active','delivered'))
       GROUP BY i.id
      HAVING i.archived = 0 OR COALESCE(SUM(oi.qty), 0) > 0
       ORDER BY i.name_fa`).all();
    return r.results;
  },

  async a_summary(ctx) {
    await ctx.need("admin");
    return { orderCount: await ctx.db.prepare("SELECT count(*) AS n FROM orders WHERE status IN ('active','delivered')").first("n") };
  },

  async a_list_tables(ctx) {
    await ctx.need("admin");
    return (await ctx.db.prepare("SELECT * FROM dining_tables ORDER BY number").all()).results.map(tableJson);
  },

  async a_create_table(ctx, a) {
    await ctx.need("admin");
    const n = a.p_number;
    if (!Number.isInteger(n) || n < 1 || n > 999) fail("BAD_TABLE_NO");
    if (await ctx.db.prepare("SELECT 1 FROM dining_tables WHERE number = ?").bind(n).first()) fail("TABLE_EXISTS");
    const id = crypto.randomUUID();
    await ctx.db.prepare("INSERT INTO dining_tables (id, number, label, access_key, qr_image, created_at) VALUES (?,?,?,?,?,?)")
      .bind(id, n, textOf(a.p_label, 30), randHex(30), validQr(a.p_qr), now()).run();
    return tableJson(await ctx.db.prepare("SELECT * FROM dining_tables WHERE id = ?").bind(id).first());
  },

  async a_update_table(ctx, a) {
    await ctx.need("admin");
    const p = a.p_patch;
    if (!isObj(p)) fail("BAD_REQUEST");
    const id = String(a.p_id);
    if (!(await ctx.db.prepare("SELECT 1 FROM dining_tables WHERE id = ?").bind(id).first())) fail("NOT_FOUND");
    const set = [], vals = [];
    if (has(p, "label")) { set.push("label = ?"); vals.push(textOf(p.label, 30)); }
    if (has(p, "active")) { set.push("active = ?"); vals.push(p.active === true ? 1 : 0); }
    if (has(p, "qrImage")) { set.push("qr_image = ?"); vals.push(validQr(typeof p.qrImage === "string" ? p.qrImage : null)); }
    if (set.length) await ctx.db.prepare(`UPDATE dining_tables SET ${set.join(", ")} WHERE id = ?`).bind(...vals, id).run();
    return tableJson(await ctx.db.prepare("SELECT * FROM dining_tables WHERE id = ?").bind(id).first());
  },

  async a_rotate_table_key(ctx, a) {
    await ctx.need("admin");
    const t = await ctx.db.prepare("UPDATE dining_tables SET access_key = ? WHERE id = ? RETURNING *").bind(randHex(30), String(a.p_id)).first();
    return t ? tableJson(t) : fail("NOT_FOUND");
  },

  async a_delete_table(ctx, a) {
    await ctx.need("admin");
    const r = await ctx.db.prepare("DELETE FROM dining_tables WHERE id = ?").bind(String(a.p_id)).run();
    if (r.meta.changes === 0) fail("NOT_FOUND");
    return true;
  }
};

// =============================================================== ورود کارمند ===
const passwords = (env) => ({ admin: env.ADMIN_PASSWORD || "", kitchen: env.KITCHEN_PASSWORD || "" });
// برچسب رمز فعلی؛ اگر رمز را عوض کنی همه‌ی نشست‌های قبلی آن نقش باطل می‌شوند
const pwTag = async (env, role) => (await sha("tag:" + role + ":" + passwords(env)[role])).slice(0, 16);

async function sameSecret(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
}

async function sessionRole(request, env) {
  const h = request.headers.get("authorization") || "";
  if (!h.startsWith("Bearer ") || h.length > 200) return null;
  const row = await env.DB.prepare("SELECT role, pw_tag FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(await sha(h.slice(7)), Date.now()).first();
  if (!row || row.pw_tag !== (await pwTag(env, row.role))) return null;
  return row.role;
}

async function login(request, env, body) {
  const pw = passwords(env);
  if (pw.admin.length < 8 || pw.kitchen.length < 4 || pw.admin === pw.kitchen) return json({ message: "SERVER_NOT_CONFIGURED" }, 500);
  const db = env.DB;
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const t = Date.now();
  const fails = await db.prepare("SELECT count(*) AS n FROM login_fails WHERE ip = ? AND at > ?").bind(ip, t - 15 * 60 * 1000).first("n");
  if (fails >= 10) return json({ message: "RATE_LIMITED" }, 429);

  const given = typeof body.password === "string" ? body.password : "";
  const role = (await sameSecret(given, pw.admin)) ? "admin" : (await sameSecret(given, pw.kitchen)) ? "kitchen" : null;
  if (!role) {
    await db.batch([
      db.prepare("INSERT INTO login_fails (ip, at) VALUES (?, ?)").bind(ip, t),
      db.prepare("DELETE FROM login_fails WHERE at < ?").bind(t - 24 * 3600 * 1000)
    ]);
    return json({ error: "invalid_grant", message: "BAD_CREDENTIALS" }, 400);
  }
  const token = randHex(32);
  await db.batch([
    db.prepare("INSERT INTO sessions (token_hash, role, pw_tag, expires_at) VALUES (?,?,?,?)").bind(await sha(token), role, await pwTag(env, role), t + SESSION_MS),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(t)
  ]);
  return json({ access_token: token, refresh_token: token, expires_in: 24 * 3600, token_type: "bearer" });
}

// «تمدید»: همان توکن، ۳۰ روز دیگر (تبلت آشپزخانه تا وقتی استفاده شود لاگین می‌ماند)
async function refresh(env, body) {
  const token = typeof body.refresh_token === "string" ? body.refresh_token : "";
  const h = await sha(token);
  const row = await env.DB.prepare("SELECT role, pw_tag FROM sessions WHERE token_hash = ? AND expires_at > ?").bind(h, Date.now()).first();
  if (!token || !row || row.pw_tag !== (await pwTag(env, row.role))) return json({ message: "BAD_CREDENTIALS" }, 400);
  await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").bind(Date.now() + SESSION_MS, h).run();
  return json({ access_token: token, refresh_token: token, expires_in: 24 * 3600, token_type: "bearer" });
}

// ================================================================ پرداخت ===
const zpHost = (env) => (env.ZARINPAL_SANDBOX === "true" ? "https://sandbox.zarinpal.com" : "https://payment.zarinpal.com");
const zpBase = (env) => (env.ZARINPAL_RELAY_URL ? env.ZARINPAL_RELAY_URL.replace(/\/$/, "") : zpHost(env));
function zpHeaders(env) {
  const h = { "content-type": "application/json", accept: "application/json" };
  if (env.ZARINPAL_RELAY_URL) { h["x-relay-secret"] = env.RELAY_SECRET || ""; h["x-zp-sandbox"] = env.ZARINPAL_SANDBOX === "true" ? "1" : "0"; }
  return h;
}
async function zpRequest(env, { amount, callback, orderId }) {
  const r = await fetch(`${zpBase(env)}/pg/v4/payment/request.json`, {
    method: "POST", headers: zpHeaders(env),
    body: JSON.stringify({ merchant_id: env.ZARINPAL_MERCHANT_ID, amount, currency: "IRT", callback_url: callback, description: "Restaurant order", metadata: { order_id: orderId } })
  });
  const j = await r.json().catch(() => ({}));
  if (j?.data?.code === 100 && j.data.authority) return j.data.authority;
  throw new Error("ZP_REQUEST_FAILED_" + (j?.errors?.code ?? r.status));
}
async function zpVerify(env, { amount, authority }) {
  const r = await fetch(`${zpBase(env)}/pg/v4/payment/verify.json`, {
    method: "POST", headers: zpHeaders(env), body: JSON.stringify({ merchant_id: env.ZARINPAL_MERCHANT_ID, amount, authority })
  });
  const j = await r.json().catch(() => ({}));
  const code = j?.data?.code;
  if (code === 100 || code === 101) return { ok: true, ref: String(j.data.ref_id ?? "") };   // 101 = قبلاً verify شده
  if (j?.errors || (code !== undefined && code !== 100 && code !== 101)) return { ok: false };
  throw new Error("ZP_VERIFY_UNKNOWN_" + r.status);   // خطای شبکه/نامشخص: وضعیت را عوض نکن
}

async function startPayment(env, site, body) {
  const mode = env.PAYMENT_MODE;
  if (!["zarinpal", "mock"].includes(mode) || (mode === "zarinpal" && !env.ZARINPAL_MERCHANT_ID)) return json({ error: "PAYMENT_NOT_CONFIGURED" }, 500);
  const orderId = body?.orderId;
  if (typeof orderId !== "string" || orderId.length > 64) return json({ error: "BAD_REQUEST" }, 400);
  try {
    const order = await env.DB.prepare("SELECT status, total FROM orders WHERE id = ?").bind(orderId).first();
    if (!order) return json({ error: "NOT_FOUND" }, 404);
    if (order.status !== "pending_payment") return json({ error: "ALREADY_PAID" }, 409);
    const amount = Number(order.total);   // تومان؛ از دیتابیس
    if (!Number.isInteger(amount) || amount < MIN_TOMAN) return json({ error: "AMOUNT_TOO_LOW" }, 400);

    const callback = `${site}/api/functions/v1/payment-callback`;
    let authority, url;
    if (mode === "mock") {
      authority = "MOCK-" + crypto.randomUUID();
      url = `${callback}?Authority=${authority}&Status=OK`;
    } else {
      authority = await zpRequest(env, { amount, callback, orderId });
      url = `${zpHost(env)}/pg/StartPay/${authority}`;
    }
    await env.DB.prepare("INSERT INTO payments (id, order_id, provider, authority, amount, created_at) VALUES (?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), orderId, mode, authority, amount, now()).run();
    return json({ url, mode });
  } catch (e) {
    console.error("start-payment failed:", e?.message);
    return json({ error: "PAYMENT_START_FAILED" }, 502);
  }
}

function redirect(site, params) {
  const u = new URL(site + "/");
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: u.toString(), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

// همه در یک batch اتمیک: یا سفارش «active» و رسید می‌گیرد، یا (اگر قبلاً پرداخت شده) این پرداخت «duplicate» می‌شود
async function markPaid(db, authority, ref) {
  const t = now();
  await db.batch([
    db.prepare(`UPDATE payments SET status = 'paid', ref_id = ?, verified_at = ?
                 WHERE authority = ? AND status IN ('started','failed')
                   AND (SELECT status FROM orders WHERE id = payments.order_id) = 'pending_payment'`).bind(ref, t, authority),
    db.prepare(`UPDATE counters SET v = v + 1 WHERE k = 'receipt' AND EXISTS (
                  SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id
                   WHERE p.authority = ? AND p.status = 'paid' AND o.status = 'pending_payment')`).bind(authority),
    db.prepare(`UPDATE orders SET status = 'active', paid_at = ?, receipt_number = 'RC-' || (SELECT v FROM counters WHERE k = 'receipt')
                 WHERE status = 'pending_payment' AND id = (SELECT order_id FROM payments WHERE authority = ? AND status = 'paid')`).bind(t, authority),
    db.prepare(`UPDATE payments SET status = 'duplicate', ref_id = ?, verified_at = ?
                 WHERE authority = ? AND status IN ('started','failed')`).bind(ref, t, authority)
  ]);
}

async function paymentCallback(env, site, q) {
  const db = env.DB;
  const authority = q.get("Authority") || "";
  const status = q.get("Status") || "";
  if (!/^[A-Za-z0-9-]{8,80}$/.test(authority)) return redirect(site, { pay: "error" });
  try {
    const p = await db.prepare("SELECT order_id, amount, status, provider FROM payments WHERE authority = ?").bind(authority).first();
    if (!p) return redirect(site, { pay: "error" });
    if (p.status === "paid" || p.status === "duplicate") return redirect(site, { order: p.order_id, pay: "ok" });

    const markFailed = () => db.prepare("UPDATE payments SET status = 'failed', verified_at = ? WHERE authority = ? AND status = 'started'").bind(now(), authority).run();
    if (status !== "OK") { await markFailed(); return redirect(site, { order: p.order_id, pay: "failed" }); }

    let verified;
    if (p.provider === "mock") {
      // پرداخت آزمایشی فقط وقتی پذیرفته می‌شود که PAYMENT_MODE=mock هنوز فعال باشد
      verified = env.PAYMENT_MODE === "mock" && authority.startsWith("MOCK-") ? { ok: true, ref: "MOCK" } : { ok: false };
    } else {
      verified = await zpVerify(env, { amount: Number(p.amount), authority });
    }
    if (!verified.ok) { await markFailed(); return redirect(site, { order: p.order_id, pay: "failed" }); }
    await markPaid(db, authority, verified.ref);
    return redirect(site, { order: p.order_id, pay: "ok" });
  } catch (e) {
    console.error("payment-callback failed:", e?.message);
    return redirect(site, { pay: "error" });
  }
}

// ================================================================= مسیرها ===
async function handleApi(request, env, url) {
  if (!env.DB) return json({ message: "SERVER_NOT_CONFIGURED" }, 500);
  const path = url.pathname.slice(4);
  const site = (env.SITE_URL || url.origin).replace(/\/$/, "");

  if (request.method === "GET" && path === "/functions/v1/payment-callback") return paymentCallback(env, site, url.searchParams);
  if (request.method !== "POST") return json({ message: "NOT_FOUND" }, 404);

  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return json({ message: "TOO_LARGE" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ message: "TOO_LARGE" }, 413);
  let body = {};
  if (raw) { try { body = JSON.parse(raw); } catch { return json({ message: "BAD_REQUEST" }, 400); } }
  if (!isObj(body)) return json({ message: "BAD_REQUEST" }, 400);

  if (path === "/auth/v1/token") {
    const g = url.searchParams.get("grant_type");
    if (g === "password") return login(request, env, body);
    if (g === "refresh_token") return refresh(env, body);
    return json({ message: "NOT_FOUND" }, 404);
  }
  if (path === "/auth/v1/logout") {
    const h = request.headers.get("authorization") || "";
    if (h.startsWith("Bearer ")) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha(h.slice(7))).run();
    return new Response(null, { status: 204 });
  }
  if (path === "/functions/v1/start-payment") return startPayment(env, site, body);

  const m = path.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
  const fn = m && has(RPC, m[1]) ? RPC[m[1]] : null;
  if (!fn) return json({ message: "NOT_FOUND" }, 404);

  let rolePromise;
  const ctx = {
    db: env.DB,
    role: () => (rolePromise ||= sessionRole(request, env)),
    async need(...roles) {
      const r = await ctx.role();
      if (!r) fail("UNAUTHORIZED", 401);
      if (!roles.includes(r)) fail("UNAUTHORIZED", 403);
    }
  };
  try {
    return json(await fn(ctx, body));
  } catch (e) {
    if (e instanceof ApiError) return json({ message: e.message, details: e.details ?? null }, e.status);
    console.error("rpc " + m[1] + " failed:", e?.message);
    return json({ message: "SERVER_ERROR" }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url);
    return env.ASSETS.fetch(request);
  }
};
