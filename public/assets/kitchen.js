    const DEV_MODE = false;   // ⚠ SET TO false IN PRODUCTION (hides the test-order button and the demo PIN hint)

    /* ========== TRANSLATIONS ========== */
    const TRANSLATIONS = {
      fa: {
        restaurantName: "رستوران نمونه",
        tabActiveOldest: "فعال (قدیمی‌تر اول)",
        tabActiveNewest: "فعال (جدیدتر اول)",
        tabHistory: "تاریخچه",
        btnNewOrder: "+ سفارش آزمایشی",
        btnDelivered: "تحویل شد ✓",
        emptyActive: "سفارش فعالی وجود ندارد",
        emptyHistory: "هنوز سفارشی تحویل نشده",
        ago: "دقیقه پیش",
        deliveredAt: "تحویل در",
        notePrefix: "یادداشت:",
        noCustomer: "—",
        stampDone: "انجام شد",
        table: "میز",
        loginTitle: "ورود آشپزخانه",
        loginHint: "رمز نمونه (فقط نسخه آزمایشی): 1234",
        labelPin: "رمز ورود",
        btnLogin: "ورود",
        btnLogout: "خروج",
        BAD_CREDENTIALS: "رمز اشتباه است",
        RATE_LIMITED: "تلاش بیش از حد. کمی بعد دوباره امتحان کنید."
      },
      en: {
        restaurantName: "Sample Restaurant",
        tabActiveOldest: "Active (oldest first)",
        tabActiveNewest: "Active (newest first)",
        tabHistory: "History",
        btnNewOrder: "+ New test order",
        btnDelivered: "Delivered ✓",
        emptyActive: "No active orders",
        emptyHistory: "No delivered orders yet",
        ago: "min ago",
        deliveredAt: "Delivered at",
        notePrefix: "Note:",
        noCustomer: "—",
        stampDone: "DONE",
        table: "Table",
        loginTitle: "Kitchen login",
        loginHint: "Demo PIN (test version only): 1234",
        labelPin: "PIN",
        btnLogin: "Sign in",
        btnLogout: "Logout",
        BAD_CREDENTIALS: "Wrong PIN",
        RATE_LIMITED: "Too many attempts. Try again shortly."
      }
    };


    Object.assign(TRANSLATIONS.fa, { NETWORK: "ارتباط با سرور برقرار نشد. اینترنت را بررسی کنید.", SERVER_ERROR: "خطای سرور. کمی بعد دوباره تلاش کنید.", UNAUTHORIZED: "نشست شما تمام شده؛ دوباره وارد شوید.", RATE_LIMITED: "تلاش بیش از حد. کمی بعد دوباره امتحان کنید.", BAD_CREDENTIALS: "ایمیل/رمز اشتباه است یا دسترسی ندارید"  });
    Object.assign(TRANSLATIONS.en, { NETWORK: "Cannot reach the server. Check your connection.", SERVER_ERROR: "Server error. Try again shortly.", UNAUTHORIZED: "Session expired; please sign in again.", RATE_LIMITED: "Too many attempts. Try again shortly.", BAD_CREDENTIALS: "Wrong password or no access"  });

    /* ========== APP STATE & RENDER ========== */
    const state = {
      lang: "fa",
      tab: "active-oldest", // active-oldest | active-newest | history
      orders: [],           // last snapshot from api
      knownIds: new Set(),  // for detecting new cards
      isFirstLoad: true,
      animateNext: true     // animate cards only on first load / tab switch / new orders
    };

    const boardEl = document.getElementById("board");
    const clockEl = document.getElementById("clock");

    /* Escape EVERYTHING that comes from a customer (name, note) or from the server before innerHTML */
    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    // Persian digits helper
    function toFaDigits(str) {
      return String(str).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
    }
    function formatNum(n) {
      return state.lang === "fa" ? toFaDigits(n) : String(n);
    }

    function t(key) {
      return TRANSLATIONS[state.lang][key] ?? key;
    }

    function minutesAgo(iso) {
      return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    }

    function formatTime(iso) {
      const d = new Date(iso);
      const h = String(d.getHours()).padStart(2, "0");
      const m = String(d.getMinutes()).padStart(2, "0");
      return state.lang === "fa" ? toFaDigits(`${h}:${m}`) : `${h}:${m}`;
    }

    function formatClock() {
      const d = new Date();
      const h = String(d.getHours()).padStart(2, "0");
      const m = String(d.getMinutes()).padStart(2, "0");
      const s = String(d.getSeconds()).padStart(2, "0");
      const str = `${h}:${m}:${s}`;
      return state.lang === "fa" ? toFaDigits(str) : str;
    }

    function getAgeClass(createdAt) {
      const mins = minutesAgo(createdAt);
      if (mins >= 25) return "danger";
      if (mins >= 15) return "warn";
      return "";
    }

    function stableRot(id) {
      // deterministic slight rotation from id hash
      let h = 0;
      for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
      const deg = ((h % 5) - 2); // -2 .. 2
      return deg;
    }

    function pinType(id) {
      let h = 0;
      for (let i = 0; i < id.length; i++) h = (h * 17 + id.charCodeAt(i)) | 0;
      return (h % 3 === 0) ? "tape" : "pin";
    }

    /* Apply language to static UI */
    function applyLanguage() {
      document.documentElement.lang = state.lang;
      document.documentElement.dir = state.lang === "fa" ? "rtl" : "ltr";
      document.getElementById("restaurantName").textContent = t("restaurantName");
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        el.textContent = t(el.getAttribute("data-i18n"));
      });
      document.querySelectorAll(".lang-toggle button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.lang === state.lang);
      });
      clockEl.textContent = formatClock();
    }

    /* Build one card element */
    function createCardEl(order, { isNew = false, isHistory = false, animateIn = false } = {}) {
      const rot = stableRot(order.id);
      const card = document.createElement("article");
      card.className = "card" + (isHistory ? " history" : "");
      card.dataset.id = order.id;
      card.dataset.pin = pinType(order.id);
      card.dataset.created = order.createdAt;
      card.style.setProperty("--rot", rot + "deg");
      card.style.transform = `rotate(${rot}deg)`;
      if (isNew) card.classList.add("enter", "pulse");
      else if (animateIn) card.classList.add("enter");

      const ageClass = isHistory ? "" : getAgeClass(order.createdAt);
      const itemName = (it) => (state.lang === "fa" ? it.name_fa : it.name_en);
      const customer = order.customerName
        ? (state.lang === "fa" ? order.customerName : (order.customerName || t("noCustomer")))
        : t("noCustomer");

      let itemsHtml = order.items
        .map(
          (it) =>
            `<div class="card-item"><span class="card-item-qty">${formatNum(it.qty)}×</span><span>${esc(itemName(it))}</span></div>`
        )
        .join("");

      const noteHtml = order.note
        ? `<div class="card-note">${t("notePrefix")} ${esc(order.note)}</div>`
        : "";

      const ago = minutesAgo(order.createdAt);
      const timeReceived = formatTime(order.createdAt);

      if (isHistory) {
        card.innerHTML = `
          <div class="card-pin"></div>
          <div class="card-header">
            <div class="card-table">${t("table")} ${esc(formatNum(order.tableNumber))}</div>
            <div class="card-customer">${esc(customer)}</div>
            <div class="card-time-row">
              <span>${timeReceived}</span>
            </div>
          </div>
          <div class="card-items">${itemsHtml}${noteHtml}</div>
          <div class="card-footer">
            <span class="card-receipt">#${esc(order.receiptNumber)}</span>
            <span class="delivered-at">${t("deliveredAt")} ${formatTime(order.deliveredAt)}</span>
          </div>
          <div class="stamp">${t("stampDone")}</div>
        `;
      } else {
        card.innerHTML = `
          <div class="card-pin"></div>
          <div class="card-header ${ageClass}">
            <div class="card-table">${t("table")} ${esc(formatNum(order.tableNumber))}</div>
            <div class="card-customer">${esc(customer)}</div>
            <div class="card-time-row">
              <span>${timeReceived}</span>
              <span class="card-ago">${formatNum(ago)} ${t("ago")}</span>
            </div>
          </div>
          <div class="card-items">${itemsHtml}${noteHtml}</div>
          <div class="card-footer">
            <span class="card-receipt">#${esc(order.receiptNumber)}</span>
            <button type="button" class="btn-delivered" data-action="deliver" data-id="${esc(order.id)}">${t("btnDelivered")}</button>
          </div>
        `;
      }
      return card;
    }

    /* Main board render — only called via subscription path */
    async function renderBoard({ animateReorder = false } = {}) {
      const isHistory = state.tab === "history";
      const status = isHistory ? "delivered" : "active";

      // Fetch through api only
      const list = await api.getOrders({ status });

      // Sort
      if (state.tab === "active-oldest") {
        list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      } else if (state.tab === "active-newest") {
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      } else {
        list.sort((a, b) => new Date(b.deliveredAt || 0) - new Date(a.deliveredAt || 0));
      }

      state.orders = list;

      // Badges (need both counts)
      const allActive = (await api.getOrders({ status: "active" })).length;
      const allHist = (await api.getOrders({ status: "delivered" })).length;
      document.getElementById("badgeActive").textContent = formatNum(allActive);
      document.getElementById("badgeActive2").textContent = formatNum(allActive);
      document.getElementById("badgeHistory").textContent = formatNum(allHist);

      // Detect new ids for animation
      const currentIds = new Set(list.map((o) => o.id));
      const newIds = new Set();
      if (!state.isFirstLoad) {
        currentIds.forEach((id) => {
          if (!state.knownIds.has(id)) newIds.add(id);
        });
      }
      state.knownIds = currentIds;
      state.isFirstLoad = false;

      // Only animate when entering a tab / first load; new orders get their own drop-in + pulse
      const animateAll = state.animateNext || animateReorder;
      state.animateNext = false;

      // Build fragment
      const frag = document.createDocumentFragment();
      if (list.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.innerHTML = `<div class="empty-icon">📋</div><div>${isHistory ? t("emptyHistory") : t("emptyActive")}</div>`;
        frag.appendChild(empty);
      } else {
        list.forEach((order) => {
          const el = createCardEl(order, {
            isNew: newIds.has(order.id),
            isHistory,
            animateIn: animateAll
          });
          frag.appendChild(el);
        });
      }

      if (animateReorder) {
        boardEl.classList.add("reordering");
        boardEl.style.opacity = "0.35";
        await new Promise((r) => setTimeout(r, 160));
        boardEl.innerHTML = "";
        boardEl.appendChild(frag);
        boardEl.style.opacity = "1";
        requestAnimationFrame(() => {
          boardEl.classList.remove("reordering");
        });
      } else {
        boardEl.innerHTML = "";
        boardEl.appendChild(frag);
      }
    }

    /* Deliver flow with animation */
    async function handleDeliver(orderId, btn) {
      const card = btn.closest(".card");
      if (!card || card.classList.contains("leaving")) return;

      card.classList.remove("enter", "pulse");   // otherwise the entering animation overrides "leaving"
      const stamp = document.createElement("div");
      stamp.className = "stamp done-temp";
      stamp.textContent = t("stampDone");
      card.appendChild(stamp);
      card.classList.add("leaving");

      await new Promise((r) => setTimeout(r, 520));
      let ok = false;
      try { ok = await api.markDelivered(orderId); } catch (e) { console.error(e); }
      if (!ok) renderBoard();   // failed (e.g. session expired): restore the real state of the board
      // on success the subscription re-renders the board
    }

    /* Event wiring */
    document.getElementById("sidebar").addEventListener("click", (e) => {
      const tabBtn = e.target.closest(".tab");
      if (!tabBtn) return;
      const tab = tabBtn.dataset.tab;
      if (tab === state.tab) return;
      state.tab = tab;
      state.isFirstLoad = true;
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
      renderBoard({ animateReorder: true });
    });

    boardEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action='deliver']");
      if (!btn) return;
      handleDeliver(btn.dataset.id, btn);
    });

    document.querySelector(".lang-toggle").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-lang]");
      if (!btn) return;
      state.lang = btn.dataset.lang;
      applyLanguage();
      renderBoard();
    });

    /* Live clock */
    function tickClock() {
      clockEl.textContent = formatClock();
    }
    setInterval(tickClock, 1000);

    // Refresh ONLY "x minutes ago" + the amber/red header every 30s (no re-render => no flicker/animation)
    function refreshTimes() {
      boardEl.querySelectorAll(".card[data-created]:not(.history)").forEach((card) => {
        const iso = card.dataset.created;
        const ago = card.querySelector(".card-ago");
        if (ago) ago.textContent = `${formatNum(minutesAgo(iso))} ${t("ago")}`;
        const head = card.querySelector(".card-header");
        if (head) head.className = "card-header " + getAgeClass(iso);
      });
    }
    setInterval(() => { if (state.tab !== "history") refreshTimes(); }, 30000);

    /* Session: the board only exists while a kitchen session is active */
    let unsubscribe = null;
    function enterApp() {
      document.getElementById("loginScreen").classList.add("hidden");
      document.getElementById("app").classList.remove("locked");
      state.isFirstLoad = true;
      state.animateNext = true;
      if (unsubscribe) unsubscribe();
      unsubscribe = api.subscribeOrders(() => { renderBoard(); });   // single path for UI updates
      renderBoard();
    }
    function leaveApp() {
      if (unsubscribe) unsubscribe();
      unsubscribe = null;
      boardEl.innerHTML = "";                       // no orders left on screen after logout
      document.getElementById("app").classList.add("locked");
      document.getElementById("loginScreen").classList.remove("hidden");
      document.getElementById("pin").value = "";
    }
    function setLoginError(key) {
      const el = document.getElementById("loginError");
      el.textContent = key ? t(key) : "";
      el.classList.toggle("hidden", !key);
    }

    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      setLoginError("");
      try {
        await api.login("kitchen", document.getElementById("pin").value);
        enterApp();
      } catch (err) {
        setLoginError(err && err.code ? err.code : "BAD_CREDENTIALS");
        document.getElementById("pin").value = "";
      }
    });
    document.getElementById("btnLogout").addEventListener("click", async () => {
      await api.logout();
      leaveApp();
    });
    // If the server says the session expired, go back to the login screen
    window.addEventListener("unhandledrejection", (e) => {
      if (e.reason && e.reason.message === "UNAUTHORIZED") leaveApp();
    });

    /* Init */
    applyLanguage();
    tickClock();
    // تبلت آشپزخانه: اگر نشست قبلی معتبر است، بدون ورود دوباره باز شود
    if (api.hasSession()) { api.getOrders({ status: "active" }).then(() => enterApp()).catch(() => {}); }
  
