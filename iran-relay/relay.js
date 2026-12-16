// ============================================================================
//  رله‌ی زرین‌پال (اختیاری) — روی یک سرور با IP ثابتِ ثبت‌شده در پنل زرین‌پال اجرا شود.
//  Node 18+، بدون وابستگی.   اجرا:   RELAY_SECRET=یک-رمز-طولانی PORT=8787 node relay.js
//  حتماً جلوی آن HTTPS بگذارید (Caddy/nginx)، چون merchant_id از اینجا عبور می‌کند.
//  فقط دو مسیر request و verify را به زرین‌پال می‌فرستد؛ هیچ چیز دیگری را نه.
// ============================================================================
const http = require("http");
const crypto = require("crypto");

const SECRET = process.env.RELAY_SECRET || "";
const PORT = Number(process.env.PORT || 8787);
const UPSTREAM = (process.env.UPSTREAM || "https://payment.zarinpal.com").replace(/\/$/, "");
const SANDBOX_UPSTREAM = "https://sandbox.zarinpal.com";
const ALLOWED = new Set(["/pg/v4/payment/request.json", "/pg/v4/payment/verify.json"]);

if (SECRET.length < 24) { console.error("RELAY_SECRET must be at least 24 characters"); process.exit(1); }

function safeEq(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const server = http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
  const path = (req.url || "").split("?")[0];
  if (req.method !== "POST" || !ALLOWED.has(path)) return send(404, { error: "not found" });
  if (!safeEq(String(req.headers["x-relay-secret"] || ""), SECRET)) return send(403, { error: "forbidden" });

  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 20000) return send(413, { error: "too large" }); chunks.push(c); }
  try {
    const base = req.headers["x-zp-sandbox"] === "1" ? SANDBOX_UPSTREAM : UPSTREAM;
    const up = await fetch(base + path, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: Buffer.concat(chunks)
    });
    const text = await up.text();
    res.writeHead(up.status, { "content-type": "application/json" });
    res.end(text);
  } catch (e) { send(502, { error: "upstream error" }); }
});
server.listen(PORT, () => console.log("relay listening on", PORT));
module.exports = server;
