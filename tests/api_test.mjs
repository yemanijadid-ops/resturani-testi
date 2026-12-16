import assert from "node:assert/strict";
const B = "http://localhost:8787/api";
const KEY = process.argv[2]; // access_key میز ۱ — روی دیتابیس تازه‌ی seed‌شده و با رمزهای .dev.vars اجرا کن
async function call(path, body, token, method = "POST") {
  const r = await fetch(B + path, { method, redirect: "manual", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
  const t = await r.text();
  return { status: r.status, data: t ? JSON.parse(t) : null, location: r.headers.get("location") };
}
const rpc = (n, a, tok) => call("/rest/v1/rpc/" + n, a, tok);
let n = 0; const ok = (m) => console.log("ok", ++n, m);

// menu
const menu = (await rpc("pub_get_menu")).data;
assert.equal(menu.categories.length, 4); assert.equal(menu.items.length, 14);
assert.equal(menu.items[0].cost, undefined); assert.equal(typeof menu.items[0].available, "boolean"); ok("public menu hides cost");

assert.deepEqual((await rpc("pub_verify_table", { p_number: 1, p_key: KEY })).data, { ok: true, tableNumber: 1 });
assert.deepEqual((await rpc("pub_verify_table", { p_number: 1, p_key: "wrongwrong" })).data, { ok: false }); ok("verify table");

const kebab = menu.items.find((i) => i.name_en === "Kebab Koobideh"), barg = menu.items.find((i) => i.name_en === "Kebab Barg");
const rid = "req-" + Date.now();
const mk = (items, r = rid, key = KEY) => rpc("pub_create_order", { p_table: 1, p_key: key, p_name: "  Ali  ", p_items: items, p_note: "", p_request_id: r });
let r = await mk([{ itemId: kebab.id, qty: 2 }]);
assert.equal(r.status, 200); assert.equal(r.data.total, 560000); assert.equal(r.data.customerName, "Ali"); assert.equal(r.data.status, "pending_payment");
const order = r.data;
assert.equal((await mk([{ itemId: kebab.id, qty: 5 }])).data.id, order.id); ok("create order + idempotent");
r = await mk([{ itemId: barg.id, qty: 1 }], "req-x-" + Date.now()); assert.equal(r.data.message, "ITEM_UNAVAILABLE"); assert.deepEqual(JSON.parse(r.data.details), [barg.id]);
r = await mk([{ itemId: "nope", qty: 1 }], "req-y-" + Date.now()); assert.equal(r.data.message, "UNKNOWN_ITEM");
r = await mk([{ itemId: kebab.id, qty: 21 }], "req-z-" + Date.now()); assert.equal(r.data.message, "BAD_REQUEST");
r = await mk([{ itemId: kebab.id, qty: 1 }], "req-w-" + Date.now(), "bad-key-123"); assert.equal(r.data.message, "INVALID_TABLE"); ok("order validation");

// payment (mock)
r = await call("/functions/v1/start-payment", { orderId: order.id }); assert.equal(r.data.mode, "mock");
const cb = new URL(r.data.url); assert.equal(cb.pathname, "/api/functions/v1/payment-callback");
r = await call(cb.pathname.slice(4) + cb.search, null, null, "GET"); assert.equal(r.status, 302); assert.match(r.location, /pay=ok/);
let o = (await rpc("pub_get_order", { p_id: order.id })).data; assert.equal(o.status, "active"); assert.match(o.receiptNumber, /^RC-1000\d+$/);
r = await call("/functions/v1/start-payment", { orderId: order.id }); assert.equal(r.data.error, "ALREADY_PAID"); ok("mock payment -> active + receipt");

// second order, failed payment then ok
const r2 = (await mk([{ itemId: kebab.id, qty: 1 }], "req2-" + Date.now())).data;
const p2 = new URL((await call("/functions/v1/start-payment", { orderId: r2.id })).data.url);
r = await call(p2.pathname.slice(4) + p2.search.replace("Status=OK", "Status=NOK"), null, null, "GET"); assert.match(r.location, /pay=failed/);
assert.equal((await rpc("pub_get_order", { p_id: r2.id })).data.status, "pending_payment"); ok("failed payment keeps order unpaid");
const p3 = new URL((await call("/functions/v1/start-payment", { orderId: r2.id })).data.url);
const p4 = new URL((await call("/functions/v1/start-payment", { orderId: r2.id })).data.url);
await call(p3.pathname.slice(4) + p3.search, null, null, "GET");
r = await call(p4.pathname.slice(4) + p4.search, null, null, "GET"); assert.match(r.location, /pay=ok/);
const o2 = (await rpc("pub_get_order", { p_id: r2.id })).data;
assert.equal(o2.status, "active"); assert.notEqual(o2.receiptNumber, o.receiptNumber); ok("double payment: one receipt, second marked duplicate");

// auth
assert.equal((await rpc("k_get_orders", { p_status: "active" })).status, 401);
r = await call("/auth/v1/token?grant_type=password", { email: "x", password: "wrong" }); assert.equal(r.data.message, "BAD_CREDENTIALS");
const kt = (await call("/auth/v1/token?grant_type=password", { password: "kitchen-1234" })).data.access_token;
const at = (await call("/auth/v1/token?grant_type=password", { password: "admin-test-pass-123" })).data.access_token;
assert.equal((await rpc("whoami", {}, kt)).data, "kitchen"); assert.equal((await rpc("whoami", {}, at)).data, "admin");
assert.equal((await rpc("a_get_menu", {}, kt)).status, 403); ok("login + roles");

const ko = (await rpc("k_get_orders", { p_status: "active" }, kt)).data;
assert.ok(ko.find((x) => x.id === order.id)); assert.equal(ko[0].total, undefined); assert.equal(ko[0].items[0].price, undefined);
assert.equal((await rpc("k_mark_delivered", { p_id: order.id }, kt)).data, true);
assert.equal((await rpc("k_mark_delivered", { p_id: order.id }, kt)).data, false);
assert.ok((await rpc("k_get_orders", { p_status: "delivered" }, kt)).data.find((x) => x.id === order.id)); ok("kitchen: no prices, deliver");

r = await call("/auth/v1/token?grant_type=refresh_token", { refresh_token: kt }); assert.equal(r.data.access_token, kt);
await call("/auth/v1/logout", {}, kt); assert.equal((await rpc("whoami", {}, kt)).data, null); ok("refresh + logout");

// admin
const am = (await rpc("a_get_menu", {}, at)).data; assert.equal(typeof am.items[0].cost, "number");
r = await rpc("a_update_item", { p_id: kebab.id, p_patch: { price: 300000, available: false } }, at); assert.equal(r.data.price, 300000); assert.equal(r.data.available, false);
assert.equal((await rpc("a_update_item", { p_id: kebab.id, p_patch: { price: -1 } }, at)).data.message, "BAD_REQUEST");
await rpc("a_update_item", { p_id: kebab.id, p_patch: { price: 280000, available: true } }, at);
const ni = (await rpc("a_create_item", { p_item: { categoryId: am.categories[0].id, name_fa: "تست", name_en: "", desc_fa: "", desc_en: "", price: 5000, cost: 1000 } }, at)).data; assert.equal(ni.name_fa, "تست");
assert.equal((await rpc("a_delete_item", { p_id: ni.id }, at)).data, true);
assert.equal((await rpc("a_delete_item", { p_id: ni.id }, at)).data.message, "NOT_FOUND"); ok("admin menu CRUD");
const st = (await rpc("a_sales_stats", {}, at)).data; const ks = st.find((s) => s.itemId === kebab.id);
assert.equal(ks.qty, 3); assert.equal(ks.revenue, 840000); assert.equal(ks.profit, 420000);
assert.equal((await rpc("a_summary", {}, at)).data.orderCount, 2); ok("stats use sale-time price");

const qr = "data:image/png;base64,iVBORw0KGgo=";
const t9 = (await rpc("a_create_table", { p_number: 99, p_label: "VIP", p_qr: qr }, at)).data; assert.equal(t9.qrImage, qr);
assert.equal((await rpc("a_create_table", { p_number: 99, p_label: "", p_qr: null }, at)).data.message, "TABLE_EXISTS");
assert.equal((await rpc("a_create_table", { p_number: 98, p_label: "", p_qr: "data:text/html,<script>" }, at)).data.message, "BAD_QR");
const rot = (await rpc("a_rotate_table_key", { p_id: t9.id }, at)).data; assert.notEqual(rot.key, t9.key);
assert.equal((await rpc("a_update_table", { p_id: t9.id, p_patch: { active: false, qrImage: null } }, at)).data.active, false);
assert.equal((await rpc("a_list_tables", {}, at)).data.length, 7);
assert.equal((await rpc("a_delete_table", { p_id: t9.id }, at)).data, true); ok("tables CRUD + QR validation");

// unknown / internal
assert.equal((await rpc("internal_mark_paid", {})).status, 404);
assert.equal((await rpc("constructor", {})).status, 404); ok("unknown rpc blocked");

// login brute-force limit (last: uses up this IP's 10 tries)
let last; for (let i = 0; i < 11; i++) last = await call("/auth/v1/token?grant_type=password", { password: "nope" + i });
assert.equal(last.status, 429); ok("login rate limit");
console.log("ALL PASSED");
