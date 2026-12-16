    /* ========== TRANSLATIONS ========== */
    const TRANSLATIONS = {
      fa: {
        restaurantName: "رستوران نمونه",
        entrySubtitle: "از میز خود سفارش دهید",
        labelTable: "شماره میز",
        labelName: "نام شما (اختیاری)",
        btnContinue: "ادامه",
        viewCart: "مشاهده سبد",
        cartTitle: "سفارش شما",
        total: "جمع کل",
        btnPay: "پرداخت",
        noteLabel: "یادداشت برای آشپزخانه",
        notePlaceholder: "مثلاً: کم نمک، بدون پیاز…",
        emptyCart: "سبد خالی است",
        unavailable: "ناموجود",
        paying: "در حال اتصال به درگاه…",
        paySuccess: "پرداخت موفق",
        receiptTitle: "رسید سفارش",
        backToMenu: "بازگشت به منو",
        table: "میز",
        name: "نام",
        time: "زمان",
        currency: "تومان",
        items: "آیتم",
        invalidQr: "این QR معتبر نیست. دوباره QR روی میز را اسکن کنید.",
        scanQr: "برای سفارش، QR روی میز را اسکن کنید.",
        unavailableMsg: "برخی آیتم‌ها ناموجود شدند و از سبد حذف شدند.",
        payError: "خطایی رخ داد. دوباره تلاش کنید."
      },
      en: {
        restaurantName: "Sample Restaurant",
        entrySubtitle: "Scan & order from your table",
        labelTable: "Table number",
        labelName: "Your name (optional)",
        btnContinue: "Continue",
        viewCart: "View cart",
        cartTitle: "Your order",
        total: "Total",
        btnPay: "Pay",
        noteLabel: "Note for the kitchen",
        notePlaceholder: "e.g. less salt, no onion…",
        emptyCart: "Cart is empty",
        unavailable: "Unavailable",
        paying: "Connecting to payment…",
        paySuccess: "Payment successful",
        receiptTitle: "Order receipt",
        backToMenu: "Back to menu",
        table: "Table",
        name: "Name",
        time: "Time",
        currency: "Toman",
        items: "items",
        invalidQr: "This QR code is not valid. Please scan the QR on your table again.",
        scanQr: "Scan the QR code on your table to order.",
        unavailableMsg: "Some items became unavailable and were removed from your cart.",
        payError: "Something went wrong. Please try again."
      }
    };

    /* ========== SETTINGS ========== */
    const DEV_MODE = false;   // ⚠ SET TO false IN PRODUCTION (enables manual table entry + demo keys)
    const MAX_QTY = 20;      // per item; the SERVER enforces this too


    Object.assign(TRANSLATIONS.fa, { NETWORK: "ارتباط با سرور برقرار نشد. اینترنت را بررسی کنید.", SERVER_ERROR: "خطای سرور. کمی بعد دوباره تلاش کنید.", UNAUTHORIZED: "نشست شما تمام شده؛ دوباره وارد شوید.", RATE_LIMITED: "تلاش بیش از حد. کمی بعد دوباره امتحان کنید.", BAD_CREDENTIALS: "ایمیل/رمز اشتباه است یا دسترسی ندارید" , payFailed: "پرداخت انجام نشد و سفارش شما ثبت نشد. می‌توانید دوباره تلاش کنید.", checking: "در حال بررسی پرداخت…", mockWarn: "⚠ حالت پرداخت آزمایشی (فقط تست) — پولی دریافت نمی‌شود" });
    Object.assign(TRANSLATIONS.en, { NETWORK: "Cannot reach the server. Check your connection.", SERVER_ERROR: "Server error. Try again shortly.", UNAUTHORIZED: "Session expired; please sign in again.", RATE_LIMITED: "Too many attempts. Try again shortly.", BAD_CREDENTIALS: "Wrong password or no access" , payFailed: "Payment was not completed and your order was not placed. You can try again.", checking: "Checking your payment…", mockWarn: "⚠ TEST payment mode — no real money is charged" });

    /* ========== APP STATE ========== */
    const state = {
      lang: "fa",
      screen: "entry", // entry | menu | pay
      tableNumber: "",
      tableKey: "",
      tableLocked: false,
      paying: false,
      requestId: null,
      entryErrorKey: "",
      customerName: "",
      menu: null,       // { categories, items }
      cart: {},         // itemId -> qty
      note: "",
      currentOrder: null,
      receipt: null
    };

    /* ========== HELPERS ========== */
    function t(key) {
      return TRANSLATIONS[state.lang][key] ?? key;
    }
    /* Escape EVERYTHING that comes from a user or from the server before putting it in innerHTML */
    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    function uuid() {
      return crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2);
    }
    function showToast(msg) {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.remove("show"), 3500);
    }
    function setEntryError(key) {
      state.entryErrorKey = key || "";
      renderEntryError();
    }
    function renderEntryError() {
      const el = document.getElementById("entryError");
      el.textContent = state.entryErrorKey ? t(state.entryErrorKey) : "";
      el.classList.toggle("hidden", !state.entryErrorKey);
    }
    function syncCartWithMenu() {
      let changed = false;
      if (!state.menu) return changed;
      for (const id of Object.keys(state.cart)) {
        const it = state.menu.items.find((x) => x.id === id);
        if (!it || !it.available) { delete state.cart[id]; changed = true; }
      }
      return changed;
    }
    function toFaDigits(str) {
      return String(str).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
    }
    function formatNum(n) {
      return state.lang === "fa" ? toFaDigits(n) : String(n);
    }
    function formatPrice(n) {
      const formatted = n.toLocaleString(state.lang === "fa" ? "fa-IR" : "en-US");
      return formatNum(formatted) + " " + t("currency");
    }
    function itemName(item) {
      return state.lang === "fa" ? item.name_fa : item.name_en;
    }
    function itemDesc(item) {
      return state.lang === "fa" ? item.desc_fa : item.desc_en;
    }
    function catName(cat) {
      return state.lang === "fa" ? cat.name_fa : cat.name_en;
    }
    function cartCount() {
      return Object.values(state.cart).reduce((s, q) => s + q, 0);
    }
    function cartTotal() {
      if (!state.menu) return 0;
      let sum = 0;
      for (const [id, qty] of Object.entries(state.cart)) {
        const item = state.menu.items.find((x) => x.id === id);
        if (item) sum += item.price * qty;
      }
      return sum;
    }
    function getCartLines() {
      if (!state.menu) return [];
      return Object.entries(state.cart)
        .filter(([, qty]) => qty > 0)
        .map(([id, qty]) => {
          const item = state.menu.items.find((x) => x.id === id);
          return { item, qty };
        })
        .filter((l) => l.item);
    }

    /* ========== NAVIGATION ========== */
    function showScreen(name) {
      state.screen = name;
      document.querySelectorAll(".screen").forEach((el) => {
        el.classList.toggle("active", el.dataset.screen === name);
      });
      // update top title contextually
      const titleEl = document.getElementById("topTitle");
      if (name === "entry") titleEl.textContent = t("restaurantName");
      else if (name === "menu") titleEl.textContent = t("table") + " " + formatNum(state.tableNumber);
      else titleEl.textContent = t("receiptTitle");
    }

    function openCartSheet() {
      document.getElementById("sheetOverlay").classList.add("open");
      document.getElementById("cartSheet").classList.add("open");
      renderCartSheet();
    }
    function closeCartSheet() {
      document.getElementById("sheetOverlay").classList.remove("open");
      document.getElementById("cartSheet").classList.remove("open");
    }

    /* ========== RENDER: LANGUAGE ========== */
    function applyLanguage() {
      document.documentElement.lang = state.lang;
      document.documentElement.dir = state.lang === "fa" ? "rtl" : "ltr";
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        el.textContent = t(el.getAttribute("data-i18n"));
      });
      document.querySelectorAll(".lang-toggle button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.lang === state.lang);
      });
      document.getElementById("entryRestaurant").textContent = t("restaurantName");
      const noteTa = document.querySelector("#sheetBody textarea");
      if (noteTa) noteTa.placeholder = t("notePlaceholder");

      // re-render dynamic parts
      if (state.screen === "menu" && state.menu) {
        renderMenu();
        updateCartBar();
      }
      if (document.getElementById("cartSheet").classList.contains("open")) {
        renderCartSheet();
      }
      if (state.screen === "pay" && state.receipt) {
        renderReceipt();
      }
      // top title
      renderEntryError();
      showScreen(state.screen);
    }

    /* ========== RENDER: MENU ========== */
    function renderMenu() {
      const { categories, items } = state.menu;
      const sortedCats = [...categories].sort((a, b) => a.sort - b.sort);

      // tabs
      const tabsEl = document.getElementById("catTabs");
      tabsEl.innerHTML = sortedCats
        .map(
          (c, i) =>
            `<button type="button" class="cat-tab${i === 0 ? " active" : ""}" data-cat="${esc(c.id)}">${esc(catName(c))}</button>`
        )
        .join("");

      // sections
      const sectionsEl = document.getElementById("menuSections");
      sectionsEl.innerHTML = sortedCats
        .map((cat) => {
          const catItems = items.filter((it) => it.categoryId === cat.id);
          if (!catItems.length) return "";
          const cards = catItems
            .map((item) => {
              const qty = state.cart[item.id] || 0;
              const unavail = !item.available;
              let qtyHtml;
              if (unavail) {
                qtyHtml = `<span class="badge-unavailable">${t("unavailable")}</span>`;
              } else if (qty === 0) {
                qtyHtml = `<button type="button" class="btn-add" data-action="inc" data-id="${esc(item.id)}">+</button>`;
              } else {
                qtyHtml = `
                  <div class="qty-ctrl">
                    <button type="button" data-action="dec" data-id="${esc(item.id)}">−</button>
                    <span class="qty-val">${formatNum(qty)}</span>
                    <button type="button" class="plus" data-action="inc" data-id="${esc(item.id)}">+</button>
                  </div>`;
              }
              return `
                <article class="item-card${unavail ? " unavailable" : ""}" data-id="${esc(item.id)}">
                  <div class="item-body">
                    <div class="item-name">${esc(itemName(item))}</div>
                    <div class="item-desc">${esc(itemDesc(item))}</div>
                    <div class="item-price-row">
                      <span class="item-price">${formatPrice(item.price)}</span>
                      ${qtyHtml}
                    </div>
                  </div>
                </article>`;
            })
            .join("");
          return `
            <div class="menu-section" id="sec-${esc(cat.id)}">
              <div class="menu-section-title">${esc(catName(cat))}</div>
              <div class="item-list">${cards}</div>
            </div>`;
        })
        .join("");
    }

    function updateCartBar() {
      const count = cartCount();
      const bar = document.getElementById("cartBar");
      document.getElementById("cartCount").textContent = formatNum(count);
      document.getElementById("cartBarTotal").textContent = formatPrice(cartTotal());
      bar.classList.toggle("visible", count > 0);
    }

    /* ========== RENDER: CART SHEET ========== */
    function renderCartSheet() {
      const body = document.getElementById("sheetBody");
      const lines = getCartLines();
      const footer = document.getElementById("sheetFooter");

      if (lines.length === 0) {
        body.innerHTML = `<div class="empty-cart">${t("emptyCart")}</div>`;
        footer.classList.add("hidden");
        return;
      }
      footer.classList.remove("hidden");

      const itemsHtml = lines
        .map(({ item, qty }) => {
          return `
            <div class="cart-item">
              <div class="cart-item-info">
                <div class="cart-item-name">${esc(itemName(item))}</div>
                <div class="cart-item-price">${formatPrice(item.price)} × ${formatNum(qty)}</div>
              </div>
              <div class="qty-ctrl">
                <button type="button" data-action="dec" data-id="${esc(item.id)}">−</button>
                <span class="qty-val">${formatNum(qty)}</span>
                <button type="button" class="plus" data-action="inc" data-id="${esc(item.id)}">+</button>
              </div>
            </div>`;
        })
        .join("");

      body.innerHTML = `
        ${itemsHtml}
        <div class="note-field">
          <label>${t("noteLabel")}</label>
          <textarea id="orderNote" rows="3" maxlength="200" placeholder="${esc(t("notePlaceholder"))}">${esc(state.note)}</textarea>
        </div>`;

      document.getElementById("sheetTotal").textContent = formatPrice(cartTotal());

      const noteEl = document.getElementById("orderNote");
      if (noteEl) {
        noteEl.addEventListener("input", () => {
          state.note = noteEl.value;
        });
      }
    }

    /* ========== RENDER: PAYMENT / RECEIPT ========== */
    function renderPaying() {
      const body = document.getElementById("payBody");
      body.innerHTML = `
        <div class="pay-spinner"></div>
        <div class="pay-status">${t("paying")}</div>`;
    }

    function renderReceipt() {
      const order = state.currentOrder;
      const receipt = state.receipt;
      if (!order || !receipt) return;

      const body = document.getElementById("payBody");
      const timeStr = new Date(order.createdAt).toLocaleTimeString(
        state.lang === "fa" ? "fa-IR" : "en-US",
        { hour: "2-digit", minute: "2-digit" }
      );

      const itemsHtml = order.items
        .map((line) => {
          const name = state.lang === "fa" ? line.name_fa : line.name_en;
          return `
            <div class="receipt-item">
              <span class="name">${formatNum(line.qty)}× ${esc(name)}</span>
              <span class="line-total">${formatPrice(line.price * line.qty)}</span>
            </div>`;
        })
        .join("");

      const total = order.items.reduce((s, l) => s + l.price * l.qty, 0);

      body.innerHTML = `
        <div class="receipt-card">
          <div class="receipt-header">
            <div class="check">✓</div>
            <h2>${t("paySuccess")}</h2>
            <div class="rc-num">#${esc(order.receiptNumber || receipt.receiptNumber)}</div>
          </div>
          <div class="receipt-meta">
            <div>${t("table")}: <strong>${esc(formatNum(order.tableNumber))}</strong></div>
            ${order.customerName ? `<div>${t("name")}: <strong>${esc(order.customerName)}</strong></div>` : ""}
          </div>
          <div class="receipt-items">${itemsHtml}</div>
          <div class="receipt-total">
            <span>${t("total")}</span>
            <span>${formatPrice(total)}</span>
          </div>
          <div class="receipt-time">${t("time")}: ${state.lang === "fa" ? toFaDigits(timeStr) : timeStr}</div>
        </div>
        <button type="button" class="btn-primary" id="btnBackMenu" style="max-width:340px">${t("backToMenu")}</button>`;

      document.getElementById("btnBackMenu").addEventListener("click", () => {
        state.cart = {};
        state.note = "";
        state.currentOrder = null;
        state.receipt = null;
        goBackToMenu();
      });
    }

    /* ========== CART MUTATIONS ========== */
    function setQty(itemId, qty) {
      if (qty > MAX_QTY) qty = MAX_QTY;
      if (qty <= 0) {
        delete state.cart[itemId];
      } else {
        state.cart[itemId] = qty;
      }
      // refresh only the affected card + bar + sheet if open
      renderMenu();
      updateCartBar();
      if (document.getElementById("cartSheet").classList.contains("open")) {
        renderCartSheet();
      }
    }

    /* ========== EVENTS ========== */
    // Language
    document.querySelector(".lang-toggle").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-lang]");
      if (!btn) return;
      state.lang = btn.dataset.lang;
      applyLanguage();
    });

    // Entry form
    document.getElementById("entryForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const table = document.getElementById("tableInput").value.trim().replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
      if (!/^\d{1,3}$/.test(table)) return;
      if (!state.tableLocked) return;          // فقط QR معتبر می‌تواند منو را باز کند
      const v = await api.verifyTable(table, state.tableKey);
      if (!v.ok) { setEntryError("invalidQr"); return; }
      setEntryError("");
      state.tableNumber = String(v.tableNumber);
      state.customerName = document.getElementById("nameInput").value.trim().slice(0, 40);
      if (!state.menu) {
        state.menu = await api.getMenu();
      }
      renderMenu();
      updateCartBar();
      showScreen("menu");
    });

    // Category tabs — scroll to section
    document.getElementById("catTabs").addEventListener("click", (e) => {
      const tab = e.target.closest(".cat-tab");
      if (!tab) return;
      document.querySelectorAll(".cat-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const sec = document.getElementById("sec-" + tab.dataset.cat);
      if (sec) {
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    // Menu qty buttons
    document.getElementById("menuSections").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      const current = state.cart[id] || 0;
      if (action === "inc") setQty(id, current + 1);
      if (action === "dec") setQty(id, current - 1);
    });

    // Cart bar open
    document.getElementById("cartBar").addEventListener("click", openCartSheet);

    // Sheet close
    document.getElementById("sheetClose").addEventListener("click", closeCartSheet);
    document.getElementById("sheetOverlay").addEventListener("click", closeCartSheet);

    // Sheet qty
    document.getElementById("sheetBody").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      const current = state.cart[id] || 0;
      if (action === "inc") setQty(id, current + 1);
      if (action === "dec") setQty(id, current - 1);
    });

    // Pay
    async function handlePayError(err) {
      let key = "payError";
      if (err && err.code === "ITEM_UNAVAILABLE") {
        (err.itemIds || []).forEach((id) => delete state.cart[id]);
        try { state.menu = await api.getMenu(); syncCartWithMenu(); } catch {}
        state.requestId = null;                       // the cart changed => new order
        key = "unavailableMsg";
      } else if (err && err.code === "INVALID_TABLE") {
        key = "invalidQr";
      } else if (err && err.code === "PAY_FAILED") {
        key = "payFailed";
      } else if (err && (err.code === "NETWORK" || err.code === "SERVER_ERROR" || err.code === "RATE_LIMITED")) {
        key = err.code;
      }
      document.getElementById("payBody").innerHTML = `
        <div class="pay-status" style="color:var(--danger)">${esc(t(key))}</div>
        <button type="button" class="btn-primary" id="btnRetry" style="max-width:340px">${esc(t("backToMenu"))}</button>`;
      document.getElementById("btnRetry").addEventListener("click", () => { goBackToMenu(); });
    }

    document.getElementById("btnPay").addEventListener("click", async () => {
      if (state.paying) return;                       // double-click guard
      const lines = getCartLines();
      if (!lines.length) return;
      state.paying = true;
      const btn = document.getElementById("btnPay");
      btn.disabled = true;
      closeCartSheet();
      showScreen("pay");
      renderPaying();

      try {
        // Same requestId on a retry => the server returns the SAME order (no duplicate orders / double charges)
        if (!state.requestId) state.requestId = uuid();
        const order = await api.createOrder({
          tableNumber: state.tableNumber,
          tableKey: state.tableKey,
          customerName: state.customerName,
          items: lines.map(({ item, qty }) => ({ itemId: item.id, qty })),
          note: state.note,
          clientRequestId: state.requestId
        });
        let pay;
        try {
          pay = await api.startPayment(order.id);
        } catch (e) {
          if (e && e.code === "ALREADY_PAID") {
            state.currentOrder = await api.getOrder(order.id);
            state.receipt = { receiptNumber: state.currentOrder.receiptNumber };
            state.requestId = null;
            renderReceipt();
            return;
          }
          throw e;
        }
        saveReturnState(order.id, pay.mode);
        state.redirecting = true;
        window.location.href = pay.url;      // مرورگر به درگاه پرداخت می‌رود؛ تأیید پرداخت را سرور انجام می‌دهد
        return;
      } catch (err) {
        console.error(err);
        await handlePayError(err);
      } finally {
        if (!state.redirecting) { state.paying = false; btn.disabled = false; }
      }
    });

    // Keep the menu fresh (prices / availability change from the admin panel).
    // REAL: replace with a realtime channel.
    setInterval(async () => {
      if (state.screen !== "menu" || !state.menu || state.paying) return;
      try {
        state.menu = await api.getMenu();
        const changed = syncCartWithMenu();
        renderMenu();
        updateCartBar();
        if (document.getElementById("cartSheet").classList.contains("open")) renderCartSheet();
        if (changed) showToast(t("unavailableMsg"));
      } catch (err) { console.error(err); }
    }, 30000);

    /* ========== بازگشت از درگاه پرداخت ========== */
    const RET_KEY = "resto_ret";
    function ssGet(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (_) { return null; } }
    function ssSet(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
    function ssDel(k) { try { sessionStorage.removeItem(k); } catch (_) {} }

    function saveReturnState(orderId, mode) {
      ssSet(RET_KEY, { table: state.tableNumber, key: state.tableKey, name: state.customerName, cart: state.cart, note: state.note, requestId: state.requestId, orderId, mode, lang: state.lang });
    }
    function showMockBanner(on) {
      let el = document.getElementById("mockBanner");
      if (!on) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement("div");
        el.id = "mockBanner";
        el.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:99;background:#b54a3c;color:#fff;text-align:center;padding:6px 10px;font-size:13px;font-weight:700";
        document.body.appendChild(el);
      }
      el.textContent = t("mockWarn");
    }
    /* بعد از بازگشت، میز (از sessionStorage) دوباره با سرور تأیید می‌شود */
    async function ensureTableContext() {
      if (state.tableNumber && state.menu) return true;
      const ret = ssGet(RET_KEY);
      if (!ret || !ret.table || !ret.key) return false;
      const v = await api.verifyTable(ret.table, ret.key);
      if (!v.ok) return false;
      state.tableNumber = String(v.tableNumber);
      state.tableKey = ret.key;
      state.tableLocked = true;
      state.customerName = ret.name || "";
      state.menu = await api.getMenu();
      return true;
    }
    async function goBackToMenu() {
      try {
        if (await ensureTableContext()) {
          syncCartWithMenu();
          renderMenu();
          updateCartBar();
          showScreen("menu");
          return;
        }
      } catch (_) {}
      showScreen("entry");
      setEntryError("scanQr");
      document.getElementById("btnContinue").disabled = true;
      document.getElementById("tableInput").disabled = true;
    }
    async function handleReturn(orderId, pay) {
      const ret = ssGet(RET_KEY);
      if (ret && ret.lang && TRANSLATIONS[ret.lang]) { state.lang = ret.lang; applyLanguage(); }
      showMockBanner(!!(ret && ret.mode === "mock"));
      showScreen("pay");
      document.getElementById("payBody").innerHTML = `<div class="pay-spinner"></div><div class="pay-status">${esc(t("checking"))}</div>`;
      let order = null;
      try { order = await api.getOrder(orderId); } catch (_) {}
      if (order && (order.status === "active" || order.status === "delivered")) {
        state.currentOrder = order;
        state.receipt = { receiptNumber: order.receiptNumber };
        if (ret) ssSet(RET_KEY, { table: ret.table, key: ret.key, name: ret.name, mode: ret.mode, lang: ret.lang });   // سبد پاک می‌شود
        renderReceipt();
        showScreen("pay");
        return;
      }
      if (ret && ret.cart) { state.cart = ret.cart; state.note = ret.note || ""; state.requestId = ret.requestId || null; }
      await handlePayError({ code: "PAY_FAILED" });
    }

    /* ========== INIT ========== */
    window.addEventListener("pageshow", (e) => {       // دکمه‌ی Back از صفحه‌ی درگاه
      if (e.persisted && state.redirecting) {
        state.redirecting = false; state.paying = false;
        document.getElementById("btnPay").disabled = false;
        showScreen("menu");
      }
    });
    (async function init() {
      applyLanguage();
      showScreen("entry");
      const params = new URLSearchParams(window.location.search);
      const orderId = params.get("order");
      if (orderId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
        await handleReturn(orderId, params.get("pay"));
        return;
      }
      if (params.get("pay") === "error") { await handlePayError({ code: "PAY_FAILED" }); return; }
      const table = params.get("table");
      const key = params.get("k");
      const input = document.getElementById("tableInput");
      if (table && key && /^\d{1,3}$/.test(table)) {
        const v = await api.verifyTable(table, key);
        if (v.ok) {
          input.value = v.tableNumber;
          input.readOnly = true;                 // the table comes from the QR, not from the customer
          state.tableLocked = true;
          state.tableKey = key;
          return;
        }
        setEntryError("invalidQr");
      } else if (!DEV_MODE) {
        setEntryError("scanQr");
      }
      if (!DEV_MODE) {
        document.getElementById("btnContinue").disabled = true;
        input.disabled = true;
      }
    })();
  
