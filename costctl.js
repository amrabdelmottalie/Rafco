/* RAFCO ERP — Cost control (update 2.15.0)
   Budget from the approved estimate (same categories as the estimate sheet's cost table) → actuals from every source →
   item-by-item comparison, steel by weight, fabrication hours per ton by type, erection man-days and equipment days,
   all-projects board with a 90% alert, close-out report. Also: fabrication hour rates, non-project expenses and their
   allocation to projects (approved by the chief accountant, summary to the CEO), Aldrees fuel import, PO budget check. */
'use strict';

const CC_CATS = {
  material: ['خامات', 'Material'], fabrication: ['تصنيع (ساعات + مستهلكات)', 'Fabrication (hours + consumables)'], painting: ['دهان / جلفنة', 'Painting / galvanizing'],
  transport: ['نقل', 'Transport'], erection: ['تركيب (يوميات)', 'Erection (man-days)'], equipment: ['معدات', 'Equipment'], subcontract: ['مقاولين باطن', 'Sub-contractors'],
  design: ['تصميم وديتيلنج', 'Design & detailing'], overhead: ['مصروفات غير مباشرة', 'Overheads'], other: ['أخرى', 'Other']
};
const ccCat = k => L((CC_CATS[k] || [k, k])[0], (CC_CATS[k] || [k, k])[1]);
const CC_ALERT = 0.9;
const ccBar = (pct, w = 90) => { const c = pct > 100 ? '#b91c1c' : pct >= CC_ALERT * 100 ? '#d97706' : '#15803d'; return `<span class="pbar" style="width:${w}px"><i style="width:${Math.max(0, Math.min(100, pct || 0))}%;background:${c}"></i></span> <b class="num" style="color:${c}">${fmt(pct || 0, 0)}%</b>`; };
const ccEditor = () => hasR(['admin', 'accountant', 'pm']);
const ccAcc = () => hasR(['admin', 'accountant']);

// ---------- what kind of steel is it (for the hours-per-ton target) ----------
function ccKindOfLabel(label) {
  const s = String(label || '').toLowerCase();
  if (/rolled/.test(s)) return 'hot_rolled'; if (/built|buit/.test(s)) return 'peb'; if (/handrail/.test(s)) return 'handrail';
  if (/cage/.test(s)) return 'cage_ladder'; if (/ladder/.test(s)) return 'ladder'; if (/grating/.test(s)) return 'grating'; if (/check/.test(s)) return 'checkered_plate';
  if (/bolt|anchor|purlin|cladding|deck/.test(s)) return ''; return 'misc';
}
// from the section: built-up (plates) = PEB; IPE/HEA/UB/… = hot rolled; the PM can override per budget line
function ccKindOfItem(it) {
  const d = String(it.description || '').toUpperCase(), p = String(it.profile || '').toUpperCase().replace(/\s+/g, '');
  if (/HANDRAIL|GUARD ?RAIL/.test(d)) return 'handrail'; if (/CAGE/.test(d)) return 'cage_ladder'; if (/LADDER/.test(d)) return 'ladder';
  if (/GRATING/.test(d)) return 'grating'; if (/CHECK|CHEQU/.test(d)) return 'checkered_plate';
  if (/^(PL|BU|WP|WB|PLT)|^\d+\*\d+\*|^\d+X\d+X\d+X\d+/.test(p)) return 'peb';
  if (/^(IPE|IPN|HEA|HEB|HEM|UB|UC|W\d|UPN|UPE|PFC|C\d|L\d|SHS|RHS|CHS|HSS|PIPE|TUBE|UNP|UKB|UKC)/.test(p)) return 'hot_rolled';
  return 'misc';
}
let FAB_RATES = null;
async function loadFabRates(force) { if (!FAB_RATES || force) FAB_RATES = await fetchAll(() => S.sb.from('fab_rates').select('*').order('sort')).catch(() => []); return FAB_RATES; }
const ratesMap = arr => Object.fromEntries((arr || []).map(r => [r.kind, nz(r.hours_per_ton)]));
async function ccProjectRates(code) {
  const [{ data: snap }, cur] = await Promise.all([S.sb.from('project_rates').select('*').eq('project_no', code).maybeSingle().then(r => r, () => ({ data: null })), loadFabRates()]);
  return { rates: snap?.rates || ratesMap(cur), snap, current: ratesMap(cur) };
}

// ---------- budget from the estimate ----------
// the erection plan has its own table (project_plans), so that Sales employees, who read projects, don't read rents and man-days
async function ccPlanOf(code) {
  const { data } = await S.sb.from('project_plans').select('plan').eq('project_no', code).maybeSingle().then(r => r, () => ({ data: null }));
  return data?.plan || (S.projects || []).find(p => p.project_no === code)?.install_plan || [];
}
async function ccEstimateBudget(code) {
  const pj = (S.projects || []).find(p => p.project_no === code); if (!pj?.rfq_id) throw new Error(L('المشروع مش مربوط بعرض سعر / استيميشن', 'The project is not linked to an estimate'));
  const ests = await fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', pj.rfq_id).order('id'));
  const use = ests.some(e => e.status === 'approved') ? ests.filter(e => e.status === 'approved') : ests;
  if (!use.length) throw new Error(L('مفيش استيميشن للمشروع ده', 'No estimate for this project'));
  await needEstLibs();
  const lines = []; let sell = 0, sort = 0, erectTot = 0; const oldPlans = [];
  const add = (o) => { const k = o.cat + '|' + o.label + '|' + (o.fab_kind || ''); const x = lines.find(l => l._k === k);
    if (x) { for (const f of ['amount', 'weight_t', 'hours', 'man_days', 'equip_days']) if (o[f] != null) x[f] = nz(x[f]) + nz(o[f]); } else lines.push({ _k: k, sort: sort++, source: 'estimate', ...o }); };
  for (const e of use) {
    const R = Est.create(e.inputs || {}).results(), c = R.costs; sell += R.total != null ? nz(R.total) : nz(c.supply) + nz(c.erection);
    for (const r of c.rows) {
      const kind = ccKindOfLabel(r.label), lbl = r.label.replace(/\s+/g, ' ').trim();
      if (r.mat) add({ cat: 'material', label: lbl, weight_t: r.w + r.scrap, amount: r.mat, est_id: e.id });
      if (r.fab) add({ cat: 'fabrication', label: lbl, fab_kind: kind || null, weight_t: kind ? r.w : null, amount: r.fab, est_id: e.id });
      if (r.paint) add({ cat: 'painting', label: lbl, weight_t: r.w, amount: r.paint, est_id: e.id });
    }
    if (c.trans) add({ cat: 'transport', label: L('نقل للموقع', 'Transport to site'), amount: c.trans, est_id: e.id });
    erectTot += nz(c.erect); oldPlans.push(...(e.install_plan || []));
    if (c.overhead) add({ cat: 'overhead', label: L('مصروفات غير مباشرة (نسبة الاستيميشن)', 'Overheads (estimate %)'), amount: c.overhead, est_id: e.id });
  }
  { const e = use[0];
    const own = await ccPlanOf(code), plan = own.length ? own : oldPlans;   // 2.16: the erection plan lives in Cost Control (per project)
    const labour = plan.filter(p => p.kind === 'labour'), equip = plan.filter(p => p.kind === 'equip');
    if (labour.length) { const md = labour.reduce((a, p) => a + nz(p.man_days), 0); labour.forEach(p => add({ cat: 'erection', label: p.item || L('تركيب', 'Erection'), man_days: nz(p.man_days), amount: md ? erectTot * nz(p.man_days) / md : 0, est_id: null })); }
    else if (erectTot) add({ cat: 'erection', label: L('تركيب', 'Erection'), amount: erectTot, est_id: null });
    equip.forEach(p => add({ cat: 'equipment', label: p.name || L('معدة', 'Equipment'), equip_days: nz(p.days), amount: p.own ? 0 : nz(p.monthly_rent) / 30 * nz(p.days), note: p.own ? L('معدة RAFCO', 'RAFCO equipment') : (p.monthly_rent ? `${money(p.monthly_rent)} / ${L('شهر', 'month')}` : null), est_id: null }));
  }
  return { lines: lines.map(({ _k, ...l }) => l), sell };
}
async function ccSeedBudget(code) {
  const { lines, sell } = await ccEstimateBudget(code);
  const old = await fetchAll(() => S.sb.from('project_budget_lines').select('id,source').eq('project_no', code));
  if (old.length && !(await confirmBox(L('البادجت هيتبني من جديد من الاستيميشن (السطور اليدوية هتفضل). تكمل؟', 'The budget will be rebuilt from the estimate (manual lines stay). Continue?')))) return false;
  const del = old.filter(o => o.source === 'estimate').map(o => o.id);
  if (del.length) { const { error } = await S.sb.from('project_budget_lines').delete().in('id', del); if (error) throw error; }
  const by = myName();
  const { error } = await S.sb.from('project_budget_lines').insert(lines.map(l => ({ ...l, project_no: code, updated_by_name: by }))); if (error) throw error;
  await S.sb.from('projects').update({ budget_from: 'estimate', budget_at: new Date().toISOString(), sell_value: sell }).eq('project_no', code);
  const { data: snap } = await S.sb.from('project_rates').select('project_no').eq('project_no', code).maybeSingle();
  if (!snap) await S.sb.from('project_rates').insert({ project_no: code, rates: ratesMap(await loadFabRates(true)), by_name: by });
  await logEvent({ pcode: code }, 'note', L('بادجت التكلفة اتبنى من الاستيميشن: ', 'Cost budget built from the estimate: ') + money(lines.reduce((a, l) => a + nz(l.amount), 0)) + ' SAR');
  return true;
}

// ---------- actuals: every source, each line keeps where it came from ----------
const PO_CAT = { consumables: 'fabrication', paint: 'painting', vehicle_rent: 'transport', subcontract: 'subcontract', equipment: 'equipment', sheeting: 'material', fasteners: 'material', plates: 'material', hot_rolled: 'material' };
const PO_NOT_PROJECT = ['spare_parts', 'machine', 'vehicle', 'appliance', 'apartment'];
const ACC_CAT = { '501000': 'material', '501100': 'fabrication', '501200': 'subcontract', '501300': 'painting', '501400': 'transport', '501500': 'erection', '602200': 'transport', '602900': 'transport' };
const ALLOC_CAT = { vehicle: 'transport', machine: 'fabrication', factory: 'fabrication', injury: 'erection', fine: 'transport', admin: 'overhead', other: 'overhead' };
const FAB_STAGES = ['cut', 'st_fab', 'st_weld', 'st_blast', 'st_paint'];
async function ccActuals(code, budgetLines) {
  await loadRates().catch(() => {});
  const q = (fn) => fetchAll(fn).catch(() => []);
  const [pos, mvAll, wh, sw, wl, dues, eq, eqd, prq, jl, al, items, trs] = await Promise.all([
    q(() => S.sb.from('v_pos').select('*').eq('project_no', code)),
    q(() => S.sb.from('movements').select('id,mv_date,qty_in,qty_out,unit_wt,price,po_line_id,po_inv,voucher,type,size,descr').eq('project_no', code)),
    q(() => S.sb.from('work_hours').select('*').eq('project_no', code)),
    q(() => S.sb.from('stage_work').select('item_id,dept,stage,employee_id,hours,weight_kg,work_date').eq('project_no', code)),
    q(() => S.sb.from('work_logs').select('*').eq('project_no', code)),
    q(() => S.sb.from('labour_dues').select('*').eq('project_no', code).in('status', ['acc_ok', 'approved', 'paid'])),
    q(() => S.sb.from('site_equipment').select('*').eq('project_no', code)),
    Promise.resolve(null),
    q(() => S.sb.from('pay_requests').select('*').eq('project_no', code).is('po_id', null).in('status', ['in_sheet', 'paid'])),
    q(() => S.sb.from('acc_lines').select('id,account_id,label,debit,credit,line_date,move_id,cost_center').eq('project_no', code)),
    q(() => S.sb.from('cost_allocations').select('*').eq('project_no', code).eq('status', 'approved')),
    q(() => S.sb.from('fab_items').select('id,kind,profile,description,qty,weight_kg,cut,st_fab,st_weld,st_blast,st_paint,st_lift,st_handover').eq('project_no', code).eq('kind', 'assembly')),
    q(() => S.sb.from('transport_requests').select('id,vehicle_id,rent,status').eq('project_no', code))]);
  const days = eq.length ? await q(() => S.sb.from('equipment_days').select('*').in('equipment_id', eq.map(e => e.id))) : [];
  let moves = [], accs = [], exps = [];
  if (jl.length) [moves, accs] = await Promise.all([q(() => S.sb.from('acc_moves').select('id,name,move_type,state,po_id,move_date').in('id', [...new Set(jl.map(l => l.move_id))])), q(() => S.sb.from('acc_accounts').select('id,code,type,name,name_ar,legacy'))]);
  if (al.length) exps = await q(() => S.sb.from('expense_items').select('*').in('id', [...new Set(al.map(a => a.expense_id))]));
  const L_ = []; const push = (cat, src, label, amount, o = {}) => { if (!nz(amount) && !o.keep) return; L_.push({ cat, src, label, amount: nz(amount), ...o }); };
  // 1) purchase orders (committed, excl. VAT) — drafts and cancelled don't count
  const live = pos.filter(p => !['draft', 'cancelled'].includes(p.status) && !PO_NOT_PROJECT.includes(p.category));
  live.forEach(p => push(PO_CAT[p.category] || 'material', 'po', `${p.po_no} — ${p.supplier_name || ''}`, p.subtotal, { date: p.po_date, w: nz(p.weight_kg) / 1000, ref: p.id }));
  const poSteelW = live.filter(p => (PO_CAT[p.category] || 'material') === 'material').reduce((a, p) => a + nz(p.weight_kg), 0) / 1000;
  // 2) store issues: only what was drawn from stock beyond the project's own purchases (no double count)
  // bought without a PO (purchases.js): the cost is in the posted invoice, so issuing it to the project is not a second cost
  const BACK = 'مرتجع للمورد', directW = mvAll.reduce((a, m) => a + (m.voucher === BACK ? -nz(m.qty_out) : /^BILL\//.test(m.po_inv || '') ? nz(m.qty_in) : 0) * nz(m.unit_wt), 0) / 1000;
  const mv = mvAll.filter(m => nz(m.qty_out) > 0 && m.voucher !== BACK);
  const issW = mv.reduce((a, m) => a + nz(m.qty_out) * nz(m.unit_wt), 0) / 1000;
  const matB = (budgetLines || []).filter(l => l.cat === 'material' && nz(l.weight_t));
  const budRate = matB.reduce((a, l) => a + nz(l.amount), 0) / (matB.reduce((a, l) => a + nz(l.weight_t), 0) || 1);
  const priced = mv.filter(m => nz(m.price) && nz(m.unit_wt)); const stockRate = priced.length ? priced.reduce((a, m) => a + nz(m.price) * nz(m.qty_out), 0) / (priced.reduce((a, m) => a + nz(m.unit_wt) * nz(m.qty_out), 0) / 1000) : budRate;
  const fromStock = Math.max(0, issW - poSteelW - Math.max(0, directW));
  if (fromStock > 0.001) push('material', 'store', L(`صرف من المخزن زيادة عن مشتريات المشروع (${fmt(fromStock, 2)} t × ${money(stockRate)})`, `Issued from stock beyond the project's purchases (${fmt(fromStock, 2)} t × ${money(stockRate)})`), fromStock * stockRate, { w: fromStock, est: !priced.length });
  // 3) hours × rate
  const H = { fabrication: 0, erection: 0, design: 0 }, MD = { erection: 0 };
  const dueEmp = new Set(dues.flatMap(d => (d.lines || []).map(x => x.employee_id)));
  const onPieces = {}; sw.forEach(w => { const k = w.employee_id + '|' + w.work_date; onPieces[k] = (onPieces[k] || 0) + nz(w.hours); });   // the foreman's day sheet counts only above the hours on the pieces
  if (sw.length) wh.forEach(w => { if (w.src === 'crew') w.hours = Math.max(0, nz(w.hours) - (onPieces[w.employee_id + '|' + w.work_date] || 0)); });
  wh.forEach(w => { const c = w.stage === 'fabrication' ? 'fabrication' : w.stage === 'installation' ? 'erection' : !w.stage || ['design', 'detailing', 'procurement'].includes(w.stage) ? 'design' : 'other';
    if (c === 'erection' && w.src === 'crew' && dueEmp.has(w.employee_id)) return;   // paid by the day in "dues" below
    H[c] = (H[c] || 0) + nz(w.hours); if (c === 'erection') MD.erection += nz(w.hours) / H_DAY;
    push(c, 'hours', `${w.person_name || ''} — ${fmt(w.hours)} h`, nz(w.hours) * (rateOfUser(w.person_id) || rateOfEmp(w.employee_id)), { date: w.work_date, h: nz(w.hours), group: 'hours' }); });
  const logs = sw.length ? sw : wl;
  logs.forEach(w => { const c = w.dept === 'installation' ? 'erection' : 'fabrication'; H[c] += nz(w.hours); if (c === 'erection') MD.erection += nz(w.hours) / H_DAY;
    if (c === 'erection' && dueEmp.has(w.employee_id)) return; push(c, 'hours', `${w.person_name || w.employee_name || ''} — ${fmt(w.hours)} h`, nz(w.hours) * rateOfEmp(w.employee_id), { date: w.work_date || w.log_date, h: nz(w.hours), group: 'hours' }); });
  dues.forEach(d => { const md = (d.lines || []).reduce((a, x) => a + nz(x.days), 0); MD.erection += md; push('erection', 'dues', `${d.ld_no || ''} ${L('يوميات', 'man-days')} ${fmt(md)} (${d.period_from} → ${d.period_to})`, d.total, { date: d.period_to, md }); });
  // 4) equipment: own or without a PO by days (rented ones are in their PO)
  const ED = {};
  eq.forEach(e => { const n = days.filter(d => d.equipment_id === e.id && d.worked).length; ED[e.name] = (ED[e.name] || 0) + n; if (!e.po_id) push('equipment', 'equip', `${e.name} — ${n} ${L('يوم', 'days')}${e.own ? ' (RAFCO)' : ''}`, n * nz(e.day_rate), { ed: n }); });
  // 5) payment requests without a PO
  prq.forEach(p => push('other', 'payreq', `${p.req_no || ''} ${p.payee} — ${p.reason || ''}`, p.amount, { date: (p.created_at || '').slice(0, 10) }));
  // 6) journal lines tagged to the project (manual entries, bills without a PO, custody expenses) on cost accounts
  const mvBy = Object.fromEntries(moves.map(m => [m.id, m])), acBy = Object.fromEntries(accs.map(a => [a.id, a]));
  // a cancelled document counts together with its reversing entry, so the two cancel out as they do in the ledger
  jl.forEach(l => { const m = mvBy[l.move_id], a = acBy[l.account_id]; if (!m || !a || m.state === 'draft' || m.po_id || !['entry', 'in_invoice', 'in_refund'].includes(m.move_type) || !String(a.type).startsWith('expense')) return;
    push(accLeg(a, ACC_CAT) || 'other', 'journal', `${m.name || ''} — ${a.code} ${L(a.name_ar || a.name, a.name)}${l.label ? ' — ' + l.label : ''}`, nz(l.debit) - nz(l.credit), { date: l.line_date || m.move_date, ref: m.id }); });
  // 7) approved allocations (management only — the journal stays as it is)
  const exBy = Object.fromEntries(exps.map(x => [x.id, x]));
  al.forEach(a => { const x = exBy[a.expense_id] || {}; push(ALLOC_CAT[x.kind] || 'overhead', 'alloc', `${L('توزيع', 'Allocation')}: ${x.descr || x.kind || ''} (${a.basis || ''})`, a.amount, { date: x.exp_date, alloc: true }); });
  // steel progress and hours by type
  const byKind = {}; let fabW = 0, erW = 0, totW = 0;
  const itemKind = {}; items.forEach(it => { const w = nz(it.weight_kg) * (nz(it.qty) || 1) / 1000, k = ccKindOfItem(it); itemKind[it.id] = k; totW += w;
    const b = byKind[k] = byKind[k] || { w: 0, done: 0, h: 0 }; b.w += w; const prog = FAB_STAGES.filter(s => it[s]).length / FAB_STAGES.length; b.done += w * prog; fabW += w * prog; if (it.st_lift || it.st_handover) erW += w; });
  sw.filter(w => w.dept !== 'installation').forEach(w => { const k = itemKind[w.item_id] || 'misc'; (byKind[k] = byKind[k] || { w: 0, done: 0, h: 0 }).h += nz(w.hours); });
  return { lines: L_, H, MD, ED, byKind, steel: { designed: totW, purchased: poSteelW + Math.max(0, directW), issued: issW, fabricated: fabW, erected: erW }, trips: trs.filter(t => t.vehicle_id && !t.rent).length };
}

// ---------- the project cost view ----------
async function ccProjectView(el, code) {
  el.innerHTML = `<div class="muted">${L('جاري الحساب…', 'Calculating…')}</div>`;
  const [bud, { rates, snap, current }, pj] = await Promise.all([fetchAll(() => S.sb.from('project_budget_lines').select('*').eq('project_no', code).order('sort')).catch(() => []), ccProjectRates(code),
    S.sb.from('projects').select('*').eq('project_no', code).maybeSingle().then(r => r.data || {}, () => ({}))]);
  const A = await ccActuals(code, bud);
  const close = await S.sb.from('project_closeout').select('*').eq('project_no', code).maybeSingle().then(r => r.data, () => null);
  const cats = Object.keys(CC_CATS), sumB = c => bud.filter(l => l.cat === c).reduce((a, l) => a + nz(l.amount), 0);
  const sumA = (c, alloc) => A.lines.filter(l => l.cat === c && (alloc === undefined || !!l.alloc === alloc)).reduce((a, l) => a + l.amount, 0);
  const tB = cats.reduce((a, c) => a + sumB(c), 0), tDirect = A.lines.filter(l => !l.alloc).reduce((a, l) => a + l.amount, 0), tFull = A.lines.reduce((a, l) => a + l.amount, 0);
  const sell = noVat(pj.contract_value) || nz(pj.sell_value);   // costs are before VAT, so the price is too
  const pctOf = (a, b) => b ? a / b * 100 : 0;
  const cls = (a, b) => !b ? '' : a > b + 0.01 ? 'neg' : a >= b * CC_ALERT ? 'warn-t' : 'ok-t';
  const ed = ccEditor();
  // hours per ton by type
  const kinds = [...new Set([...Object.keys(A.byKind), ...bud.filter(l => l.fab_kind).map(l => l.fab_kind)])].filter(Boolean);
  const KL = Object.fromEntries((FAB_RATES || []).map(r => [r.kind, L(r.label_ar, r.label_en)]));
  const steelB = bud.filter(l => l.cat === 'material' && ccKindOfLabel(l.label)).reduce((a, l) => a + nz(l.weight_t), 0);
  const mdB = bud.filter(l => l.cat === 'erection').reduce((a, l) => a + nz(l.man_days), 0);
  const erProg = A.steel.designed ? A.steel.erected / A.steel.designed : 0;
  const pre = nz((await S.sb.rpc('wh_before', { p_project: code })).data);   // hours before the contract: overhead, shown only (nothing before SQL 36)
  el.innerHTML = `
    <div class="page-head" style="margin:0 0 8px"><h3 style="margin:0">💹 ${L('التكلفة: البادجت قدام الفعلي', 'Cost: budget vs actual')}</h3><div class="grow"></div>
      ${ed ? `<button class="btn ghost sm" id="cc-seed">⟳ ${L('ابني البادجت من الاستيميشن', 'Build budget from estimate')}</button><button class="btn ghost sm" id="cc-add">+ ${L('سطر بادجت', 'Budget line')}</button>` : ''}
      ${ed && !close ? `<button class="btn sm" id="cc-close">🏁 ${L('تقرير الإقفال', 'Close-out report')}</button>` : ''}${close ? `<span class="pill in">🏁 ${L('مقفول', 'Closed')} ${esc((close.closed_at || '').slice(0, 10))}</span>` : ''}</div>
    ${!bud.length ? `<div class="msg">${L('لسه مفيش بادجت للمشروع. دوس "ابني البادجت من الاستيميشن" — بياخد أرقام شيت الاستيميشن المعتمد (خامات، تصنيع، دهان، نقل، تركيب، غير مباشر).', 'No budget yet. Press "Build budget from estimate" — it takes the approved estimate sheet figures.')}</div>` : ''}
    <div class="kpis">
      <div class="kpi"><div class="v num">${money(tB)}</div><div class="l">${L('البادجت SAR', 'Budget SAR')}</div></div>
      <div class="kpi"><div class="v num ${cls(tDirect, tB)}">${money(tDirect)}</div><div class="l">${L('التكلفة المباشرة الفعلية', 'Actual direct cost')} — ${fmt(pctOf(tDirect, tB), 0)}%</div></div>
      <div class="kpi"><div class="v num ${cls(tFull, tB)}">${money(tFull)}</div><div class="l">${L('التكلفة الكاملة (مع التوزيع)', 'Full cost (with allocations)')}</div></div>
      ${sell ? `<div class="kpi"><div class="v num ${sell - tFull < 0 ? 'neg' : ''}">${money(sell - tFull)}</div><div class="l">${L('الهامش الحالي', 'Current margin')} — ${fmt(pctOf(sell - tFull, sell), 1)}% ${L('من', 'of')} ${money(sell)} ${L('قبل الضريبة', 'before VAT')}</div></div>` : ''}
    </div>
    ${pre ? `<p class="muted" id="cc-pre">🕘 ${L('ساعات قبل العقد:', 'Hours before the contract:')} <b class="num">${fmt(pre, 1)}</b> — ${L('للعلم بس، محسوبة أوفر هيد ومش داخلة في تكلفة المشروع.', 'for information only: they are overhead, not in this project\'s cost.')}</p>` : ''}
    <div class="card"><table class="grid bud"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('البادجت', 'Budget')}</th><th>${L('الفعلي المباشر', 'Actual direct')}</th><th>${L('موزّع', 'Allocated')}</th><th>${L('الفرق', 'Variance')}</th><th>%</th><th></th></tr></thead><tbody>
      ${cats.map(c => { const b = sumB(c), a = sumA(c, false), x = sumA(c, true); if (!b && !a && !x) return ''; const t = a + x;
        return `<tr data-cc="${c}" style="cursor:pointer"><td><b>${esc(ccCat(c))}</b></td><td class="num">${money(b)}</td><td class="num">${money(a)}</td><td class="num">${x ? money(x) : ''}</td>
          <td class="num ${b - t < 0 ? 'neg' : ''}">${b ? money(b - t) : ''}</td><td>${b ? ccBar(pctOf(t, b)) : ''}</td><td>${b ? (t > b + 0.01 ? '🔴' : t >= b * CC_ALERT ? '🟠' : '🟢') : (t ? '⚪' : '')}</td></tr>`; }).join('')}
      <tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${money(tB)}</td><td class="num">${money(tDirect)}</td><td class="num">${money(tFull - tDirect)}</td><td class="num ${tB - tFull < 0 ? 'neg' : ''}">${money(tB - tFull)}</td><td>${tB ? ccBar(pctOf(tFull, tB)) : ''}</td><td></td></tr></tbody></table>
      <p class="muted">${L('دوس على أي بند تشوف تفاصيله (كل سطر جاي منين). التوزيع للإدارة بس — القيود الأصلية في الحسابات زي ما هي.', 'Click a row to see where every amount came from. Allocation is for management only — the original journal entries stay as they are.')}</p></div>
    <div class="cols2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:12px;margin-top:12px">
      <div class="card"><h4 style="margin-top:0">⚖ ${L('الحديد بالوزن (طن)', 'Steel by weight (t)')}</h4><table class="grid">
        <tr><td>${L('في الاستيميشن', 'Estimated')}</td><td class="num">${fmt(steelB, 2)}</td></tr><tr><td>${L('في التصميم (قطع التصنيع)', 'Designed (fab items)')}</td><td class="num ${steelB && A.steel.designed > steelB * 1.02 ? 'neg' : ''}">${fmt(A.steel.designed, 2)}</td></tr>
        <tr><td>${L('اتشترى (أوامر شراء)', 'Purchased (POs)')}</td><td class="num">${fmt(A.steel.purchased, 2)}</td></tr><tr><td>${L('اتصرف من المخزن', 'Issued from store')}</td><td class="num">${fmt(A.steel.issued, 2)}</td></tr>
        <tr><td>${L('اتصنّع (حسب المراحل)', 'Fabricated (by stages)')}</td><td class="num">${fmt(A.steel.fabricated, 2)}</td></tr><tr><td>${L('اتركّب', 'Erected')}</td><td class="num">${fmt(A.steel.erected, 2)}</td></tr></table></div>
      <div class="card" style="grid-column:1/-1;overflow-x:auto;order:9"><h4 style="margin-top:0">⏱ ${L('ساعات التصنيع للطن', 'Fabrication hours per ton')} ${snap ? `<span class="muted" style="font-weight:400">— ${L('معدلات يوم فتح المشروع', 'rates from project opening')} ${esc((snap.taken_at || '').slice(0, 10))}</span>` : ''}</h4>
        <table class="grid"><thead><tr><th>${L('النوع', 'Type')}</th><th>${L('المعدل h/t', 'Rate h/t')}</th><th>${L('الوزن t', 'Weight t')}</th><th>${L('ساعات مستهدفة', 'Target h')}</th><th>${L('ساعات مكتسبة', 'Earned h')}</th><th>${L('ساعات فعلية', 'Actual h')}</th></tr></thead><tbody>
        ${kinds.map(k => { const b = A.byKind[k] || { w: 0, done: 0, h: 0 }, r = nz(rates[k]); const earned = b.done * r;
          return `<tr><td>${esc(KL[k] || k)}</td><td class="num">${fmt(r)}</td><td class="num">${fmt(b.w, 2)}</td><td class="num">${fmt(b.w * r, 0)}</td><td class="num">${fmt(earned, 0)}</td><td class="num ${b.h > earned + 0.5 ? 'neg' : ''}">${fmt(b.h, 0)}</td></tr>`; }).join('') || `<tr><td colspan="6" class="muted">${L('لسه مفيش قطع تصنيع', 'No fabrication items yet')}</td></tr>`}</tbody></table>
        ${ed && snap && JSON.stringify(snap.rates) !== JSON.stringify(current) ? `<button class="btn ghost sm" id="cc-rerate">⟳ ${L('طبّق المعدلات الحالية على المشروع', 'Re-apply current rates to this project')}</button>` : ''}
        <p class="muted">${L('المكتسبة = وزن اللي اتعمل × المعدل حسب المراحل اللي خلصت. لو الفعلي أكبر من المكتسب يبقى أحمر.', 'Earned = weight done × rate, by completed stages. Red when actual is above earned.')}</p></div>
      <div class="card"><h4 style="margin-top:0">🏗️ ${L('التركيب: يوميات ومعدات', 'Erection: man-days & equipment')} ${ed ? `<button class="btn ghost sm" id="cc-iplan" style="float:inline-end">✎ ${L('خطة التركيب', 'Erection plan')}</button>` : ''}</h4><table class="grid">
        <tr><td>${L('يوميات مستهدفة', 'Target man-days')}</td><td class="num">${fmt(mdB, 0)}</td></tr><tr><td>${L('مكتسبة (حسب اللي اتركب)', 'Earned (by erected weight)')} ${fmt(erProg * 100, 0)}%</td><td class="num">${fmt(mdB * erProg, 0)}</td></tr>
        <tr><td>${L('يوميات فعلية', 'Actual man-days')}</td><td class="num ${A.MD.erection > mdB * erProg + 0.5 && mdB ? 'neg' : ''}">${fmt(A.MD.erection, 1)}</td></tr>
        ${bud.filter(l => l.cat === 'equipment').map(l => { const act = Object.entries(A.ED).filter(([n]) => n.toLowerCase().includes(String(l.label).toLowerCase().split(/\s/)[0]) || String(l.label).toLowerCase().includes(n.toLowerCase().split(/\s/)[0])).reduce((a, [, d]) => a + d, 0);
          return `<tr><td>${esc(l.label)} — ${L('أيام', 'days')}</td><td class="num ${act > nz(l.equip_days) && nz(l.equip_days) ? 'neg' : ''}">${fmt(act)} / ${fmt(l.equip_days)}</td></tr>`; }).join('')}
        ${Object.entries(A.ED).filter(([n]) => !bud.some(l => l.cat === 'equipment' && (n.toLowerCase().includes(String(l.label).toLowerCase().split(/\s/)[0])))).map(([n, d]) => `<tr><td>${esc(n)} — ${L('أيام (مش في الخطة)', 'days (not planned)')}</td><td class="num">${fmt(d)}</td></tr>`).join('')}
        <tr><td>${L('نقلات بعربيات RAFCO', 'Trips with RAFCO trucks')}</td><td class="num">${fmt(A.trips)}</td></tr></table></div>
    </div>
    <h3 class="sec">${L('سطور البادجت', 'Budget lines')}</h3><div id="cc-lines"></div>`;
  grid($('#cc-lines', el), { rows: bud, footer: true, onRow: ed ? l => ccEditLine(code, l, () => ccProjectView(el, code)) : null, cols: [
    { key: 'cat', label: L('البند', 'Item'), f: l => esc(ccCat(l.cat)) }, { key: 'label', label: L('الوصف', 'Description'), f: l => `${esc(l.label)}${l.fab_kind ? ` <span class="pill gray">${esc(KL[l.fab_kind] || l.fab_kind)}</span>` : ''}${l.note ? ` <span class="muted">${esc(l.note)}</span>` : ''}` },
    { key: 'weight_t', label: L('وزن t', 'Weight t'), num: true }, { key: 'man_days', label: L('يوميات', 'Man-days'), num: true, sum: true }, { key: 'equip_days', label: L('أيام معدة', 'Equip. days'), num: true },
    { key: 'amount', label: L('المبلغ SAR', 'Amount SAR'), num: true, sum: true }, { key: 'source', label: L('المصدر', 'Source'), f: l => l.source === 'estimate' ? L('الاستيميشن', 'Estimate') : L('يدوي', 'Manual') }] });
  $$('[data-cc]', el).forEach(tr => tr.onclick = () => ccDetail(tr.dataset.cc, A.lines.filter(l => l.cat === tr.dataset.cc), bud.filter(l => l.cat === tr.dataset.cc)));
  const on = (id, fn) => { const b = $('#' + id, el); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(e); } b.disabled = false; }; };
  on('cc-seed', async () => { if (await ccSeedBudget(code)) { toast(L('البادجت اتبنى ✔', 'Budget built ✔')); ccProjectView(el, code); } });
  on('cc-add', () => ccEditLine(code, null, () => ccProjectView(el, code)));
  // 2.16: the erection plan (man-days per item, equipment days + monthly rent) is set here per project, not in the estimate
  on('cc-iplan', async () => { const pj = (S.projects || []).find(p => p.project_no === code) || {};
    let plan = await ccPlanOf(code); if (!plan.length) { const ests = pj.rfq_id ? await fetchAll(() => S.sb.from('estimations').select('install_plan,status').eq('rfq_id', pj.rfq_id)).catch(() => []) : []; plan = ests.flatMap(e => e.install_plan || []); }
    const m = modal({ wide: true, title: `🏗️ ${L('خطة التركيب', 'Erection plan')} — ${code} — ${pname(code)}`, body: '<div id="ip-b"></div>' });
    instPlanTab($('#ip-b', m.el), { install_plan: plan }, true, async clean => { const r = await S.sb.from('projects').update({ install_plan: clean }).eq('project_no', code); if (!r.error) { pj.install_plan = clean;
      if (await confirmBox(L('تحدّث سطور التركيب والمعدات في البادجت من الخطة دي؟', 'Update the erection and equipment budget lines from this plan?'))) { try { await ccSeedBudget(code); } catch (e) { fail(e); } } m.close(); ccProjectView(el, code); } return r; }); });
  on('cc-rerate', async () => { if (!(await confirmBox(L('هتطبق معدلات ساعات التصنيع الحالية بدل معدلات يوم فتح المشروع. تكمل؟', 'Apply the current fabrication rates instead of the ones from project opening?')))) return;
    const { error } = await S.sb.from('project_rates').upsert({ project_no: code, rates: current, taken_at: new Date().toISOString(), by_name: myName() }); if (error) throw error; ccProjectView(el, code); });
  on('cc-close', () => ccCloseout(code, { bud, A, tB, tDirect, tFull, sell, steelB, mdB }, () => ccProjectView(el, code)));
}
function ccDetail(cat, lines, bud) {
  const SRC = { po: L('أمر شراء', 'PO'), store: L('مخزن', 'Store'), hours: L('ساعات', 'Hours'), dues: L('يوميات', 'Man-days'), equip: L('معدات', 'Equipment'), payreq: L('طلب صرف', 'Pay request'), journal: L('قيد', 'Journal'), alloc: L('توزيع', 'Allocation') };
  const hrs = lines.filter(l => l.group === 'hours'), rest = lines.filter(l => l.group !== 'hours');
  const hrsRow = hrs.length ? [{ src: 'hours', label: `${hrs.length} ${L('تسجيل ساعات', 'hour logs')} — ${fmt(hrs.reduce((a, l) => a + nz(l.h), 0))} h`, amount: hrs.reduce((a, l) => a + l.amount, 0) }] : [];
  const m = modal({ wide: true, title: `${ccCat(cat)} — ${L('التفاصيل', 'details')}`, body: `<div id="ccd-b"></div><h4>${L('في البادجت', 'In the budget')}</h4><div id="ccd-l"></div>` });
  grid($('#ccd-b', m.el), { rows: [...rest, ...hrsRow].sort((a, b) => b.amount - a.amount), footer: true, cols: [{ key: 'src', label: L('المصدر', 'Source'), f: l => esc(SRC[l.src] || l.src) },
    { key: 'date', label: L('التاريخ', 'Date'), f: l => `<span class="num">${esc(l.date || '')}</span>` }, { key: 'label', label: L('البيان', 'Description'), f: l => esc(l.label) + (l.est ? ` <span class="pill warn">${L('مقدّر', 'estimated')}</span>` : '') },
    { key: 'amount', label: 'SAR', num: true, sum: true }] });
  grid($('#ccd-l', m.el), { rows: bud, footer: true, cols: [{ key: 'label', label: L('الوصف', 'Description') }, { key: 'weight_t', label: 't', num: true }, { key: 'amount', label: 'SAR', num: true, sum: true }] });
}
function ccEditLine(code, l, done) {
  const KO = (FAB_RATES || []).map(r => `<option value="${r.kind}" ${l?.fab_kind === r.kind ? 'selected' : ''}>${esc(L(r.label_ar, r.label_en))}</option>`).join('');
  const m = modal({ title: l ? L('تعديل سطر بادجت', 'Edit budget line') : L('سطر بادجت جديد', 'New budget line'), body: `<div class="form-grid">
    <div class="field"><label>${L('البند', 'Item')}</label><select id="bl-c">${Object.keys(CC_CATS).map(c => `<option value="${c}" ${l?.cat === c ? 'selected' : ''}>${esc(ccCat(c))}</option>`).join('')}</select></div>
    <div class="field span2"><label>${L('الوصف', 'Description')}</label><input id="bl-l" value="${esc(l?.label || '')}"></div>
    <div class="field"><label>${L('نوع التصنيع (للساعات)', 'Fabrication type (for hours)')}</label><select id="bl-k"><option value=""></option>${KO}</select></div>
    <div class="field"><label>${L('الوزن t', 'Weight t')}</label><input type="number" step="0.01" id="bl-w" value="${esc(l?.weight_t ?? '')}"></div>
    <div class="field"><label>${L('يوميات', 'Man-days')}</label><input type="number" step="0.5" id="bl-md" value="${esc(l?.man_days ?? '')}"></div>
    <div class="field"><label>${L('أيام معدة', 'Equipment days')}</label><input type="number" id="bl-ed" value="${esc(l?.equip_days ?? '')}"></div>
    <div class="field"><label>${L('المبلغ SAR', 'Amount SAR')}</label><input type="number" step="0.01" id="bl-a" value="${esc(l?.amount ?? '')}"></div>
    <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="bl-n" value="${esc(l?.note || '')}"></div></div>`,
    foot: `<button class="btn green" id="bl-ok">${L('حفظ', 'Save')}</button>${l ? `<button class="btn ghost" id="bl-del">✕ ${L('حذف', 'Delete')}</button>` : ''}` });
  const v = id => $('#' + id, m.el).value, n = id => v(id) === '' ? null : Number(v(id));
  $('#bl-ok', m.el).onclick = async () => { const rec = { project_no: code, cat: v('bl-c'), label: v('bl-l').trim() || ccCat(v('bl-c')), fab_kind: v('bl-k') || null, weight_t: n('bl-w'), man_days: n('bl-md'), equip_days: n('bl-ed'), amount: nz(v('bl-a')), note: v('bl-n').trim() || null, updated_by_name: myName(), updated_at: new Date().toISOString() };
    const { error } = l ? await S.sb.from('project_budget_lines').update(rec).eq('id', l.id) : await S.sb.from('project_budget_lines').insert({ ...rec, source: 'manual', sort: 999 }); if (error) return fail(error); m.close(); done(); };
  if (l) $('#bl-del', m.el).onclick = async () => { if (!(await confirmBox(L('تحذف السطر؟', 'Delete the line?')))) return; const { error } = await S.sb.from('project_budget_lines').delete().eq('id', l.id); if (error) return fail(error); m.close(); done(); };
}
// close-out: actual cost per ton feeds back into estimating
async function ccCloseout(code, X, done) {
  const w = X.A.steel.designed || X.steelB, hrs = X.A.H.fabrication, md = X.A.MD.erection;
  const sum = { budget: X.tB, direct: X.tDirect, full: X.tFull, sell: X.sell, weight_t: w, by_cat: Object.fromEntries(Object.keys(CC_CATS).map(c => [c, { budget: X.bud.filter(l => l.cat === c).reduce((a, l) => a + nz(l.amount), 0), actual: X.A.lines.filter(l => l.cat === c).reduce((a, l) => a + l.amount, 0) }])),
    hours: X.A.H, man_days: md, by_kind: X.A.byKind, steel: X.A.steel };
  const m = modal({ wide: true, title: `🏁 ${L('تقرير إقفال المشروع', 'Project close-out report')} — ${code}`, body: `<div class="kpis">
      <div class="kpi"><div class="v num">${money(w ? X.tFull / w : 0)}</div><div class="l">${L('التكلفة الفعلية للطن SAR', 'Actual cost per ton SAR')}</div></div>
      <div class="kpi"><div class="v num">${money(X.steelB ? X.tB / X.steelB : 0)}</div><div class="l">${L('تكلفة الطن في الاستيميشن', 'Estimated cost per ton')}</div></div>
      <div class="kpi"><div class="v num">${fmt(w ? hrs / w : 0, 1)}</div><div class="l">${L('ساعات تصنيع للطن', 'Fabrication h / t')}</div></div>
      <div class="kpi"><div class="v num">${fmt(w ? md / w : 0, 2)}</div><div class="l">${L('يوميات تركيب للطن', 'Erection man-days / t')}</div></div>
      ${X.sell ? `<div class="kpi"><div class="v num ${X.sell - X.tFull < 0 ? 'neg' : ''}">${fmt((X.sell - X.tFull) / X.sell * 100, 1)}%</div><div class="l">${L('الهامش الفعلي', 'Actual margin')}</div></div>` : ''}</div>
    <table class="grid"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('البادجت', 'Budget')}</th><th>${L('الفعلي', 'Actual')}</th><th>${L('للطن', 'Per ton')}</th></tr></thead><tbody>${Object.entries(sum.by_cat).filter(([, v]) => v.budget || v.actual).map(([c, v]) => `<tr><td>${esc(ccCat(c))}</td><td class="num">${money(v.budget)}</td><td class="num ${v.actual > v.budget && v.budget ? 'neg' : ''}">${money(v.actual)}</td><td class="num">${money(w ? v.actual / w : 0)}</td></tr>`).join('')}</tbody></table>
    <p class="muted">${L('بعد الإقفال الأرقام دي بتظهر لقسم الاستيميشن في صفحة "تكلفة الطن الفعلية" عشان التسعير الجاي.', 'After closing, these figures show to estimating in "Actual cost per ton" for future pricing.')}</p>`,
    foot: `<button class="btn green" id="co-ok">🏁 ${L('اقفل المشروع وسجّل الأرقام', 'Close the project and record the figures')}</button>` });
  $('#co-ok', m.el).onclick = async () => {
    const { error } = await S.sb.from('project_closeout').upsert({ project_no: code, by_name: myName(), summary: sum, weight_t: w, cost_per_ton: w ? X.tFull / w : null, hours_per_ton: w ? hrs / w : null, man_days_per_ton: w ? md / w : null, margin_pct: X.sell ? (X.sell - X.tFull) / X.sell * 100 : null, closed_at: new Date().toISOString() });
    if (error) return fail(error); await logEvent({ pcode: code }, 'note', L('تقرير الإقفال: تكلفة الطن ', 'Close-out: cost per ton ') + money(w ? X.tFull / w : 0) + ' SAR'); m.close(); done(); };
}

// ---------- pages ----------
async function pageCcProject() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('تكلفة المشروع: البادجت والفعلي', 'Project cost: budget & actual')}</h1></div><div id="ccp"></div>`;
  await loadFabRates();
  await pickProject($('#ccp'), async () => (S.projects || []).filter(p => /^P\d+$/.test(p.project_no) || p.rfq_id).map(p => ({ code: p.project_no, name: p.name })), (code, el) => ccProjectView(el, code), S._pick);
}
async function ccBoardData() {
  const projs = (S.projects || []).filter(p => (/^P\d+$/.test(p.project_no) || p.rfq_id) && p.status !== 'cancelled');
  const bud = await fetchAll(() => S.sb.from('project_budget_lines').select('project_no,amount')).catch(() => []);
  const withB = projs.filter(p => bud.some(b => b.project_no === p.project_no));
  const out = [];
  for (let i = 0; i < withB.length; i += 4) {
    const part = await Promise.all(withB.slice(i, i + 4).map(async p => { const bl = await fetchAll(() => S.sb.from('project_budget_lines').select('*').eq('project_no', p.project_no)).catch(() => []);
      const A = await ccActuals(p.project_no, bl); const b = bl.reduce((a, l) => a + nz(l.amount), 0), d = A.lines.filter(l => !l.alloc).reduce((a, l) => a + l.amount, 0), f = A.lines.reduce((a, l) => a + l.amount, 0);
      const sell = noVat(p.contract_value) || nz(p.sell_value); return { project_no: p.project_no, name: p.name, budget: b, direct: d, full: f, pct: b ? f / b * 100 : 0, sell, margin: sell ? (sell - f) / sell * 100 : null, steel: A.steel.designed }; }));
    out.push(...part);
  }
  return { rows: out, noBudget: projs.filter(p => !withB.includes(p)) };
}
async function pageCcBoard() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('لوحة التكاليف — كل المشاريع', 'Cost board — all projects')}</h1></div><div id="ccb" class="muted">${L('جاري الحساب…', 'Calculating…')}</div>`;
  await loadFabRates();
  const { rows, noBudget } = await ccBoardData();
  const over = rows.filter(r => r.pct >= CC_ALERT * 100);
  $('#ccb').className = ''; $('#ccb').innerHTML = `<div class="kpis"><div class="kpi"><div class="v num">${rows.length}</div><div class="l">${L('مشاريع ليها بادجت', 'Projects with a budget')}</div></div>
    <div class="kpi"><div class="v num ${over.length ? 'neg' : ''}">${over.length}</div><div class="l">${L('وصلت 90% أو أكتر', 'At 90% or more')}</div></div>
    <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.budget, 0))}</div><div class="l">${L('إجمالي البادجت', 'Total budget')}</div></div>
    <div class="kpi"><div class="v num">${money(rows.reduce((a, r) => a + r.full, 0))}</div><div class="l">${L('إجمالي الفعلي', 'Total actual')}</div></div></div><div id="ccb-g"></div>
    ${noBudget.length ? `<p class="muted">${L('مشاريع من غير بادجت', 'Projects without a budget')}: ${noBudget.map(p => `<a data-nb="${esc(p.project_no)}" class="ltr">${esc(p.project_no)}</a>`).join('، ')}</p>` : ''}`;
  grid($('#ccb-g'), { rows: rows.sort((a, b) => b.pct - a.pct), footer: true, onRow: r => { S._pick = r.project_no; go('pc_budget'); }, cols: [
    { key: 'project_no', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(r.name || '')}` }, { key: 'steel', label: L('الوزن t', 'Weight t'), num: true },
    { key: 'budget', label: L('البادجت', 'Budget'), num: true, sum: true }, { key: 'direct', label: L('مباشر', 'Direct'), num: true, sum: true }, { key: 'full', label: L('كامل', 'Full'), num: true, sum: true },
    { key: 'pct', label: L('المصروف من البادجت', 'Spent of budget'), f: r => `${ccBar(r.pct, 100)} ${r.pct > 100 ? '🔴' : r.pct >= 90 ? '🟠' : '🟢'}` },
    { key: 'margin', label: L('الهامش %', 'Margin %'), f: r => r.margin == null ? '' : `<span class="num ${r.margin < 0 ? 'neg' : ''}">${fmt(r.margin, 1)}%</span>` }] });
  $$('[data-nb]').forEach(a => a.onclick = () => { S._pick = a.dataset.nb; go('pc_budget'); });
}
async function pageCcRates() {
  const [rates, log, close] = await Promise.all([loadFabRates(true), fetchAll(() => S.sb.from('fab_rate_log').select('*').order('id', { ascending: false }).limit(100)).catch(() => []),
    fetchAll(() => S.sb.from('project_closeout').select('*').order('closed_at', { ascending: false })).catch(() => [])]);
  const ed = ccEditor();
  $('#page').innerHTML = `<div class="page-head"><h1>${L('معدلات التصنيع وتكلفة الطن الفعلية', 'Fabrication rates & actual cost per ton')}</h1></div>
    <div class="card"><h3 style="margin-top:0">⏱ ${L('ساعات التصنيع للطن (من الفيتنج لحد الدهان)', 'Fabrication hours per ton (fit-up to painting)')}</h3>
    <table class="grid"><thead><tr><th>${L('النوع', 'Type')}</th><th>${L('ساعة / طن', 'Hours / ton')}</th><th>${L('آخر تعديل', 'Last change')}</th></tr></thead><tbody>
      ${rates.map(r => `<tr><td>${esc(L(r.label_ar, r.label_en))}</td><td>${ed ? `<input type="number" step="0.5" data-r="${r.kind}" value="${esc(r.hours_per_ton)}" style="width:90px">` : `<span class="num">${fmt(r.hours_per_ton)}</span>`}</td><td class="muted">${esc(r.updated_by_name || '')} ${esc((r.updated_at || '').slice(0, 10))}</td></tr>`).join('')}</tbody></table>
    ${ed ? `<button class="btn green" id="fr-save" style="margin-top:8px">✔ ${L('حفظ', 'Save')}</button>` : ''}
    <p class="muted">${L('النوع بيتعرف من القطاع: بلت أب (بلتات) = PEB، IPE / HEA / UB = هوت رول، والوصف (هاندريل، سلم، جريتنج…). كل مشروع بياخد المعدلات اللي كانت شغالة يوم ما اتعمله البادجت، ويقدر الـ PM يطبّق الجديدة.', 'Type comes from the section: built-up (plates) = PEB, IPE / HEA / UB = hot rolled, and from the description (handrail, ladder, grating…). Each project keeps the rates in force when its budget was built; the PM can re-apply.')}</p></div>
    <h3 class="sec">${L('سجل التعديلات', 'Change log')}</h3><div id="fr-log"></div>
    <h3 class="sec">🏁 ${L('تكلفة الطن الفعلية من المشاريع المقفولة (للاستيميشن)', 'Actual cost per ton from closed projects (for estimating)')}</h3><div id="fr-close"></div>`;
  const KL = Object.fromEntries(rates.map(r => [r.kind, L(r.label_ar, r.label_en)]));
  grid($('#fr-log'), { rows: log, footer: false, cols: [{ key: 'at', label: L('الوقت', 'When'), f: x => `<span class="num">${esc(dtShort(x.at))}</span>` }, { key: 'kind', label: L('النوع', 'Type'), f: x => esc(KL[x.kind] || x.kind) },
    { key: 'old_value', label: L('قبل', 'Before'), num: true }, { key: 'new_value', label: L('بعد', 'After'), num: true }, { key: 'by_name', label: L('بواسطة', 'By') }] });
  grid($('#fr-close'), { rows: close, footer: false, onRow: r => openProject(r.project_no), cols: [{ key: 'project_no', label: L('المشروع', 'Project'), f: r => `<b class="ltr">${esc(r.project_no)}</b> ${esc(pname(r.project_no))}` },
    { key: 'weight_t', label: 't', num: true }, { key: 'cost_per_ton', label: L('تكلفة الطن', 'Cost / t'), num: true }, { key: 'hours_per_ton', label: L('ساعات / طن', 'Hours / t'), num: true },
    { key: 'man_days_per_ton', label: L('يوميات / طن', 'Man-days / t'), num: true }, { key: 'margin_pct', label: L('الهامش %', 'Margin %'), num: true }, { key: 'closed_at', label: L('أقفل', 'Closed'), f: r => esc((r.closed_at || '').slice(0, 10)) }] });
  if (ed) $('#fr-save').onclick = async () => { const ch = $$('[data-r]').filter(i => nz(i.value) !== nz(rates.find(r => r.kind === i.dataset.r).hours_per_ton));
    if (!ch.length) return toast(L('مفيش تغيير', 'No change'));
    for (const i of ch) { const { error } = await S.sb.from('fab_rates').update({ hours_per_ton: nz(i.value), updated_by_name: myName(), updated_at: new Date().toISOString() }).eq('kind', i.dataset.r); if (error) return fail(error); }
    toast(L('اتحفظ ✔', 'Saved ✔')); pageCcRates(); };
}

// ---------- erection plan on the estimate (man-days per item + equipment days) ----------
function instPlanTab(el, cur, ed, saver) {
  let plan = (cur.install_plan || []).map(x => ({ ...x }));
  const draw = () => {
    const lab = plan.filter(p => p.kind === 'labour'), eq = plan.filter(p => p.kind === 'equip');
    el.innerHTML = `<div class="card"><h3 style="margin-top:0">👷 ${L('يوميات التركيب لكل بند', 'Erection man-days per item')}</h3>
      <table class="grid"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('يوميات', 'Man-days')}</th><th></th></tr></thead><tbody>
      ${lab.map(p => `<tr><td><input data-i="${plan.indexOf(p)}" data-f="item" value="${esc(p.item || '')}" ${ed ? '' : 'disabled'}></td><td><input type="number" step="0.5" data-i="${plan.indexOf(p)}" data-f="man_days" value="${esc(p.man_days ?? '')}" style="width:90px" ${ed ? '' : 'disabled'}></td><td>${ed ? `<span class="del-line" data-x="${plan.indexOf(p)}">✕</span>` : ''}</td></tr>`).join('')}
      <tr class="tot"><td>${L('الإجمالي', 'Total')}</td><td class="num">${fmt(lab.reduce((a, p) => a + nz(p.man_days), 0))}</td><td></td></tr></tbody></table>
      ${ed ? `<button class="btn ghost sm" id="ip-al">+ ${L('بند', 'Item')}</button>` : ''}</div>
      <div class="card"><h3 style="margin-top:0">🏗️ ${L('المعدات', 'Equipment')}</h3>
      <table class="grid"><thead><tr><th>${L('المعدة', 'Equipment')}</th><th>${L('أيام', 'Days')}</th><th>${L('معدة RAFCO', 'RAFCO owned')}</th><th>${L('الإيجار الشهري SAR', 'Monthly rent SAR')}</th><th></th></tr></thead><tbody>
      ${eq.map(p => { const i = plan.indexOf(p); return `<tr><td><input data-i="${i}" data-f="name" value="${esc(p.name || '')}" list="dl-eqn" ${ed ? '' : 'disabled'}></td><td><input type="number" data-i="${i}" data-f="days" value="${esc(p.days ?? '')}" style="width:80px" ${ed ? '' : 'disabled'}></td>
        <td><input type="checkbox" data-i="${i}" data-f="own" ${p.own ? 'checked' : ''} ${ed ? '' : 'disabled'}></td><td><input type="number" data-i="${i}" data-f="monthly_rent" value="${esc(p.monthly_rent ?? '')}" style="width:110px" ${ed ? '' : 'disabled'}></td><td>${ed ? `<span class="del-line" data-x="${i}">✕</span>` : ''}</td></tr>`; }).join('')}</tbody></table>
      ${datalist('dl-eqn', ['Crane 25 t', 'Crane 50 t', 'Crane 80 t', 'Man lift', 'Boom lift', 'Scissor lift', 'Forklift', 'Generator', 'Welding machine'])}
      ${ed ? `<button class="btn ghost sm" id="ip-ae">+ ${L('معدة', 'Equipment')}</button>` : ''}
      <p class="muted">${L('الإيجار الشهري لو المعدة علينا (هتتأجر). لو معدة RAFCO علّم عليها. البادجت بياخد اليوميات والأيام دي، والتكلفة الفعلية بتتحسب بأسعار اليوم الحقيقية.', 'Monthly rent when we hire the equipment; tick RAFCO-owned ones. The budget takes these man-days and days; actual cost uses the real day rates.')}</p></div>
      ${ed ? `<button class="btn green" id="ip-save">✔ ${L('حفظ خطة التركيب', 'Save erection plan')}</button>` : ''}`;
    $$('[data-i]', el).forEach(inp => inp.onchange = () => { const p = plan[inp.dataset.i]; p[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? (inp.value === '' ? null : Number(inp.value)) : inp.value; if (inp.dataset.f === 'man_days') draw(); });
    $$('[data-x]', el).forEach(x => x.onclick = () => { plan.splice(Number(x.dataset.x), 1); draw(); });
    if (!ed) return;
    $('#ip-al', el).onclick = () => { plan.push({ kind: 'labour', item: '', man_days: null }); draw(); };
    $('#ip-ae', el).onclick = () => { plan.push({ kind: 'equip', name: '', days: null, own: false, monthly_rent: null }); draw(); };
    $('#ip-save', el).onclick = async () => { const clean = plan.filter(p => (p.kind === 'labour' && (p.item || p.man_days)) || (p.kind === 'equip' && p.name));
      const { error } = saver ? await saver(clean) : await S.sb.from('estimations').update({ install_plan: clean, updated_at: new Date().toISOString() }).eq('id', cur.id); if (error) return fail(error); cur.install_plan = clean; plan = clean.map(x => ({ ...x })); toast(L('اتحفظ ✔', 'Saved ✔')); draw(); };
  };
  draw();
}

// ---------- purchase order against the budget (above 5% → CEO approval) ----------
async function poBudgetCheck(code, category, net, weightKg) {
  if (!code || PO_NOT_PROJECT.includes(category)) return { over: 0 };
  const bud = await fetchAll(() => S.sb.from('project_budget_lines').select('*').eq('project_no', code)).catch(() => []); if (!bud.length) return { over: 0, none: true };
  const cat = PO_CAT[category] || 'material', b = bud.filter(l => l.cat === cat);
  const B = b.reduce((a, l) => a + nz(l.amount), 0); if (!B) return { over: 0, cat };
  if (cat === 'material' && weightKg > 0) {
    const wB = b.reduce((a, l) => a + nz(l.weight_t), 0), rate = wB ? B / wB : 0, poRate = net / (weightKg / 1000);
    if (rate) { const over = (poRate / rate - 1) * 100; return { over, cat, rate, poRate, note: over > 5 ? L(`سعر الطن ${money(poRate)} فوق سعر البادجت ${money(rate)} بنسبة ${fmt(over, 1)}%`, `Price per ton ${money(poRate)} is ${fmt(over, 1)}% above the budget ${money(rate)}`) : null }; }
  }
  const pos = await fetchAll(() => S.sb.from('v_pos').select('category,subtotal,status').eq('project_no', code)).catch(() => []);
  const used = pos.filter(p => !['draft', 'cancelled'].includes(p.status) && (PO_CAT[p.category] || 'material') === cat).reduce((a, p) => a + nz(p.subtotal), 0);
  const over = ((used + net) / B - 1) * 100;
  return { over, cat, B, used, note: over > 5 ? L(`${ccCat(cat)}: بعد أمر الشراء ده ${money(used + net)} من بادجت ${money(B)} (فوق بـ ${fmt(over, 1)}%)`, `${ccCat(cat)}: with this PO ${money(used + net)} of a ${money(B)} budget (${fmt(over, 1)}% over)`) : null };
}
let _pbT = null;
function poBudgetPaint(box, code, category, net, weightKg) {
  if (!box) return; clearTimeout(_pbT);
  _pbT = setTimeout(async () => { const r = await poBudgetCheck(code, category, net, weightKg).catch(() => ({ over: 0 }));
    if (r.none || (!r.rate && !r.B)) { box.innerHTML = ''; return; }
    const head = r.rate ? `💰 ${L('سعر الطن في البادجت', 'Budget price per ton')}: <b class="num">${money(r.rate)}</b> — ${L('أمر الشراء', 'this PO')}: <b class="num ${r.over > 5 ? 'neg' : ''}">${money(r.poRate)}</b>`
      : `💰 ${L('بادجت', 'Budget')} ${esc(ccCat(r.cat))}: <b class="num">${money(r.B)}</b> — ${L('مستخدم', 'used')} <b class="num">${money(r.used)}</b> + ${L('ده', 'this')} <b class="num">${money(net)}</b>`;
    box.innerHTML = `<div class="msg ${r.over > 5 ? 'err' : r.over > 0 ? '' : 'ok'}" style="margin-top:6px">${head}${r.over > 5 ? `<br>⚠ ${L('فوق البادجت بأكتر من 5% — هيروح لاعتماد السي إي أو', 'More than 5% over budget — goes to the CEO for approval')}` : ''}</div>`; }, 400);
}

// ---------- registrations ----------
PAGES.pc_budget = { t: 'تكلفة المشروع (بادجت وفعلي)', ico: '💹', r: () => pageCcProject(), g: 'pc' };
PAGES.pc_board = { t: 'لوحة التكاليف — كل المشاريع', ico: '📊', r: () => pageCcBoard(), g: 'pc' };
PAGES.pc_rates = { t: 'معدلات التصنيع وتكلفة الطن', ico: '⏱', r: () => pageCcRates(), g: 'pc' };
addProjTab('cost', () => '💹 ' + L('التكلفة', 'Cost'), (el, code) => loadFabRates().then(() => ccProjectView(el, code)));
// alerts on the cost-control module page: projects at 90% of their budget
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'pc') return;
  const k = 'cc90_' + today(); if (!S[k]) { S[k] = (await ccBoardData().catch(() => ({ rows: [] }))).rows.filter(r => r.pct >= CC_ALERT * 100); }
  S[k].slice(0, 6).forEach(r => out.push({ txt: `${r.pct > 100 ? '🔴' : '🟠'} <b class="ltr">${esc(r.project_no)}</b> ${esc(r.name || '')} — ${L('صرف', 'spent')} <b class="num">${fmt(r.pct, 0)}%</b> ${L('من البادجت', 'of the budget')}`, btn: L('افتح', 'Open'), cls: r.pct > 100 ? 'warn' : '', fn: () => { S._pick = r.project_no; go('pc_budget'); } }));
});
