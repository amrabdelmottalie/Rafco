/* RAFCO ERP 2.0 — round 4, part E: purchase request chooser (paint, equipment specs, apartment rental), installation equipment & daily log (note 12),
   daily labour dues (note 17), apartment rental → HR housing (note 22), Fleet module & transport requests (notes 26, 27). */
'use strict';
MODULES.fleet = { ar: 'التحركات', en: 'Fleet', ico: '🚚', color: '#9a3412', roles: ['fleet', 'storekeeper', 'pm', 'installation', 'fabrication'], soon: [] };
{ const ent = Object.entries(MODULES); for (const k of Object.keys(MODULES)) delete MODULES[k];   // order: … installation, QA, store, maintenance, fleet, procurement …
  const order = ['sales', 'eng', 'pm', 'qa', 'fab', 'inst', 'store', 'mnt', 'fleet', 'proc', 'hr', 'pc', 'acc'];
  order.forEach(k => { const e = ent.find(x => x[0] === k); if (e) MODULES[k] = e[1]; }); ent.forEach(([k, v]) => { if (!MODULES[k]) MODULES[k] = v; }); }
Object.assign(PRC, { apartment: { ar: 'تأجير شقة', en: 'Apartment rental', ico: '🏠', tag: 'Apartment' }, vehicle_rent: { ar: 'تأجير عربية نقل', en: 'Vehicle rental', ico: '🚛', tag: 'Vehicle rent' } });
Object.assign(PR_COLS, { apartment: [['item', 'Item'], ['spec', 'Details'], ['unit', 'Unit', ['month', 'set']], ['qty', 'Qty']], vehicle_rent: [['item', 'Vehicle'], ['spec', 'Details'], ['unit', 'Unit', ['day', 'trip']], ['qty', 'Qty']] });
const EQ_SPEC = { 'Mobile crane': { k: 'ton', t: L('الحمولة (طن)', 'Capacity (t)'), o: [25, 50, 70, 100, 150, 200, 300, 500] }, 'Man lift': { k: 'h', t: L('الارتفاع (م)', 'Height (m)'), o: [10, 12, 16, 20, 26, 30, 40, 45, 60] },
  'Scissor lift': { k: 'h', t: L('الارتفاع (م)', 'Height (m)'), o: [6, 8, 10, 12, 14, 16, 18] }, Scaffolding: { k: 'scaf', t: L('الارتفاع (م)', 'Height (m)'), o: [3, 6, 9, 12, 15, 20] } };

// ======================================================================
//  E1. purchase request chooser — what each department can raise
// ======================================================================
prChooser = function (dept, project, opt = {}) {
  const site = dept === 'installation' || opt.site, eng = ['design', 'detailing'].includes(dept);
  const cats = Object.entries(PRC).filter(([k]) => (site || !['equipment', 'tools', 'material', 'apartment'].includes(k)) && (eng || k !== 'paint') && k !== 'vehicle_rent');
  const m = modal({ title: `${L('طلب شراء جديد — اختار النوع', 'New purchase request — choose the type')}${site ? ' — ' + L('للموقع', 'for site') : ''}`, body: `<div class="pr-cats">
      ${cats.map(([k, c]) => `<a data-c="${k}"><span class="i">${c.ico}</span><b>${c.en}</b><span>${c.ar}</span></a>`).join('')}</div>
      <div id="prc-sub" style="display:none"><h3 class="sec">Sheeting</h3><div class="pr-cats">${Object.entries(SHEET_SUB).map(([k, [en, ar]]) => `<a data-s="${k}"><b>${en}</b><span>${ar}</span></a>`).join('')}
        <a data-s="tekla" class="tekla"><span class="i">⬆</span><b>${L('رفع إكسل تكلا', 'Upload Tekla Excel')}</b><span>${L('يقرا الساندويتش والميتال ديك والكوريجيتد أوتوماتيك', 'reads sandwich / metal deck / corrugated automatically')}</span></a></div></div>
      ${site ? `<p class="muted">${L('طلبات الموقع بتنزل على مخزن الموقع مباشرة، والعِدد والمعدات بتتسجل عهدة.', 'Site requests are delivered to the site store; tools and equipment are recorded as custody.')}</p>` : ''}` });
  const base = { dept, project_no: project, deliver_to: site ? 'site' : undefined };
  $$('[data-c]', m.el).forEach(a => a.onclick = async () => { const c = a.dataset.c; if (c === 'sheeting') { $('#prc-sub', m.el).style.display = ''; return; } m.close();
    if (c === 'equipment') return equipmentPR(base);
    if (c === 'paint') return paintPR(dept, project);
    if (c === 'apartment') return apartmentPR(base);
    prStockLoad(); prForm({ ...base, category: c }); });
  $$('[data-s]', m.el).forEach(a => a.onclick = () => { m.close(); a.dataset.s === 'tekla' ? teklaSheetingImport(dept, project) : prForm({ ...base, category: 'sheeting', sub: a.dataset.s, deliver_to: 'site' }); });
};
async function equipmentPR(base) {
  await miscLookups(); const types = [...new Set([...Object.keys(EQ_SPEC), ...mlk('equip_type')])];
  const m = modal({ wide: true, title: `🏗 ${L('طلب معدّة للموقع', 'Equipment for site')}`, body: `<div class="form-grid">
      <div class="field"><label>${L('المعدّة', 'Equipment')}</label><input id="eq-t" list="dl-eq" value="Mobile crane">${datalist('dl-eq', types)}</div>
      <div class="field" id="eq-sp1"></div><div class="field" id="eq-sp2"></div>
      <div class="field"><label>${L('العدد', 'Qty')}</label><input type="number" id="eq-q" value="1"></div>
      <div class="field"><label>${L('شراء ولا إيجار', 'Buy or rent')}</label><select id="eq-r"><option value="1">${L('إيجار', 'Rent')}</option><option value="0">${L('شراء', 'Buy')}</option></select></div>
      <div class="field"><label>${L('مدة الإيجار (يوم)', 'Rent period (days)')}</label><input type="number" id="eq-d"></div>
      <div class="field span2"><label>${L('مواصفات إضافية', 'More specifications')}</label><input id="eq-x" placeholder="${L('مثلاً: مع سواق، بوم 40م، …', 'e.g. with operator, 40 m boom…')}"></div></div>
      <p class="muted">${L('لو المعدّة مش في القايمة اكتب اسمها وهتتحفظ للمرة الجاية.', 'If the equipment is not listed, type its name — it is saved for next time.')}</p>`, foot: `<button class="btn green" id="eq-ok">${L('كمّل طلب الشراء ›', 'Continue to the PR ›')}</button>` });
  const spec = () => { const t = $('#eq-t', m.el).value.trim(), s = EQ_SPEC[t];
    $('#eq-sp1', m.el).innerHTML = s ? `<label>${s.t}</label><input id="eq-v" list="dl-eqv" type="number">${datalist('dl-eqv', s.o.map(String))}` : `<label>${L('المواصفة', 'Spec')}</label><input id="eq-v">`;
    $('#eq-sp2', m.el).innerHTML = s?.k === 'scaf' ? `<label>${L('متر طولي', 'Linear metres')}</label><input id="eq-lm" type="number">` : ''; };
  $('#eq-t', m.el).oninput = spec; spec();
  $('#eq-ok', m.el).onclick = async () => { const t = $('#eq-t', m.el).value.trim(), s = EQ_SPEC[t], v = $('#eq-v', m.el)?.value.trim(), lm = $('#eq-lm', m.el)?.value.trim(), rent = $('#eq-r', m.el).value === '1', d = Number($('#eq-d', m.el).value) || null;
    if (!t) return toast(L('اكتب المعدّة', 'Enter the equipment'), true); if (rent && !d) return toast(L('اكتب مدة الإيجار', 'Enter the rent period'), true);
    const specTxt = [s?.k === 'ton' && v ? `${v} ton` : s?.k === 'h' && v ? `${v} m height` : s?.k === 'scaf' && v ? `${v} m height` : v, lm ? `${lm} linear m` : '', $('#eq-x', m.el).value.trim()].filter(Boolean).join(' — ');
    if (!EQ_SPEC[t] && !mlk('equip_type').includes(t)) { await S.sb.from('misc_lookups').insert({ kind: 'equip_type', name: t }).then(() => {}, () => {}); S._mlk = null; }
    m.close(); prForm({ ...base, category: 'equipment', rent, rent_days: rent ? d : null, spec: { type: t, value: v || null, linear_m: lm || null } }, [{ item: t, spec: specTxt, unit: rent ? 'DAY' : 'PCS', qty: String(rent ? nz($('#eq-q', m.el).value) * d : nz($('#eq-q', m.el).value)) }]); };
}
function apartmentPR(base) {
  const m = modal({ title: `🏠 ${L('طلب تأجير شقة', 'Apartment rental request')}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('المشروع', 'Project')}</label><select id="ap-p">${projOptions(base.project_no || '', false)}</select></div>
      <div class="field"><label>${L('المدينة / المنطقة', 'City / area')}</label><input id="ap-c"></div><div class="field"><label>${L('عدد الأفراد', 'Persons')}</label><input type="number" id="ap-n"></div>
      <div class="field"><label>${L('عدد الغرف', 'Rooms')}</label><input type="number" id="ap-r"></div><div class="field"><label>${L('من تاريخ', 'From')}</label><input type="date" id="ap-f"></div>
      <div class="field"><label>${L('المدة (شهور)', 'Period (months)')}</label><input type="number" id="ap-m" value="12"></div>
      <div class="field"><label>${L('الدفع', 'Payment')}</label><select id="ap-e"><option value="monthly">${L('شهري', 'Monthly')}</option><option value="quarterly">${L('ربع سنوي', 'Quarterly')}</option><option value="semi">${L('نص سنوي', 'Semi-annual')}</option><option value="annual">${L('سنوي', 'Annual')}</option></select></div>
      <div class="field"><label>${L('الميزانية / شهر', 'Budget / month')}</label><input type="number" id="ap-b"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ap-x"></div></div>`,
    foot: `<button class="btn green" id="ap-ok">📤 ${L('إرسال للمشتريات', 'Send to procurement')}</button>` });
  $('#ap-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim(), pno = g('ap-p'); if (!pno || !g('ap-c') || !g('ap-f')) return toast(L('اختار المشروع واكتب المكان والتاريخ', 'Choose the project, place and date'), true);
    const sp = { city: g('ap-c'), persons: Number(g('ap-n')) || null, rooms: Number(g('ap-r')) || null, from: g('ap-f'), months: Number(g('ap-m')) || 12, pay_every: g('ap-e'), budget: Number(g('ap-b')) || null, notes: g('ap-x') || null };
    try { const pr = await savePR({ project_no: pno, category: 'apartment', dept: 'installation', deliver_to: 'site', required_date: sp.from, note: `${L('شقة', 'Apartment')} — ${sp.city}`, spec: sp, status: 'submitted' },
        [{ l: { item: 'Apartment rental', spec: `${sp.city} — ${sp.persons || ''} ${L('فرد', 'persons')} — ${sp.rooms || ''} ${L('غرف', 'rooms')} — ${sp.months} ${L('شهر', 'months')} — ${sp.pay_every}`, unit: 'month', qty: String(sp.months) }, c: { descr: 'Apartment rental' } }]);
      m.close(); toast(`${pr.pr_no} ✔ ${L('اتبعت للمشتريات', 'sent to procurement')}`); refreshInbox(); } catch (e) { fail(e); } };
}

// ======================================================================
//  E2. receiving rentals: apartments → HR housing; equipment → project equipment; vehicles → fleet
// ======================================================================
{ const base = receivePo; receivePo = async function (p, lines) {
    const { data: pr } = p.pr_id ? await S.sb.from('purchase_requests').select('*').eq('id', p.pr_id).maybeSingle() : { data: null }; const cat = p.category || pr?.category;
    if (cat === 'apartment' || cat === 'vehicle_rent') return rentalReceive(p, pr, cat);
    await base(p, lines);
    if (cat === 'equipment' && p.deliver_to === 'site') { const { data: p2 } = await S.sb.from('purchase_orders').select('received_at').eq('id', p.id).maybeSingle(); if (!p2?.received_at) return;
      const ex = await fetchAll(() => S.sb.from('site_equipment').select('id').eq('po_id', p.id)).catch(() => []); if (ex.length) return;
      await S.sb.from('site_equipment').insert(lines.map(l => ({ project_no: p.project_no, name: l.descr || l.code || 'Equipment', spec: l.attrs?.spec || null, supplier: p.supplier_name || null, own: !p.rent,
        day_rate: p.rent ? Math.round(nz(l.unit_price) * 100) / 100 || null : null, from_date: today(), po_id: p.id, active: true }))); } }; }
async function rentalReceive(p, pr, cat) {
  const sp = pr?.spec || {};
  const m = modal({ title: `✔ ${L('استلام', 'Receive')} — ${p.po_no} — ${cat === 'apartment' ? L('شقة', 'apartment') : L('عربية إيجار', 'rented vehicle')}`, body: `<div class="form-grid">
      ${cat === 'apartment' ? `<div class="field span2"><label>${L('اسم السكن', 'Housing name')} *</label><input id="rr-n" value="${esc((sp.city || '') + ' — ' + (p.project_no || ''))}"></div><div class="field span2"><label>${L('العنوان', 'Address')}</label><input id="rr-a"></div>
        <div class="field"><label>${L('السعة (أفراد)', 'Capacity')}</label><input type="number" id="rr-c" value="${esc(sp.persons || '')}"></div><div class="field"><label>${L('بداية العقد', 'Lease start')}</label><input type="date" id="rr-s" value="${esc(sp.from || today())}"></div>
        <div class="field"><label>${L('نهاية العقد', 'Lease end')}</label><input type="date" id="rr-e"></div><div class="field"><label>${L('عقد الإيجار', 'Lease contract')}</label><input type="file" id="rr-f"></div>`
      : `<div class="field"><label>${L('رقم اللوحة', 'Plate no.')} *</label><input id="rr-n"></div><div class="field"><label>${L('اسم السواق', 'Driver name')}</label><input id="rr-d"></div><div class="field"><label>${L('رقم السواق', 'Driver phone')}</label><input id="rr-ph"></div>`}</div>`,
    foot: `<button class="btn green" id="rr-ok">✔ ${L('تأكيد الاستلام', 'Confirm receipt')}</button>` });
  $('#rr-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el)?.value.trim() || null; if (!g('rr-n')) return toast(L('كمّل البيانات', 'Complete the data'), true);
    try { await S.sb.from('purchase_orders').update({ received_at: new Date().toISOString(), received_by_name: myName() }).eq('id', p.id);
      if (cat === 'apartment') { const months = { monthly: 1, quarterly: 3, semi: 6, annual: 12 }; let end = g('rr-e'); if (!end && sp.months) { const d = new Date(g('rr-s')); d.setMonth(d.getMonth() + Number(sp.months)); d.setDate(d.getDate() - 1); end = d.toISOString().slice(0, 10); }
        const { data: h, error } = await S.sb.from('housings').insert({ name: g('rr-n'), kind: 'apartment', address: g('rr-a'), capacity: Number(g('rr-c')) || null, landlord: p.supplier_name || null, rent: nz(p.total) / Math.max(1, nz(sp.months) || 1), pay_every: sp.pay_every || 'monthly', lease_start: g('rr-s'), lease_end: end, po_id: p.id, project_no: p.project_no, active: true }).select().single(); if (error) throw error;
        const f = $('#rr-f', m.el).files[0]; if (f) await attachFiles('HR', 'hr', [f], { kind: 'lease', job_id: -1000000 - h.id });
        await notify('hr', `🏠 ${L('شقة جديدة اتأجرت للمشروع', 'New apartment rented for project')} ${p.project_no}: ${h.name} — ${L('سكّن الناس فيها', 'house the people')}`, { project_no: p.project_no, kind: 'hr' }); }
      else { const trs = await fetchAll(() => S.sb.from('transport_requests').select('*').eq('rent_po_id', p.id)).catch(() => []);
        for (const t of trs) await S.sb.from('transport_requests').update({ rent_received_at: new Date().toISOString(), rent_vehicle: g('rr-n'), rent_driver: [g('rr-d'), g('rr-ph')].filter(Boolean).join(' — ') || null, status: 'fleet' }).eq('id', t.id);
        if (!trs.length) { const t = (await fetchAll(() => S.sb.from('transport_requests').select('*').eq('rent_pr_id', p.pr_id)).catch(() => []))[0]; if (t) await S.sb.from('transport_requests').update({ rent_po_id: p.id, rent_received_at: new Date().toISOString(), rent_vehicle: g('rr-n'), rent_driver: [g('rr-d'), g('rr-ph')].filter(Boolean).join(' — ') || null, status: 'fleet' }).eq('id', t.id); } }
      await logEvent({ pcode: p.project_no }, 'note', `${p.po_no}: ${L('اتستلم', 'received')}`); m.close(); toast(L('تم الاستلام ✔', 'Received ✔')); refreshInbox(); go(S.page); } catch (e) { fail(e); } };
}

// ======================================================================
//  E3. installation equipment per project: supplier, rent / own, day rate, daily log → cost control
// ======================================================================
async function equipData(pno) {
  const eq = await fetchAll(() => { let q = S.sb.from('site_equipment').select('*').order('id'); if (pno) q = q.eq('project_no', pno); return q; }).catch(() => []);
  const days = eq.length ? await fetchAll(() => S.sb.from('equipment_days').select('*').in('equipment_id', eq.map(e => e.id))).catch(() => []) : [];
  return { eq, days, cost: e => days.filter(d => d.equipment_id === e.id && d.worked).length * nz(e.day_rate) };
}
async function equipTab(el, pno, month) {
  month = month || today().slice(0, 7); const { eq, days, cost } = await equipData(pno);
  const canE = ['installation', 'pm', 'admin', 'dept_head'].includes(ME().role);
  const n = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate(), dl = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const has = (e, d) => days.find(x => x.equipment_id === e.id && x.day === d);
  el.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>🏗 ${L('معدات المشروع', 'Project equipment')}</b><input type="month" id="eqm" value="${month}"><div class="grow"></div>
      <b>${L('التكلفة لحد النهارده', 'Cost to date')}: <span class="num">${money(eq.reduce((a, e) => a + cost(e), 0))}</span></b>${canE ? `<button class="btn ghost sm" id="eq-add">+ ${L('معدّة', 'Equipment')}</button>` : ''}</div>
    <div class="tbl-wrap"><table class="grid eq-grid"><thead><tr><th>${L('المعدّة', 'Equipment')}</th><th>${L('المورد', 'Supplier')}</th><th>${L('إيجار / ملك', 'Rent / own')}</th><th>${L('اليومية', 'Day rate')}</th>${dl.map(d => `<th class="num" style="padding:2px 3px">${Number(d.slice(8))}</th>`).join('')}<th>${L('أيام', 'Days')}</th><th>${L('التكلفة', 'Cost')}</th></tr></thead><tbody>
    ${eq.map(e => `<tr><td><b>${esc(e.name)}</b> <span class="muted">${esc(e.spec || '')}</span>${e.active ? '' : ` <span class="pill gray">${L('اتشالت', 'released')}</span>`}</td><td>${esc(e.supplier || '')}</td><td>${e.own ? L('ملك', 'Own') : L('إيجار', 'Rent')}</td><td class="num">${money(e.day_rate)}</td>
      ${dl.map(d => { const x = has(e, d); return `<td style="padding:1px;text-align:center">${canE && d <= today() ? `<input type="checkbox" data-ed="${e.id}|${d}" ${x?.worked ? 'checked' : ''}>` : x?.worked ? '✔' : ''}</td>`; }).join('')}
      <td class="num">${days.filter(x => x.equipment_id === e.id && x.worked).length}</td><td class="num">${money(cost(e))}</td></tr>`).join('') || `<tr><td colspan="${dl.length + 6}" class="empty">${L('مفيش معدات على المشروع — بتتسجل أوتوماتيك مع استلام أمر شراء المعدّة في الموقع', 'No equipment yet — it is added when an equipment PO is received at site')}</td></tr>`}</tbody></table></div>
    <p class="muted">${L('علّم الأيام اللي المعدّة اشتغلت فيها. التكلفة = الأيام × اليومية وبتدخل بند "المعدات" في الكوست كنترول. لو معدّة إيجار قاعدة من غير شغل بيجيلك تنبيه.', 'Tick the days the equipment worked. Cost = days × day rate, into the "Equipment" cost-control item. Idle rented equipment raises an alert.')}</p></div>`;
  $('#eqm', el).onchange = e => equipTab(el, pno, e.target.value);
  $$('[data-ed]', el).forEach(c => c.onchange = async () => { const [id, d] = c.dataset.ed.split('|'); const x = has({ id: Number(id) }, d);
    const { error } = x ? await S.sb.from('equipment_days').update({ worked: c.checked, by_name: myName() }).eq('id', x.id) : await S.sb.from('equipment_days').insert({ equipment_id: Number(id), day: d, worked: c.checked, by_name: myName() }); if (error) fail(error); });
  const ad = $('#eq-add', el); if (ad) ad.onclick = () => { const m = modal({ title: L('معدّة للمشروع', 'Project equipment'), body: `<div class="form-grid"><div class="field span2"><label>${L('المعدّة', 'Equipment')} *</label><input id="se-n" list="dl-eq2">${datalist('dl-eq2', Object.keys(EQ_SPEC))}</div>
      <div class="field"><label>${L('المواصفة', 'Spec')}</label><input id="se-s"></div><div class="field"><label>${L('المورد', 'Supplier')}</label><input id="se-v"></div><div class="field"><label>${L('النوع', 'Kind')}</label><select id="se-o"><option value="0">${L('إيجار', 'Rent')}</option><option value="1">${L('ملك الشركة', 'Company owned')}</option></select></div>
      <div class="field"><label>${L('اليومية SAR', 'Day rate SAR')}</label><input type="number" id="se-r"></div><div class="field"><label>${L('من', 'From')}</label><input type="date" id="se-f" value="${today()}"></div></div>`, foot: `<button class="btn green" id="se-ok">${L('حفظ', 'Save')}</button>` });
    $('#se-ok', m.el).onclick = async () => { const nm = $('#se-n', m.el).value.trim(); if (!nm) return toast(L('اكتب المعدّة', 'Enter the equipment'), true);
      const { error } = await S.sb.from('site_equipment').insert({ project_no: pno, name: nm, spec: $('#se-s', m.el).value.trim() || null, supplier: $('#se-v', m.el).value.trim() || null, own: $('#se-o', m.el).value === '1', day_rate: Number($('#se-r', m.el).value) || null, from_date: $('#se-f', m.el).value || today(), active: true }); if (error) return fail(error); m.close(); equipTab(el, pno, month); }; };
}
async function pageInstEquipment() {
  $('#page').innerHTML = `<div class="page-head"><h1>🏗 ${L('معدات المشاريع', 'Project equipment')}</h1></div><div id="ie"></div>`;
  const { eq } = await equipData(null); const by = {}; eq.forEach(e => { by[e.project_no] = (by[e.project_no] || 0) + 1; });
  await pickProject($('#ie'), async () => (S.projects || []).filter(p => by[p.project_no] || /^P\d+$/.test(p.project_no)).map(p => ({ code: p.project_no, name: p.name, extra: by[p.project_no] ? `(${by[p.project_no]})` : '' })), (code, el) => equipTab(el, code), S._pick);
}
PAGES.inst_equipment = { t: 'المعدات', ico: '🏗', r: () => pageInstEquipment(), g: 'inst' };
addProjTab('equip', () => '🏗 ' + L('المعدات', 'Equipment'), (el, code) => equipTab(el, code));
{ const base = pcActuals; pcActuals = async function (code) { const A = await base(code); try { const { eq, cost } = await equipData(code); const v = eq.reduce((a, e) => a + cost(e), 0); if (v) { const k = 'installation|equipment'; A[k] = A[k] || { v: 0, h: 0 }; A[k].v += v; } } catch (e) {} return A; }; }

// ======================================================================
//  E4. daily labour dues (note 17): worked days = days with at least one recorded task
// ======================================================================
async function workerDays(from, to, pno) {
  const [ws, ppl, paid] = await Promise.all([fetchAll(() => { let q = S.sb.from('stage_work').select('employee_id,work_date,project_no,hours').gte('work_date', from).lte('work_date', to); if (pno) q = q.eq('project_no', pno); return q; }).catch(() => []),
    peopleAll(true), fetchAll(() => S.sb.from('labour_paid_days').select('*').gte('day', from).lte('day', to)).catch(() => [])]);
  const daily = Object.fromEntries(ppl.filter(p => p.emp_type === 'daily').map(p => [p.id, p])), out = {};
  ws.filter(w => daily[w.employee_id]).forEach(w => { const p = daily[w.employee_id], o = out[p.id] = out[p.id] || { employee_id: p.id, name: p.name, contractor: p.contractor || '', rate: nz(p.day_rate), days: {} };
    const d = o.days[w.work_date] = o.days[w.work_date] || { hours: 0, projects: new Set(), paid: paid.some(x => x.employee_id === p.id && x.day === w.work_date) }; d.hours += nz(w.hours); d.projects.add(w.project_no); });
  return Object.values(out);
}
async function pageDues() {
  const ds = await fetchAll(() => S.sb.from('labour_dues').select('*').order('id', { ascending: false })).catch(() => []);
  const canR = ['installation', 'admin', 'dept_head', 'pm'].includes(ME().role);
  const LD = { hr_review: [L('عند HR للمراجعة', 'HR review'), 'ret'], returned: [L('HR رجّعه للتركيبات', 'Returned by HR'), 'out'], requested: [L('عند الحسابات', 'With accounts'), 'ret'], acc_ok: [L('في البيمنت شيت', 'In a payment sheet'), 'ret'], approved: [L('معتمد', 'Approved'), 'in'], paid: [L('اتصرف', 'Paid'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
  $('#page').innerHTML = `<div class="page-head"><h1>💵 ${L('صرف مستحقات العمالة اليومية', 'Daily labour dues')}</h1><div class="grow"></div>${canR ? `<button class="btn green" id="ld-new">+ ${L('طلب صرف', 'New request')}</button>` : ''}</div>
    <p class="muted">${L('الأيام الفعلية = الأيام اللي العامل اتسجل له فيها شغل (مرحلة واحدة على الأقل) في التصنيع أو التركيب. تقدر تقلل الأيام بس مش تزوّد، والأيام اللي اتصرفت مبتتصرفش تاني.', 'Actual days = days with at least one recorded task in fabrication or installation. You can reduce the days but not add any, and paid days are never paid twice.')}</p><div id="ld-g"></div>`;
  grid($('#ld-g'), { rows: ds, footer: true, onRow: d => openDues(d.id), cols: [{ key: 'ld_no', label: L('الرقم', 'No.'), f: d => `<b class="ltr">${esc(d.ld_no || '#' + d.id)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project') }, { key: 'period_from', label: L('من', 'From') }, { key: 'period_to', label: L('إلى', 'To') },
    { key: 'n', label: L('عمال', 'Workers'), num: true, v: d => (d.lines || []).length }, { key: 'total', label: L('الإجمالي', 'Total'), num: true, sum: true }, { key: 'status', label: L('الحالة', 'Status'), f: d => `<span class="pill ${LD[d.status][1]}">${esc(LD[d.status][0])}</span>` }, { key: 'requested_by_name', label: L('طلبه', 'By') }] });
  if ($('#ld-new')) $('#ld-new').onclick = () => { const m = modal({ wide: true, title: L('طلب صرف مستحقات العمالة اليومية', 'Daily labour dues request'), body: `<div class="form-grid"><div class="field"><label>${L('من', 'From')}</label><input type="date" id="ld-f" value="${today().slice(0, 8)}01"></div><div class="field"><label>${L('إلى', 'To')}</label><input type="date" id="ld-t" value="${today()}"></div>
      <div class="field span2"><label>${L('المشروع (فاضي = كل المشاريع)', 'Project (empty = all)')}</label><select id="ld-p">${projOptions('', true)}</select></div></div><button class="btn ghost" id="ld-go">↻ ${L('احسب الأيام', 'Compute days')}</button><div id="ld-w"></div>`, foot: `<button class="btn green" id="ld-ok" disabled>📤 ${L('إرسال للحسابات والـ CEO', 'Send to accounts & the CEO')}</button>` });
    let W = [];
    $('#ld-go', m.el).onclick = async () => { const f = $('#ld-f', m.el).value, t = $('#ld-t', m.el).value, p = $('#ld-p', m.el).value || null; W = await workerDays(f, t, p);
      $('#ld-w', m.el).innerHTML = W.length ? `<table class="lines"><thead><tr><th><input type="checkbox" id="ld-all" checked></th><th>${L('العامل', 'Worker')}</th><th>${L('المقاول', 'Contractor')}</th><th>${L('اليومية', 'Day rate')}</th><th>${L('الأيام', 'Days')}</th><th>${L('عدد', 'Count')}</th><th>${L('المبلغ', 'Amount')}</th></tr></thead><tbody>
        ${W.map((w, i) => { const dd = Object.entries(w.days).sort(); return `<tr><td><input type="checkbox" data-wk="${i}" checked></td><td>${esc(w.name)}</td><td>${esc(w.contractor)}</td><td class="num">${money(w.rate)}</td>
          <td style="max-width:420px">${dd.map(([d, x]) => `<label class="chk" style="margin:1px 4px" title="${[...x.projects].join(', ')} — ${fmt(x.hours, 1)}h">${x.paid ? `<s class="muted">${Number(d.slice(8))}</s>` : `<input type="checkbox" data-wd="${i}|${d}" checked> ${Number(d.slice(8))}`}</label>`).join('')}</td><td class="num" data-wn="${i}"></td><td class="num" data-wa="${i}"></td></tr>`; }).join('')}</tbody>
        <tfoot><tr class="tot"><td colspan="6">${L('الإجمالي', 'Total')}</td><td class="num" id="ld-tot"></td></tr></tfoot></table><p class="muted">${L('الأيام المشطوبة اتصرفت قبل كده.', 'Struck-through days were already paid.')}</p>` : `<div class="empty">${L('مفيش عمالة يومية ليها شغل في الفترة دي', 'No daily workers with recorded work in this period')}</div>`;
      const sum = () => { let T = 0; W.forEach((w, i) => { const on = $(`[data-wk="${i}"]`, m.el)?.checked, n = on ? $$(`[data-wd^="${i}|"]:checked`, m.el).length : 0; $(`[data-wn="${i}"]`, m.el).textContent = n; $(`[data-wa="${i}"]`, m.el).textContent = money(n * w.rate); T += n * w.rate; });
        const tt = $('#ld-tot', m.el); if (tt) tt.textContent = money(T); $('#ld-ok', m.el).disabled = !(T > 0); };
      $$('input', $('#ld-w', m.el)).forEach(x => x.onchange = sum); const all = $('#ld-all', m.el); if (all) all.onchange = () => { $$('[data-wk]', m.el).forEach(x => x.checked = all.checked); sum(); }; sum(); };
    $('#ld-ok', m.el).onclick = async () => { const lines = W.map((w, i) => { if (!$(`[data-wk="${i}"]`, m.el)?.checked) return null; const dts = $$(`[data-wd^="${i}|"]:checked`, m.el).map(x => x.dataset.wd.split('|')[1]); return dts.length ? { employee_id: w.employee_id, name: w.name, contractor: w.contractor, rate: w.rate, days: dts.length, amount: Math.round(dts.length * w.rate * 100) / 100, dates: dts } : null; }).filter(Boolean);
      if (!lines.length) return; $('#ld-ok', m.el).disabled = true;
      try { const { count } = await S.sb.from('labour_dues').select('id', { count: 'exact', head: true });
        const { data: d, error } = await S.sb.from('labour_dues').insert({ ld_no: `LD-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`, project_no: $('#ld-p', m.el).value || null, period_from: $('#ld-f', m.el).value, period_to: $('#ld-t', m.el).value, status: 'requested', total: Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100, lines, requested_by_name: myName() }).select().single(); if (error) throw error;
        const pd = lines.flatMap(l => l.dates.map(day => ({ employee_id: l.employee_id, day, dues_id: d.id }))); for (let i = 0; i < pd.length; i += 400) { const { error: e2 } = await S.sb.from('labour_paid_days').insert(pd.slice(i, i + 400)); if (e2) { await S.sb.from('labour_dues').delete().eq('id', d.id); throw new Error(L('في أيام اتطلبت قبل كده', 'Some days were already requested')); } }
        await notify(['accountant', 'ceo'], `💵 ${d.ld_no}: ${L('طلب صرف مستحقات عمالة يومية', 'daily labour dues request')} — ${money(d.total)}`, { project_no: d.project_no, kind: 'acc' });
        m.close(); toast(L('اتبعت ✔', 'Sent ✔')); refreshInbox(); pageDues(); } catch (e) { fail(e); $('#ld-ok', m.el).disabled = false; } }; };
}
async function openDues(id) {
  const { data: d } = await S.sb.from('labour_dues').select('*').eq('id', id).single(); const acc = can.acc();
  const byC = {}; (d.lines || []).forEach(l => { const k = l.contractor || L('بدون مقاول', 'No contractor'); byC[k] = (byC[k] || 0) + nz(l.amount); });
  const m = modal({ wide: true, title: `💵 ${d.ld_no || ''} — ${d.period_from} → ${d.period_to}`, body: `<table class="grid"><thead><tr><th>${L('العامل', 'Worker')}</th><th>${L('المقاول', 'Contractor')}</th><th>${L('أيام', 'Days')}</th><th>${L('اليومية', 'Rate')}</th><th>${L('المبلغ', 'Amount')}</th></tr></thead><tbody>
      ${(d.lines || []).map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.contractor || '')}</td><td class="num" title="${esc((l.dates || []).join(', '))}">${l.days}</td><td class="num">${money(l.rate)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="4">${L('الإجمالي', 'Total')}</td><td class="num">${money(d.total)}</td></tr></tfoot></table>
      <h3 class="sec">${L('حسب المقاول (بند في البيمنت شيت)', 'By contractor (payment sheet lines)')}</h3>${Object.entries(byC).map(([k, v]) => `<div>${esc(k)}: <b class="num">${money(v)}</b></div>`).join('')}`,
    foot: `${acc && d.status === 'requested' ? `<button class="btn red" id="dd-x">✖ ${L('رفض', 'Reject')}</button><button class="btn green" id="dd-ok">✔ ${L('ضيفه في البيمنت شيت', 'Add to the payment sheet')}</button>` : ''}${isCEO() ? ceoBtn('labour_dues', id) : ''}` });
  if ($('#dd-x', m.el)) $('#dd-x', m.el).onclick = async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (!n) return; await S.sb.from('labour_dues').update({ status: 'rejected', note: n }).eq('id', id); await S.sb.from('labour_paid_days').delete().eq('dues_id', id);
    await notify('installation', `💵 ${d.ld_no}: ${L('اترفض', 'rejected')} — ${n}`, { kind: 'dues' }); m.close(); refreshInbox(); go(S.page); };
  if ($('#dd-ok', m.el)) $('#dd-ok', m.el).onclick = async () => { try { await accLoad();
      let sh = (await fetchAll(() => S.sb.from('payment_sheets').select('*').eq('status', 'draft').order('id', { ascending: false }).limit(1)))[0];
      if (!sh) { const { count } = await S.sb.from('payment_sheets').select('id', { count: 'exact', head: true }); sh = (await S.sb.from('payment_sheets').insert({ ps_no: `PS-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`, status: 'draft', sheet_date: today(), created_by_name: myName() }).select().single()).data; }
      for (const [k, v] of Object.entries(byC)) { let pt = ACC.partners.find(p => p.name.toLowerCase() === k.toLowerCase());
        if (!pt) { const { data } = await S.sb.from('acc_partners').insert({ name: k, kind: 'vendor' }).select().single(); pt = data; ACC.partners.push(pt); }
        await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pt.id, amount: Math.round(v * 100) / 100, labour_dues_id: id, note: `${L('عمالة يومية', 'Daily labour')} ${d.ld_no} (${d.period_from} → ${d.period_to})` }); }
      await S.sb.from('labour_dues').update({ status: 'acc_ok', acc_by_name: myName() }).eq('id', id); m.close(); toast(`✔ ${sh.ps_no}`); openPaySheet(sh.id); } catch (e) { fail(e); } };
}
PAGES.inst_dues = { t: 'صرف مستحقات العمالة اليومية', ico: '💵', r: () => pageDues(), g: 'inst' };
PAGES.acc_dues = { t: 'مستحقات العمالة اليومية', ico: '👷', r: () => pageDues(), g: 'acc' };

// ======================================================================
//  E5. Fleet: vehicles, drivers (licensed HR people only), custody synced to HR
// ======================================================================
const VTYPES = { trailer: L('تريلا', 'Trailer'), truck: L('دينّا / لوري', 'Truck'), pickup: L('بيك أب', 'Pickup'), double_cab: L('دبل كابينة', 'Double cab'), car: L('عربية صغيرة', 'Small car') };
const VST = { available: [L('متاحة', 'Available'), 'in'], on_trip: [L('في رحلة', 'On a trip'), 'ret'], repair: [L('في الصيانة', 'In repair'), 'out'], stopped: [L('متوقفة', 'Stopped'), 'gray'] };
const fleetCan = () => ['fleet', 'admin'].includes(ME().role);
const licensed = p => p.drives && (!p.licence_expiry || p.licence_expiry >= today());
async function pageFleetVehicles() {
  const [vs, ppl] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').order('code')), peopleAll()]);
  $('#page').innerHTML = `<div class="page-head"><h1>🚚 ${L('العربيات', 'Vehicles')}</h1><div class="grow"></div>${fleetCan() ? `<button class="btn green" id="vh-new">+ ${L('عربية', 'Vehicle')}</button>` : ''}</div>
    <div class="kpis">${Object.entries(VTYPES).map(([k, v]) => `<div class="kpi"><div class="v num">${vs.filter(x => x.active !== false && x.vtype === k).length}</div><div class="l">${v}</div></div>`).join('')}</div><div id="vh-g"></div>`;
  grid($('#vh-g'), { rows: vs.filter(v => v.active !== false), footer: true, onRow: v => fleetCan() ? editFleetVehicle(v) : vehicleHistory(v), cols: [{ key: 'code', label: L('الكود', 'Code'), f: v => `<b class="ltr">${esc(v.code || '')}</b>` }, { key: 'plate', label: L('اللوحة', 'Plate'), f: v => `<b>${esc(v.plate)}</b>` },
    { key: 'vtype', label: L('النوع', 'Type'), f: v => esc(VTYPES[v.vtype] || v.vtype || '') }, { key: 'make_model', label: L('الموديل', 'Model') }, { key: 'drv', label: L('السواق', 'Driver'), f: v => esc(personName(ppl, v.driver_emp_id)) },
    { key: 'status', label: L('الحالة', 'Status'), f: v => `<span class="pill ${VST[v.status || 'available']?.[1]}">${esc(VST[v.status || 'available']?.[0])}</span>` }, { key: 'reg_expiry', label: L('الاستمارة', 'Registration'), f: v => expPill(v.reg_expiry) },
    { key: 'insurance_expiry', label: L('التأمين', 'Insurance'), f: v => expPill(v.insurance_expiry) }, { key: 'inspection_expiry', label: L('الفحص الدوري', 'Inspection'), f: v => expPill(v.inspection_expiry) }] });
  if ($('#vh-new')) $('#vh-new').onclick = () => editFleetVehicle(null);
}
async function editFleetVehicle(v) {
  const ppl = (await peopleAll()).filter(p => p.active !== false && !p.terminated_at); const x = k => esc(v?.[k] ?? '');
  const m = modal({ wide: true, title: v ? `${v.code || ''} — ${v.plate}` : L('عربية جديدة', 'New vehicle'), body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><select id="fv-t">${Object.entries(VTYPES).map(([k, t]) => `<option value="${k}" ${k === v?.vtype ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>${L('رقم اللوحة', 'Plate')} *</label><input id="fv-p" value="${x('plate')}"></div><div class="field"><label>${L('الموديل', 'Make / model')}</label><input id="fv-m" value="${x('make_model')}"></div><div class="field"><label>${L('السنة', 'Year')}</label><input type="number" id="fv-y" value="${x('year')}"></div>
      <div class="field"><label>${L('رقم الاستمارة', 'Registration no.')}</label><input id="fv-rn" value="${x('reg_no')}"></div><div class="field"><label>${L('انتهاء الاستمارة', 'Registration expiry')}</label><input type="date" id="fv-r" value="${x('reg_expiry')}"></div>
      <div class="field"><label>${L('شركة التأمين', 'Insurer')}</label><input id="fv-in" value="${x('insurer')}"></div><div class="field"><label>${L('انتهاء التأمين', 'Insurance expiry')}</label><input type="date" id="fv-i" value="${x('insurance_expiry')}"></div>
      <div class="field"><label>${L('انتهاء الفحص الدوري', 'Inspection expiry')}</label><input type="date" id="fv-x" value="${x('inspection_expiry')}"></div><div class="field"><label>${L('الحالة', 'Status')}</label><select id="fv-s">${Object.entries(VST).map(([k, t]) => `<option value="${k}" ${k === (v?.status || 'available') ? 'selected' : ''}>${t[0]}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('السواق (رخصة سارية بس)', 'Driver (valid licence only)')}</label><select id="fv-d">${personOptions(ppl, v?.driver_emp_id, { filter: licensed })}</select></div>
      <div class="field"><label>${L('صورة الاستمارة', 'Registration copy')}</label><input type="file" id="fv-rf"></div><div class="field"><label>${L('صورة التأمين', 'Insurance copy')}</label><input type="file" id="fv-if"></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="fv-n" value="${x('notes')}"></div></div><div id="fv-h"></div>`,
    foot: `${v ? `<button class="btn ghost" id="fv-hist">📜 ${L('السجل', 'History')}</button><button class="btn red" id="fv-del">${L('إيقاف / حذف', 'Retire')}</button>` : ''}<button class="btn green" id="fv-ok">${L('حفظ', 'Save')}</button>` });
  $('#fv-ok', m.el).onclick = async () => { const g = id => $('#' + id, m.el).value.trim() || null, drv = Number(g('fv-d')) || null;
    const row = { vtype: g('fv-t'), plate: g('fv-p'), make_model: g('fv-m'), year: Number(g('fv-y')) || null, reg_no: g('fv-rn'), reg_expiry: g('fv-r'), insurer: g('fv-in'), insurance_expiry: g('fv-i'), inspection_expiry: g('fv-x'), status: g('fv-s'), driver_emp_id: drv, notes: g('fv-n'), active: true };
    if (!row.plate) return toast(L('رقم اللوحة مطلوب', 'Plate required'), true);
    try { if (!v) row.code = await nextCode({ trailer: 'TR', truck: 'TK', pickup: 'PU', double_cab: 'DC', car: 'CA' }[row.vtype] || 'VH', 'vehicles');
      const { data, error } = v ? await S.sb.from('vehicles').update(row).eq('id', v.id).select().single() : await S.sb.from('vehicles').insert(row).select().single(); if (error) throw error;
      if ((v?.driver_emp_id || null) !== drv) await setDriver(data, drv, ppl);
      const rf = $('#fv-rf', m.el).files[0], inf = $('#fv-if', m.el).files[0]; if (rf) await attachFiles('HR', 'hr', [rf], { job_id: -data.id, kind: 'registration' }); if (inf) await attachFiles('HR', 'hr', [inf], { job_id: -data.id, kind: 'insurance' });
      m.close(); toast(L('اتحفظ ✔', 'Saved ✔')); pageFleetVehicles(); } catch (e) { fail(e); } };
  if (v) { $('#fv-hist', m.el).onclick = () => vehicleHistory(v); $('#fv-del', m.el).onclick = async () => { if (!(await confirmBox(L('إيقاف العربية دي؟', 'Retire this vehicle?')))) return; await S.sb.from('vehicles').update({ active: false, status: 'stopped' }).eq('id', v.id); await setDriver(v, null, ppl); m.close(); pageFleetVehicles(); }; }
}
// a new driver: history row, vehicle custody moves to him (shows in HR and the store custody)
async function setDriver(v, empId, ppl) {
  const nm = personName(ppl, empId);
  await S.sb.from('vehicle_drivers').update({ to_date: today() }).eq('vehicle_id', v.id).is('to_date', null);
  if (empId) await S.sb.from('vehicle_drivers').insert({ vehicle_id: v.id, employee_id: empId, driver_name: nm, from_date: today(), by_name: myName() });
  let ci = (await fetchAll(() => S.sb.from('custody_items').select('*').eq('vehicle_id', v.id).eq('active', true)).catch(() => []))[0];
  if (!ci) ci = (await S.sb.from('custody_items').insert({ name: `${VTYPES[v.vtype] || L('عربية', 'Vehicle')} ${v.plate}`, category: 'vehicle', code: v.code || v.plate, qty: 1, unit: 'pcs', condition: 'good', vehicle_id: v.id, holder_type: 'stock', active: true, since: today(), location: L('التحركات', 'Fleet') }).select().single()).data;
  if (!ci) return;
  await S.sb.from('custody_items').update(empId ? { holder_type: 'person', employee_id: empId, holder_name: nm, since: today() } : { holder_type: 'stock', employee_id: null, holder_name: null, since: today() }).eq('id', ci.id);
  await S.sb.from('custody_moves').insert({ custody_id: ci.id, action: empId ? (ci.employee_id ? 'transfer' : 'assign') : 'return', from_name: ci.holder_name || L('التحركات', 'Fleet'), to_name: nm || L('التحركات', 'Fleet'), employee_id: empId, qty: 1, notes: v.plate, by_name: myName() });
  if (empId) { const f = await custodyFormNew({ key: 'emp:' + empId, name: nm, employee_id: empId }, 'assign').catch(() => null); if (f) await notify('storekeeper', `🚚 ${v.plate} → ${nm}: ${L('نموذج عهدة العربية مستني التوقيع', 'vehicle custody form waiting for signature')}`, { kind: 'custody' }); }
}
async function vehicleHistory(v) {
  const [ds, trips] = await Promise.all([fetchAll(() => S.sb.from('vehicle_drivers').select('*').eq('vehicle_id', v.id).order('from_date', { ascending: false })).catch(() => []), fetchAll(() => S.sb.from('transport_requests').select('*').eq('vehicle_id', v.id).order('id', { ascending: false })).catch(() => [])]);
  modal({ wide: true, title: `📜 ${v.code || ''} ${v.plate}`, body: `<h3 class="sec">${L('السواقين', 'Drivers')}</h3><table class="grid"><tbody>${ds.map(d => `<tr><td>${esc(d.driver_name || '')}</td><td class="num">${esc(d.from_date)}</td><td class="num">${esc(d.to_date || L('لحد دلوقتي', 'now'))}</td><td>${esc(d.by_name || '')}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>
    <h3 class="sec">${L('الرحلات', 'Trips')}</h3><table class="grid"><tbody>${trips.map(t => `<tr><td class="ltr">${esc(t.tr_no || '')}</td><td>${esc(t.project_no)}</td><td>${esc(t.destination || '')}</td><td class="num">${esc(String(t.depart_at || '').slice(0, 16).replace('T', ' '))}</td><td>${esc(TR_ST[t.status]?.[0] || t.status)}</td></tr>`).join('') || `<tr><td class="empty">—</td></tr>`}</tbody></table>` });
}
// HR's vehicles page now shows the fleet (read only) with the custody holder
pageVehicles = async function () { await pageFleetVehicles(); const h = $('#page .page-head h1'); if (h) h.insertAdjacentHTML('afterend', `<span class="muted"> — ${L('بتتدار من موديول التحركات', 'managed in the Fleet module')}</span>`); };

// ======================================================================
//  E6. transport requests: PM → production OK → store (vehicle type) → fleet (own or rented) → departure / ETA → DN → delivered
// ======================================================================
const TR_ST = { requested: [L('مستني موافقة الإنتاج', 'Waiting for production OK'), 'gray'], prod_ok: [L('الإنتاج وافق — عند المخزن', 'Production OK — with the store'), 'ret'], store_ok: [L('عند التحركات', 'With fleet'), 'ret'],
  rent_requested: [L('عربية إيجار — عند المشتريات', 'Rented vehicle — with procurement'), 'ret'], fleet: [L('التحركات بتجهز الرحلة', 'Fleet preparing the trip'), 'ret'], scheduled: [L('متجدولة', 'Scheduled'), 'in'], departed: [L('اتحركت — في الطريق', 'Departed — on the way'), 'in'], delivered: [L('وصلت', 'Delivered'), 'in'], cancelled: [L('ملغية', 'Cancelled'), 'out'] };
const dt16 = v => v ? String(v).slice(0, 16).replace('T', ' ') : '';
async function transportTab(el, pno) {
  const [items, trs] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).in('kind', ['assembly', 'bolt']).eq('approved', true).order('mark').order('piece_no')).catch(() => []), fetchAll(() => S.sb.from('transport_requests').select('*').eq('project_no', pno).order('id', { ascending: false })).catch(() => [])]);
  const busy = new Set(trs.filter(t => !['cancelled', 'delivered'].includes(t.status)).flatMap(t => t.item_ids || []));
  const st = i => i.location === 'site' ? ['🏗 ' + L('في الموقع', 'On site'), 'in'] : i.location === 'transit' ? ['🚚 ' + L('في الطريق', 'In transit'), 'ret'] : i.ready_ship ? [busy.has(i.id) ? L('في طلب نقل', 'In a transport request') : L('جاهز للشحن', 'Ready for shipping'), busy.has(i.id) ? 'gray' : 'in'] : fabDone(i) ? [L('خلصت تصنيع', 'Fabricated'), 'ret'] : [L('في التصنيع', 'In fabrication'), 'gray'];
  const pm = can.pm(), ready = items.filter(i => i.ready_ship && i.location !== 'site' && i.location !== 'transit' && !busy.has(i.id));
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">🚚 ${L('طلبات النقل', 'Transport requests')}</h3><div id="tt-g"></div></div>
    <div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${L('حالة الأسمبليات', 'Assemblies status')}</b><span class="muted">${items.length} ${L('قطعة', 'pcs')} — ${ready.length} ${L('جاهزة للشحن', 'ready for shipping')}</span><div class="grow"></div>
      ${pm && ready.length ? `<label class="chk"><input type="checkbox" id="tt-all"> ${L('كل الجاهز', 'All ready')}</label><button class="btn green sm" id="tt-req">🚚 ${L('طلب نقل للمحدد', 'Request transport for the selected')}</button>` : ''}</div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}<th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${items.map(i => { const s = st(i); return `<tr><td>${pm && ready.includes(i) ? `<input type="checkbox" data-ti="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${FAB_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}<td><span class="pill ${s[1]}">${esc(s[0])}</span></td></tr>`; }).join('')}</tbody></table></div></div>`;
  grid($('#tt-g', el), { rows: trs, footer: false, onRow: t => openTrip(t.id, () => transportTab(el, pno)), cols: trCols() });
  const all = $('#tt-all', el); if (all) all.onchange = () => $$('[data-ti]', el).forEach(x => x.checked = all.checked);
  const rq = $('#tt-req', el); if (rq) rq.onclick = () => { const ids = $$('[data-ti]:checked', el).map(x => Number(x.dataset.ti)); if (!ids.length) return toast(L('حدد القطع', 'Select pieces'), true); const sel = items.filter(i => ids.includes(i.id)), w = sel.reduce((a, i) => a + nz(i.weight_kg), 0);
    const m = modal({ title: `🚚 ${L('طلب نقل', 'Transport request')} — ${pno}`, body: `<p>${sel.length} ${L('قطعة', 'pcs')} — <b class="num">${fmt(w / 1000, 3)} t</b></p><div class="form-grid"><div class="field span2"><label>${L('الوجهة', 'Destination')}</label><input id="tq-d" value="${esc(pname(pno) + ' — SITE')}"></div>
        <div class="field"><label>${L('مطلوب يوصل', 'Needed on')}</label><input type="date" id="tq-n" value="${today()}"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="tq-x"></div></div>`, foot: `<button class="btn green" id="tq-ok">📤 ${L('إرسال للإنتاج', 'Send to production')}</button>` });
    $('#tq-ok', m.el).onclick = async () => { try { const { count } = await S.sb.from('transport_requests').select('id', { count: 'exact', head: true });
        const { data: t, error } = await S.sb.from('transport_requests').insert({ tr_no: `TR-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(4, '0')}`, project_no: pno, item_ids: ids, items_text: [...new Set(sel.map(i => i.mark))].join(', ').slice(0, 900), weight_kg: Math.round(w * 10) / 10,
          destination: $('#tq-d', m.el).value.trim() || null, needed_date: $('#tq-n', m.el).value || null, notes: $('#tq-x', m.el).value.trim() || null, status: 'requested', requested_by_name: myName() }).select().single(); if (error) throw error;
        await logEvent({ pcode: pno }, 'trip:requested', `${t.tr_no} — ${sel.length} pcs`); await notify(['fabrication', 'dept:fabrication'], `🚚 ${t.tr_no} ${pno}: ${L('مدير المشروع طالب شحن', 'the PM requests shipping')} ${sel.length} ${L('قطعة', 'pcs')} — ${L('مطلوب موافقة الإنتاج', 'production OK needed')}`, { project_no: pno, kind: 'fab_ship', ref: t.id });
        m.close(); toast(`✔ ${t.tr_no}`); refreshInbox(); transportTab(el, pno); } catch (e) { fail(e); } }; };
}
const trCols = () => [{ key: 'tr_no', label: L('الرقم', 'No.'), f: t => `<b class="ltr">${esc(t.tr_no || '#' + t.id)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), f: t => `<span class="ltr">${esc(t.project_no)}</span>` }, { key: 'destination', label: L('الوجهة', 'Destination') },
  { key: 'weight_kg', label: L('الوزن t', 'Weight t'), num: true, v: t => nz(t.weight_kg) / 1000 }, { key: 'vtype', label: L('العربية', 'Vehicle'), f: t => esc(VTYPES[t.vtype] || '') + (t.rent_vehicle ? ' — ' + esc(t.rent_vehicle) : '') },
  { key: 'depart_at', label: L('الحركة', 'Departure'), f: t => `<span class="num">${esc(dt16(t.depart_at))}</span>` }, { key: 'eta', label: L('الوصول المتوقع', 'ETA'), f: t => `<span class="num">${esc(dt16(t.eta))}</span>` },
  { key: 'status', label: L('الحالة', 'Status'), f: t => `<span class="pill ${TR_ST[t.status]?.[1]}">${esc(TR_ST[t.status]?.[0] || t.status)}</span>` }];
async function openTrip(id, after) {
  const [{ data: t }, vs, ppl] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('vehicles').select('*').eq('active', true).order('code')).catch(() => []), peopleAll()]);
  const role = ME().role, adm = isCEO(), prod = adm || role === 'fabrication' || isHead('fabrication'), store = adm || role === 'storekeeper', fleet = adm || role === 'fleet';
  const veh = vs.find(v => v.id === t.vehicle_id);
  const m = modal({ wide: true, title: `🚚 ${t.tr_no || ''} — ${t.project_no} — ${TR_ST[t.status][0]}`, body: `<div class="form-grid ro"><div><label>${L('الوجهة', 'Destination')}</label>${esc(t.destination || '')}</div><div><label>${L('مطلوب يوصل', 'Needed on')}</label>${esc(t.needed_date || '')}</div>
      <div><label>${L('الوزن', 'Weight')}</label>${fmt(nz(t.weight_kg) / 1000, 3)} t — ${(t.item_ids || []).length} ${L('قطعة', 'pcs')}</div><div><label>${L('طلبه', 'Requested by')}</label>${esc(t.requested_by_name || '')}</div>
      <div><label>${L('الإنتاج', 'Production')}</label>${esc(t.prod_by_name || '—')}</div><div><label>${L('المخزن', 'Store')}</label>${esc(t.store_by_name || '—')} ${t.vtype ? '— ' + esc(VTYPES[t.vtype]) : ''}</div>
      <div><label>${L('العربية', 'Vehicle')}</label>${veh ? esc(`${veh.code || ''} ${veh.plate}`) : esc(t.rent_vehicle || '—')}</div><div><label>${L('السواق', 'Driver')}</label>${esc(personName(ppl, t.driver_id) || t.rent_driver || '—')}</div>
      <div><label>${L('الحركة', 'Departure')}</label>${esc(dt16(t.depart_at) || '—')}</div><div><label>${L('الوصول المتوقع', 'ETA')}</label>${esc(dt16(t.eta) || '—')}</div></div>
      <p class="muted ltr">${esc(t.items_text || '')}</p>${t.notes ? `<p>${esc(t.notes)}</p>` : ''}<div id="tp-act"></div>`,
    foot: `${isCEO() ? ceoBtn('transport_requests', id) : ''}${t.dn_id ? `<button class="btn ghost" id="tp-dn">🖨 DN</button>` : ''}` });
  const A = $('#tp-act', m.el), done = async (patch, ev, msg, who) => { const { error } = await S.sb.from('transport_requests').update(patch).eq('id', id); if (error) return fail(error);
    if (ev) await logEvent({ pcode: t.project_no }, 'trip:' + ev, `${t.tr_no} ${msg || ''}`); if (who) await notify(who, `🚚 ${t.tr_no} ${t.project_no}: ${msg}`, { project_no: t.project_no, kind: 'fleet' }); m.close(); refreshInbox(); after ? after() : go(S.page); };
  if ($('#tp-dn', m.el)) $('#tp-dn', m.el).onclick = async () => { const { data: dn } = await S.sb.from('delivery_notes').select('*').eq('id', t.dn_id).single(); if (dn) printDN(dn); };
  if (t.status === 'requested' && prod) { A.innerHTML = `<button class="btn green" id="tp-p">✔ ${L('موافقة الإنتاج', 'Production OK')}</button> <button class="btn red" id="tp-px">✖ ${L('رفض', 'Reject')}</button>`;
    $('#tp-p', A).onclick = () => done({ status: 'prod_ok', prod_by_name: myName(), prod_at: new Date().toISOString() }, 'prod_ok', L('الإنتاج وافق — حدد نوع العربية', 'production OK — choose the vehicle type'), 'storekeeper');
    $('#tp-px', A).onclick = async () => { const n = await prompt2(L('السبب', 'Reason'), ''); if (n) done({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + n }, 'cancelled', L('الإنتاج رفض', 'production rejected') + ': ' + n, 'pm'); }; }
  if (t.status === 'prod_ok' && store) { A.innerHTML = `<div class="form-grid"><div class="field"><label>${L('نوع العربية المطلوبة', 'Vehicle type needed')}</label><select id="tp-vt">${Object.entries(VTYPES).slice(0, 3).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div><button class="btn green" id="tp-s">📤 ${L('طلب للتحركات', 'Request from fleet')}</button>`;
    $('#tp-s', A).onclick = () => done({ status: 'store_ok', vtype: $('#tp-vt', A).value, store_by_name: myName(), store_at: new Date().toISOString() }, 'store', VTYPES[$('#tp-vt', A).value] + ' — ' + L('محتاج عربية', 'vehicle needed'), 'fleet'); }
  if (['store_ok', 'fleet'].includes(t.status) && fleet) {
    const drvs = ppl.filter(p => licensed(p) && p.active !== false && !p.terminated_at);
    A.innerHTML = `${t.status === 'store_ok' || !t.rent_received_at ? `<div class="form-grid"><div class="field"><label>${L('عربية الشركة', 'Company vehicle')}</label><select id="tp-v"><option value=""></option>${vs.filter(v => v.vtype === t.vtype || !t.vtype).map(v => `<option value="${v.id}" ${v.id === t.vehicle_id ? 'selected' : ''} data-d="${v.driver_emp_id || ''}">${esc(`${v.code || ''} ${v.plate} — ${VTYPES[v.vtype] || ''} — ${VST[v.status || 'available'][0]}`)}</option>`).join('')}</select></div>
        <div class="field"><label>${L('السواق (رخصة سارية)', 'Driver (valid licence)')}</label><select id="tp-d">${personOptions(drvs, t.driver_id)}</select></div></div>` : `<p>🚛 ${L('عربية إيجار', 'Rented vehicle')}: <b>${esc(t.rent_vehicle || '')}</b> — ${esc(t.rent_driver || '')}</p>`}
      <div class="form-grid"><div class="field"><label>${L('ميعاد الحركة', 'Departure')}</label><input type="datetime-local" id="tp-dt" value="${esc((t.depart_at || '').slice(0, 16))}"></div><div class="field"><label>${L('الوصول المتوقع', 'ETA')}</label><input type="datetime-local" id="tp-eta" value="${esc((t.eta || '').slice(0, 16))}"></div></div>
      <button class="btn green" id="tp-sc">📅 ${L('جدولة الرحلة', 'Schedule the trip')}</button> ${t.status === 'store_ok' ? `<button class="btn ghost" id="tp-rent">🚛 ${L('مفيش عربية — اطلب إيجار', 'No vehicle — request a rental')}</button>` : ''}`;
    const vsel = $('#tp-v', A); if (vsel) vsel.onchange = () => { const d = vsel.selectedOptions[0]?.dataset.d; if (d) $('#tp-d', A).value = d; };
    $('#tp-sc', A).onclick = () => { const v = $('#tp-v', A) ? Number($('#tp-v', A).value) || null : null, d = $('#tp-d', A) ? Number($('#tp-d', A).value) || null : null, dt = $('#tp-dt', A).value, eta = $('#tp-eta', A).value;
      if (!t.rent_received_at && (!v || !d)) return toast(L('اختار العربية والسواق', 'Choose the vehicle and driver'), true); if (!dt || !eta) return toast(L('اكتب ميعاد الحركة والوصول', 'Enter departure and ETA'), true);
      done({ status: 'scheduled', vehicle_id: v, driver_id: d, depart_at: new Date(dt).toISOString(), eta: new Date(eta).toISOString(), fleet_by_name: myName() }, 'scheduled', `${L('الحركة', 'departure')} ${dt.replace('T', ' ')} — ${L('الوصول', 'ETA')} ${eta.replace('T', ' ')}`, ['pm', 'installation']); };
    const rb = $('#tp-rent', A); if (rb) rb.onclick = async () => { try { const pr = await savePR({ project_no: t.project_no, category: 'vehicle_rent', dept: 'fleet', deliver_to: 'factory', required_date: t.needed_date, note: `${t.tr_no} — ${VTYPES[t.vtype] || ''} → ${t.destination || ''}`, spec: { vtype: t.vtype, destination: t.destination, tr_id: t.id }, status: 'submitted' },
        [{ l: { item: VTYPES[t.vtype] || 'Vehicle', spec: `${t.destination || ''} — ${fmt(nz(t.weight_kg) / 1000, 2)} t — ${t.needed_date || ''}`, unit: 'trip', qty: '1' }, c: { descr: `${VTYPES[t.vtype] || 'Vehicle'} rental` } }]);
      done({ status: 'rent_requested', rent: true, rent_pr_id: pr.id }, 'rent', `${L('طلب إيجار عربية', 'vehicle rental requested')} ${pr.pr_no}`, 'procurement'); } catch (e) { fail(e); } }; }
  if (t.status === 'scheduled' && fleet) { A.innerHTML = `<div class="form-grid"><div class="field"><label>${L('تعديل الوصول المتوقع', 'Change ETA')}</label><input type="datetime-local" id="tp-eta2" value="${esc((t.eta || '').slice(0, 16))}"></div></div>
      <button class="btn ghost" id="tp-ue">${L('حفظ الميعاد الجديد', 'Save the new ETA')}</button> <button class="btn green" id="tp-go">🚚 ${L('اتحركت — اطبع إشعار التسليم', 'Departed — print the delivery note')}</button>`;
    $('#tp-ue', A).onclick = () => { const e2 = $('#tp-eta2', A).value; if (e2) done({ eta: new Date(e2).toISOString() }, 'eta', L('ميعاد وصول جديد', 'new ETA') + ' ' + e2.replace('T', ' '), ['pm', 'installation']); };
    $('#tp-go', A).onclick = async () => { try { const v = vs.find(x => x.id === t.vehicle_id), drv = ppl.find(p => p.id === t.driver_id), items = await fetchAll(() => S.sb.from('fab_items').select('*').in('id', t.item_ids || [0]));
        const { data: no } = await S.sb.rpc('next_dn_no'); const { data: emp } = drv ? await S.sb.from('employees').select('iqama_no,phone').eq('id', drv.id).maybeSingle() : { data: null };
        const { data: dn, error } = await S.sb.from('delivery_notes').insert({ dn_no: no || (Date.now() + ''), project_no: t.project_no, to_place: t.destination, driver_name: drv?.name || t.rent_driver || null, driver_iqama: emp?.iqama_no || null, truck_no: v ? v.plate : t.rent_vehicle, driver_phone: emp?.phone || drv?.phone || null, notes: t.tr_no, status: 'issued' }).select().single(); if (error) throw error;
        await S.sb.from('fab_items').update({ location: 'transit', dn_id: dn.id, updated_at: new Date().toISOString() }).in('id', t.item_ids || [0]); if (v) await S.sb.from('vehicles').update({ status: 'on_trip' }).eq('id', v.id);
        await S.sb.from('transport_requests').update({ status: 'departed', dn_id: dn.id, depart_at: new Date().toISOString() }).eq('id', id);
        await logEvent({ pcode: t.project_no }, 'trip:departed', `${t.tr_no} — DN ${dn.dn_no}`); await notify(['pm', 'installation'], `🚚 ${t.tr_no} ${t.project_no}: ${L('اتحركت — الوصول المتوقع', 'departed — ETA')} ${dt16(t.eta)} — DN ${dn.dn_no}`, { project_no: t.project_no, kind: 'inst' });
        m.close(); await printDN(dn, items); refreshInbox(); after ? after() : go(S.page); } catch (e) { fail(e); } }; }
  if (t.status === 'departed' && (fleet || ['installation', 'pm'].includes(role))) { A.innerHTML = `<button class="btn green" id="tp-dl">✔ ${L('وصلت', 'Delivered')}</button>`;
    $('#tp-dl', A).onclick = async () => { if (t.vehicle_id) await S.sb.from('vehicles').update({ status: 'available' }).eq('id', t.vehicle_id); done({ status: 'delivered', delivered_at: new Date().toISOString() }, 'delivered', L('وصلت الموقع', 'delivered to site'), 'pm'); }; }
}
async function pageTrips(scope) {
  const trs = await fetchAll(() => S.sb.from('transport_requests').select('*').order('id', { ascending: false })).catch(() => []);
  const rows = scope === 'inst' ? trs.filter(t => ['scheduled', 'departed', 'delivered'].includes(t.status)) : trs;
  $('#page').innerHTML = `<div class="page-head"><h1>🚚 ${scope === 'inst' ? L('جدول الشحنات للمواقع', 'Deliveries schedule') : L('طلبات النقل والرحلات', 'Transport requests & trips')}</h1></div>
    <div class="kpis">${['requested', 'prod_ok', 'store_ok', 'rent_requested', 'fleet', 'scheduled', 'departed'].map(k => `<div class="kpi"><div class="v num">${trs.filter(t => t.status === k).length}</div><div class="l">${TR_ST[k][0]}</div></div>`).join('')}</div><div id="tr-g"></div>`;
  grid($('#tr-g'), { rows, footer: true, onRow: t => openTrip(t.id), cols: trCols() });
}
Object.assign(PAGES, { fleet_trips: { t: 'طلبات النقل', ico: '🚚', r: () => pageTrips(), g: 'fleet' }, fleet_vehicles: { t: 'العربيات والسواقين', ico: '🚛', r: () => pageFleetVehicles(), g: 'fleet' }, inst_trips: { t: 'جدول الشحنات', ico: '📅', r: () => pageTrips('inst'), g: 'inst' } });
addProjTab('trans', () => '🚚 ' + L('النقل', 'Transport'), (el, code) => transportTab(el, code));
{ const base = inboxCounts;
  inboxCounts = async function () { const out = await base(); const q = async fn => { try { return await fn(); } catch (e) { return []; } }; const role = ME().role, adm = isCEO();
    const trs = await q(() => fetchAll(() => S.sb.from('transport_requests').select('id,tr_no,project_no,status,eta').in('status', ['requested', 'prod_ok', 'store_ok', 'fleet', 'scheduled', 'departed'])));
    trs.forEach(t => { const who = { requested: ['fab', role === 'fabrication' || isHead('fabrication')], prod_ok: ['store', role === 'storekeeper'], store_ok: ['fleet', role === 'fleet'], fleet: ['fleet', role === 'fleet'], scheduled: ['fleet', role === 'fleet'], departed: ['inst', role === 'installation'] }[t.status];
      if (who && (adm || who[1])) out.items.push([who[0], t.project_no, `🚚 ${t.tr_no}: ${TR_ST[t.status][0]}${t.eta && ['scheduled', 'departed'].includes(t.status) ? ' — ETA ' + dt16(t.eta) : ''}`, 'trip', t.id]); });
    if (adm || role === 'fleet') { const pos = await q(() => fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,category,status,received_at').eq('category', 'vehicle_rent').in('status', ['approved', 'sent'])));
      pos.filter(p => !p.received_at).forEach(p => out.items.push(['fleet', p.project_no, `🚛 ${p.po_no}: ${L('عربية إيجار — علّم الاستلام لما توصل', 'rented vehicle — mark received when it arrives')}`, 'po', p.id]));
      const vs = await q(() => fetchAll(() => S.sb.from('vehicles').select('id,plate,reg_expiry,insurance_expiry,inspection_expiry').eq('active', true)));
      vs.forEach(v => ['reg_expiry', 'insurance_expiry', 'inspection_expiry'].forEach(k => { if (v[k] && daysTo(v[k]) <= 30) out.items.push(['fleet', v.plate, `📄 ${v.plate}: ${{ reg_expiry: L('الاستمارة', 'registration'), insurance_expiry: L('التأمين', 'insurance'), inspection_expiry: L('الفحص الدوري', 'inspection') }[k]} ${L('بينتهي', 'expires')} ${v[k]}`, 'fleetv', v.id]); })); }
    if (adm || ['installation', 'pm'].includes(role)) { const eq = await q(() => fetchAll(() => S.sb.from('site_equipment').select('*').eq('active', true).eq('own', false)));
      if (eq.length) { const ds = await q(() => fetchAll(() => S.sb.from('equipment_days').select('equipment_id,day,worked').in('equipment_id', eq.map(e => e.id)).eq('worked', true)));
        eq.forEach(e => { const last = ds.filter(d => d.equipment_id === e.id).map(d => d.day).sort().pop() || e.from_date; if (last && -daysTo(last) >= 3) out.items.push(['inst', e.project_no, `🏗 ${e.name}: ${L('إيجار وقاعدة من غير شغل من', 'rented and idle since')} ${last} — ${L('رجّعها أو شغّلها', 'release it or use it')}`, 'equip', e.project_no]); }); } }
    if (adm || role === 'storekeeper' || role === 'installation') { const pos = await q(() => fetchAll(() => S.sb.from('v_pos').select('id,po_no,project_no,category,status,received_at').eq('category', 'apartment').in('status', ['approved', 'sent'])));
      pos.filter(p => !p.received_at && (adm || role === 'installation')).forEach(p => out.items.push(['inst', p.project_no, `🏠 ${p.po_no}: ${L('الشقة اتأجرت — علّم الاستلام', 'apartment rented — mark it received')}`, 'po', p.id])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; };
  const ob = openByCode; openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'trip') { await go(ME().role === 'installation' ? 'inst_trips' : 'fleet_trips'); return openTrip(x); }
    if (kind === 'fleetv') return go('fleet_vehicles');
    if (kind === 'equip') return openProject(x, 'equip');
    return ob(it); };
}
// fleet head can receive rented vehicles; installation receives apartments
{ const _op = openPo; openPo = async function (id) { await _op(id); const { data: p } = await S.sb.from('v_pos').select('*').eq('id', id).maybeSingle(); if (!p) return; const h = $('#page .page-head'); if (!h || $('#pw-rec') || $('#pw-rec2') || p.received_at || !['approved', 'sent'].includes(p.status)) return;
    if ((p.category === 'vehicle_rent' && ['fleet', 'admin'].includes(ME().role)) || (p.category === 'apartment' && ['installation', 'admin'].includes(ME().role))) {
      h.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-rec3">✔ ${L('استلام', 'Receive')}</button>`); $('#pw-rec3').onclick = () => receivePo(p, []); } }; }
if (!MODULES.proc.roles.includes('fleet')) MODULES.proc.roles.push('fleet');
