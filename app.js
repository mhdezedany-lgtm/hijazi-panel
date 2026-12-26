(() => {
  const root = document.getElementById("root"), toastEl = document.getElementById("toast");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nis = n => "\u2066" + (n < 0 ? "-" : "") + "₪" + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "\u2069";
  const day = d => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const when = d => new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const src = u => /^(https:\/\/|blob:|img\/)/.test(u || "") ? u : "";
  const STATUS = { new: "جديد", preparing: "قيد التجهيز", ready: "جاهز", out: "في الطريق", delivered: "تم التسليم", cancelled: "ملغى" };
  const LOG = { ...STATUS, new: "وصل", confirmed: "تم التأكيد", paid: "سجل مدفوعا", unpaid: "ألغي تسجيل الدفع", refunded: "أعيد المبلغ" };
  const CSTATUS = { pending: ["بانتظار الموافقة", "wait"], approved: ["معتمد", "ok"], blocked: ["موقوف", "bad"] };
  const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const packs = (u, size) => { const c = Math.floor(u / size), r = u % size; return [c && `${c} كرتونة`, r && `${r} علبة`].filter(Boolean).join(" + "); };
  let api, me, S = {}, view = "orders", stage = "", kind = "all", byTown = false, sel = new Set(), open = 0, cancelling = false, query = "", route = day(Date.now()), routeTab = "list", custTab = "shops", town = "", closeDate = day(Date.now()), cash = null, timer, pForm = null, shop = "", spProduct = "", tryQty = {}, tryShop = "", tryAll = false;

  const toast = (t, bad) => { toastEl.textContent = t; toastEl.className = bad ? "bad" : ""; toastEl.hidden = false; clearTimeout(timer); timer = setTimeout(() => toastEl.hidden = true, 3500); };
  const errText = e => /Invalid login/i.test(e.message) ? "البريد أو كلمة المرور غير صحيحة" : AUTH[e.code] ? AUTH[e.code] : /fetch|network/i.test(e.message) ? "لا يوجد اتصال، حاول مرة أخرى" : e.code === "23505" ? "هذه القيمة موجودة من قبل" : e.code === "23514" ? "القيمة غير مقبولة" : e.message === "bad_image" ? "تعذر فتح الصورة. اختر صورة JPG أو PNG أو WebP" : ERR[e.message] || "لم يتم الحفظ، حاول مرة أخرى";
  const AUTH = { otp_expired: "الرابط غير صالح أو انتهت مدته. اطلب رسالة جديدة", weak_password: "كلمة المرور ضعيفة، اختر كلمة أطول", same_password: "هذه هي كلمة المرور الحالية، اختر كلمة أخرى", over_email_send_rate_limit: "طلبت رسائل كثيرة. حاول بعد ساعة", reauthentication_needed: "اخرج من اللوحة وادخل من جديد، ثم غيّر كلمة المرور", email_address_not_authorized: "لا يمكن إرسال رسائل إلى هذا البريد بعد" };
  const ERR = { bad_link: "الصق الرابط كاملا كما وصل في الرسالة", bad_day: "لا يمكن إغلاق يوم لم يأت بعد", bad_amount: "المبلغ غير صحيح",  not_paid: "لا يمكن تجهيز الطلب قبل الدفع في الموقع", not_confirmed: "أكّد الطلب مع الزبون أولا", online_payment_only: "الدفع في الموقع يسجل تلقائيا فقط", reason_required: "اختر سبب الإلغاء", bad_status: "تغيّرت حالة الطلب، راجع القائمة", not_out: "تغيّرت حالة الطلب، راجع القائمة", bad_confirm: "تم تأكيد هذا الطلب من قبل", not_allowed: "تغيّرت حالة الطلب، راجع القائمة" };
  const run = async (fn, msg) => { try { await fn(); await load(); draw(); if (msg) toast(msg); } catch (e) { console.error(e); toast(errText(e), true); if (ERR[e.message]) load().then(draw).catch(() => {}); } };

  async function load() {
    if (me.role === "driver") { S = { orders: await api.list("orders") }; return; }
    const T = ["orders", "products", "price_tiers", "promotions", "customers", "customer_prices", "areas", "settings"];
    const r = await Promise.all(T.map(t => api.list(t))); S = Object.fromEntries(T.map((t, i) => [t, r[i]]));
    S.products.sort((a, b) => a.sort - b.sort); S.areas.sort((a, b) => a.sort - b.sort); S.set = S.settings[0];
  }
  // Tier price only, for the warning below. Real totals always come from the server (api.quote).
  const price = (p, u, aud) => Number(S.price_tiers.filter(t => t.product_id === p.id && t.audience === aud && t.min_units <= u).sort((a, b) => b.min_units - a.min_units)[0]?.unit_price ?? p.unit_price);
  // The base price or the carton size changed after the tiers were saved.
  const stale = p => {
    const mine = S.price_tiers.filter(t => t.product_id === p.id), out = [];
    if (mine.some(t => +t.unit_price >= +p.unit_price)) out.push(`سعر إحدى الدرجات ليس أقل من السعر الأساسي (${nis(p.unit_price)}). عدّل الدرجات أو السعر الأساسي.`);
    if ([...mine.filter(t => t.audience === "business"), ...S.customer_prices.filter(t => t.product_id === p.id)].some(t => t.min_units > 1 && t.min_units % p.pack_size)) out.push(`كميات المحلات محفوظة حسب حجم كرتونة آخر. راجع درجات المحلات والأسعار الخاصة واحفظها من جديد.`);
    return out.map(t => `<p class="warnbox">انتبه: ${t}</p>`).join("");
  };
  // First whole-carton quantity where a shop would pay more than a private customer, or undefined.
  const dearer = p => [p.pack_size, ...S.price_tiers.filter(t => t.product_id === p.id).map(t => Math.ceil(t.min_units / p.pack_size) * p.pack_size)].sort((a, b) => a - b).find(u => price(p, u, "business") > price(p, u, "private"));
  const size = id => S.products?.find(p => p.id === id)?.pack_size || 12;

  function login(msg) {
    me = null;
    root.innerHTML = `<div class="login"><form class="card"><img src="img/logo.webp" alt=""><h1>لوحة الإدارة</h1>
      <label>البريد الإلكتروني<input name="e" type="email" autocomplete="username" dir="ltr" required></label>
      <label>كلمة المرور<input name="p" type="password" autocomplete="current-password" dir="ltr" required></label>
      <p class="err" role="alert">${esc(msg)}</p><button class="btn">دخول</button><button type="button" class="lk" id="forgot">نسيت كلمة المرور؟</button>${HIJAZI.demo ? '<button type="button" class="btn o" id="demo">عرض تجريبي بدون حساب</button>' : ""}</form></div>`;
    root.querySelector("form").onsubmit = async ev => { ev.preventDefault(); const f = ev.target, b = f.querySelector(".btn"); b.disabled = true; try { await api.login(f.e.value.trim(), f.p.value); await start(); } catch (e) { f.querySelector(".err").textContent = errText(e); b.disabled = false; } };
    if (HIJAZI.demo) root.querySelector("#demo").onclick = () => { location.hash = "demo"; };
    root.querySelector("#forgot").onclick = () => forgot(root.querySelector("[name=e]").value.trim());
  }
  const PW = `<label>كلمة المرور الجديدة (8 أحرف على الأقل)<input name="p1" type="password" autocomplete="new-password" dir="ltr" minlength="8" required></label><label>كلمة المرور الجديدة مرة أخرى<input name="p2" type="password" autocomplete="new-password" dir="ltr" minlength="8" required></label>`;
  const pwDone = all => all ? toast("تم تغيير كلمة المرور") : toast("تم تغيير كلمة المرور، لكن لم يتم تسجيل الخروج من الأجهزة الأخرى", true);
  // Two steps: ask for the email, then paste the link from it together with a new password.
  function forgot(email, sent) {
    let checked = false;
    root.innerHTML = `<div class="login"><form class="card" id="reset"><h1>كلمة مرور جديدة</h1>${sent ? `<p>إذا كان <b dir="ltr">${esc(email)}</b> مسجلا، تصله رسالة خلال دقائق.</p><p class="warnbox" style="margin:0">لا تفتح الرابط الذي في الرسالة. انسخه (ضغطة مطولة، ثم نسخ الرابط) والصقه هنا.</p>
      <label>الرابط من الرسالة<input name="link" dir="ltr" autocomplete="one-time-code" required></label>${PW}<p class="err" role="alert"></p><button class="btn">حفظ كلمة المرور والدخول</button>` : `<p>نرسل إلى بريدك رسالة لتغيير كلمة المرور.</p><label>البريد الإلكتروني<input name="e" type="email" autocomplete="username" dir="ltr" value="${esc(email)}" required></label><p class="err" role="alert"></p><button class="btn">إرسال الرسالة</button>`}<button type="button" class="btn o" id="back">رجوع</button></form></div>`;
    root.querySelector("#back").onclick = () => checked ? api.logout().then(() => login("")) : login("");
    root.querySelector("form").onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target, b = f.querySelector(".btn"), er = f.querySelector(".err"); er.textContent = "";
      if (sent && f.p1.value !== f.p2.value) { er.textContent = "كلمتا المرور غير متطابقتين"; return; }
      b.disabled = true;
      try { if (!sent) { const m = f.e.value.trim(); await api.resetMail(m); forgot(m, true); return; } if (!checked) { await api.resetCode(email, f.link.value); checked = true; f.link.disabled = true; } const all = await api.setPassword(f.p1.value); await start(); pwDone(all); }
      catch (e) { console.error(e); er.textContent = errText(e); b.disabled = false; }
    };
  }

  function draw() {
    if (!me) return; // logged out while an answer was on its way
    const fresh = S.orders.filter(o => ["confirm", "new"].includes(stageOf(o))).length, pend = (S.customers || []).filter(c => c.status === "pending").length;
    const nav = me.role === "driver" ? [["route", "التوزيع"]] : [["orders", "الطلبات", fresh], ["route", "التوزيع"], ["products", "المنتجات"], ["promos", "العروض"], ["customers", "الزبائن", pend], ["reports", "التقارير"], ["settings", "الإعدادات"]];
    if (me.role === "driver") view = "route";
    pForm = null;
    root.innerHTML = `${api.demo ? '<p class="demo">عرض تجريبي: البيانات غير حقيقية ولا يتم حفظ أي شيء</p>' : ""}<div class="app ${me.role === "driver" ? "drv" : ""}"><aside><div class="brand"><img src="img/logo.webp" alt="">المذاق الحجازي</div>
      <nav>${nav.map(([k, t, n]) => `<button data-view="${k}" ${view === k ? 'aria-current="page"' : ""}>${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</nav><div class="foot">${me.role === "admin" ? '<button class="out" data-act="help">مساعدة</button>' : ""}<button class="out" data-act="logout">خروج</button></div></aside><main>${V[view]()}</main></div>`;
    root.querySelectorAll("[data-calc]").forEach(calc);
    if (view === "route" && routeTab === "close" && !cash) loadCash();
  }

  const MORE = panelMore({ root, esc, nis, day, when, packs, size: id => size(id), twice: b => twice(b), toast, run, draw: () => draw(), owes: o => owes(o), payText: o => payText(o), waLink: (o, t) => waLink(o, t), STATUS, api: () => api, S: () => S, me: () => me });
  const V = {
    orders() {
      return `<div class="head"><h1>الطلبات</h1><div class="row noprint" style="flex:1 1 300px;justify-content:flex-end"><input id="oq" type="search" placeholder="اسم أو هاتف أو رقم طلب" aria-label="بحث في الطلبات" value="${esc(query)}" style="flex:0 1 290px"><button class="btn o" data-act="csv">تنزيل ملف الطلبات</button></div></div><div id="obody">${orderList()}</div>`;
    },
    route() {
      const tabs = me.role === "driver" ? "" : `<div class="tabs noprint">${[["list", "قائمة التوزيع"], ["msg", "رسالة للسائق"], ["close", "إغلاق اليوم"]].map(([k, t]) => `<button data-rtab="${k}" aria-pressed="${routeTab === k}">${t}</button>`).join("")}</div>`;
      return tabs + (me.role === "driver" ? V.list() : { list: V.list, msg: driverMsg, close: closeDay }[routeTab]());
    },
    list: () => MORE.deliveries(route),
    reports: () => MORE.reports(),
    products() {
      return `<div class="head"><h1>المنتجات والأسعار</h1><button class="btn" data-act="newprod">إضافة منتج</button></div><div id="pnew"></div>${S.products.map(p => `<form class="card" data-prod="${p.id}">
        <div class="prod">${src(p.img) ? `<img src="${esc(src(p.img))}" alt="">` : '<div class="ph"></div>'}<div><h2>${esc(p.name)}</h2><div class="row"><label class="sw"><input type="checkbox" name="available" ${p.available ? "checked" : ""}>متوفر</label><label class="sw"><input type="checkbox" name="active" ${p.active ? "checked" : ""}>ظاهر في الموقع</label></div>${p.stock != null && p.stock <= p.pack_size ? `<span class="tag ${p.stock ? "wait" : "bad"}">${p.stock ? `بقي ${p.stock} علبة` : "نفد المخزون، البيع متوقف"}</span>` : ""}</div></div>
        <div class="grid" style="margin-top:14px"><label>سعر العلبة (₪)<input name="unit_price" type="number" step="0.01" min="0.01" value="${+p.unit_price}" required></label><label>عدد العلب في الكرتونة<input name="pack_size" type="number" min="1" step="1" value="${p.pack_size}" required></label><label>سعر الكرتونة (يحسب تلقائيا)<input data-pack value="${+(p.unit_price * p.pack_size).toFixed(2)}" readonly tabindex="-1" style="background:var(--cream2)"></label>${"stock" in p ? `<label>المخزون بالعلب<input name="stock" type="number" min="0" max="1000000" step="1" value="${p.stock ?? ""}" data-was="${p.stock ?? ""}" placeholder="بدون متابعة"></label>` : ""}</div>
        <details><summary>الاسم والوصف والصورة</summary><div class="grid"><label>الاسم<input name="name" value="${esc(p.name)}" required maxlength="120"></label><label>الوصف<input name="description" value="${esc(p.description)}" maxlength="300"></label></div>${picField(p.img, "تغيير الصورة")}</details>
        <div class="row" style="margin-top:12px"><button class="btn">حفظ المنتج</button></div>
        <div class="two" style="margin-top:20px">${[["private", "سعر الأفراد حسب الكمية"], ["business", "سعر المحلات حسب الكمية"]].map(([a, t]) => tierBox(t, p, a)).join("")}</div>
        ${stale(p)}${dearer(p) ? `<p class="warnbox">انتبه: عند ${packs(dearer(p), p.pack_size)} يدفع المحل ${nis(price(p, dearer(p), "business"))} للعلبة، أكثر من الزبون العادي (${nis(price(p, dearer(p), "private"))}).</p>` : ""}
        <div class="calc" data-calc><label style="max-width:220px">مثال حساب: كمية بالعلب<input data-try="${p.id}" type="number" min="1" max="10000" value="${p.pack_size}"></label><div data-res aria-live="polite"></div></div></form>`).join("")}`;
    },
    promos() {
      return `<div class="head"><h1>العروض</h1><button class="btn" data-act="newpromo">عرض جديد</button></div><div id="pform"></div>
      ${[...S.promotions].sort((a, b) => b.id - a.id).map(p => { const st = promoState(p); return `<div class="card"><div class="o-top"><h2>${esc(p.name)}</h2><span class="tag ${st[1]}">${st[0]}</span></div>
        <p>${promoText(p)}</p><p class="muted">${p.products.map(id => esc(S.products.find(x => x.id === id)?.name)).join(" · ")}</p>
        <p class="muted">${AUD[p.audience]}${p.starts_on ? ` · من ${esc(p.starts_on)}` : ""}${p.ends_on ? ` · حتى ${esc(p.ends_on)}` : ""}</p>
        <div class="row" style="margin-top:12px"><button class="btn ${p.active ? "o" : "g"}" data-promo-on="${p.id}">${p.active ? "إيقاف العرض" : "تفعيل العرض"}</button><button class="btn o" data-promo-edit="${p.id}">تعديل</button><button class="btn r" data-del="promotions" data-id="${p.id}">حذف</button></div></div>`; }).join("") || '<div class="card empty">لا توجد عروض بعد</div>'}
      <div class="card" data-calc><h2>مثال حساب</h2><p class="muted">اكتب عدد العلب من كل منتج لترى كم يدفع الزبون وكم يدفع المحل. الزبون يحصل دائما على الحساب الأرخص، بدون جمع خصمين على نفس العلبة.</p>
        <div class="grid" style="margin-top:12px">${S.products.map(p => `<label>${esc(p.name)}<input data-try="${p.id}" type="number" min="0" max="10000" placeholder="0" value="${tryQty[p.id] || ""}"></label>`).join("")}</div>
        <div class="grid" style="margin-top:12px;align-items:end"><label>المحل<select data-tryshop><option value="">محل بدون سعر خاص</option>${shops().map(c => `<option value="${c.id}" ${tryShop === c.id ? "selected" : ""}>${esc(c.business_name)}</option>`).join("")}</select></label><label class="sw"><input type="checkbox" data-tryall ${tryAll ? "checked" : ""}>احسب أيضا العروض المتوقفة</label></div>
        <div class="calc" data-res aria-live="polite"></div></div>`;
    },
    customers() {
      const l = [...S.customers].sort((a, b) => (b.status === "pending") - (a.status === "pending") || a.business_name.localeCompare(b.business_name));
      const tabs = `<div class="head"><h1>الزبائن</h1></div><div class="tabs noprint">${[["shops", "المحلات"], ["all", "كل الزبائن"]].map(([k, t]) => `<button data-ctab="${k}" aria-pressed="${custTab === k}">${t}</button>`).join("")}</div>`;
      if (custTab === "all") return tabs + MORE.contacts();
      return `${tabs}${special()}${l.map(c => `<div class="card"><div class="o-top"><h2>${esc(c.business_name)}</h2><span class="tag ${CSTATUS[c.status][1]}">${CSTATUS[c.status][0]}</span></div>
        <p class="muted">${[c.contact_name, c.phone, S.areas.find(a => a.id === c.area_id)?.name, c.address].filter(Boolean).map(esc).join(" · ")}</p>${c.status === "pending" ? `<p class="warnbox">المحل كتب هذه التفاصيل بنفسه ولم يفحصها أحد. اتصل وتأكد قبل الاعتماد.</p>` : ""}
        <div class="row" style="margin-top:12px">${c.status === "pending" && c.phone ? `<a class="btn o" href="tel:${esc(c.phone)}">اتصال</a>` : ""}${c.status !== "approved" ? `<button class="btn g" data-cust="${c.id}" data-to="approved">اعتماد وفتح أسعار الجملة</button>` : ""}${c.status !== "blocked" ? `<button class="btn r" data-cust="${c.id}" data-to="blocked">إيقاف</button><button class="btn o" data-special="${c.id}">سعر خاص${(k => k ? ` (${k})` : "")(S.customer_prices.filter(x => x.customer_id === c.id).length)}</button>` : ""}</div></div>`).join("") || '<div class="card empty">لا توجد محلات مسجلة بعد</div>'}`;
    },
    settings() {
      const s = S.set;
      return `<div class="head"><h1>الإعدادات</h1></div><form class="card" id="set"><h2>رسالة الضغط</h2><label class="sw"><input type="checkbox" name="notice_on" ${s.notice_on ? "checked" : ""}>إظهار الرسالة في الموقع</label><label>نص الرسالة<textarea name="notice_text" maxlength="300">${esc(s.notice_text)}</textarea></label>
        <h2 style="margin-top:20px">الطلبات</h2><label class="sw"><input type="checkbox" name="accepting_orders" ${s.accepting_orders ? "checked" : ""}>استقبال طلبات جديدة</label>
        <div class="grid"><label>توصيل مجاني ابتداء من (₪)<input name="free_delivery_from" type="number" min="0" step="1" value="${s.free_delivery_from ?? ""}" placeholder="بدون"></label><label>بريد استقبال الطلبات<input name="orders_email" type="email" dir="ltr" value="${esc(s.orders_email)}"></label>${"supply_days" in s ? `<label>مدة التوريد بالأيام (للطلبات القادمة)<input name="supply_days" type="number" min="1" max="60" step="1" value="${s.supply_days}" required></label>` : ""}${"guest_orders_per_hour" in s ? `<label>أقصى عدد طلبات من الأفراد في الساعة<input name="per_hour" type="number" min="1" max="1000" step="1" value="${s.guest_orders_per_hour}" required></label>` : ""}</div>${"guest_orders_per_hour" in s ? '<p class="muted" style="margin-top:6px">الحد يحمي من طلبات وهمية كثيرة. فوقه يطلب الموقع من الزبون أن يراسلك في واتساب.</p>' : ""}
        ${"preparing_stage" in s ? `<label class="sw"><input type="checkbox" name="preparing_stage" ${s.preparing_stage ? "checked" : ""}>إضافة مرحلة «قيد التجهيز» بين «جديد» و«جاهز»</label><p class="muted">مفيدة عندما يجهز الطلبات شخص ويوصلها شخص آخر.</p>` : ""}<button class="btn" style="margin-top:14px">حفظ</button></form>
        <div class="card"><h2>البلدات ورسوم التوصيل</h2><p class="muted">بلدة بدون سعر لا تظهر للزبائن.</p>${S.areas.map(a => `<form data-area="${a.id}" style="border-bottom:1px solid var(--line);padding:14px 0"><div class="grid" style="align-items:end"><label>البلدة<input name="name" value="${esc(a.name)}" required maxlength="60"></label><label>التوصيل (₪)<input name="fee" type="number" min="0" step="0.5" value="${a.fee ?? ""}" placeholder="لم يحدد"></label><label class="sw"><input type="checkbox" name="active" ${a.active ? "checked" : ""}>فعالة</label><button class="btn o">حفظ</button></div>
          <div class="row" style="gap:2px 16px">${DAYS.map((d, i) => `<label class="sw"><input type="checkbox" name="d" value="${i}" ${a.delivery_days.includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div></form>`).join("")}
          <form id="newarea" class="row" style="margin-top:14px"><input name="name" placeholder="اسم بلدة جديدة" aria-label="اسم بلدة جديدة" required maxlength="60" style="flex:1"><button class="btn">إضافة</button></form></div>
        ${MORE.backupCard()}<form class="card" id="chpw"><h2>تغيير كلمة المرور</h2><div class="grid" style="align-items:end;margin-top:10px">${PW}<button class="btn o">حفظ</button></div></form>`;
    }
  };

  // ---- orders: one row each, one button for the next step. The server checks every move again (private.order_rules).
  const owes = o => o.payment_method !== "online" && o.payment_status === "unpaid" && o.status !== "cancelled"; // still to be collected by us
  const payText = o => o.payment_status === "paid" ? ["مدفوع", "ok"] : o.payment_status === "refunded" ? ["أعيد المبلغ", ""] : o.payment_method === "cash" ? ["نقدا عند التسليم", "wait"] : o.payment_method === "whatsapp" ? ["الدفع حسب الاتفاق", "wait"] : ["لم يدفع في الموقع", "bad"];
  const stageOf = o => o.status !== "new" ? o.status : o.payment_method === "online" && o.payment_status !== "paid" ? "pay" : o.payment_method === "whatsapp" && !o.confirmed_at ? "confirm" : "new";
  const inStage = (o, k) => k === "log" ? ["delivered", "cancelled"].includes(o.status) : k === "today" ? o.status === "delivered" && o.delivery_date === day(Date.now()) : stageOf(o) === k;
  const refundDue = o => o.status === "cancelled" && o.payment_status === "paid";
  const boxesOf = l => { const z = new Set(l.map(i => size(i.product_id))), u = l.reduce((s, i) => s + i.units, 0); return z.size === 1 ? packs(u, [...z][0]) : `${u} علبة`; };
  const waLink = (o, t) => "https://wa.me/" + o.phone.replace(/\D/g, "").replace(/^0/, "972") + (t ? "?text=" + encodeURIComponent(t) : "");
  const readyText = o => `مرحبا ${o.name}، طلبك رقم ${o.id} من المذاق الحجازي جاهز للاستلام.${owes(o) ? ` المبلغ عند الاستلام: ${+o.total} ₪.` : ""}`;
  // What the button does: [fields to save, label, needs a second press]
  function next(o) {
    const end = t => [{ status: "delivered", ...(owes(o) ? { payment_status: "paid" } : {}) }, owes(o) ? t + " وقبض المبلغ" : t, true];
    return { confirm: () => [{ confirmed_at: new Date().toISOString() }, "تأكيد الطلب"], new: () => S.set.preparing_stage ? [{ status: "preparing" }, "بدء التجهيز"] : [{ status: "ready" }, "جاهز"], preparing: () => [{ status: "ready" }, "جاهز"],
      ready: () => o.fulfilment === "pickup" ? end("تم الاستلام") : [{ status: "out" }, "خرج للتوصيل"], out: () => end("تم التسليم") }[stageOf(o)]?.();
  }
  const back = o => ({ preparing: "new", ready: S.set.preparing_stage ? "preparing" : "new", out: "ready" })[o.status];
  const daysLeft = o => Math.round((Date.parse(o.due_on) - Date.parse(day(Date.now()))) / 864e5), dayWord = n => n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يوما`;
  const due = o => { if (!o.due_on || ["delivered", "cancelled"].includes(o.status)) return ""; const n = daysLeft(o); return `<span class="tag ${n < 0 ? "bad" : n <= 2 ? "wait" : ""}">${n < 0 ? `متأخر ${dayWord(-n)}` : n === 0 ? "آخر يوم اليوم" : `باقي ${dayWord(n)}`}</span>`; };

  function orderRow(o) {
    const n = next(o), isOpen = open === o.id;
    return `<div class="or ${isOpen ? "open" : ""}"><div class="om"><label><input type="checkbox" id="s${o.id}" data-sel="${o.id}" ${sel.has(o.id) ? "checked" : ""} ${n ? "" : "disabled"} aria-label="اختيار طلب ${o.id}"></label>
      <button class="nm" id="o${o.id}" data-open="${o.id}" aria-expanded="${isOpen}"><b>${esc(o.name)}</b><small>${o.id} · ${o.customer_id ? "محل" : "زبون"} · ${when(o.created_at)}</small></button>
      <span class="q">${o.fulfilment === "delivery" ? "توصيل · " + esc(o.area_name) : "استلام ذاتي"}<small>${boxesOf(o.order_items)}</small></span><strong>${nis(o.total)}</strong>
      <span class="py"><span class="tag ${payText(o)[1]}">${payText(o)[0]}</span>${due(o)}${["delivered", "cancelled"].includes(o.status) ? `<span class="tag ${o.status === "cancelled" ? "bad" : "ok"}">${STATUS[o.status]}</span>` : ""}</span>
      <span class="ga">${n ? `<button class="btn g" id="n${o.id}" data-next="${o.id}">${n[1]}</button>` : refundDue(o) ? `<button class="btn r" id="r${o.id}" data-set="${o.id}" data-row='{"payment_status":"refunded"}' data-twice>أعدت ${nis(o.total)}</button>` : ""}</span></div>
      ${isOpen ? details(o) : ""}</div>`;
  }
  function details(o) {
    const live = !["delivered", "cancelled"].includes(o.status), set = (row, t, two, cls = "o") => `<button class="btn ${cls}" data-set="${o.id}" data-row='${JSON.stringify(row)}' ${two ? "data-twice" : ""}>${t}</button>`;
    return `<div class="dt"><table>${o.order_items.map(i => `<tr><td>${esc(i.name)}</td><td>${packs(i.units, size(i.product_id))}</td><td>${nis(i.line_total)}</td></tr>`).join("")}${+o.delivery_fee ? `<tr><td>التوصيل</td><td></td><td>${nis(o.delivery_fee)}</td></tr>` : ""}${+o.discount ? `<tr><td>خصم العروض: ${o.promotions.map(p => esc(p.name)).join("، ")}</td><td></td><td>${nis(-o.discount)}</td></tr>` : ""}</table><p class="sum"><span>المجموع</span><span>${nis(o.total)}</span></p>
      <p><a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a>${o.address ? ` · ${esc(o.address)}` : ""}${o.lat != null ? ` · <a target="_blank" rel="noopener" href="${esc(MORE.mapLink(o))}">موقع الزبون على الخريطة</a>` : ""}</p>${o.notes ? `<p class="muted">ملاحظة: ${esc(o.notes)}</p>` : ""}${o.cancel_reason ? `<p>سبب الإلغاء: <b>${esc(o.cancel_reason)}</b></p>` : ""}
      <p class="muted tl">${(o.log || []).map(l => `<span>${LOG[l.s] || ""} ${when(l.at)}</span>`).join("")}</p>
      ${live && stageOf(o) === "pay" ? '<p class="warnbox">لا يمكن تجهيز هذا الطلب قبل الدفع في الموقع. الدفع يسجل تلقائيا.</p>' : ""}
      ${live && o.fulfilment === "delivery" ? `<label class="noprint" style="max-width:240px">يوم التوصيل<input type="date" id="d${o.id}" data-date="${o.id}" value="${o.delivery_date || ""}"></label>` : ""}
      ${live && cancelling ? `<div class="noprint">${o.payment_status === "paid" ? `<p class="warnbox">هذا الطلب مدفوع. بعد الإلغاء يجب إعادة ${nis(o.total)} للزبون.</p>` : ""}<p style="margin:10px 0"><b>سبب الإلغاء:</b></p><div class="row">${["الزبون طلب الإلغاء", "المنتج غير متوفر", "لم يتم الدفع"].map(t => `<button class="btn r" data-cancel="${o.id}" data-why="${t}">${t}</button>`).join("")}</div>
        <form class="row" id="why" data-id="${o.id}" style="margin-top:10px"><input name="why" id="whyt" placeholder="سبب آخر" aria-label="سبب آخر" minlength="2" maxlength="200" required style="flex:1 1 180px;width:auto"><button class="btn r">إلغاء لهذا السبب</button><button type="button" class="btn o" data-cancelling="0">رجوع</button></form></div>`
      : `<div class="row noprint">${o.status === "ready" && o.fulfilment === "pickup" ? `<a class="btn g" target="_blank" rel="noopener" href="${esc(waLink(o, readyText(o)))}">واتساب: طلبك جاهز</a>` : ""}<a class="btn o" target="_blank" rel="noopener" href="${esc(waLink(o))}">واتساب</a><button class="btn o" data-act="printone">طباعة</button>${o.phone_key ? `<button class="btn o" data-tocard="${esc(o.phone_key)}">بطاقة الزبون</button>` : ""}
        ${next(o)?.[0].payment_status ? set({ status: "delivered" }, "تم التسليم بدون قبض", true) : ""}${owes(o) ? set({ payment_status: "paid" }, "تسجيل كمدفوع", true) : live && o.payment_method !== "online" && o.payment_status === "paid" ? set({ payment_status: "unpaid" }, "إلغاء تسجيل الدفع", true) : ""}
        ${back(o) ? set({ status: back(o) }, `إرجاع إلى «${STATUS[back(o)]}»`) : ""}${live ? '<button class="btn r" data-cancelling="1">إلغاء الطلب</button>' : ""}</div>`}</div>`;
  }
  function orderList() {
    const N = k => S.orders.filter(o => inStage(o, k)).length;
    const T = [["confirm", "للتأكيد"], ["pay", "بانتظار الدفع", 1], ["new", "جديد"], ["preparing", "قيد التجهيز", !S.set.preparing_stage], ["ready", "جاهز"], ["out", "في الطريق"], ["today", "تم اليوم"], ["log", "السجل"]].filter(t => !t[2] || N(t[0]));
    if (!T.some(t => t[0] === stage)) stage = N("new") || !N("confirm") ? "new" : "confirm";
    const hit = o => `${o.name} ${o.id} ${o.phone}`.toLowerCase().includes(query.toLowerCase());
    const past = stage === "log" || stage === "today";
    const L = S.orders.filter(o => (query ? hit(o) : inStage(o, stage)) && (kind === "all" || (kind === "shop") === !!o.customer_id)).sort((a, b) => past || query ? b.id - a.id : (a.due_on || "9").localeCompare(b.due_on || "9") || a.id - b.id);
    for (const id of sel) if (!L.some(o => o.id === id && next(o))) sel.delete(id);
    const groups = {}; if (byTown) L.forEach(o => (groups[o.fulfilment === "delivery" ? o.area_name : "استلام ذاتي"] ??= []).push(o));
    const refunds = S.orders.filter(refundDue), P = L.filter(o => sel.has(o.id)), money = P.filter(o => next(o)[0].payment_status).reduce((t, o) => t + +o.total, 0), names = [...new Set(P.map(o => next(o)[1]))], can = L.filter(o => next(o));
    return `${refunds.length ? `<p class="warnbox noprint" style="margin:0 0 14px">طلبات ملغاة ومدفوعة، يجب إعادة المبلغ: ${refunds.map(o => `<button class="lk" data-find="${o.id}">${o.id} · ${nis(o.total)}</button>`).join(" ")}</p>` : ""}
      <div class="sg noprint">${T.map(([k, t]) => `<button id="g-${k}" data-stage="${k}" aria-pressed="${!query && stage === k}" class="${N(k) && ["new", "confirm"].includes(k) ? "hot" : ""}"><b>${N(k)}</b>${t}</button>`).join("")}</div>
      <div class="tabs noprint">${[["all", "الكل"], ["shop", "محلات"], ["priv", "أفراد"]].map(([k, t]) => `<button id="k-${k}" data-kind="${k}" aria-pressed="${kind === k}">${t}</button>`).join("")}<button id="bytown" data-town aria-pressed="${byTown}">ترتيب حسب البلدة</button></div>
      <div class="card ol">${can.length > 1 ? `<label class="sw noprint"><input type="checkbox" id="sall" data-all ${can.every(o => sel.has(o.id)) ? "checked" : ""}>اختيار الكل (${can.length})</label>` : ""}
      ${!L.length ? `<p class="empty">${query ? "لا توجد نتيجة لهذا البحث" : "لا توجد طلبات في هذه المرحلة"}</p>` : byTown ? Object.entries(groups).map(([a, l]) => `<p class="gp"><span>${esc(a)} · ${l.length}</span><span>${nis(l.reduce((t, o) => t + +o.total, 0))}</span></p>${l.map(orderRow).join("")}`).join("") : L.map(orderRow).join("")}</div>
      ${P.length ? `<div class="bk noprint"><span>تم اختيار ${P.length}${money ? ` · قبض ${nis(money)}` : ""}</span><button class="btn g" id="bulk" data-bulk>${names.length === 1 ? names[0] : "نقل كل طلب إلى مرحلته التالية"}</button></div>` : ""}`;
  }
  // Redraw only the list, so that typing in the search box and the keyboard focus are kept.
  function orderBody() { const b = root.querySelector("#obody"), id = b?.contains(document.activeElement) ? document.activeElement.id : ""; if (!b) return; b.innerHTML = orderList(); if (id) document.getElementById(id)?.focus({ preventScroll: true }); }
  const moved = row => row.confirmed_at ? "تم تأكيد الطلب" : row.status ? "الحالة الآن: " + STATUS[row.status] : payText({ payment_method: "cash", ...row })[0];
  function bulk() {
    const by = {}; S.orders.filter(o => sel.has(o.id) && next(o)).forEach(o => { const row = next(o)[0], k = row.confirmed_at ? "confirm" : JSON.stringify(row); (by[k] ??= { row, ids: [] }).ids.push(o.id); });
    const n = sel.size; sel.clear(); run(async () => { for (const g of Object.values(by)) await api.updateMany(g.ids, g.row); }, `تم نقل ${n} طلبات`);
  }
  // ---- one message with every order on the road, also for a courier who has no account
  const onRoad = () => S.orders.filter(o => o.status === "out" && o.fulfilment === "delivery");
  function msgText() {
    const L = onRoad().filter(o => !town || o.area_name === town).sort((a, b) => a.area_name.localeCompare(b.area_name) || a.id - b.id), by = {}; L.forEach(o => (by[o.area_name] ??= []).push(o));
    const n = v => `${+v} ₪`, line = t => String(t).replace(/\s+/g, " ").trim(); let i = 0;
    return [`توصيل ${day(Date.now()).split("-").reverse().join("/")} – المذاق الحجازي`, `الطلبات: ${L.length} · للتحصيل: ${n(L.filter(owes).reduce((s, o) => s + +o.total, 0))}`,
      ...Object.entries(by).flatMap(([a, l]) => ["", `*${line(a)}* (${l.length})`, ...l.flatMap(o => ["", `${++i}. ${line(o.name)} – طلب ${o.id}`, `هاتف: ${o.phone}`, `العنوان: ${line(o.address)}`, ...(o.lat != null ? [`الموقع: ${MORE.mapLink(o)}`] : []), ...o.order_items.map(x => `• ${line(x.name)}: ${packs(x.units, size(x.product_id))}`), ...(o.notes ? [`ملاحظة: ${line(o.notes)}`] : []), owes(o) ? `للتحصيل: ${n(o.total)}` : "مدفوع، لا يوجد تحصيل"])])].join("\n");
  }
  function driverMsg() {
    const L = onRoad(), towns = [...new Set(L.map(o => o.area_name))].sort(), wait = S.orders.filter(o => o.status === "ready" && o.fulfilment === "delivery").length; if (!towns.includes(town)) town = "";
    return `<div class="head"><h1>رسالة للسائق</h1></div>${wait ? `<p class="warnbox" style="margin:0 0 14px">${wait} من طلبات التوصيل جاهزة ولم تخرج بعد، ولا تظهر في الرسالة. انقلها إلى «في الطريق» من شاشة الطلبات.</p>` : ""}
      ${L.length ? `<div class="card"><label style="max-width:280px">البلدة<select id="town"><option value="">كل البلدات (${L.length})</option>${towns.map(t => `<option ${t === town ? "selected" : ""} value="${esc(t)}">${esc(t)} (${L.filter(o => o.area_name === t).length})</option>`).join("")}</select></label>
      <label style="margin-top:12px">نص الرسالة، يمكن تعديله قبل الإرسال<textarea id="msg" rows="16" dir="rtl">${esc(msgText())}</textarea></label><p class="muted">الرسالة تحتوي على أسماء الزبائن وهواتفهم وعناوينهم. أرسلها فقط لمن يوصل الطلبات.</p>
      <div class="row" style="margin-top:12px"><button class="btn g" data-act="msgwa">فتح في واتساب</button><button class="btn o" data-act="msgcopy">نسخ الرسالة</button></div></div>` : '<div class="card empty">لا توجد طلبات في الطريق الآن</div>'}`;
  }
  async function copyMsg() {
    const t = root.querySelector("#msg"); try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); if (!document.execCommand("copy")) return toast("لم يتم النسخ. حدد النص وانسخه", true); } toast("تم نسخ الرسالة");
  }

  // ---- end of day. The expected amount comes from the server.
  async function loadCash() {
    const d = closeDate; try { const [c, l] = await Promise.all([api.dayCash(d), api.list("day_closings")]); if (d !== closeDate) return; cash = { ...c, list: l.sort((a, b) => b.day.localeCompare(a.day)).slice(0, 14) }; }
    catch (e) { console.error(e); if (d !== closeDate) return; cash = { failed: true }; } if (view === "route" && routeTab === "close") draw();
  }
  const gap = n => n === 0 ? '<span class="tag ok">مطابق</span>' : `<span class="tag bad">${n < 0 ? "ناقص" : "زائد"} ${nis(Math.abs(n))}</span>`, cents = n => Math.round(n * 100) / 100, dmy = d => d.split("-").reverse().join("/");
  function closeDay() {
    const c = cash, k = c?.closing;
    return `<div class="head"><h1>إغلاق اليوم</h1><input type="date" id="cday" value="${closeDate}" max="${day(Date.now())}" aria-label="اليوم" style="width:auto"></div>
      ${!c ? '<div class="card empty">جار الحساب…</div>' : c.failed ? '<div class="card empty">تعذر الحساب، حاول مرة أخرى</div>' : `<form class="card" id="close"><div class="pays"><div class="pay"><span>المطلوب قبضه نقدا</span><b class="big">${nis(c.expected)}</b><small>عدد الطلبات: ${c.orders.length}</small></div><div class="pay"><span>مسجل كمقبوض</span><b class="big">${nis(c.collected)}</b></div></div>
      ${c.orders.length ? `<table style="margin-top:12px">${c.orders.map(o => `<tr><td>${o.id} · ${esc(o.name)}${o.late ? ' <span class="muted">(من يوم سابق)</span>' : ""}</td><td>${nis(o.total)}</td><td><span class="tag ${o.collected ? "ok" : "bad"}">${o.collected ? "قبض" : "لم يقبض"}</span></td></tr>`).join("")}</table>` : ""}
      ${+c.prepaid ? `<p class="muted" style="margin-top:10px">${nis(c.prepaid)} سجلت كمدفوعة قبل التسليم (تحويل مثلا)، ولا تدخل في حساب النقد.</p>` : ""}
      ${k && +k.expected !== +c.expected ? `<p class="warnbox">تغيّر المطلوب بعد الإغلاق: كان ${nis(k.expected)}. احفظ الإغلاق من جديد.</p>` : ""}
      <div class="grid" style="margin-top:16px;align-items:end"><label>كم نقدا عددت؟ (₪)<input name="counted" id="counted" type="number" min="0" step="0.01" value="${k ? +k.counted : ""}" required></label><label>ملاحظة (اختياري)<input name="note" maxlength="300" value="${esc(k?.note)}"></label><button class="btn">${k ? "تحديث الإغلاق" : "إغلاق اليوم"}</button></div><p id="gap" aria-live="polite" style="margin-top:12px;min-height:28px">${k ? "الفرق: " + gap(cents(k.counted - c.expected)) : ""}</p></form>
      ${c.list.length ? `<div class="card"><h2>الأيام السابقة</h2><table><tr><th>اليوم</th><th>المطلوب</th><th>المعدود</th><th>الفرق</th></tr>${c.list.map(x => `<tr><td>${dmy(x.day)}</td><td>${nis(x.expected)}</td><td>${nis(x.counted)}</td><td>${gap(cents(x.counted - x.expected))}</td></tr>`).join("")}</table></div>` : ""}`}`;
  }

  // ---- product pictures: shown before saving, and made small enough for the shop (phone pictures are too big)
  async function shrink(file) {
    let b; try { b = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch (e) { throw Error("bad_image"); }
    const k = Math.min(1, 1400 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
    const x = c.getContext("2d"), out = (t, q) => new Promise(r => c.toBlob(r, t, q)); x.drawImage(b, 0, 0, c.width, c.height); let r = await out("image/webp", .86);
    if (r?.type !== "image/webp") { x.globalCompositeOperation = "destination-over"; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); r = await out("image/jpeg", .88); } // Safari cannot write WebP
    if (!r) throw Error("bad_image"); return r;
  }
  async function pick(input) {
    const box = input.closest("[data-pic]"), img = box.querySelector("img"), file = input.files[0]; input.blob = null; img.dataset.was ??= img.getAttribute("src") || ""; const undo = () => { img.src = img.dataset.was; img.hidden = !img.dataset.was; }; if (!file) return undo();
    try { const b = await shrink(file); if (input.files[0] !== file) return; input.blob = b; img.src = URL.createObjectURL(b); img.hidden = false; } catch (e) { if (input.files[0] !== file) return; input.value = ""; undo(); toast(errText(e), true); }
  }
  const picField = (url, t) => `<label class="pic" data-pic><span class="ph"><img alt="" ${src(url) ? `src="${esc(src(url))}"` : "hidden"}></span><span class="btn o">${t}</span><input name="file" type="file" accept="image/*"></label>`;
  function newProduct() {
    const b = root.querySelector("#pnew");
    b.innerHTML = `<form class="card" id="newp"><h2>منتج جديد</h2>${picField("", "اختيار صورة")}<div class="grid" style="margin-top:14px"><label>الاسم<input name="name" id="npname" required maxlength="120"></label><label>الوصف<input name="description" maxlength="300"></label><label>سعر العلبة (₪)<input name="unit_price" type="number" step="0.01" min="0.01" value="30" required></label><label>عدد العلب في الكرتونة<input name="pack_size" type="number" min="1" step="1" value="12" required></label></div>
      <label class="sw" style="margin-top:8px"><input type="checkbox" name="active">إظهار في الموقع فورا</label><div class="row" style="margin-top:12px"><button class="btn">إضافة المنتج</button><button type="button" class="btn o" data-act="closenew">إلغاء</button></div></form>`;
    b.scrollIntoView({ block: "start" });
  }
  const val = (f, n) => f.elements.namedItem(n).value.trim(), img = async f => f.file.files[0] ? { img: await api.upload(f.file.blob || await shrink(f.file.files[0])) } : {};
  function addProduct(f) {
    const b = f.querySelector(".btn:not(.pic *)"); b.disabled = true;
    run(async () => api.insert("products", { id: "p" + Date.now().toString(36), name: val(f, "name"), description: val(f, "description"), unit_price: +val(f, "unit_price"), pack_size: +val(f, "pack_size"), active: f.active.checked, available: true, tags: [], sort: Math.max(0, ...S.products.map(p => p.sort)) + 1, ...await img(f) }), "أضيف المنتج في آخر القائمة").then(() => { b.disabled = false; });
  }
  const AUD = { private: "للأفراد", business: "للمحلات", both: "للأفراد والمحلات" };
  const shops = () => S.customers.filter(c => c.status !== "blocked").sort((a, b) => a.business_name.localeCompare(b.business_name));

  // Tiers: the supplier types where each tier ends; the next one starts right after it. Shops count in cartons.
  const tierVals = (p, a) => { const size = a === "business" ? p.pack_size : 1, l = S.price_tiers.filter(t => t.product_id === p.id && t.audience === a).sort((x, y) => x.min_units - y.min_units); return l.map((t, i) => ({ from: Math.ceil(t.min_units / size), to: l[i + 1] ? Math.ceil(l[i + 1].min_units / size) - 1 : "", price: +t.unit_price })); };
  function tierBox(title, p, a, vals = tierVals(p, a)) {
    const biz = a === "business", unit = biz ? "كرتونة" : "علبة";
    return `<div data-tiers="${a}" data-p="${p.id}"><h3>${title}</h3><p class="muted">الكمية ب${biz ? `الكراتين (${p.pack_size} علبة)` : "العلب"}. ${vals.length ? `قبل الدرجة الأولى: السعر الأساسي ${nis(p.unit_price)}` : `سعر واحد لكل كمية: ${nis(p.unit_price)}`}</p>
      <div class="tabs" style="margin:10px 0" role="group" aria-label="عدد الدرجات">${["بدون", "1", "2", "3"].map((t, n) => `<button type="button" data-count="${n}" aria-pressed="${vals.length === n}">${n ? t + (n === 1 ? " درجة" : " درجات") : t}</button>`).join("")}</div>
      ${vals.map((v, i) => { const last = i === vals.length - 1; return `<div class="tier"><label>من ${unit}<input data-t="from" type="number" min="1" step="1" value="${v.from}" ${i ? 'readonly tabindex="-1"' : ""}></label><label>إلى ${unit}${last ? '<input data-t="to" value="وما فوق" readonly tabindex="-1">' : `<input data-t="to" type="number" min="1" step="1" value="${v.to}">`}</label><label>سعر العلبة (₪)<input data-t="price" type="number" min="0.01" step="0.01" value="${v.price}"></label>${biz ? `<p class="muted" data-carton>${v.price ? `الكرتونة ${nis(v.price * p.pack_size)}` : ""}</p>` : ""}</div>`; }).join("")}
      <button type="button" class="btn o" data-savetiers>حفظ الدرجات</button></div>`;
  }
  const readTiers = x => [...x.querySelectorAll(".tier")].map(r => Object.fromEntries([...r.querySelectorAll("[data-t]")].map(i => [i.dataset.t, i.readOnly && i.dataset.t === "to" ? "" : i.value === "" ? "" : +i.value])));
  const linkTiers = x => { const rows = [...x.querySelectorAll(".tier")]; rows.forEach((r, i) => { if (i) { const to = rows[i - 1].querySelector("[data-t=to]").value; r.querySelector("[data-t=from]").value = to === "" ? "" : +to + 1; } }); };
  function saveTiers(x) {
    linkTiers(x); const p = S.products.find(q => q.id === x.dataset.p), a = x.dataset.tiers, size = a === "business" ? p.pack_size : 1, v = readTiers(x);
    for (let i = 0; i < v.length; i++) {
      if (!Number.isInteger(v[i].from) || v[i].from < 1 || i < v.length - 1 && (!Number.isInteger(v[i].to) || v[i].to < v[i].from)) return toast(`الدرجة ${i + 1}: اكتب كمية صحيحة من - إلى`, true);
      if (!(v[i].price > 0)) return toast(`الدرجة ${i + 1}: اكتب السعر`, true);
      if (v[i].price >= (i ? v[i - 1].price : +p.unit_price)) return toast(`الدرجة ${i + 1}: السعر يجب أن يكون أقل من السعر الذي قبله`, true);
    }
    run(() => api.saveTiers(p.id, a, v.map(t => ({ from: t.from * size, price: t.price }))), "حفظت الدرجات");
  }

  // Promotions
  const promoState = p => { const d = day(Date.now()); return !p.active ? ["متوقف", ""] : p.ends_on && p.ends_on < d ? ["انتهى", "bad"] : p.starts_on && p.starts_on > d ? ["لم يبدأ بعد", "wait"] : ["فعال", "ok"]; };
  const promoText = p => `كل ${p.qty} علبة ${p.total_price != null ? `بـ ${nis(p.total_price)}` : `بخصم ${+p.percent}% من السعر الأساسي`}`;
  function promoForm(p) {
    pForm = p; const kind = p.percent != null ? "percent" : "total";
    root.querySelector("#pform").innerHTML = `<form class="card" id="promo"><h2>${p.id ? "تعديل العرض" : "عرض جديد"}</h2>
      <div class="grid" style="margin-top:12px"><label>اسم العرض<input name="title" value="${esc(p.name)}" minlength="2" maxlength="80" required></label>
      <label>لمن العرض<select name="audience">${Object.entries(AUD).map(([k, t]) => `<option value="${k}" ${p.audience === k ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>
      <fieldset><legend>المنتجات المشمولة (يمكن خلط الأنواع)</legend>${S.products.map(x => `<label class="sw"><input type="checkbox" name="prod" value="${x.id}" ${p.products.includes(x.id) ? "checked" : ""}>${esc(x.name)}</label>`).join("")}</fieldset>
      <div class="grid"><label>كل كم علبة<input name="qty" type="number" min="1" max="1200" step="1" value="${p.qty ?? ""}" required></label>
      <label>نوع السعر<select name="kind"><option value="total">سعر إجمالي للمجموعة</option><option value="percent" ${kind === "percent" ? "selected" : ""}>نسبة خصم</option></select></label>
      <label><span data-amount>${kind === "percent" ? "نسبة الخصم (%)" : "السعر الإجمالي (₪)"}</span><input name="amount" type="number" min="0.01" step="0.01" value="${p.total_price ?? p.percent ?? ""}" required></label></div>
      <p class="muted" data-hint></p>
      <div class="grid" style="margin-top:12px"><label>من تاريخ (اختياري)<input name="starts" type="date" value="${esc(p.starts_on)}"></label><label>حتى تاريخ (اختياري)<input name="ends" type="date" value="${esc(p.ends_on)}"></label></div>
      <label class="sw"><input type="checkbox" name="active" ${p.active ? "checked" : ""}>فعال</label>
      <div class="row" style="margin-top:12px"><button class="btn">حفظ العرض</button><button type="button" class="btn o" data-act="closepromo">رجوع</button></div></form>`;
    promoHint(); root.querySelector("#promo").scrollIntoView({ block: "nearest" });
  }
  function promoHint() {
    const f = root.querySelector("#promo"), pct = f.kind.value === "percent", q = +f.qty.value, picked = S.products.filter(p => [...f.querySelectorAll("[name=prod]:checked")].some(x => x.value === p.id));
    f.querySelector("[data-amount]").textContent = pct ? "نسبة الخصم (%)" : "السعر الإجمالي (₪)";
    const out = []; if (f.audience.value !== "private") { const s = picked[0]?.pack_size || 12; out.push(`المحلات تطلب كراتين كاملة: الكرتونة ${s} علبة${q > 0 && q % s ? `، والعرض يحسب كل ${q} علب داخل الطلب` : ""}.`); }
    const low = Math.min(...picked.map(p => +p.unit_price)); if (!pct && picked.length && q > 0 && +f.amount.value >= low * q) out.push("انتبه: هذا السعر ليس أرخص من السعر الأساسي.");
    f.querySelector("[data-hint]").textContent = out.join(" ");
  }
  function savePromo(f) {
    const pct = f.kind.value === "percent", v = +f.amount.value, products = [...f.querySelectorAll("[name=prod]:checked")].map(x => x.value);
    if (!products.length) return toast("اختر منتجا واحدا على الأقل", true);
    if (pct && v >= 100) return toast("نسبة الخصم يجب أن تكون أقل من 100", true);
    if (f.starts.value && f.ends.value && f.ends.value < f.starts.value) return toast("تاريخ النهاية قبل تاريخ البداية", true);
    run(() => api.savePromotion({ ...(pForm.id ? { id: pForm.id } : {}), name: f.title.value.trim(), audience: f.audience.value, qty: +f.qty.value, total_price: pct ? null : v, percent: pct ? v : null, starts_on: f.starts.value || null, ends_on: f.ends.value || null, active: f.active.checked, products }), "حفظ العرض");
  }

  // Special prices of one shop: a default for all products (product_id null), and other prices for single products.
  const own = id => S.customer_prices.filter(t => t.customer_id === shop && t.product_id === id).sort((a, b) => a.min_units - b.min_units);
  function special() {
    const l = shops(); if (!l.length) return ""; if (!l.some(c => c.id === shop)) shop = "";
    const all = shop && own(null)[0], back = all ? "رجوع للسعر الافتراضي" : "حذف السعر الخاص";
    const row = (name, qty, v, p, act) => `<div class="sp"><b>${name}</b><span>${qty}</span><span>${v == null ? '<span class="muted">حسب الدرجات</span>' : `${nis(v)} للعلبة${p ? ` · ${nis(v * p.pack_size)} للكرتونة` : ""}`}${p && v != null && +v >= +p.unit_price ? ' <span class="tag wait">ليس أقل من السعر الأساسي</span>' : ""}</span>${act}</div>`;
    const del = (t, label) => `<button type="button" class="btn r" data-del="customer_prices" data-id="${t.id}">${label}</button>`;
    return `<form class="card" id="special"><h2>سعر خاص لمحل</h2><p class="muted">اختر «كل المنتجات» لسعر افتراضي واحد لهذا المحل، ثم أضف سعرا مختلفا لمنتج معين إذا أردت. السعر الخاص يحل محل أسعار الدرجات.</p>
      <div class="grid" style="margin-top:12px;align-items:end"><label>المحل<select name="shop" required><option value="">اختر محلا</option>${l.map(c => `<option value="${c.id}" ${shop === c.id ? "selected" : ""}>${esc(c.business_name)}</option>`).join("")}</select></label>
      <label>المنتج<select name="product"><option value="">كل المنتجات (افتراضي)</option>${S.products.map(p => `<option value="${p.id}" ${spProduct === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
      <label data-cartons ${spProduct ? "" : "hidden"}>من كم كرتونة<input name="cartons" type="number" min="1" step="1" value="1" required></label><label>سعر العلبة (₪)<input name="price" type="number" min="0.01" step="0.01" required></label><button class="btn">حفظ السعر</button></div>
      ${shop ? `<div style="margin-top:14px">${row("كل المنتجات (افتراضي)", "كل كمية", all?.unit_price, null, all ? del(all, "حذف السعر الافتراضي") : "")}${S.products.map(p => own(p.id).map(t => row(esc(p.name), `من ${packs(t.min_units, p.pack_size)}`, t.unit_price, p, del(t, back))).join("") || row(esc(p.name), all ? "حسب الافتراضي" : "", all?.unit_price, p, "")).join("")}</div>` : ""}</form>`;
  }
  function saveSpecial(f) {
    const p = S.products.find(x => x.id === f.product.value), id = p?.id ?? null, u = p ? +f.cartons.value * p.pack_size : 1, v = +f.price.value; shop = f.shop.value;
    const old = own(id).find(t => t.min_units === u);
    run(() => old ? api.update("customer_prices", old.id, { unit_price: v }) : api.insert("customer_prices", { customer_id: shop, product_id: id, min_units: u, unit_price: v }), p ? "حفظ السعر الخاص" : "حفظ السعر لكل المنتجات");
  }

  // Example calculation. Answers can arrive out of order, so only the latest one is shown.
  const payLine = (t, q, no) => `<div class="pay"><span>${t}</span>${q ? `<b>${nis(q.subtotal)}</b><small>${+q.discount ? `بدل ${nis(q.regular)} · ${q.promotions.map(p => `${esc(p.name)} ×${p.times}`).join("، ")}` : q.items.map(i => `${nis(i.unit_price)} للعلبة`).filter((x, i, l) => l.indexOf(x) === i).join(" · ")}</small>` : `<small>${no}</small>`}</div>`;
  async function calc(box) {
    const res = box.querySelector("[data-res]"), all = view === "promos", items = [...box.querySelectorAll("[data-try]")].map(i => ({ id: i.dataset.try, units: Math.floor(+i.value) })).filter(i => i.units > 0), turn = box.turn = (box.turn || 0) + 1;
    if (!items.length || items.some(i => i.units > 10000)) { res.innerHTML = '<p class="muted">اكتب كمية بين 1 و 10000</p>'; return; }
    try {
      const q = await api.quote(items, all ? tryShop : "", all && tryAll); if (turn !== box.turn) return;
      res.innerHTML = `<div class="pays">${payLine("زبون عادي", q.private, "")}${payLine("محل", q.business, "المحلات تطلب كراتين كاملة فقط")}</div>${q.business && +q.business.subtotal > +q.private.subtotal ? '<p class="warnbox">انتبه: المحل يدفع هنا أكثر من الزبون العادي.</p>' : ""}`;
    } catch (e) { console.error(e); if (turn === box.turn) res.innerHTML = '<p class="muted">تعذر الحساب، حاول مرة أخرى</p>'; }
  }

  root.addEventListener("click", ev => {
    const b = ev.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.view) { view = d.view; cash = null; MORE.reset(); closeDate = day(Date.now()); draw(); scrollTo(0, 0); }
    else if (d.stage) { stage = d.stage; query = ""; root.querySelector("#oq").value = ""; sel.clear(); open = 0; orderBody(); }
    else if (d.kind) { kind = d.kind; sel.clear(); orderBody(); }
    else if ("town" in d) { byTown = !byTown; orderBody(); }
    else if (d.find) { query = d.find; root.querySelector("#oq").value = query; open = +d.find; cancelling = false; orderBody(); }
    else if (d.open) { open = open === +d.open ? 0 : +d.open; cancelling = false; orderBody(); }
    else if (d.cancelling) { cancelling = d.cancelling === "1"; orderBody(); root.querySelector(cancelling ? "[data-cancel]" : "[data-cancelling]")?.focus({ preventScroll: true }); }
    else if (d.cancel) cancelOrder(+d.cancel, d.why);
    else if (d.next) { const o = S.orders.find(x => x.id === +d.next), n = next(o); if (!n || n[2] && !twice(b)) return; sel.delete(o.id); run(() => api.update("orders", o.id, n[0]), moved(n[0])); }
    else if (d.set) { if ("twice" in d && !twice(b)) return; const row = JSON.parse(d.row); run(() => api.update("orders", +d.set, row), moved(row)); }
    else if ("bulk" in d) { if (S.orders.some(o => sel.has(o.id) && next(o)?.[2]) && !twice(b)) return; bulk(); }
    else if (d.act === "printone") { document.body.classList.add("one"); print(); document.body.classList.remove("one"); }
    else if (d.act === "logout") { if (api.demo) location.hash = ""; else api.logout().then(() => login("")); }
    else if (d.act === "print") print();
    else if (d.act === "csv") csv();
    else if (d.act === "newprod") newProduct();
    else if (d.act === "closenew") root.querySelector("#pnew").innerHTML = "";
    else if (d.ctab) { custTab = d.ctab; MORE.reset(); draw(); }
    else if (d.tocard) toCard(d.tocard);
    else if (d.act === "help") openHelp(view, v => { view = v; MORE.reset(); draw(); scrollTo(0, 0); });
    else if (d.rtab) { routeTab = d.rtab; cash = null; closeDate = day(Date.now()); draw(); }
    else if (d.act === "msgcopy") copyMsg();
    else if (d.act === "msgwa") { const u = "https://wa.me/?text=" + encodeURIComponent(root.querySelector("#msg").value); u.length > 7000 ? toast("الرسالة طويلة على الرابط. انسخها والصقها في واتساب، أو اختر بلدة واحدة", true) : open_(u); }
    else if (d.deliver) { const o = S.orders.find(x => x.id === +d.deliver); const cash = owes(o) && !("nocash" in d); if (twice(b)) run(() => api.delivered(o.id, cash), "تم التسليم"); }
    else if (d.cust) { if (d.to === "blocked" && !twice(b)) return; run(() => api.update("customers", d.cust, { status: d.to }), CSTATUS[d.to][0]); }
    else if (d.del) { if (twice(b)) run(() => api.remove(d.del, +d.id), "تم الحذف"); }
    else if ("count" in d) {
      const x = b.closest("[data-tiers]"), p = S.products.find(q => q.id === x.dataset.p), n = +d.count, v = readTiers(x).slice(0, n); while (v.length < n) v.push({ from: "", to: "", price: "" });
      x.outerHTML = tierBox(x.querySelector("h3").textContent, p, x.dataset.tiers, v); linkTiers(root.querySelector(`[data-tiers="${x.dataset.tiers}"][data-p="${p.id}"]`));
    }
    else if ("savetiers" in d) saveTiers(b.closest("[data-tiers]"));
    else if (d.act === "newpromo") promoForm({ name: "", audience: "private", products: [], active: false });
    else if (d.act === "closepromo") { pForm = null; root.querySelector("#pform").innerHTML = ""; }
    else if (d.promoEdit) promoForm(S.promotions.find(p => p.id === +d.promoEdit));
    else if (d.promoOn) { const p = S.promotions.find(x => x.id === +d.promoOn); if (twice(b)) run(() => api.update("promotions", p.id, { active: !p.active }), p.active ? "توقف العرض" : "العرض فعال"); }
    else if (d.special) { shop = d.special; draw(); scrollTo(0, 0); }
  });
  async function toCard(phone) { try { await MORE.find(phone); } catch (e) { return toast("تعذر فتح البطاقة", true); } view = "customers"; custTab = "all"; MORE.openCard(phone); }
  const open_ = u => { const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.click(); };
  function cancelOrder(id, why) { cancelling = false; sel.delete(id); run(() => api.update("orders", id, { status: "cancelled", cancel_reason: why }), "ألغي الطلب"); }
  // First press asks, second press acts. No browser dialogs.
  const twice = b => { if (b.dataset.sure) return true; const t = b.textContent; b.dataset.sure = 1; b.textContent = t === "×" ? "✓؟" : "اضغط للتأكيد"; setTimeout(() => { delete b.dataset.sure; b.textContent = t; }, 3000); return false; };
  root.addEventListener("input", ev => {
    if (ev.target.id === "counted") { const v = ev.target.value; root.querySelector("#gap").innerHTML = v === "" ? "" : "الفرق: " + gap(cents(v - cash.expected)); return; }
    if (ev.target.id === "oq") { query = ev.target.value.trim(); sel.clear(); orderBody(); return; }
    const box = ev.target.closest("[data-calc]"), tb = ev.target.closest("[data-tiers]");
    if (box) { if (view === "promos" && ev.target.dataset.try) tryQty[ev.target.dataset.try] = ev.target.value; if (ev.target.matches("[data-tryshop]")) tryShop = ev.target.value; if (ev.target.matches("[data-tryall]")) tryAll = ev.target.checked; clearTimeout(box.wait); box.wait = setTimeout(() => calc(box), 250); return; }
    if (tb) { linkTiers(tb); if (ev.target.dataset.t === "price") { const c = ev.target.closest(".tier").querySelector("[data-carton]"); if (c) c.textContent = ev.target.value > 0 ? `الكرتونة ${nis(ev.target.value * S.products.find(p => p.id === tb.dataset.p).pack_size)}` : ""; } return; }
    if (ev.target.closest("#promo")) return promoHint();
    const f = ev.target.closest("[data-prod]"); if (!f) return;
    if (["unit_price", "pack_size"].includes(ev.target.name)) f.querySelector("[data-pack]").value = +(f.unit_price.value * f.pack_size.value).toFixed(2);
  });
  // These boxes sit inside the product form; Enter must not save the product and drop what was typed.
  root.addEventListener("keydown", ev => {
    if (ev.key !== "Enter" || !ev.target.matches("input")) return; const t = ev.target.closest("[data-tiers]");
    if (t || ev.target.closest("[data-calc]")) ev.preventDefault(); if (t) saveTiers(t);
  });
  root.addEventListener("change", ev => {
    if (ev.target.dataset.sel) { const id = +ev.target.dataset.sel; ev.target.checked ? sel.add(id) : sel.delete(id); orderBody(); }
    if ("all" in ev.target.dataset) { const on = ev.target.checked; root.querySelectorAll("[data-sel]:not(:disabled)").forEach(x => on ? sel.add(+x.dataset.sel) : sel.delete(+x.dataset.sel)); orderBody(); }
    if (ev.target.closest("#special") && ev.target.name === "shop") { shop = ev.target.value; draw(); }
    if (ev.target.closest("#special") && ev.target.name === "product") { spProduct = ev.target.value; root.querySelector("[data-cartons]").hidden = !spProduct; }
    if (ev.target.id === "town") { town = ev.target.value; root.querySelector("#msg").value = msgText(); }
    if (ev.target.id === "cday") { closeDate = ev.target.value || day(Date.now()); cash = null; draw(); }
    if (ev.target.name === "file") pick(ev.target);
    if (ev.target.id === "route") { route = ev.target.value || day(Date.now()); draw(); }
    if (ev.target.dataset.date) run(() => api.update("orders", +ev.target.dataset.date, { delivery_date: ev.target.value || null }), "حفظ يوم التوصيل");
  });
  root.addEventListener("submit", ev => {
    const f = ev.target; if (f.closest(".login")) return; ev.preventDefault();
    if (f.dataset.prod) run(async () => { const row = { name: f.name.value ?? "", description: f.description.value, unit_price: +f.unit_price.value, pack_size: +f.pack_size.value, available: f.available.checked, active: f.active.checked }; row.name = f.elements.namedItem("name").value.trim(); if (f.stock && f.stock.value !== f.stock.dataset.was) row.stock = f.stock.value === "" ? null : +f.stock.value; Object.assign(row, await img(f)); await api.update("products", f.dataset.prod, row); }, "حفظ المنتج");
    else if (f.id === "newp") addProduct(f);
    else if (f.id === "close") run(async () => { await api.closeDay(closeDate, +f.counted.value, f.note.value.trim()); cash = null; }, "حفظ إغلاق اليوم");
    else if (f.id === "chpw") { if (f.p1.value !== f.p2.value) return toast("كلمتا المرور غير متطابقتين", true); let all; run(async () => { all = await api.setPassword(f.p1.value); }).then(() => { if (all !== undefined) pwDone(all); }); }
    else if (f.id === "why") cancelOrder(+f.dataset.id, f.why.value.trim());
    else if (f.id === "promo") savePromo(f);
    else if (f.id === "special") saveSpecial(f);
    else if (f.id === "set") run(() => api.update("settings", true, { notice_on: f.notice_on.checked, notice_text: f.notice_text.value.trim(), accepting_orders: f.accepting_orders.checked, free_delivery_from: f.free_delivery_from.value === "" ? null : +f.free_delivery_from.value, orders_email: f.orders_email.value.trim(), ...(f.supply_days ? { supply_days: +f.supply_days.value, preparing_stage: f.preparing_stage.checked } : {}), ...(f.per_hour ? { guest_orders_per_hour: +f.per_hour.value } : {}) }), "حفظت الإعدادات");
    else if (f.dataset.area) run(() => api.update("areas", +f.dataset.area, { name: f.elements.namedItem("name").value.trim(), fee: f.fee.value === "" ? null : +f.fee.value, active: f.active.checked, delivery_days: [...f.querySelectorAll("[name=d]:checked")].map(x => +x.value) }), "حفظت البلدة");
    else if (f.id === "newarea") run(() => api.insert("areas", { name: f.elements.namedItem("name").value.trim(), sort: S.areas.length + 1, ...(api.demo ? { fee: null, delivery_days: [], active: true } : {}) }), "أضيفت البلدة، حدد سعر التوصيل");
  });
  function csv() {
    const q = v => { v = String(v ?? ""); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const rows = [["رقم", "تاريخ", "الاسم", "الهاتف", "النوع", "البلدة", "العنوان", "المنتجات", "المجموع", "الدفع", "الحالة", "آخر يوم للتوريد", "سبب الإلغاء"], ...S.orders.map(o => [o.id, when(o.created_at), o.name, o.phone, o.customer_id ? "محل" : "زبون", o.area_name, o.address, o.order_items.map(i => `${i.name} x${i.units}`).join(" | "), o.total, payText(o)[0], STATUS[o.status], o.due_on, o.cancel_reason])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" })); a.download = `orders-${day(Date.now())}.csv`; a.click();
  }

  async function start() {
    if (top !== self) { root.textContent = "افتح لوحة الإدارة في نافذة خاصة بها"; return; } // never inside another site
    api = openData(HIJAZI.demo && location.hash.startsWith("#demo"), location.hash.startsWith("#demo-driver"), location.hash.endsWith("-test"));
    try {
      me = await api.session(); if (!me) return login("");
      if (!me.role) { await api.logout(); return login("هذا الحساب ليس ضمن فريق العمل"); }
      await load(); draw();
    } catch (e) { console.error(e); login(errText(e).replace("لم يتم الحفظ", "تعذر الدخول")); }
  }
  addEventListener("hashchange", start); start();
  setInterval(() => { if (me?.role && !api.demo && root.querySelector(".app") && (!document.activeElement?.matches("input,select,textarea") || document.activeElement.type === "checkbox") && !cancelling && ["orders", "route"].includes(view) && !(view === "route" && routeTab !== "list") && !document.querySelector("[data-sure]")) load().then(draw).catch(() => {}); }, 60000);
})();
