// Data access. Live = Supabase; demo = sample data in memory, nothing is saved.
(() => {
  const KEYS = { products: "id", price_tiers: "id", areas: "id", customers: "id", customer_prices: "id", orders: "id", settings: "id", promotions: "id" };
  const ok = r => { if (r.error) throw r.error; return r.data; };

  function live() {
    const sb = supabase.createClient(HIJAZI.url, HIJAZI.key);
    return {
      async session() { const { data } = await sb.auth.getSession(); if (!data.session) return null; return { role: ok(await sb.rpc("claim_staff")), email: data.session.user.email }; },
      async login(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      logout: () => sb.auth.signOut(),
      async list(t) {
        if (t === "orders") return ok(await sb.from("orders").select("*,order_items(*)").order("created_at", { ascending: false }).limit(1000));
        if (t === "promotions") return ok(await sb.from(t).select("*,promotion_products(product_id)")).map(({ promotion_products: l, ...p }) => ({ ...p, products: l.map(x => x.product_id) }));
        return ok(await sb.from(t).select("*"));
      },
      async insert(t, row) { return ok(await sb.from(t).insert(row).select())[0]; },
      async update(t, id, row) { const d = ok(await sb.from(t).update(row).eq(KEYS[t], id).select()); if (!d.length) throw Error("not_allowed"); return d[0]; },
      async remove(t, id) { const d = ok(await sb.from(t).delete().eq(KEYS[t], id).select()); if (!d.length) throw Error("not_allowed"); },
      async saveTiers(product, audience, tiers) { ok(await sb.rpc("save_tiers", { product, audience, tiers })); },
      async savePromotion(promo) { return ok(await sb.rpc("save_promotion", { promo })); },
      async quote(items, customer, all) { return ok(await sb.rpc("preview_quote", { items, customer: customer || null, all_promos: !!all })); },
      async delivered(id, cash) { ok(await sb.rpc("driver_delivered", { order_id: id, cash_received: cash })); },
      async upload(file) {
        const ext = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" }[file.type]; if (!ext) throw Error("bad_image");
        const path = crypto.randomUUID() + "." + ext; ok(await sb.storage.from("products").upload(path, file, { contentType: file.type }));
        return sb.storage.from("products").getPublicUrl(path).data.publicUrl;
      }
    };
  }

  // Demo only: the same calculation as private.quote() in the database, in agorot. The live panel asks the server.
  function demoQuote(D, items, biz, cust, all) {
    const ag = x => Math.round(x * 100), aud = biz ? "business" : "private", today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
    const L = items.filter(i => i.units > 0).map(i => ({ p: D.products.find(p => p.id === i.id), n: i.units })).sort((a, b) => a.p.sort - b.p.sort || (a.p.id < b.p.id ? -1 : 1));
    if (!L.length || biz && L.some(l => l.n % l.p.pack_size)) return null;
    for (const l of L) {
      const by = t => t.product_id === l.p.id, tier = D.price_tiers.filter(t => by(t) && t.audience === aud), own = biz && cust ? D.customer_prices.filter(t => t.customer_id === cust) : [], mine = own.filter(by), all1 = own.filter(t => t.product_id == null);
      const at = (list, u) => list.filter(t => t.min_units <= u).sort((a, b) => b.min_units - a.min_units)[0];
      l.price = u => ag((at(mine, u) || at(all1, u) || at(tier, u) || l.p).unit_price);
      l.steps = [...new Set([...tier, ...mine].map(t => t.min_units))];
    }
    const reg = r => r.reduce((s, u, i) => s + (u ? u * L[i].price(u) : 0), 0), n = L.map(l => l.n);
    const J = [...D.promotions].sort((a, b) => a.id - b.id).filter(p => ["both", aud].includes(p.audience) && (all || p.active && (!p.starts_on || p.starts_on <= today) && (!p.ends_on || p.ends_on >= today))).map(p => ({
      p, q: p.qty, t: p.total_price == null ? null : ag(p.total_price),
      uc: L.map(l => !p.products.includes(l.p.id) ? null : p.total_price == null ? Math.round(ag(l.p.unit_price) * (10000 - ag(p.percent)) / 10000) : ag(p.total_price) / p.qty)
    })).filter(j => L.reduce((s, l, i) => s + (j.uc[i] == null ? 0 : l.n), 0) >= j.q);
    const regular = reg(n); let best = regular, bestK = J.map(() => 0);
    // Ways to fill a promotion: as is; keep part of one product (on its own tier); keep all of it; or take it first.
    const at = (j, f) => L.flatMap((l, i) => j.uc[i] == null ? [] : f(l, i));
    const keepsOf = (j, r) => [null, ...at(j, (l, i) => l.steps.filter(u => u > 1 && u < r[i]).sort((a, c) => c - a).map(u => [i, u])), ...at(j, (l, i) => r[i] ? [[i, r[i]]] : []), ...at(j, (l, i) => r[i] ? [[i, 0]] : [])];
    const starts = [null, ...(J.length > 1 ? J.flatMap((j, x) => (J.length > 4 ? [null] : keepsOf(j, n)).flatMap(kp => [0, 1].map(one => [x, kp, one]))) : [])];
    for (const start of starts) {
      let r = n, spent = 0, cur = regular; const K = J.map(() => 0);
      for (let round = 0; round < J.length * 2; round++) {
        const forced = round === 0 && start; let b = null;
        J.forEach((j, x) => {
          if (forced && x !== start[0]) return;
          const keep = forced ? [start[1]] : keepsOf(j, r);
          for (const kp of keep) {
          const others = i => J.filter(o => o.uc[i] != null).length, a = [...r]; if (kp) a[kp[0]] -= kp[1];
          const ord = L.map((_, i) => i).filter(i => a[i] > 0 && j.uc[i] != null).map(i => [i, L[i].price(r[i]) - j.uc[i]]).sort((a, c) => (kp && !kp[1] ? (c[0] === kp[0]) - (a[0] === kp[0]) : 0) || c[1] - a[1] || others(a[0]) - others(c[0]) || a[0] - c[0]).map(o => o[0]);
          const max = Math.floor(ord.reduce((s, i) => s + a[i], 0) / j.q); if (max < 1) continue;
          const ks = new Set([max]); let cum = 0;
          for (const i of ord) { for (const t of [0, 1, ...L[i].steps]) if (t <= a[i]) { const m = Math.floor((cum + a[i] - t) / j.q); ks.add(m); ks.add(m + 1); } cum += a[i]; }
          for (const k of [...ks].filter(k => k >= 1 && k <= max && (!forced || !start[2] || k === 1)).sort((a, c) => a - c)) {
            const rr = [...r]; let need = k * j.q, cost = spent + (j.t ?? 0) * k;
            for (const i of ord) { const m = Math.min(a[i], need); rr[i] -= m; need -= m; if (j.t == null) cost += m * j.uc[i]; }
            const total = cost + reg(rr); if (!b || total < b.total) b = { total, rr, cost, x, k };
          }
          }
        });
        if (!b || b.total >= cur && !forced) break;
        r = b.rr; spent = b.cost; cur = b.total; K[b.x] += b.k;
        if (cur < best) { best = cur; bestK = [...K]; }
      }
    }
    return { items: L.map(l => ({ id: l.p.id, name: l.p.name, units: l.n, unit_price: l.price(l.n) / 100, line_total: l.price(l.n) * l.n / 100 })), regular: regular / 100, discount: (regular - best) / 100, subtotal: best / 100, promotions: J.map((j, i) => ({ id: j.p.id, name: j.p.name, times: bestK[i] })).filter(p => p.times) };
  }
  window.demoQuote = demoQuote;

  function demo() {
    const now = Date.now(), at = h => new Date(now - h * 36e5).toISOString();
    const P = [["balls", "كرات تمريتي – سمسم بالطحينة"], ["special", "تمريتي سبيشل"], ["brown", "معمولستا – معمول القمح الأسمر بالتمر"], ["white", "معمولستا – معمول القمح الأبيض بالتمر"]];
    const D = {
      products: P.map(([id, name], i) => ({ id, name, description: "", tags: [], img: `img/${id}.webp`, unit_price: 30, pack_size: 12, available: true, active: true, sort: i + 1 })),
      price_tiers: [], customer_prices: [], promotions: [],
      areas: [{ id: 1, name: "طمرة", fee: null, delivery_days: [], active: true, sort: 1 }, { id: 2, name: "كابول", fee: 25, delivery_days: [], active: true, sort: 2 }],
      customers: [{ id: "c1", business_name: "محل تجريبي أ", contact_name: "", phone: "0500000001", area_id: 2, address: "", status: "approved", created_at: at(90) }, { id: "c2", business_name: "محل تجريبي ب", contact_name: "", phone: "0500000002", area_id: 1, address: "", status: "pending", created_at: at(2) }],
      settings: [{ id: true, notice_on: false, notice_text: "بسبب الإقبال الكبير، قد يستغرق وصول طلبك وقتا أطول من المعتاد. شكرا لصبركم.", accepting_orders: true, free_delivery_from: null, whatsapp: "972525243100", orders_email: "", prices_include_vat: true }],
      orders: []
    };
    const add = (id, name, cust, f, area, pay, paid, status, h, lines) => {
      const items = lines.map(([p, u], i) => ({ id: id * 10 + i, order_id: id, product_id: p, name: P.find(x => x[0] === p)[1], units: u, unit_price: 30, line_total: 30 * u }));
      const sub = items.reduce((s, x) => s + x.line_total, 0), fee = f === "delivery" ? 25 : 0;
      D.orders.push({ id, customer_id: cust, name, phone: "050000000" + (id % 10), fulfilment: f, area_id: area ? 2 : null, area_name: area, address: area ? "عنوان تجريبي" : "", notes: "", payment_method: pay, payment_status: paid, status, subtotal: sub, delivery_fee: fee, total: sub + fee, delivery_date: null, created_at: at(h), discount: 0, promotions: [], order_items: items });
    };
    add(1004, "زبون تجريبي 1", null, "delivery", "كابول", "online", "unpaid", "new", .5, [["balls", 3]]);
    add(1003, "محل تجريبي أ", "c1", "delivery", "كابول", "cash", "unpaid", "new", 3, [["balls", 24], ["white", 12]]);
    add(1002, "زبون تجريبي 2", null, "pickup", "", "online", "paid", "preparing", 6, [["special", 2], ["brown", 1]]);
    add(1001, "زبون تجريبي 3", null, "delivery", "كابول", "online", "paid", "out", 20, [["brown", 14]]);
    let n = 5000; const c = x => JSON.parse(JSON.stringify(x));
    return {
      demo: true, session: async () => ({ role: "admin", email: "" }), login: async () => {}, logout: async () => {},
      list: async t => c(D[t]),
      insert: async (t, r) => { const x = { id: ++n, created_at: at(0), ...r }; D[t].push(x); return c(x); },
      update: async (t, id, r) => c(Object.assign(D[t].find(x => x.id === id), r)),
      remove: async (t, id) => { D[t] = D[t].filter(x => x.id !== id); },
      saveTiers: async (p, a, l) => { D.price_tiers = [...D.price_tiers.filter(t => t.product_id !== p || t.audience !== a), ...l.map(t => ({ id: ++n, product_id: p, audience: a, min_units: t.from, unit_price: t.price }))]; },
      savePromotion: async r => { const old = D.promotions.find(x => x.id === r.id); if (old) Object.assign(old, c(r)); else D.promotions.push({ ...c(r), id: ++n }); },
      quote: async (items, cust, all) => ({ private: demoQuote(D, items, false, null, all), business: demoQuote(D, items, true, cust, all) }),
      delivered: async (id, cash) => { const o = D.orders.find(x => x.id === id); o.status = "delivered"; if (cash && o.payment_method === "cash") o.payment_status = "paid"; },
      upload: async f => URL.createObjectURL(f)
    };
  }
  window.openData = isDemo => isDemo ? demo() : live();
})();
