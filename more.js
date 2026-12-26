/* Reports, customer card, driver screen and backup. The numbers come from the server; here they are only shown. */
window.panelMore = ({ root, esc, nis, day, when, packs, size, twice, toast, run, draw, owes, payText, waLink, STATUS, api, S, me }) => {
  const $ = s => root.querySelector(s), dm = d => d.split("-").reverse().slice(0, 2).join("/"), dmy = d => d.split("-").reverse().join("/"), shift = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const old = '<div class="card empty">هذه الشاشة تحتاج إلى تحديث قاعدة البيانات، أو لا يوجد اتصال.<br><button class="btn o" style="margin-top:14px" data-more="again">حاول مرة أخرى</button></div>', orders = n => n === 1 ? "طلب واحد" : n === 2 ? "طلبان" : n <= 10 ? `${n} طلبات` : `${n} طلبا`;

  // ---- reports
  let span = "month", rep = null, from = "", to = "", turn = 0;
  function range(k) {
    const t = day(Date.now()), first = t.slice(0, 8) + "01"; if (k === "today") return [t, t]; if (k === "week") return [shift(t, -6), t]; if (k === "month") return [first, t];
    if (k === "last") { const e = shift(first, -1); return [e.slice(0, 8) + "01", e]; } return [from || first, to || t];
  }
  async function loadReport() { const my = ++turn, [a, b] = range(span); from = a; to = b; rep = null; try { const r = await api().salesReport(a, b); if (my === turn) rep = r; } catch (e) { console.error(e); if (my === turn) rep = { failed: true }; } if ($("#rep")) $("#rep").innerHTML = reportBody(); }
  function bars(r) {
    const days = [], got = Object.fromEntries(r.days.map(d => [d.day, d])), long = (Date.parse(r.to) - Date.parse(r.from)) / 864e5 > 61;
    if (long) for (const d of r.days) { const k = d.day.slice(0, 7), l = days.at(-1); if (l?.k === k) { l.total += +d.total; l.orders += d.orders; } else days.push({ k, t: `${k.slice(5)}/${k.slice(0, 4)}`, total: +d.total, orders: d.orders }); }
    else for (let d = r.from; d <= r.to; d = shift(d, 1)) days.push({ t: dm(d), total: +(got[d]?.total || 0), orders: got[d]?.orders || 0 });
    if (days.length < 2) return ""; const max = Math.max(...days.map(d => d.total)), top = days.findIndex(d => d.total === max);
    return `<div class="card"><h2>المبيعات حسب ${long ? "الشهر" : "اليوم"}</h2><div class="bars" role="img" aria-label="رسم المبيعات. الجدول تحته يحتوي على نفس الأرقام">${days.map((d, i) => `<div class="b ${i >= days.length / 2 ? "e" : ""}" tabindex="${d.total ? 0 : -1}" data-tip="${esc(`${d.t}: ${nis(d.total)} · ${orders(d.orders)}`)}"><i style="height:${max ? d.total / max * 100 : 0}%"></i>${i === top && max ? `<em>${nis(d.total)}</em>` : ""}</div>`).join("")}</div><div class="bx"><span>${days[0].t}</span><span>${days.at(-1).t}</span></div>
      <details><summary>عرض كجدول</summary><table><tr><th>${long ? "الشهر" : "اليوم"}</th><th>الطلبات</th><th>المبيعات</th></tr>${days.filter(d => d.orders).map(d => `<tr><td>${d.t}</td><td>${d.orders}</td><td>${nis(d.total)}</td></tr>`).join("")}</table></details></div>`;
  }
  function reportBody() {
    const r = rep; if (!r) return '<div class="card empty" role="status">جار الحساب…</div>'; if (r.failed) return old;
    const share = (t, all) => all ? Math.round(t / all * 100) + "%" : "";
    return `<div class="card"><div class="pays t3"><div class="pay"><span>المبيعات</span><b class="big">${nis(r.total)}</b><small>${dmy(r.from)}${r.from === r.to ? "" : ` حتى ${dmy(r.to)}`}</small></div><div class="pay"><span>الطلبات</span><b class="big">${r.orders}</b><small>${r.orders ? `متوسط الطلب ${nis(Math.round(r.total / r.orders))}` : ""}</small></div><div class="pay"><span>العلب</span><b class="big">${(+r.units).toLocaleString("en-US")}</b></div></div>
      <p class="muted" style="margin-top:12px">${[+r.delivery && `منها توصيل ${nis(r.delivery)}`, +r.discount && `خصم العروض ${nis(r.discount)}`, r.waiting && `بانتظار التأكيد أو الدفع: ${r.waiting}، غير محسوبة`, r.cancelled && `ملغاة: ${r.cancelled}، غير محسوبة`].filter(Boolean).join(" · ")}</p>${+r.debt ? `<p class="warnbox">سُلّمت ولم يُقبض ثمنها: ${nis(r.debt)}</p>` : ""}</div>
      ${!r.orders ? '<div class="card empty">لا توجد مبيعات في هذه الفترة</div>' : `${bars(r)}<div class="card"><h2>المنتجات</h2><table><tr><th>المنتج</th><th>العلب</th><th>المبيعات</th></tr>${r.products.map(p => `<tr><td>${esc(p.name)}</td><td>${p.units}</td><td>${nis(p.total)}</td></tr>`).join("")}</table>${+r.discount ? '<p class="muted" style="margin-top:8px">مبيعات المنتجات قبل خصم العروض.</p>' : ""}</div>
      <div class="two"><div class="card"><h2>الأفراد والمحلات</h2><table>${r.kinds.map(k => `<tr><td>${k.business ? "محلات" : "أفراد"}</td><td>${orders(k.orders)}</td><td>${nis(k.total)}</td><td>${share(k.total, r.total)}</td></tr>`).join("")}</table></div><div class="card"><h2>البلدات</h2><table>${r.areas.map(k => `<tr><td>${esc(k.name || "استلام ذاتي")}</td><td>${orders(k.orders)}</td><td>${nis(k.total)}</td></tr>`).join("")}</table></div></div>`}`;
  }
  function reports() {
    setTimeout(loadReport); const [a, b] = range(span);
    return `<div class="head"><h1>التقارير</h1><button class="btn o noprint" data-act="print">طباعة</button></div><div class="tabs noprint">${[["today", "اليوم"], ["week", "آخر 7 أيام"], ["month", "هذا الشهر"], ["last", "الشهر الماضي"], ["own", "فترة أخرى"]].map(([k, t]) => `<button data-span="${k}" aria-pressed="${span === k}">${t}</button>`).join("")}</div>
      ${span === "own" ? `<div class="row noprint" style="margin-bottom:14px"><label>من<input type="date" id="rfrom" value="${a}" max="${day(Date.now())}"></label><label>حتى<input type="date" id="rto" value="${b}" max="${day(Date.now())}"></label></div>` : ""}<div id="rep">${reportBody()}</div>`;
  }

  // ---- customers by phone number
  let q = "", list = null, card = "", cOrders = null, wait, cTurn = 0;
  async function loadContacts() { const my = ++cTurn; try { const l = await api().contacts(q); if (my !== cTurn) return; list = l; } catch (e) { console.error(e); if (my !== cTurn) return; list = { failed: true }; } if ($("#cl") && !card) $("#cl").innerHTML = contactList(); }
  const contactList = () => !list ? '<div class="card empty" role="status">جار التحميل…</div>' : list.failed ? old : `<div class="card ol">${list.map(c => `<button class="ct" data-card="${c.phone}"><span><b>${esc(c.shop || c.name || "بدون اسم")}</b><small dir="ltr">${c.phone}</small></span><span>${orders(c.orders)}<small>${nis(c.total)}</small></span><span class="py">${+c.debt ? `<span class="tag bad">دين ${nis(c.debt)}</span>` : ""}${c.blocked ? '<span class="tag bad">محظور</span>' : ""}${c.shop ? '<span class="tag">محل</span>' : ""}</span></button>`).join("") || `<p class="empty">${q ? "لا توجد نتيجة لهذا البحث" : "الزبائن يظهرون هنا بعد أول طلب"}</p>`}</div>${list.length === 200 ? '<p class="muted">تظهر أحدث 200 نتيجة. ابحث بالاسم أو الهاتف لتجد غيرها.</p>' : ""}`;
  function contacts() {
    if (card) { const c = list?.find?.(x => x.phone === card); if (c) return contactCard(c); card = ""; } setTimeout(loadContacts);
    return `<input id="cq" type="search" placeholder="اسم أو هاتف أو كلمة من الملاحظة" aria-label="بحث في الزبائن" value="${esc(q)}" style="margin-bottom:14px"><div id="cl">${contactList()}</div>`;
  }
  function contactCard(c) {
    const o = { phone: c.phone };
    return `<button class="lk" style="color:var(--brown)" data-more="cards">‹ كل الزبائن</button><div class="card"><div class="o-top"><h2>${esc(c.shop || c.name || "بدون اسم")}</h2><span class="py">${c.shop ? '<span class="tag">محل</span>' : ""}${c.blocked ? '<span class="tag bad">محظور</span>' : ""}</span></div>${c.shop && c.name !== c.shop ? `<p class="muted">${esc(c.name)}</p>` : ""}
      <div class="row" style="margin-top:10px"><a class="btn o" href="tel:${c.phone}" dir="ltr">${c.phone}</a><a class="btn o" target="_blank" rel="noopener" href="${esc(waLink(o))}">واتساب</a></div>
      <div class="pays t3" style="margin-top:16px"><div class="pay"><span>الطلبات</span><b class="big">${c.orders}</b>${c.cancelled ? `<small>وملغاة: ${c.cancelled}</small>` : ""}</div><div class="pay"><span>المجموع</span><b class="big">${nis(c.total)}</b></div><div class="pay"><span>دين مفتوح</span><b class="big">${nis(c.debt)}</b></div></div>
      <form id="cnote" style="margin-top:16px"><label>ملاحظة لك فقط، لا يراها الزبون<textarea name="note" maxlength="1000">${esc(c.note)}</textarea></label><div class="row" style="margin-top:10px"><button class="btn">حفظ الملاحظة</button><button type="button" class="btn ${c.blocked ? "o" : "r"}" data-block="${c.phone}">${c.blocked ? "إزالة الحظر" : "حظر الرقم"}</button></div>${c.blocked ? '<p class="muted" style="margin-top:8px">هذا الرقم لا يستطيع إرسال طلب من الموقع.</p>' : ""}</form></div>
      <div class="card"><h2>طلباته</h2><div id="co">${cardOrders()}</div></div>`;
  }
  const cardOrders = () => !cOrders ? '<p class="muted" role="status">جار التحميل…</p>' : cOrders.failed ? '<p class="muted">تعذر التحميل</p>' : cOrders.map(o => `<div class="co"><div class="o-top"><b>${o.id} · ${when(o.created_at)}</b><b>${nis(o.total)}</b></div><p>${o.items.map(i => `${esc(i.name)} ×${i.units}`).join("، ")}</p><p class="py"><span class="tag ${o.status === "cancelled" ? "bad" : o.status === "delivered" ? "ok" : ""}">${STATUS[o.status]}</span>${o.status === "cancelled" ? (o.cancel_reason ? `<span class="muted">${esc(o.cancel_reason)}</span>` : "") : `<span class="tag ${payText(o)[1]}">${payText(o)[0]}</span>`}</p></div>`).join("") || '<p class="muted">لا توجد طلبات</p>';
  async function openCard(phone) { card = phone; cOrders = null; draw(); scrollTo(0, 0); try { const l = await api().contactOrders(phone); if (card === phone) cOrders = l; } catch (e) { console.error(e); cOrders = { failed: true }; } if ($("#co")) $("#co").innerHTML = cardOrders(); }
  const saveContact = (row, msg) => run(async () => { await api().saveContact({ phone: card, ...row }); Object.assign(list.find(c => c.phone === card), row); }, msg);

  // ---- deliveries: large buttons, one hand, on the road
  const navLink = o => o.lat != null ? `https://waze.com/ul?ll=${+o.lat},${+o.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(o.address + " " + o.area_name)}&navigate=yes`, mapLink = o => o.lat != null ? `https://maps.google.com/?q=${+o.lat},${+o.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address + " " + o.area_name)}`;
  const stop = o => `<div class="card dl ${o.status === "delivered" ? "fin" : ""}"><div class="o-top"><h3>${esc(o.name)}</h3><span class="tag ${o.status === "delivered" ? "ok" : ""}">${STATUS[o.status]}</span></div><p class="ad">${esc(o.address)}${o.lat != null ? ' <span class="tag ok">موقع دقيق</span>' : ""}</p>${o.notes ? `<p class="warnbox">${esc(o.notes)}</p>` : ""}<p>${o.order_items.map(i => `${esc(i.name)}: <b>${packs(i.units, size(i.product_id))}</b>`).join("<br>")}</p>
      <p class="sum"><span>${owes(o) ? (o.status === "delivered" ? "لم يُقبض" : "للتحصيل عند التسليم") : payText(o)[0]}</span><span>${nis(o.total)}</span></p>
      ${o.status === "delivered" ? "" : `<div class="big3 noprint"><a class="btn o" href="${esc(navLink(o))}" target="_blank" rel="noopener">ملاحة</a><a class="btn o" href="tel:${esc(o.phone)}">اتصال</a><a class="btn o" href="${esc(mapLink(o))}" target="_blank" rel="noopener">خريطة</a></div>`}
      ${o.status === "out" ? `<button class="btn g wide noprint" data-deliver="${o.id}">${owes(o) ? "تم التسليم وقبض المبلغ" : "تم التسليم"}</button>${owes(o) ? `<button class="btn o wide noprint" data-deliver="${o.id}" data-nocash>سلّمت بدون قبض</button>` : ""}` : ""}</div>`;
  function deliveries(route) {
    const drv = me().role === "driver", L = S().orders.filter(o => o.fulfilment === "delivery" && (drv ? o.status !== "cancelled" : ["preparing", "ready", "out"].includes(o.status) && (!o.delivery_date || o.delivery_date === route)));
    const active = L.filter(o => o.status !== "delivered"), done = L.filter(o => o.status === "delivered"), sum = {}, by = {}, t = l => l.reduce((s, o) => s + +o.total, 0);
    active.forEach(o => { o.order_items.forEach(i => { (sum[i.name] ??= { u: 0, size: size(i.product_id) }).u += i.units; }); (by[o.area_name] ??= []).push(o); });
    const got = done.filter(o => o.payment_method !== "online" && o.payment_status === "paid" && o.paid_at >= o.delivered_at);
    return `<div class="head"><h1>قائمة التوزيع</h1><div class="row noprint">${drv ? '<button class="btn o" data-more="refresh">تحديث</button>' : `<input type="date" id="route" value="${route}" aria-label="يوم التوزيع" style="width:auto">`}<button class="btn o" data-act="print">طباعة</button></div></div>
      ${L.length ? `<div class="card"><div class="pays t3"><div class="pay"><span>بقي للتسليم</span><b class="big">${active.length}</b></div><div class="pay"><span>نقد للتحصيل</span><b class="big">${nis(t(active.filter(owes)))}</b></div>${drv ? `<div class="pay"><span>قبضت اليوم</span><b class="big">${nis(t(got))}</b></div>` : ""}</div>${active.length ? `<details ${drv ? "" : "open"}><summary>الكميات للتحميل</summary><table>${Object.entries(sum).map(([n, s]) => `<tr><td>${esc(n)}</td><td><b>${packs(s.u, s.size)}</b></td></tr>`).join("")}</table></details>` : ""}</div>
      ${Object.entries(by).map(([a, os]) => `<h2 style="margin:20px 0 10px">${esc(a)} · ${os.length}</h2>${os.map(stop).join("")}`).join("")}${done.length ? `<h2 style="margin:26px 0 10px">تم تسليمها اليوم · ${done.length}</h2>${done.map(stop).join("")}` : ""}` : `<div class="card empty">لا توجد توصيلات. ${drv ? "الطلب يظهر هنا بعد خروجه للتوصيل" : "الطلب يظهر هنا بعد نقله إلى «جاهز»"}.</div>`}`;
  }

  // ---- backup: every table, to a file on this computer
  async function backup(b) {
    const t = b.textContent; b.disabled = true; b.textContent = "جار التحضير…";
    try {
      const data = await api().backup(), n = Object.values(data).reduce((s, l) => s + l.length, 0), a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ shop: "hijazi", made_at: new Date().toISOString(), tables: data }, null, 1)], { type: "application/json" })); a.download = `hijazi-backup-${day(Date.now())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      try { if (!api().demo) localStorage.setItem("hijazi-backup", day(Date.now())); } catch (e) {} $("#blast").textContent = lastBackup(); toast(`نزلت النسخة: ${data.orders.length} طلبات، ${n} سجلات`);
    } catch (e) { console.error(e); toast("لم تكتمل النسخة، لذلك لم ينزل ملف. حاول مرة أخرى", true); }
    b.disabled = false; b.textContent = t;
  }
  const lastBackup = () => { let d = ""; try { d = localStorage.getItem("hijazi-backup"); } catch (e) {} return d ? `آخر نسخة من هذا الجهاز: ${dmy(d)}` : "لم تنزل نسخة من هذا الجهاز بعد"; };
  const backupCard = () => `<div class="card"><h2>نسخة احتياطية</h2><p class="muted">ملف فيه كل الطلبات والزبائن والمنتجات والأسعار. يفضل مرة في الأسبوع. الملف يحتوي على تفاصيل الزبائن، احفظه في مكان آمن ولا ترسله لأحد. الصور لا تدخل في الملف.</p><div class="row" style="margin-top:12px"><button class="btn" data-more="backup">تنزيل نسخة احتياطية</button><span class="muted" id="blast">${lastBackup()}</span></div></div>`;

  root.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.span) { span = d.span; rep = null; draw(); $(`[data-span="${span}"]`)?.focus({ preventScroll: true }); } else if (d.card) openCard(d.card); else if (d.block) { const c = list.find(x => x.phone === d.block); if (c.blocked || twice(b)) saveContact({ blocked: !c.blocked, note: $("#cnote").note.value.trim() }, c.blocked ? "أزيل الحظر" : "تم حظر الرقم"); }
    else if (d.more === "again") { list = rep = null; draw(); } else if (d.more === "cards") { card = ""; draw(); $("#cq")?.focus({ preventScroll: true }); } else if (d.more === "backup") backup(b); else if (d.more === "refresh") run(async () => {}, "تم التحديث");
  });
  root.addEventListener("input", e => { if (e.target.id === "cq") { q = e.target.value.trim(); clearTimeout(wait); wait = setTimeout(loadContacts, 250); } });
  root.addEventListener("change", e => { if (e.target.id === "rfrom" || e.target.id === "rto") { if (!e.target.value) return; from = $("#rfrom").value; to = $("#rto").value; if (from > to) { if (e.target.id === "rfrom") to = from; else from = to; $("#rfrom").value = from; $("#rto").value = to; } loadReport(); } });
  root.addEventListener("submit", e => { if (e.target.id === "cnote") { e.preventDefault(); saveContact({ note: e.target.note.value.trim() }, "حفظت الملاحظة"); } });
  return { reports, contacts, deliveries, backupCard, mapLink, openCard, find: async p => { q = ""; list = await api().contacts(p); if (!list.some(c => c.phone === p)) throw Error("no_card"); }, reset: () => { card = ""; list = cOrders = rep = null; q = ""; } };
};
