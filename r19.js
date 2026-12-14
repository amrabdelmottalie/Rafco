// ======================================================================
//  r19.js — round 24 (2.26)
// ======================================================================

// ----------------------------------------------------------------------
//  N18. a job's status never moves backwards from a stale dialog: every eng_jobs update that sets a status
//       only applies when the job is not already past that status on the server; otherwise the user is told
//       the status changed (the dialog was opened before), and nothing is written
// ----------------------------------------------------------------------
const JOB_PAST = {   // new status → statuses it may NOT overwrite
  in_progress: ['review', 'released', 'sent', 'approved', 'code_c', 'cancelled', 'rejected'],
  review: ['released', 'sent', 'approved', 'code_c', 'cancelled', 'rejected'],
  returned: ['sent', 'approved', 'code_c', 'cancelled', 'rejected'],
  released: ['sent', 'approved', 'code_c', 'cancelled', 'rejected'],
  sent: ['approved', 'code_c', 'cancelled', 'rejected'],
};
function jobGuardClient(cl) {
  if (!cl || cl.__jobGuard) return cl; cl.__jobGuard = true;
  const from0 = cl.from.bind(cl);
  cl.from = function (t) {
    const q = from0(t);
    if (t === 'fab_items') return fabNotifyWrap(q);
    if (t === 'qc_checks') return qcShipWrap(q);
    if (t !== 'eng_jobs') return q;
    const up0 = q.update.bind(q);
    q.update = function (patch, ...rest) {
      const b = up0(patch, ...rest), past = patch && JOB_PAST[patch.status]; if (!past) return b;
      b.not('status', 'in', `(${past.join(',')})`).select('id,status');
      const then0 = b.then.bind(b);
      b.then = (ok, bad) => then0(r => { if (!r.error && Array.isArray(r.data) && !r.data.length)
          r = { ...r, error: { message: L('حالة الشغلانة اتغيرت من شاشة تانية — اقفل الشاشة دي وافتحها تاني', 'The job status was changed elsewhere — close this window and open it again') } };
        if (!r.error) setTimeout(() => { try { refreshInbox?.(); } catch (e) { /* */ } }, 0);
        return r; }).then(ok, bad);
      return b; };
    return q; };
  return cl;
}
// ----------------------------------------------------------------------
//  N22. production finished a stage → every QA engineer gets a notice listing the marks; items ready for
//       shipping → QA (before-shipping check); QC "before shipping" OK → project management (the only PM notice)
// ----------------------------------------------------------------------
const FIN_STAGES = ['st_fab', 'st_weld', 'st_blast', 'st_paint'];
let FIN_Q = [], FIN_T = null;
function finQueue(stage, ids) { FIN_Q.push({ stage, ids }); clearTimeout(FIN_T); FIN_T = setTimeout(finFlush, 1500); }
async function finFlush() { const q = FIN_Q; FIN_Q = []; if (!q.length) return;
  const all = [...new Set(q.flatMap(x => x.ids))]; let its = [];
  try { for (let i = 0; i < all.length; i += 300) { const { data } = await S.sb.from('fab_items').select('id,mark,piece_no,kind,project_no,weight_kg').in('id', all.slice(i, i + 300)); its = its.concat(data || []); } } catch (e) { return; }
  const groups = {}; for (const x of q) for (const id of x.ids) { const it = its.find(i => i.id === id); if (!it) continue; const k = it.project_no + '|' + x.stage; (groups[k] = groups[k] || new Map()).set(id, it); }
  for (const [k, m] of Object.entries(groups)) { const [pno, stage] = k.split('|'), list = [...m.values()];
    const tags = list.map(i => i.mark + (i.kind === 'part' ? '' : '-' + (i.piece_no || 1))), txt = tags.slice(0, 10).join('، ') + (tags.length > 10 ? ' …' : '');
    const lbl = stage === 'ship' ? L('جاهز للشحن — مستني فحص قبل الشحن', 'ready for shipping — waiting the before-shipping check') : (typeof STAGE_LBL === 'function' ? STAGE_LBL(stage) : stage) + ' ' + L('خلص', 'finished');
    await notify(['qa', 'dept:qa'], `🔍 ${pno} — ${lbl}: ${txt} (${list.length} ${L('قطعة', 'pcs')})`, { project_no: pno, kind: 'qcw' }); } }
function fabNotifyWrap(q) {
  const up0 = q.update.bind(q);
  q.update = function (patch, ...rest) {
    const b = up0(patch, ...rest); let stage = null;
    if (patch?.cut === true) stage = 'cut'; else if (patch?.ready_ship === true) stage = 'ship'; else stage = FIN_STAGES.find(s => patch?.[s] === 'yes') || null;
    if (!stage) return b;
    let ids = []; const in0 = b.in.bind(b), eq0 = b.eq.bind(b);
    b.in = (c, v) => { if (c === 'id') ids = ids.concat(v); return in0(c, v); }; b.eq = (c, v) => { if (c === 'id') ids.push(v); return eq0(c, v); };
    const then0 = b.then.bind(b);
    b.then = (ok, bad) => then0(r => { if (!r.error && ids.length) finQueue(stage, ids.map(Number)); return r; }).then(ok, bad);
    return b; };
  return q;
}
function qcShipWrap(q) {
  const in0 = q.insert.bind(q);
  q.insert = function (rows, ...rest) { const b = in0(rows, ...rest), rs = [].concat(rows).filter(r => r?.stage === 'ship' && r.result === 'ok'); if (!rs.length) return b;
    const then0 = b.then.bind(b);
    b.then = (ok, bad) => then0(async r => { if (!r.error) { const by = {}; rs.forEach(x => (by[x.project_no] = by[x.project_no] || []).push(x.mark + (x.kind === 'part' || !x.piece_no ? '' : '-' + x.piece_no)));
        for (const [pno, tags] of Object.entries(by)) { let kg = 0; try { const { data } = await S.sb.from('fab_items').select('weight_kg').in('id', rs.filter(x => x.project_no === pno).map(x => x.item_id)); kg = (data || []).reduce((a, x) => a + nz(x.weight_kg), 0); } catch (e) { /* */ }
          await notify('pm', `🚚 ${pno} — ${L('جاهز للشحن (QC ✔)', 'ready for shipping (QC ✔)')}: ${tags.slice(0, 10).join('، ')}${tags.length > 10 ? ' …' : ''} (${tags.length} ${L('قطعة', 'pcs')}${kg ? ' — ' + fmt(kg / 1000, 2) + ' ' + L('طن', 't') : ''})`, { project_no: pno, kind: 'pm' }); } }
      return r; }).then(ok, bad);
    return b; };
  return q;
}
if (typeof NOTICE_GO !== 'undefined') NOTICE_GO.qcw = n => { if (n?.project_no) S._qcPick = n.project_no; return 'qc_work'; };
if (typeof NOTICE_MOD !== 'undefined') NOTICE_MOD.qcw = 'qa';

if (window.supabase?.createClient) { const cc = supabase.createClient.bind(supabase); supabase.createClient = (...a) => jobGuardClient(cc(...a)); }
if (typeof S !== 'undefined' && S.sb) jobGuardClient(S.sb);

// ----------------------------------------------------------------------
//  N19. the mark of any item row (QC, fabrication, project tables) opens the item's full history
//       (each stage: who worked, each QC check — who, when, note, photos); the mark looks like a link
// ----------------------------------------------------------------------
document.addEventListener('click', e => {
  const cell = e.target.closest('td'); const tr = cell?.closest('tr[data-iid]'); if (!tr || !cell.querySelector('b') || cell.cellIndex > 2) return;
  if (e.target.closest('input,button,select,a,label')) return;
  const g = PAGES[S.page]?.g; if (['qa', 'fab', 'pm'].includes(g)) return;   // those pages are handled by the r14 hook
  const id = Number(tr.dataset.iid); if (!id) return; e.preventDefault(); itemHistory(id);
}, true);
{ const st = document.createElement('style'); st.textContent = `tr[data-iid] td.ltr b{color:var(--link,#1d4ed8);cursor:pointer;text-decoration:underline dotted}tr[data-iid] td.ltr b:hover{text-decoration:underline}`; document.head.appendChild(st); }

// ----------------------------------------------------------------------
//  N25. contract type (Lump Sum / Per Ton / Per m²) highlighted for project management:
//       a badge on the project page head and on every project card
// ----------------------------------------------------------------------
const CT_BADGE = { lump: ['Lump Sum', '#0e7490'], ton: ['Per Ton', '#b45309'], m2: ['Per m²', '#7c3aed'] };
let CT_MAP = null, CT_AT = 0;
async function ctMap() { if (CT_MAP && Date.now() - CT_AT < 120000) return CT_MAP;
  const cs = await fetchAll(() => S.sb.from('contracts').select('pcode,contract_type,id').not('contract_type', 'is', null).order('id')).catch(() => []);
  CT_MAP = {}; cs.forEach(c => { CT_MAP[c.pcode] = c.contract_type; }); CT_AT = Date.now(); return CT_MAP; }
const ctHtml = t => CT_BADGE[t] ? `<span class="ct-badge" style="background:${CT_BADGE[t][1]}">📑 ${CT_BADGE[t][0]}</span>` : '';
{ const base = openProject; openProject = async function (code, ...a) { await base(code, ...a);
    try { const t = (await ctMap())[code]; const h = $('#page .page-head h1:last-of-type'); if (t && h && !$('#page .page-head .ct-badge')) h.insertAdjacentHTML('afterend', ctHtml(t)); } catch (e) { /* */ } }; }
{ let busy = false; new MutationObserver(async () => { if (busy) return; const cs = $$('#page [data-pc]:not([data-ct])'); if (!cs.length) return; busy = true;
    try { const m = await ctMap(); cs.forEach(c => { c.dataset.ct = '1'; const t = m[c.dataset.pc]; if (t) (c.querySelector('.pc-nm') || c).insertAdjacentHTML('afterend', `<div>${ctHtml(t)}</div>`); }); } catch (e) { /* */ } busy = false; })
    .observe(document.getElementById('page') || document.body, { childList: true, subtree: true }); }
{ const st = document.createElement('style'); st.textContent = `.ct-badge{display:inline-block;color:#fff;font-weight:700;border-radius:8px;padding:3px 10px;margin:0 8px;font-size:14px;box-shadow:0 0 0 3px rgba(0,0,0,.06)}`; document.head.appendChild(st); }

// ----------------------------------------------------------------------
//  N31 (engine 0.9.6). a new quotation takes the cladding specification and the open-building choice
//  from the RAFCO-Frame design inputs saved on the estimation
// ----------------------------------------------------------------------
{ const base = buildQuoteDraft; buildQuoteDraft = function (r, client, blds, ests, prev, rev) { const D = base(r, client, blds, ests, prev, rev); if (prev) return D;
    // 2.29 (N39): ONE source — the cladding choice used for the price (e.g. "sandwich panel 50 PIR - 0.5 mm") gives
    // type, core, panel and skin thickness; colour / coat / inner skin / density / accessories come from the cladding
    // specification of the "المبنى" tab (older estimates: from the RAFCO-Frame design inputs).
    try { for (const b of D.buildings || []) {
        const e = (ests || []).find(x => x.building === b.name) || (ests || [])[0]; if (!e) continue;
        const I = e.inputs || {}, F = I._rframe?.fields || {}, C = I._cspec || {}, cell = a => I['SUMMARY!' + a];
        const v = k => String(C[k] ?? F[k] ?? '').trim(), ral = v('skin_colour').replace(/^RAL\s*/i, '');
        const roof = cladParse(cell('B16') ?? e.results?.roof_type), wall = cladParse(cell('B17') ?? e.results?.wall_type) || cladParse(cell('B74'));
        const put = (w, c) => { b[w + '_panel'] = c.panel; if (c.skin) b[w + '_thk'] = c.skin; b[w + '_ins'] = c.core || '--'; b[w + '_ins_thk'] = c.ins_thk || '--'; };
        if (roof) put('roof', roof); else { if (v('panel_core')) b.roof_ins = v('panel_core'); if (v('skin_out')) b.roof_thk = v('skin_out'); }
        if (wall) put('wall', wall); else { if (v('panel_core')) b.wall_ins = v('panel_core'); if (v('skin_out')) b.wall_thk = v('skin_out'); }
        if (ral) { b.roof_ral = b.wall_ral = ral; }
        const rm = [v('skin_in') && `Inner skin ${v('skin_in')} mm`, v('panel_density') && `insulation density ${v('panel_density')} kg/m3`, v('skin_coat'), v('cladding_acc') && `accessories: ${v('cladding_acc')}`].filter(Boolean).join(', ');
        if (rm) b.panel_remarks = rm;
        if (/^open/i.test(String(F.enclosure ?? ''))) { b.few_desc = b.bew_desc = b.rsw_desc = b.lsw_desc = 'Open (no walls)'; for (const k of ['wall_panel', 'wall_thk', 'wall_ral', 'wall_ins', 'wall_ins_thk']) b[k] = '--'; } }
      // the roof / wall price lines say the same specification as the description tables
      const b0 = (D.buildings || [])[0] || {}, sp = (p, t, i, it) => [p || 'Sandwich panel', t && t !== '--' ? t + ' mm skin' : '', i && i !== '--' ? (it && it !== '--' ? it + ' mm ' : '') + i + (/insulation/i.test(i) ? '' : ' insulation') : ''].filter(Boolean).join(', ');
      const kind = p => /corrug/i.test(p || '') ? 'Corrugated sheet' : 'Sandwich Panel';
      for (const it of D.items || []) {
        if (it._k === 'roof') it.desc = `Roof to be covered with ${kind(b0.roof_panel)} (${sp(b0.roof_panel, b0.roof_thk, b0.roof_ins, b0.roof_ins_thk)}) with accessories, gutter, and downspouts for all Buildings.`;
        if (it._k === 'wall') it.desc = `Walls to be covered with ${kind(b0.wall_panel)} (${sp(b0.wall_panel, b0.wall_thk, b0.wall_ins, b0.wall_ins_thk)}) with accessories.`; }
    } catch (x) { console.warn(x); }
    return D; }; }
