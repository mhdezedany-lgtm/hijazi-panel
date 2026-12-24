(() => {
  const root = document.getElementById("root"), toastEl = document.getElementById("toast");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nis = n => "\u2066" + (n < 0 ? "-" : "") + "₪" + Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "\u2069";
  const day = d => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
  const when = d => new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const src = u => /^(https:\/\/|blob:|img\/)/.test(u || "") ? u : "";
  const STATUS = { new: "جديد", preparing: "قيد التجهيز", out: "خرج للتوصيل", delivered: "تم التسليم", cancelled: "ملغى" };
  const CSTATUS = { pending: ["بانتظار الموافقة", "wait"], approved: ["معتمد", "ok"], blocked: ["موقوف", "bad"] };
  const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const packs = (u, size) => { const c = Math.floor(u / size), r = u % size; return [c && `${c} كرتونة`, r && `${r} علبة`].filter(Boolean).join(" + "); };
  let api, me, S = {}, view = "orders", filter = "new", route = day(Date.now()), timer, pForm = null, shop = "", spProduct = "", tryQty = {}, tryShop = "", tryAll = false;

  const toast = (t, bad) => { toastEl.textContent = t; toastEl.className = bad ? "bad" : ""; toastEl.hidden = false; clearTimeout(timer); timer = setTimeout(() => toastEl.hidden = true, 3500); };
  const errText = e => /Invalid login/i.test(e.message) ? "البريد أو كلمة المرور غير صحيحة" : /fetch|network/i.test(e.message) ? "لا يوجد اتصال، حاول مرة أخرى" : e.code === "23505" ? "هذه القيمة موجودة من قبل" : e.code === "23514" ? "القيمة غير مقبولة" : e.message === "bad_image" ? "الصورة يجب أن تكون JPG أو PNG أو WebP" : "لم يتم الحفظ، حاول مرة أخرى";
  const run = async (fn, msg) => { try { await fn(); await load(); draw(); if (msg) toast(msg); } catch (e) { console.error(e); toast(errText(e), true); } };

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
    root.innerHTML = `<div class="login"><form class="card"><img src="img/logo.webp" alt=""><h1>لوحة الإدارة</h1>
      <label>البريد الإلكتروني<input name="e" type="email" autocomplete="username" dir="ltr" required></label>
      <label>كلمة المرور<input name="p" type="password" autocomplete="current-password" dir="ltr" required></label>
      <p class="err" role="alert">${esc(msg)}</p><button class="btn">دخول</button><button type="button" class="btn o" id="demo">عرض تجريبي بدون حساب</button></form></div>`;
    root.querySelector("form").onsubmit = async ev => { ev.preventDefault(); const f = ev.target, b = f.querySelector(".btn"); b.disabled = true; try { await api.login(f.e.value.trim(), f.p.value); await start(); } catch (e) { f.querySelector(".err").textContent = errText(e); b.disabled = false; } };
    root.querySelector("#demo").onclick = () => { location.hash = "demo"; };
  }

  function draw() {
    const fresh = S.orders.filter(o => o.status === "new").length, pend = (S.customers || []).filter(c => c.status === "pending").length;
    const nav = me.role === "driver" ? [["route", "التوزيع"]] : [["orders", "الطلبات", fresh], ["route", "التوزيع"], ["products", "المنتجات"], ["promos", "العروض"], ["customers", "المحلات", pend], ["settings", "الإعدادات"]];
    if (me.role === "driver") view = "route";
    pForm = null;
    root.innerHTML = `${api.demo ? '<p class="demo">عرض تجريبي: البيانات غير حقيقية ولا يتم حفظ أي شيء</p>' : ""}<div class="app"><aside><div class="brand"><img src="img/logo.webp" alt="">المذاق الحجازي</div>
      <nav>${nav.map(([k, t, n]) => `<button data-view="${k}" ${view === k ? 'aria-current="page"' : ""}>${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</nav><button class="out" data-act="logout">خروج</button></aside><main>${V[view]()}</main></div>`;
    root.querySelectorAll("[data-calc]").forEach(calc);
  }

  const V = {
    orders() {
      const list = S.orders.filter(o => filter === "all" || o.status === filter);
      return `<div class="head"><h1>الطلبات</h1><button class="btn o" data-act="csv">تنزيل ملف الطلبات</button></div>
      <div class="tabs">${[...Object.entries(STATUS), ["all", "الكل"]].map(([k, t]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${t} ${k === "all" ? S.orders.length : S.orders.filter(o => o.status === k).length}</button>`).join("")}</div>
      ${list.map(order).join("") || '<div class="card empty">لا توجد طلبات هنا</div>'}`;
    },
    route() {
      const L = S.orders.filter(o => o.fulfilment === "delivery" && (me.role === "driver" ? o.status !== "cancelled" : ["preparing", "out"].includes(o.status) && (!o.delivery_date || o.delivery_date === route)));
      const active = L.filter(o => o.status !== "delivered"), sum = {}, by = {};
      active.forEach(o => { o.order_items.forEach(i => { const s = sum[i.name] ??= { u: 0, size: size(i.product_id) }; s.u += i.units; }); }); L.forEach(o => (by[o.area_name] ??= []).push(o));
      const cash = active.filter(o => o.payment_method === "cash" && o.payment_status === "unpaid").reduce((s, o) => s + Number(o.total), 0);
      return `<div class="head"><h1>قائمة التوزيع</h1><div class="row noprint">${me.role === "admin" ? `<input type="date" id="route" value="${route}" aria-label="يوم التوزيع" style="width:auto">` : ""}<button class="btn" data-act="print">طباعة</button></div></div>
      ${L.length ? `<div class="card"><h2>الكميات للتحميل</h2><table>${Object.entries(sum).map(([n, s]) => `<tr><td>${esc(n)}</td><td><b>${packs(s.u, s.size)}</b></td></tr>`).join("")}</table><p class="sum"><span>نقد للتحصيل</span><span>${nis(cash)}</span></p></div>
      ${Object.entries(by).map(([a, os]) => `<h2 style="margin:20px 0 10px">${esc(a)} · ${os.length}</h2>${os.map(o => `<div class="card"><div class="o-top"><h3>${esc(o.name)}</h3><span class="tag ${o.status === "delivered" ? "ok" : ""}">${STATUS[o.status]}</span></div><p>${esc(o.address)}</p>${o.notes ? `<p class="muted">${esc(o.notes)}</p>` : ""}<p>${o.order_items.map(i => `${esc(i.name)}: <b>${packs(i.units, size(i.product_id))}</b>`).join("<br>")}</p>
        <p class="sum"><span>${o.payment_status === "paid" ? "مدفوع" : o.payment_method === "cash" ? "للتحصيل نقدا" : "لم يدفع بعد"}</span><span>${nis(o.total)}</span></p>
        <div class="row o-act noprint" style="margin-top:12px"><a class="btn o" href="tel:${esc(o.phone)}">اتصال</a><a class="btn o" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address + " " + a)}">خريطة</a>${o.status === "out" ? `<button class="btn g" data-deliver="${o.id}">${o.payment_method === "cash" && o.payment_status === "unpaid" ? "تم التسليم وقبض المبلغ" : "تم التسليم"}</button>` : ""}</div></div>`).join("")}`).join("")}` : '<div class="card empty">لا توجد توصيلات. الطلب يظهر هنا بعد نقله إلى «قيد التجهيز».</div>'}`;
    },
    products() {
      return `<div class="head"><h1>المنتجات والأسعار</h1><button class="btn" data-act="newprod">إضافة منتج</button></div>${S.products.map(p => `<form class="card" data-prod="${p.id}">
        <div class="prod">${src(p.img) ? `<img src="${esc(src(p.img))}" alt="">` : '<div class="ph"></div>'}<div><h2>${esc(p.name)}</h2><div class="row"><label class="sw"><input type="checkbox" name="available" ${p.available ? "checked" : ""}>متوفر</label><label class="sw"><input type="checkbox" name="active" ${p.active ? "checked" : ""}>ظاهر في الموقع</label></div></div></div>
        <div class="grid" style="margin-top:14px"><label>سعر العلبة (₪)<input name="unit_price" type="number" step="0.01" min="0.01" value="${+p.unit_price}" required></label><label>عدد العلب في الكرتونة<input name="pack_size" type="number" min="1" step="1" value="${p.pack_size}" required></label><label>سعر الكرتونة (يحسب تلقائيا)<input data-pack value="${+(p.unit_price * p.pack_size).toFixed(2)}" readonly tabindex="-1" style="background:var(--cream2)"></label></div>
        <details><summary>الاسم والوصف والصورة</summary><div class="grid"><label>الاسم<input name="name" value="${esc(p.name)}" required maxlength="120"></label><label>الوصف<input name="description" value="${esc(p.description)}" maxlength="300"></label><label>صورة جديدة (حتى 3MB)<input name="file" type="file" accept="image/webp,image/jpeg,image/png"></label></div></details>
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
      return `<div class="head"><h1>المحلات</h1></div>${special()}${l.map(c => `<div class="card"><div class="o-top"><h2>${esc(c.business_name)}</h2><span class="tag ${CSTATUS[c.status][1]}">${CSTATUS[c.status][0]}</span></div>
        <p class="muted">${[c.contact_name, c.phone, S.areas.find(a => a.id === c.area_id)?.name, c.address].filter(Boolean).map(esc).join(" · ")}</p>
        <div class="row" style="margin-top:12px">${c.status !== "approved" ? `<button class="btn g" data-cust="${c.id}" data-to="approved">اعتماد وفتح أسعار الجملة</button>` : ""}${c.status !== "blocked" ? `<button class="btn r" data-cust="${c.id}" data-to="blocked">إيقاف</button><button class="btn o" data-special="${c.id}">سعر خاص${(k => k ? ` (${k})` : "")(S.customer_prices.filter(x => x.customer_id === c.id).length)}</button>` : ""}</div></div>`).join("") || '<div class="card empty">لا توجد محلات مسجلة بعد</div>'}`;
    },
    settings() {
      const s = S.set;
      return `<div class="head"><h1>الإعدادات</h1></div><form class="card" id="set"><h2>رسالة الضغط</h2><label class="sw"><input type="checkbox" name="notice_on" ${s.notice_on ? "checked" : ""}>إظهار الرسالة في الموقع</label><label>نص الرسالة<textarea name="notice_text" maxlength="300">${esc(s.notice_text)}</textarea></label>
        <h2 style="margin-top:20px">الطلبات</h2><label class="sw"><input type="checkbox" name="accepting_orders" ${s.accepting_orders ? "checked" : ""}>استقبال طلبات جديدة</label>
        <div class="grid"><label>توصيل مجاني ابتداء من (₪)<input name="free_delivery_from" type="number" min="0" step="1" value="${s.free_delivery_from ?? ""}" placeholder="بدون"></label><label>بريد استقبال الطلبات<input name="orders_email" type="email" dir="ltr" value="${esc(s.orders_email)}"></label></div><button class="btn" style="margin-top:14px">حفظ</button></form>
        <div class="card"><h2>البلدات ورسوم التوصيل</h2><p class="muted">بلدة بدون سعر لا تظهر للزبائن.</p>${S.areas.map(a => `<form data-area="${a.id}" style="border-bottom:1px solid var(--line);padding:14px 0"><div class="grid" style="align-items:end"><label>البلدة<input name="name" value="${esc(a.name)}" required maxlength="60"></label><label>التوصيل (₪)<input name="fee" type="number" min="0" step="0.5" value="${a.fee ?? ""}" placeholder="لم يحدد"></label><label class="sw"><input type="checkbox" name="active" ${a.active ? "checked" : ""}>فعالة</label><button class="btn o">حفظ</button></div>
          <div class="row" style="gap:2px 16px">${DAYS.map((d, i) => `<label class="sw"><input type="checkbox" name="d" value="${i}" ${a.delivery_days.includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div></form>`).join("")}
          <form id="newarea" class="row" style="margin-top:14px"><input name="name" placeholder="اسم بلدة جديدة" aria-label="اسم بلدة جديدة" required maxlength="60" style="flex:1"><button class="btn">إضافة</button></form></div>`;
    }
  };

  function order(o) {
    const next = { new: ["preparing", "بدء التجهيز"], preparing: o.fulfilment === "delivery" ? ["out", "خرج للتوصيل"] : ["delivered", "تم الاستلام"], out: ["delivered", "تم التسليم"] }[o.status];
    const wa = "https://wa.me/" + o.phone.replace(/\D/g, "").replace(/^0/, "972");
    return `<article class="card"><div class="o-top"><h2>طلب ${o.id} · ${esc(o.name)}</h2><span class="muted">${when(o.created_at)}</span></div>
      <div class="row" style="margin:6px 0"><span class="tag">${o.customer_id ? "محل" : "زبون"}</span><span class="tag">${o.fulfilment === "delivery" ? "توصيل · " + esc(o.area_name) : "استلام ذاتي"}</span><span class="tag ${o.payment_status === "paid" ? "ok" : "wait"}">${o.payment_status === "paid" ? "مدفوع" : o.payment_status === "refunded" ? "أعيد المبلغ" : o.payment_method === "cash" ? "نقدا عند التسليم" : "بانتظار الدفع في الموقع"}</span></div>
      ${o.address ? `<p>${esc(o.address)}</p>` : ""}${o.notes ? `<p class="muted">ملاحظة: ${esc(o.notes)}</p>` : ""}
      <table>${o.order_items.map(i => `<tr><td>${esc(i.name)}</td><td>${packs(i.units, size(i.product_id))}</td><td>${nis(i.line_total)}</td></tr>`).join("")}${+o.delivery_fee ? `<tr><td>التوصيل</td><td></td><td>${nis(o.delivery_fee)}</td></tr>` : ""}${+o.discount ? `<tr><td>خصم العروض: ${o.promotions.map(p => esc(p.name)).join("، ")}</td><td></td><td>${nis(-o.discount)}</td></tr>` : ""}</table><p class="sum"><span>المجموع</span><span>${nis(o.total)}</span></p>
      <div class="row o-act" style="margin-top:14px">${next ? `<button class="btn" data-order="${o.id}" data-to="${next[0]}">${next[1]}</button>` : ""}${o.payment_status === "unpaid" && o.status !== "cancelled" ? `<button class="btn g" data-paid="${o.id}">تسجيل كمدفوع</button>` : ""}<a class="btn o" target="_blank" rel="noopener" href="${wa}">واتساب</a>${["new", "preparing"].includes(o.status) ? `<button class="btn r" data-order="${o.id}" data-to="cancelled">إلغاء الطلب</button>` : ""}</div>
      ${o.fulfilment === "delivery" && ["new", "preparing"].includes(o.status) ? `<label style="max-width:240px;margin-top:12px">يوم التوصيل<input type="date" data-date="${o.id}" value="${o.delivery_date || ""}"></label>` : ""}</article>`;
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
    if (d.view) { view = d.view; draw(); scrollTo(0, 0); }
    else if (d.filter) { filter = d.filter; draw(); }
    else if (d.act === "logout") { if (api.demo) location.hash = ""; else api.logout().then(() => login("")); }
    else if (d.act === "print") print();
    else if (d.act === "csv") csv();
    else if (d.act === "newprod") run(async () => { await api.insert("products", { id: "p" + Date.now().toString(36), name: "منتج جديد", active: false, ...(api.demo ? { description: "", tags: [], img: "", unit_price: 30, pack_size: 12, available: true } : {}), sort: Math.max(0, ...S.products.map(p => p.sort)) + 1 }); }, "أضيف منتج مخفي في آخر القائمة").then(() => scrollTo(0, document.body.scrollHeight));
    else if (d.order) { if (d.to === "cancelled" && !twice(b)) return; run(() => api.update("orders", +d.order, { status: d.to, ...(d.to === "delivered" ? { delivery_date: day(Date.now()) } : {}) }), "الحالة الآن: " + STATUS[d.to]); }
    else if (d.paid) { if (twice(b)) run(() => api.update("orders", +d.paid, { payment_status: "paid" }), "سجل كمدفوع"); }
    else if (d.deliver) { const o = S.orders.find(x => x.id === +d.deliver); if (twice(b)) run(() => api.delivered(o.id, o.payment_method === "cash"), "تم التسليم"); }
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
  // First press asks, second press acts. No browser dialogs.
  const twice = b => { if (b.dataset.sure) return true; const t = b.textContent; b.dataset.sure = 1; b.textContent = t === "×" ? "✓؟" : "اضغط للتأكيد"; setTimeout(() => { delete b.dataset.sure; b.textContent = t; }, 3000); return false; };
  root.addEventListener("input", ev => {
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
    if (ev.target.closest("#special") && ev.target.name === "shop") { shop = ev.target.value; draw(); }
    if (ev.target.closest("#special") && ev.target.name === "product") { spProduct = ev.target.value; root.querySelector("[data-cartons]").hidden = !spProduct; }
    if (ev.target.id === "route") { route = ev.target.value || day(Date.now()); draw(); }
    if (ev.target.dataset.date) run(() => api.update("orders", +ev.target.dataset.date, { delivery_date: ev.target.value || null }), "حفظ يوم التوصيل");
  });
  root.addEventListener("submit", ev => {
    const f = ev.target; if (f.closest(".login")) return; ev.preventDefault();
    if (f.dataset.prod) run(async () => { const row = { name: f.name.value ?? "", description: f.description.value, unit_price: +f.unit_price.value, pack_size: +f.pack_size.value, available: f.available.checked, active: f.active.checked }; row.name = f.elements.namedItem("name").value.trim(); const img = f.file.files[0]; if (img) row.img = await api.upload(img); await api.update("products", f.dataset.prod, row); }, "حفظ المنتج");
    else if (f.id === "promo") savePromo(f);
    else if (f.id === "special") saveSpecial(f);
    else if (f.id === "set") run(() => api.update("settings", true, { notice_on: f.notice_on.checked, notice_text: f.notice_text.value.trim(), accepting_orders: f.accepting_orders.checked, free_delivery_from: f.free_delivery_from.value === "" ? null : +f.free_delivery_from.value, orders_email: f.orders_email.value.trim() }), "حفظت الإعدادات");
    else if (f.dataset.area) run(() => api.update("areas", +f.dataset.area, { name: f.elements.namedItem("name").value.trim(), fee: f.fee.value === "" ? null : +f.fee.value, active: f.active.checked, delivery_days: [...f.querySelectorAll("[name=d]:checked")].map(x => +x.value) }), "حفظت البلدة");
    else if (f.id === "newarea") run(() => api.insert("areas", { name: f.elements.namedItem("name").value.trim(), sort: S.areas.length + 1, ...(api.demo ? { fee: null, delivery_days: [], active: true } : {}) }), "أضيفت البلدة، حدد سعر التوصيل");
  });
  function csv() {
    const q = v => { v = String(v ?? ""); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    const rows = [["رقم", "تاريخ", "الاسم", "الهاتف", "النوع", "البلدة", "العنوان", "المنتجات", "المجموع", "الدفع", "الحالة"], ...S.orders.map(o => [o.id, when(o.created_at), o.name, o.phone, o.customer_id ? "محل" : "زبون", o.area_name, o.address, o.order_items.map(i => `${i.name} x${i.units}`).join(" | "), o.total, o.payment_status === "paid" ? "مدفوع" : "غير مدفوع", STATUS[o.status]])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" })); a.download = `orders-${day(Date.now())}.csv`; a.click();
  }

  async function start() {
    api = openData(location.hash === "#demo");
    try {
      me = await api.session(); if (!me) return login("");
      if (!me.role) { await api.logout(); return login("هذا الحساب ليس ضمن فريق العمل"); }
      await load(); draw();
    } catch (e) { console.error(e); login(errText(e).replace("لم يتم الحفظ", "تعذر الدخول")); }
  }
  addEventListener("hashchange", start); start();
  setInterval(() => { if (me?.role && !api.demo && root.querySelector(".app") && !document.activeElement?.matches("input,select,textarea") && ["orders", "route"].includes(view) && !document.querySelector("[data-sure]")) load().then(draw).catch(() => {}); }, 60000);
})();
