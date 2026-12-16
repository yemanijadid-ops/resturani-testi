/* api آشپزخانه — ورود با رمز (ایمیل ثابت از config.js) و پولینگ هر ۴ ثانیه به‌جای Realtime. بدون قیمت/هزینه. */
const api = (() => {
  const auth = SB.kitchenAuth();
  const listeners = new Set();
  let timer = null, lastSig = null;

  async function poll() {
    try {
      // فقط سفارش‌های فعال (هر تحویل هم این لیست را عوض می‌کند) — سهمیه‌ی خواندن رایگان D1 را نگه می‌دارد
      const a = await auth.rpc("k_get_orders", { p_status: "active" });
      const sig = JSON.stringify(a.map((o) => o.id));
      if (sig !== lastSig) { lastSig = sig; listeners.forEach((cb) => { try { cb(); } catch (e) { console.error(e); } }); }
    } catch (e) {
      if (e && e.message === "UNAUTHORIZED") { stop(); Promise.reject(e); }   // صفحه را به ورود برمی‌گرداند
    }
  }
  function start() { if (!timer) { lastSig = null; timer = setInterval(poll, 4000); } }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  return {
    login: (role, secret) => auth.signIn("kitchen", secret),
    logout: async () => { stop(); await auth.signOut(); },
    hasSession: () => auth.has(),
    getOrders: ({ status } = {}) => auth.rpc("k_get_orders", { p_status: status === "delivered" ? "delivered" : "active" }),
    markDelivered: async (orderId) => { const ok = await auth.rpc("k_mark_delivered", { p_id: orderId }); lastSig = null; poll(); return ok === true; },
    subscribeOrders(cb) { listeners.add(cb); start(); return () => { listeners.delete(cb); if (!listeners.size) stop(); }; }
  };
})();
