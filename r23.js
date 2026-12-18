// ======================================================================
//  r23.js — round 24 (2.26)
//  N36 project bolts / fasteners: "ready for shipping" only for what the store actually received for the project
//      (on a fasteners PO, QC accepted), never more than received; no PR → blocked. The bolts leave the store stock
//      when they are marked ready (they go to the shipping area). Production and PM get a notice when bolts arrive.
//  N36+ every purchase request takes the free stock into account: a matching stock item is deducted from the
//      quantity to buy automatically (the "undo" link stays).
// ======================================================================
const boltKey = t => { const s = String(t || '').toUpperCase(); const m = s.match(/M\s*(\d+(?:\.\d+)?)\s*[X×*]\s*(\d+(?:\.\d+)?)(?!\d)(?=\s|$|[^.\d]|\.\D)/) || s.replace(/\s+/g, '').match(/M(\d+(?:\.\d+)?)[X×*](\d+)/); if (!m) return null;
  const g = (s.match(/(4\.6|5\.6|8\.8|10\.9|12\.9)/) || [])[1] || ''; return `M${m[1]}x${m[2]}${g ? ' ' + g : ''}`; };
async function boltAvail(pno) {
  const pos = await fetchAll(() => S.sb.from('purchase_orders').select('id,category,status').eq('project_no', pno)).catch(() => []);
  const fp = pos.filter(p => p.category === 'fasteners' && p.status !== 'cancelled').map(p => p.id);
  const prs = await fetchAll(() => S.sb.from('purchase_requests').select('id').eq('project_no', pno).eq('category', 'fasteners').neq('status', 'cancelled')).catch(() => []);
  const prl = prs.length ? await fetchAll(() => S.sb.from('pr_lines').select('descr,item,code,attrs').in('pr_id', prs.map(p => p.id))).catch(() => []) : [];
  const pol = fp.length ? await fetchAll(() => S.sb.from('po_lines').select('id,po_id,descr,code').in('po_id', fp)).catch(() => []) : [];
  const mv = pol.length ? await fetchAll(() => S.sb.from('movements').select('po_line_id,qty_in,descr,code').in('po_line_id', pol.map(l => l.id))).catch(() => []) : [];
  // 2.33 (N67): what the storekeeper transferred from RAFCO stock to the project counts as "in the store" too
  const tr = await fetchAll(() => S.sb.from('movements').select('qty_in,descr,code,note,mv_date').eq('project_no', pno).eq('voucher', 'اضافه').is('po_line_id', null).like('note', '%ستوك رافكو%')).catch(() => []);
  const srcs = {}; const addSrc = (k, t) => { (srcs[k] = srcs[k] || new Set()).add(t); };
  const pos2 = fp.length ? await fetchAll(() => S.sb.from('purchase_orders').select('id,po_no').in('id', fp)).catch(() => []) : [];
  const got = {}, asked = new Set();
  prl.forEach(l => { const k = boltKey(`${l.descr || ''} ${l.item || ''} ${l.code || ''} ${JSON.stringify(l.attrs || {})}`); if (k) asked.add(k); });
  pol.forEach(l => { const k = boltKey(`${l.descr || ''} ${l.code || ''}`); if (k) asked.add(k); });
  mv.forEach(m => { const l = pol.find(x => x.id === m.po_line_id); const k = boltKey(`${l?.descr || m.descr || ''} ${l?.code || m.code || ''}`); if (k) { got[k] = (got[k] || 0) + nz(m.qty_in);
    const po = pos2.find(p => p.id === (pol.find(x => x.id === m.po_line_id) || {}).po_id); addSrc(k, '📦 ' + L('من أمر الشراء', 'From PO') + (po?.po_no ? ' ' + po.po_no : '')); } });
  tr.forEach(m => { const k = boltKey(`${m.descr || ''} ${m.code || ''}`); if (k) { got[k] = (got[k] || 0) + nz(m.qty_in); asked.add(k); addSrc(k, '📦 ' + L('من ستوك رافكو', 'From RAFCO stock')); } });
  return { got, asked, any: prs.length > 0 || tr.length > 0, srcs };
}
{ const base = fabBolts; fabBolts = async function (pno, B, again) { await base(pno, B, again);
    const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('kind', 'bolt').eq('approved', true)).catch(() => []); if (!items.length) return;
    const A = await boltAvail(pno), used = {};
    items.filter(i => i.ready_ship).forEach(i => { const k = boltKey(`${i.mark} ${i.description || ''}`); if (k) used[k] = (used[k] || 0) + nz(i.qty); });
    const left = k => nz(A.got[k]) - nz(used[k]);
    $$('input[data-id]', B).forEach(c => { const it = items.find(i => i.id === Number(c.dataset.id)); if (!it) return; const k = boltKey(`${it.mark} ${it.description || ''}`), td = c.closest('tr').lastElementChild;
      let why = ''; if (!k) why = A.any ? '' : `⛔ ${L('مفيش طلب شراء مسامير للمشروع', 'No fasteners purchase request')}`; else if (!A.asked.has(k)) why = `⛔ ${L('مفيش طلب شراء', 'No purchase request')}`; else if (left(k) < nz(it.qty) - 1e-9) why = left(k) > 0 ? `⏳ ${L('وصل المخزن', 'In store')} ${fmt(left(k))} ${L('بس', 'only')}` : `⏳ ${L('لسه ما وصلتش المخزن', 'Not in the store yet')}`;
      if (why) { c.disabled = true; c.checked = false; c.title = why; td.insertAdjacentHTML('beforeend', ` <span class="pill out">${why}</span>`); }
      else if (k) td.insertAdjacentHTML('beforeend', ` <span class="pill in">📦 ${L('موجود في المخزن', 'In store')}</span>${[...(A.srcs?.[k] || [])].map(t => ` <span class="pill gray">${esc(t)}</span>`).join('')}`); });
    const all = $('#fb-all', B); if (all) all.onchange = () => $$('input[data-id]:not(:disabled)', B).forEach(x => { x.checked = all.checked; });
    const btn = $('#fb-ship', B); if (!btn) return;
    btn.onclick = async () => { const ids = $$('input[data-id]:checked:not(:disabled)', B).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد البولتس اللي وصلت المخزن', 'Select bolts that are in the store'), true);
      const sel = items.filter(i => ids.includes(i.id)), need = {}; sel.forEach(i => { const k = boltKey(`${i.mark} ${i.description || ''}`); if (k) need[k] = (need[k] || 0) + nz(i.qty); });
      const over = Object.entries(need).filter(([k, q]) => q > left(k) + 1e-9); if (over.length) return toast(`${L('أكتر من اللي وصل المخزن', 'More than received')}: ${over.map(([k, q]) => `${k} (${fmt(q)} / ${fmt(left(k))})`).join('، ')}`, true);
      try { const { error } = await S.sb.from('fab_items').update({ ready_ship: true, ready_at: new Date().toISOString(), location: 'store' }).in('id', ids); if (error) throw error;
        // out of the store stock to the shipping area
        await S.sb.from('movements').insert(sel.map(i => ({ mv_date: today(), voucher: 'صرف', project_no: pno, code: i.profile || null, descr: `${i.mark} ${i.description || ''}`.trim(), qty_in: 0, qty_out: nz(i.qty), qty_ret: 0, store: 'RAFCO ALJUBAIL', note: L('بولتس للشحن', 'bolts to shipping') })));
        await logEvent({ pcode: pno }, 'note', `🔩 ${sel.length} ${L('بند بولتس جاهز للشحن (من المخزن)', 'bolt lines ready to ship (from the store)')} (${myName()})`);
        toast(L('البولتس جاهزة — هتظهر في طلب الشحن وفي الدليفري نوت ✔', 'Bolts ready — they show in the shipping request and on the DN ✔')); again(); } catch (e) { fail(e); } }; }; }
// notice when a fasteners delivery is accepted into the store
{ const base = poRecvExtras; poRecvExtras = async function (p, pr, rows, site) { await base(p, pr, rows, site);
    if ((p.category || pr?.category) === 'fasteners' && p.project_no) await notify(['fabrication', 'dept:fabrication', 'pm'], `🔩 ${p.project_no} — ${p.po_no}: ${L('بولتس المشروع وصلت المخزن — اطلب شحنها', 'the project bolts are in the store — request their shipping')}`, { project_no: p.project_no, kind: 'fab' }); }; }

// every PR: a matching stock item is taken automatically (once per line; "undo" keeps it undone)
{ const base = prStockHint; prStockHint = function (cat, l, c, ...a) {
    try { if (nz(l.qty) && !nz(l.store_qty) && !l._autoStk) { const { exact } = prStockMatch(cat, l, c); const n = exact ? Math.min(nz(exact.rafco_balance), nz(l.qty)) : 0;
        if (n > 0) { l.store_qty = n; l._stk = exact; } l._autoStk = true; } } catch (e) { /* */ }
    return base(cat, l, c, ...a); }; }
