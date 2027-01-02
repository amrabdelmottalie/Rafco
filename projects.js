/* RAFCO ERP — Projects — charter, contract flow, work orders, stages, project tabs, payment schedule, contacts
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from sales.js ──
function flowSteps(st) {
  const idx = { revised: 3 }[st] ?? FLOW_STEPS.findIndex(x => x[0] === st);
  return `<div class="steps">${FLOW_STEPS.map(([k, l], i) => `<span class="step ${i < idx ? 'done' : i === idx ? 'cur' : ''}">${l}</span>`).join('<span class="arr">›</span>')}</div>`;
}

// ── from flow.js ──
const CH_SCOPE = [['design', 'Design of steel structure (preparing of design drawings & calculations)'], ['shop', 'Providing Workshop, Nesting and Installation drawings'],
  ['purchasing', 'Purchasing of all raw materials'], ['std', 'Standards supplied items'], ['fabrication', 'Fabrication'], ['anchor_fix', 'Fixation of anchor bolts'],
  ['delivery', 'Delivery'], ['installation', 'Installation']];
const CH_STD = [['a', 'Anchor bolts and templates'], ['b', 'Steel assembly bolts'], ['c', 'Sheeting fasteners'], ['d', 'Eave gutters and downspouts on sidewalls'],
  ['e', 'All necessary flashings, trims and all required accessories']];
const CH_BLD = [['main_frames', 'Type of mainframes'], ['hz_area', 'HZ AREA (m²)'], ['width', 'Width (mm)'], ['length', 'Length (mm)'], ['base_level', 'Base plate level'],
  ['eave_height', 'Eave height (mm)'], ['width_module', 'Width Module (m)'], ['roof_slope', 'Roof slope'], ['bay_spacing', 'Bay spacing (m)'], ['end_frames', 'Type of end frames'],
  ['endwall_cols', 'End wall column spacing'], ['int_bracing', 'Type of Internal wall bracing'], ['ext_bracing', 'Type of External wall bracing'],
  ['roof_cladding', 'Roof Cladding'], ['wall_cladding', 'Wall cladding']];
const CH_BLD_DEF = { main_frames: 'As Per Drawing', hz_area: 'As Per Drawing', base_level: '±0.00', width_module: 'As Per Drawing', roof_slope: 'As Per Drawing', bay_spacing: 'As Per Drawing',
  end_frames: 'As Per Drawing', endwall_cols: 'As Per Drawing', int_bracing: 'As Per Drawing', ext_bracing: 'As Per Drawing',
  roof_cladding: 'Sandwich panel thickness 5cm with 0.4 mm out and 0.4 inner G 120 gr/m2 density 40kg/m3', wall_cladding: 'Sandwich panel thickness 5cm with 0.4 mm out and 0.4 inner G 120 gr/m2 density 40kg/m3' };
const CH_PAINT = 'All steel members will be cleaned and painted at Rafco factory with Alkyd paints total DFT = 120 microns as the following:\n1st Coat: primer, DFT = 60 microns.\n2nd Coat: Finish, DFT = 60 microns.\nTouch-up might be applied at the site after installation.';
const newCharter = () => ({ wp: { steel: true, roof: true, wall: true }, scope: Object.fromEntries(CH_SCOPE.map(([k]) => [k, true])), std: Object.fromEntries(CH_STD.map(([k]) => [k, true])),
  buildings: [{ name: 'B01', ...CH_BLD_DEF }], painting: CH_PAINT, notes: '' });
const mmToM = v => { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return n ? (n > 300 ? n / 1000 : n) : null; };
async function editCharter(r) {
  let isNew = !r || !r.id;   // round 11: a variation comes in as a new order with its number already chosen (P0009-V01)
  r = r && r.id ? r : { charter: newCharter(), received_date: today(), ...(r || {}) };
  const C = { ...newCharter(), ...(r.charter || {}) }; if (!C.buildings?.length) C.buildings = newCharter().buildings;
  S.page = 'rfqs'; buildNav();
  const add = !!r._add;   // somebody outside Sales who may add an order (person_options.js): the server saves it, and it is closed once Estimation takes it
  if (add) { S.page = 'add_order'; buildNav(); }
  const ed = add ? isNew || ['new', 'est_rejected'].includes(r.status) : can.sales();
  if (!add && ed) await reloadClients().catch(fail);   // a client added or given since sign-in shows without signing in again
  const chk = (grp, k, l) => `<label class="chk"><input type="checkbox" data-c="${grp}.${k}" ${C[grp]?.[k] ? 'checked' : ''} ${ed ? '' : 'disabled'}> ${esc(l)}</label>`;
  function draw() {
    $('#page').innerHTML = `<div class="page-head"><span class="link" id="ch-back">→ ${isNew ? L('الأوردرات', 'Orders') : esc(r.pcode)}</span>
        <h1>${r.var_of ? `🔁 Variation — ${esc(r.var_of)} — Revision ${String(r.var_no || 1).padStart(2, '0')}` : isNew ? L('أوردر جديد — Project Charter', 'New Order — Project Charter') : 'Project Charter — ' + esc(r.pcode)}</h1><div class="grow"></div>
        ${ed ? `<button class="btn green" id="ch-save">${isNew ? L('حفظ وإرسال للاستيميشن', 'Save & send to Estimation') : L('حفظ', 'Save')}</button>` : ''}</div>
      <div class="charter" dir="ltr">
      <div class="card"><h3 class="sec" style="margin-top:0">Project Charter</h3><div class="form-grid">
        <div class="field"><label>Project No.</label><input value="${esc(r.pcode || L('تلقائي عند الحفظ', 'automatic on save'))}" disabled></div>
        <div class="field"><label>Created by</label><input value="${esc(r.created_by_name || S.profile.full_name || S.profile.email || '')}" disabled></div>
        <div class="field"><label>Date</label><input type="date" id="q-rec" value="${esc(r.received_date || today())}"></div>
        <div class="field span2"><label>Project Name *</label><input id="q-proj" value="${esc(r.project_name || '')}"></div>
        <div class="field"><label>Project Location *</label><input id="q-loc" value="${esc(r.location || '')}"></div>
        <div class="field span2"><label>The Client *</label><div style="display:flex;gap:6px"><select id="q-client" style="flex:1">${clientOptions(r.client_id)}</select>${ed ? `<button class="btn ghost sm" type="button" id="q-newc">+</button>` : ''}</div></div>
        <div class="field"><label>End User</label><input id="q-eu" value="${esc(r.end_user || '')}"></div>
        <div class="field"><label>Sales Engineer</label><input id="q-eng" value="${esc(r.engineer || (add ? '' : S.profile.full_name) || '')}"></div>
        <div class="field"><label>Quotation due date</label><input type="date" id="q-due" value="${esc(r.due_date || '')}"></div>
        <div class="field span2"><label>${L('إرفاق ملفات المشروع (رسومات، مواصفات، BOQ، إيميل العميل)', 'Attach project files (drawings, specs, BOQ, e-mail)')}</label>${ed ? `<div class="up-row"><input type="file" id="q-files" multiple><label class="btn ghost sm">📁 ${L('Attach folder', 'Attach folder')}<input type="file" id="q-dir" webkitdirectory directory multiple hidden></label><span class="muted" id="q-dirn"></span></div>
          <label style="margin-top:8px">📋 ${L('Attach BOQ (لو موجودة) — RAFCO AI بيقراها أوتوماتيك', 'Attach BOQ (if exists) — read automatically by RAFCO AI')}</label><input type="file" id="q-boq" accept=".xlsx,.xls,.csv,.pdf,.doc,.docx,.rtf,.odt,image/*">` : ''}<div class="muted" style="font-size:12px">${L('بتترفع أوتوماتيك على جوجل درايف في فولدر المشروع', 'Uploaded automatically to the project folder on Google Drive')}</div></div></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">A- Work Package</h3><div class="chks">${CH_WP.map(([k, l]) => chk('wp', k, l)).join('')}</div>
        <h3 class="sec">B- Scope of work includes</h3><div class="chks col">${CH_SCOPE.map(([k, l]) => chk('scope', k, l) + (k === 'std' ? `<div class="chks col sub">${CH_STD.map(([s, t]) => chk('std', s, t)).join('')}</div>` : '')).join('')}</div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">C- Building descriptions</h3>
        <div class="tbl-wrap"><table class="lines bdesc"><thead><tr><th>#</th><th>Item</th>${C.buildings.map((b, i) => `<th><input data-b="${i}.name" value="${esc(b.name)}" style="width:80px;font-weight:600">${ed && C.buildings.length > 1 ? ` <span class="del-line" data-bdel="${i}">✕</span>` : ''}</th>`).join('')}</tr></thead>
        <tbody>${CH_BLD.map(([k, l], j) => `<tr><td>${j + 1}</td><td>${esc(l)}</td>${C.buildings.map((b, i) => `<td>${['roof_cladding', 'wall_cladding'].includes(k) ? `<textarea data-b="${i}.${k}" rows="2">${esc(b[k] || '')}</textarea>` : `<input data-b="${i}.${k}" value="${esc(b[k] || '')}">`}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${ed ? `<button class="btn ghost sm" id="ch-badd" style="margin-top:6px">+ Building</button>` : ''}</div>
      ${typeof miscCardHtml === 'function' ? miscCardHtml(C, ed) : ''}
      <div class="card"><h3 class="sec" style="margin-top:0">D- Painting system</h3><textarea id="q-paint" rows="5" style="width:100%">${esc(C.painting || '')}</textarea>
        <h3 class="sec">Notes</h3><textarea id="q-notes" rows="3" style="width:100%">${esc(r.notes || '')}</textarea></div>
      </div>`;
    wire();
  }
  function collect() {
    $$('[data-c]').forEach(el => { const [g, k] = el.dataset.c.split('.'); C[g] = C[g] || {}; C[g][k] = el.checked; });
    $$('[data-b]').forEach(el => { const [i, k] = el.dataset.b.split('.'); C.buildings[Number(i)][k] = el.value.trim(); });
    C.painting = $('#q-paint').value.trim();
    if (typeof miscCollect === 'function') miscCollect(C);
  }
  function wire() {
    $('#ch-back').onclick = () => add ? go('add_order') : isNew ? go('rfqs') : openRfq(r.id, 'info');
    if (!ed) { $$('#page input,#page textarea,#page select').forEach(i => i.disabled = true); return; }
    if (add) $('#q-newc').onclick = () => posOrderClient(id => { $('#q-client').innerHTML = clientOptions(id); });
    else $('#q-newc').onclick = () => editClient(null, async c => { await reloadClients(); $('#q-client').innerHTML = clientOptions(c.id); });
    $('#ch-badd').onclick = () => { collect(); C.buildings.push({ name: 'B' + String(C.buildings.length + 1).padStart(2, '0'), ...CH_BLD_DEF }); draw(); };
    $$('[data-bdel]').forEach(x => x.onclick = () => { collect(); C.buildings.splice(Number(x.dataset.bdel), 1); draw(); });
    $('#ch-save').onclick = save;
    if (typeof miscWire === 'function') miscWire(C, draw, collect);
  }
  async function save() {
    collect();
    const v = id => ($('#' + id)?.value || '').trim() || null;
    const d = { client_id: v('q-client') ? Number(v('q-client')) : null, project_name: v('q-proj'), location: v('q-loc'), engineer: v('q-eng'), received_date: v('q-rec'),
      due_date: v('q-due'), notes: v('q-notes'), end_user: v('q-eu'), charter: C,
      scope: [C.wp.steel && 'Steel Skeleton', C.wp.roof && 'Roof cladding', C.wp.wall && 'Wall cladding'].filter(Boolean).join(' + ') };
    const miss = [];
    if (!d.client_id) miss.push('The Client'); if (!d.project_name) miss.push('Project Name'); if (!d.location) miss.push('Project Location');
    C.buildings.forEach(b => { if (!b.name) miss.push('Building name'); });
    if (miss.length) return toast(L('مطلوب: ', 'Required: ') + miss.join('، '), true);
    if (save._busy) return; save._busy = true;
    $('#ch-save').disabled = true; const wasNew = isNew;
    try {
      if (add) { const bad = await posOrderSave(r, d, C); await go('add_order'); if (bad.length) uploadFailedBox(r.pcode, 'rfq', bad); return; }
      let row;
      if (isNew) {
        let { data, error } = await S.sb.from('rfqs').insert({ ...d, ...(r.var_of ? { var_of: r.var_of, var_no: r.var_no, pcode: r.pcode, job_no: r.pcode } : {}), status: 'new' }).select().single();
        if (error && r.var_of && /duplicate|unique/i.test(error.message || '')) {   // round 12: the variation was already saved (first click) → update it instead
          ({ data, error } = await S.sb.from('rfqs').update(d).eq('pcode', r.pcode).select().single());
        }
        if (error) throw error;
        row = data; isNew = false; r = { ...(r || {}), ...row };   // a second click now updates, never inserts again
      } else {
        const { data, error } = await S.sb.from('rfqs').update(d).eq('id', r.id).select().single(); if (error) throw error; row = data;
      }
      // buildings for the estimation sheet
      const old = await fetchAll(() => S.sb.from('est_buildings').select('*').eq('rfq_id', row.id));
      for (const [i, b] of C.buildings.entries()) {
        const rec = { rfq_id: row.id, name: b.name, sort: i, width: mmToM(b.width), length: mmToM(b.length), eave_height: mmToM(b.eave_height), spans: b.width_module, bay_spacing: b.bay_spacing,
          roof_slope: b.roof_slope, frame_type: b.main_frames, end_walls: b.wall_cladding, side_walls: b.wall_cladding };
        const o = old.find(x => x.name === b.name);
        const { error } = o ? await S.sb.from('est_buildings').update(rec).eq('id', o.id) : await S.sb.from('est_buildings').insert(rec); if (error) throw error;
      }
      // round 12: files upload one by one (big files in parts); a failed file never blocks the order
      const bad = [];
      { const fs = [...($('#q-files')?.files || []), ...($('#q-dir')?.files || [])];
        if (fs.length) { const res = await attachFilesSafe(row.pcode, 'rfq', fs, { kind: 'client' }); bad.push(...res.failed); }
        const bq = $('#q-boq')?.files[0]; if (bq) { const res = await attachFilesSafe(row.pcode, 'rfq', [bq], { kind: 'boq' }); bad.push(...res.failed); if (!res.failed.length && typeof boqRead === 'function') boqRead(row, bq); } }
      try { if (typeof miscAfterSave === 'function') await miscAfterSave(row, C); } catch (e) { bad.push({ name: L('رسومات البنود المتنوعة', 'Misc. item drawings'), error: e.message }); }
      toast(wasNew ? `${L('تم إنشاء الأوردر', 'Order created')} ${row.pcode} — ${L('اتبعت للاستيميشن', 'sent to Estimation')}` : L('تم الحفظ', 'Saved'));
      await openRfq(row.id, 'info');
      if (bad.length) uploadFailedBox(row.pcode, 'rfq', bad);
    } catch (e) { fail(e); const b = $('#ch-save'); if (b) b.disabled = false; } finally { save._busy = false; }
  }
  draw();
}
function charterView(r) {
  const C = r.charter || {}; if (!C.buildings) return `<div class="muted">${L('لا يوجد Charter لهذا الطلب (طلب قديم).', 'No charter (old order).')}</div>`;
  const yes = o => Object.entries(o || {}).filter(([, v]) => v).map(([k]) => k);
  return `<div class="charter" dir="ltr"><div class="form-grid ro">
      <div><label>Project No.</label><b>${esc(r.pcode)}</b></div><div><label>Created by</label>${esc(r.created_by_name || '—')}</div><div><label>Date</label>${esc(r.received_date || '')}</div>
      <div><label>Project</label>${esc(r.project_name || '')}</div><div><label>Location</label>${esc(r.location || '')}</div><div><label>Client</label>${esc(r.client_name || '')}</div><div><label>End User</label>${esc(r.end_user || '—')}</div></div>
    <p><b>Work package:</b> ${CH_WP.filter(([k]) => C.wp?.[k]).map(x => x[1]).join(', ') || '—'}</p>
    <p><b>Scope:</b> ${CH_SCOPE.filter(([k]) => C.scope?.[k]).map(x => x[1]).join(' • ')}${C.scope?.std ? ' <span class="muted">(' + CH_STD.filter(([k]) => C.std?.[k]).map(x => x[0]).join(', ') + ')</span>' : ''}</p>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Item</th>${C.buildings.map(b => `<th>${esc(b.name)}</th>`).join('')}</tr></thead><tbody>
      ${CH_BLD.map(([k, l]) => `<tr><td>${esc(l)}</td>${C.buildings.map(b => `<td>${esc(b[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p style="white-space:pre-wrap"><b>Painting:</b> ${esc(C.painting || '')}</p></div>`;
}
function flowActions(r) {
  // Estimation sees only its own action; client & contract actions belong to Sales (note 4)
  const eng = S.page === 'estim', sales = can.sales() && !eng, est = can.est(), adm = can.admin();
  const b = [];
  if (['new'].includes(r.status) && est && eng) b.push(['est_start', L('ابدأ التسعير', 'Start pricing'), 'green']);
  if (r.status === 'quote_ready' && sales) { b.push(['dl_quote', L('تحميل العرض PDF', 'Download quotation PDF'), 'ghost']); b.push(['sent', L('✔ تم الإرسال للعميل', '✔ Sent to client'), 'green']); }
  if (['quoted', 'revised'].includes(r.status) && sales) {
    b.push(['client_ok', L('✔ العميل وافق', '✔ Client approved'), 'green']); b.push(['revise', L('العميل طلب تعديل', 'Client asked for revision'), 'ghost']);
    b.push(['lost', L('لم نُرسَ', 'Lost'), 'red']);
  }
  if (r.status === 'client_approved' && sales) b.push(['contract', L('رفع العقد للاعتماد', 'Submit contract for approval'), 'green']);
  if (r.status === 'contract_review' && adm && !eng) b.push(['decide', L('اعتماد / رفض العقد', 'Approve / reject contract'), 'green']);
  if (r.status === 'won' && !eng) b.push(['open_proj', L('فتح المشروع', 'Open project'), 'green']);
  if (TEST_MODE() && !['won', 'lost', 'cancelled'].includes(r.status)) b.push(['skip', L('⏩ المرحلة التالية (تيست)', '⏩ Next stage (test)'), 'test']);
  return b.map(([k, t, c]) => `<button class="btn ${c}" data-fa="${k}">${t}</button>`).join('');
}
function wireFlow(r) {
  const setSt = async (st, note) => { const { error } = await S.sb.from('rfqs').update({ status: st }).eq('id', r.id); if (error) return fail(error); if (note) await logEvent(r, 'note', note); refreshInbox(); openRfq(r.id); };
  const act = {
    est_start: () => setSt('estimating'),
    dl_quote: async () => { const { data } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle();
      if (!data?.pdf_path && !data?.docx_path) return toast(L('مفيش ملف عرض مرفوع', 'No quotation file'), true); downloadPath(data.pdf_path || data.docx_path); },
    sent: async () => { const { data } = await S.sb.from('quote_docs').select('id,rev').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle();
      if (data) await S.sb.from('quote_docs').update({ status: 'sent' }).eq('id', data.id); setSt(data?.rev ? 'revised' : 'quoted'); },
    client_ok: async () => { await logEvent(r, 'client:ok', ''); setSt('client_approved'); },
    revise: async () => { const n = await prompt2(L('التعديل / الكومنتات المطلوبة من العميل', 'Client comments / requested changes')); if (!n) return; await logEvent(r, 'client:revise', n); setSt('estimating'); },
    lost: async () => { const n = await prompt2(L('سبب عدم الترسية', 'Reason')); if (n === null) return; await S.sb.from('rfqs').update({ lost_reason: n }).eq('id', r.id); await logEvent(r, 'client:lost', n); setSt('lost'); },
    contract: () => submitContract(r),
    decide: () => decideContract(r),
    open_proj: () => openProject(r.pcode),
    skip: () => skipStage(r)
  };
  $$('[data-fa]').forEach(x => x.onclick = () => act[x.dataset.fa]());
}
const TEST_MODE = () => S.profile?.role === 'admin' && S.testMode !== false;
async function skipStage(r) {
  const NEXT = { new: 'estimating', estimating: 'quote_ready', hold: 'estimating', quote_ready: 'quoted', quoted: 'client_approved', revised: 'client_approved', client_approved: 'contract_review', contract_review: 'won' };
  const nx = NEXT[r.status]; if (!nx) return;
  if (!(await confirmBox(`${L('تيست: نقل', 'Test: move')} ${r.pcode} ${L('من', 'from')} "${RFQ_ST[r.status]}" ${L('إلى', 'to')} "${RFQ_ST[nx]}"؟`))) return;
  try {
    if (nx === 'won') {
      let { data: c } = await S.sb.from('contracts').select('id').eq('rfq_id', r.id).eq('status', 'pending').limit(1).maybeSingle();
      if (!c) { const ins = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: Math.round(nz(r.doc_total) * 1.15 * 100) / 100 || null, notes: 'TEST' }).select('id').single(); if (ins.error) throw ins.error; c = ins.data; }
      const { error } = await S.sb.rpc('decide_contract', { p_id: c.id, p_ok: true, p_note: 'TEST' }); if (error) throw error;
      await loadMaster();
    } else {
      if (nx === 'contract_review') { const { error } = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: Math.round(nz(r.doc_total) * 1.15 * 100) / 100 || null, notes: 'TEST' }); if (error) throw error; }
      const { error } = await S.sb.from('rfqs').update({ status: nx }).eq('id', r.id); if (error) throw error;
    }
    await logEvent(r, 'note', 'TEST skip → ' + nx);
    refreshInbox(); toast(L('تم النقل (تيست)', 'Moved (test)')); openRfq(r.id);
  } catch (e) { fail(e); }
}
async function decideContract(r) {
  const { data: c } = await S.sb.from('contracts').select('*').eq('rfq_id', r.id).eq('status', 'pending').order('id', { ascending: false }).limit(1).maybeSingle();
  if (!c) return toast(L('مفيش عقد معلق', 'No pending contract'), true);
  const m = modal({ title: L('اعتماد العقد — ', 'Contract approval — ') + r.pcode, body: `<div class="form-grid ro">
      <div><label>${L('العميل', 'Client')}</label>${esc(r.client_name || '')}</div><div><label>${L('المشروع', 'Project')}</label>${esc(r.project_name || '')}</div>
      <div><label>${L('القيمة', 'Value')}</label><b class="num">${money(c.value)} SAR</b></div><div><label>PO</label>${esc(c.po_no || '—')} ${esc(c.po_date || '')}</div></div>
      ${c.notes ? `<p>${esc(c.notes)}</p>` : ''}<p><span class="link" id="dc-f">${L('فتح ملف العقد', 'Open contract file')}</span>${drvA(c.file_path)}</p>
      <div class="field"><label>${L('ملاحظة القرار', 'Decision note')}</label><input id="dc-n"></div>
      <p class="muted">${L('عند الاعتماد: الأوردر يتحول لمشروع بنفس الرقم ويظهر في إدارة المشاريع أوتوماتيك.', 'On approval the order becomes a project with the same number and appears in Project Management.')}</p>`,
    foot: `<button class="btn green" id="dc-ok">${L('✔ اعتماد', '✔ Approve')}</button><button class="btn red" id="dc-no">${L('✖ رفض', '✖ Reject')}</button>` });
  $('#dc-f', m.el).onclick = () => downloadPath(c.file_path);
  const go2 = async ok => { const { error } = await S.sb.rpc('decide_contract', { p_id: c.id, p_ok: ok, p_note: $('#dc-n', m.el).value.trim() || null }); if (error) return fail(error);
    m.close(); await loadMaster(); refreshInbox(); toast(ok ? L('تم الاعتماد — اتعمل المشروع ', 'Approved — project created ') + r.pcode : L('تم الرفض', 'Rejected')); openRfq(r.id); };
  $('#dc-ok', m.el).onclick = () => go2(true); $('#dc-no', m.el).onclick = () => go2(false);
}
const ORDER_TITLES = { design: 'Design & approval drawings', detailing: 'Shop / workshop drawings (Tekla)', procurement: 'Raw materials purchasing', fabrication: 'Fabrication', installation: 'Erection at site' };
function issueOrder(p, stage, opt = {}) {
  const blds = (p.charter?.buildings || []).map(b => b.name);
  const m = modal({ title: `${L('أمر', 'Order')} ${L(STAGES[stage].ar, STAGES[stage].en)} — ${p.project_no}`, body: `<div class="form-grid">
      <div class="field span2"><label>${L('الأمر *', 'Order *')}</label><input id="io-t" class="ltr" value="${esc(ORDER_TITLES[stage] + (blds.length ? ' — ' + blds.join(', ') : ''))}"></div>
      ${['design', 'detailing', 'fabrication'].includes(stage) ? `<div class="field"><label>${L('الفيز (Phase)', 'Phase')}</label><input type="number" min="1" id="io-ph" value="1"><div class="muted" id="io-rv" style="font-size:12px"></div></div>` : ''}
      ${stage === 'detailing' ? `<div class="field span2"><label>${L('الأجزاء', 'Parts')} *</label><label class="chk"><input type="checkbox" id="io-pf" ${opt.part === 'erec' ? '' : 'checked'}> 🏭 ${L('ديتيلنج تصنيع', 'Fabrication detailing')}</label> <label class="chk"><input type="checkbox" id="io-pe" ${opt.part === 'fab' ? '' : 'checked'}> 🏗 ${L('ديتيلنج تركيب', 'Erection detailing')}</label>
        <div class="muted" style="font-size:12px">${L('كل جزء شغلانة لوحده: حالته وساعاته وملفاته ومراجعته، وتقدر تعمله هولد لوحده. التركيب بيترفع فولدر واحد (PDF + أوتوكاد).', 'Each part is its own task: status, hours, files and review, held separately. Erection uploads one folder (PDF + AutoCAD).')}</div></div>` : ''}
      <div class="field"><label>${L('مطلوب في', 'Due date')}</label><input type="date" id="io-d"></div>
      <div class="field span2"><label>${L('تعليمات', 'Instructions')}</label><textarea id="io-n" rows="3"></textarea></div></div>
      `,
    foot: `<button class="btn green" id="io-ok">${L('إصدار الأمر', 'Issue order')}</button>` });
  if ($('#io-ph', m.el)) S.sb.from('project_orders').select('phase').eq('project_no', p.project_no).eq('stage', stage).neq('status', 'cancelled').then(({ data }) => { const mx = Math.max(0, ...(data || []).map(x => nz(x.phase || 1))); $('#io-ph', m.el).value = mx + 1; });
  if ($('#io-ph', m.el) && ['design', 'detailing'].includes(stage)) { const hint = async () => { const ph = Math.max(1, Math.round(nz($('#io-ph', m.el).value) || 1));
      const prev = await fetchAll(() => S.sb.from('eng_jobs').select('rev').eq('project_no', p.project_no).eq('stage', stage).eq('phase', ph)).catch(() => []);
      $('#io-rv', m.el).textContent = prev.length ? `${L('الفيز ده عليه شغل قبل كده — الأمر ده هيبقى', 'This phase already has work — this order becomes')} Rev${revS(Math.max(...prev.map(x => nz(x.rev))) + 1)}` : `${L('فيز جديد', 'New phase')} — Rev${revS(0)}`; };
    $('#io-ph', m.el).oninput = hint; setTimeout(hint, 300); }
  $('#io-ok', m.el).onclick = async () => {
    const t = $('#io-t', m.el).value.trim(); if (!t) return toast(L('اكتب الأمر', 'Write the order'), true);
    const parts = stage === 'detailing' ? [$('#io-pf', m.el)?.checked && 'fab', $('#io-pe', m.el)?.checked && 'erec'].filter(Boolean) : [null];   // 2.30 (N46)
    if (!parts.length) return toast(L('اختار جزء واحد على الأقل (تصنيع / تركيب)', 'Pick at least one part (fabrication / erection)'), true);
    const phase = $('#io-ph', m.el) ? Math.max(1, Math.round(nz($('#io-ph', m.el).value) || 1)) : null;
    const { data: od, error } = await S.sb.from('project_orders').insert({ project_no: p.project_no, stage, title: t, assignee: null, due_date: $('#io-d', m.el).value || null,
      notes: $('#io-n', m.el).value.trim() || null, issued_name: S.profile.full_name, phase }).select().single();
    if (error) return fail(error);
    if (['design', 'detailing'].includes(stage)) {   // a new order on a phase that already has work = the next revision of that phase (round 3, note 3)
      const prev0 = await fetchAll(() => S.sb.from('eng_jobs').select('rev,part').eq('project_no', p.project_no).eq('stage', stage).eq('phase', phase || 1)).catch(() => []);
      for (const part of parts) { const prev = part ? prev0.filter(x => (x.part || 'fab') === part) : prev0;
        const rev = prev.length ? Math.max(...prev.map(x => nz(x.rev))) + 1 : 0;
        const { error: e2 } = await S.sb.from('eng_jobs').insert({ order_id: od.id, project_no: p.project_no, stage, rev, phase: phase || 1, status: 'unassigned', notes: $('#io-n', m.el).value.trim() || null, ...(part ? { part } : {}) }); if (e2) return fail(e2);
        if (rev) await logEvent({ pcode: p.project_no }, 'note', `${L(STAGES[stage].ar, STAGES[stage].en)}${part ? ' ' + jobPartTxt(part) : ''} P${phase || 1} → Rev${revS(rev)}`); } } m.close(); toast(L('تم إصدار الأمر', 'Order issued')); refreshInbox(); openProject(p.project_no);
  };
}

// ── from ops.js ──
// 2.30 (N46): a detailing order is split in two tasks — fabrication (lists, model, drawings) and erection (one folder)
const jobPartTxt = p => p === 'erec' ? '🏗 ' + L('تركيب', 'Erection') : '🏭 ' + L('تصنيع', 'Fabrication');
const jobFiles = id => fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', id).order('id'));
const JOB_PCT = { unassigned: 5, assigned: 10, in_progress: 40, returned: 45, review: 70, released: 80, sent: 85, code_c: 50, cancelled: 0 };
const jobPct = j => !j ? 0 : j.status === 'approved' ? (j.client_code === 'A' ? 100 : 95) : (JOB_PCT[j.status] ?? 0);
async function stageProgress(pno) {
  const [jobs, items, pos] = await Promise.all([
    fetchAll(() => S.sb.from('eng_jobs').select('*').eq('project_no', pno).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true)).catch(() => []),
    fetchAll(() => S.sb.from('v_pos').select('ordered_qty,received_qty,status').eq('project_no', pno)).catch(() => [])]);
  const last = st => jobs.filter(j => j.stage === st && j.status !== 'cancelled').sort((a, b) => b.id - a.id)[0];
  const ord = pos.filter(p => p.status !== 'cancelled'), oq = ord.reduce((a, p) => a + nz(p.ordered_qty), 0), rq = ord.reduce((a, p) => a + Math.min(nz(p.received_qty), nz(p.ordered_qty)), 0);
  const fab = fabProgress(items), inst = instProgress(items);
  const phasePct = st => { const ph = {}; jobs.filter(j => j.stage === st && j.status !== 'cancelled').forEach(j => { const k = (j.phase || 1) + '|' + (j.part || 'fab'); if (!ph[k] || j.id > ph[k].id) ph[k] = j; });
    const v = Object.values(ph); return v.length ? v.reduce((a, j) => a + jobPct(j), 0) / v.length : 0; };
  return { design: phasePct('design'), detailing: phasePct('detailing'), procurement: oq ? rq / oq * 100 : 0, fabrication: fab.total, installation: inst.total,
    jobs, items, fab, inst, lastJob: last };
}
function stageControls(p, stage, o, pm) {
  if (!pm) return '';
  if (!o) return `<button class="btn green" data-sc="start">▶ ${L('ابدأ المرحلة', 'Start this stage')}</button>`;
  const b = [];
  if (['issued', 'hold'].includes(o.status)) b.push(`<button class="btn green" data-sc="started">▶ ${L('تشتغل', 'Working')}</button>`);
  // design / detailing: the hold is per task (row), not on the whole stage
  if (['issued', 'started'].includes(o.status) && !['design', 'detailing'].includes(stage)) b.push(`<button class="btn ghost" data-sc="hold">⏸ ${L('هولد', 'Hold')}</button>`);
  if (['issued', 'started', 'hold'].includes(o.status)) b.push(`<button class="btn red" data-sc="cancelled">✖ ${L('كنسل', 'Cancel')}</button>`);
  if (o.status === 'cancelled' || o.status === 'done') b.push(`<button class="btn ghost" data-sc="start">↻ ${L('أمر جديد', 'New order')}</button>`);
  else if (['design', 'detailing', 'fabrication'].includes(stage)) b.push(`<button class="btn ghost" data-sc="start">+ ${L('أمر فيز جديد', 'New phase order')}</button>`);
  if (['procurement'].includes(stage) && o.status === 'started') b.push(`<button class="btn ghost" data-sc="done">✔ ${L('خلصت', 'Done')}</button>`);
  return b.join(' ');
}
async function stageTab(B, p, stage, o, prog, after) {
  const pm = can.pm();
  B.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 class="sec" style="margin:0">${esc(L(STAGES[stage].ar, STAGES[stage].en))}</h3>
      ${o ? `<span class="pill ${OCLS[o.status]}">${esc(OST[o.status])}</span>` : ''} ${pbar(prog[stage], 160)}${o?.hold_reason && o.status === 'hold' ? `<span class="muted">— ${esc(o.hold_reason)}</span>` : ''}<div class="grow"></div>${stageControls(p, stage, o, pm)}</div>
      ${o ? `<div class="muted" style="margin-top:6px">${esc(o.title)} ${o.notes ? '— ' + esc(o.notes) : ''}</div>` : ''}</div><div id="st-body"></div>`;
  $$('[data-sc]', B).forEach(b => b.onclick = () => b.dataset.sc === 'start' ? issueOrder(p, stage) : setOrder(o, b.dataset.sc, after));
  const SB = $('#st-body', B);
  if (['design', 'detailing'].includes(stage)) return pmJobs(SB, p, stage, prog.jobs.filter(j => j.stage === stage), after);
  if (stage === 'fabrication') return pmFab(SB, prog);
  if (stage === 'installation') return pmInst(SB, p, prog);
  if (stage === 'procurement') return pmProc(SB, p);
}
function pmJobs(el, p, stage, jobs, after) {
  const pm = can.pm();
  jobs = jobs.slice().sort((a, b) => (a.phase || 1) - (b.phase || 1) || String(a.part || 'fab').localeCompare(String(b.part || 'fab')) || b.id - a.id);
  el.innerHTML = jobs.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>Phase</th>${stage === 'detailing' ? `<th>${L('الجزء', 'Part')}</th>` : ''}<th>Rev</th><th>${L('الحالة', 'Status')}</th><th>${L('المهندس', 'Engineer')}</th><th>${L('الساعات المتوقعة / الفعلية', 'Est. / actual hours')}</th>
    <th>${L('أُصدر', 'Released')}</th><th>${L('اتبعت للعميل', 'Sent')}</th><th></th></tr></thead><tbody>${jobs.map((j, i) => `<tr><td class="ltr"><b>P${j.phase || 1}</b></td>${stage === 'detailing' ? `<td>${jobPartTxt(j.part)}</td>` : ''}<td class="ltr"><b>Rev${revS(j.rev)}</b></td><td>${jobPill(j)}</td><td>${esc(j.assignee_name || '—')}</td>
    <td class="num">${fmt(j.est_hours || 0)} / ${fmt(j.actual_hours || 0)}</td><td class="num">${esc(String(j.released_at || '').slice(0, 10))}</td><td class="num">${esc(String(j.sent_at || '').slice(0, 10))}</td>
    <td style="white-space:nowrap"><button class="btn ghost sm" data-jf="${i}">${L('الملفات', 'Files')}</button>
      ${pm && JOB_LIVE.includes(j.status) ? (j.pm_hold ? `<button class="btn green sm" data-jh="${i}">▶ ${L('فك الهولد', 'Unhold')}</button>` : `<button class="btn ghost sm" data-jh="${i}">⏸ ${L('هولد', 'Hold')}</button>`) : ''}
      ${pm && j.status === 'released' ? (stage === 'detailing' && j.part === 'erec' ? `<button class="btn green sm" data-je="${i}">✔ ${L('اعتماد للتركيب', 'Approve for the site')}</button>` : `<button class="btn green sm" data-js="${i}">📤 ${L('اتبعت للعميل', 'Sent to client')}</button>`) : ''}
      ${stage === 'detailing' && j.part === 'erec' && j.pm_ok_at ? `<span class="pill in">📐 ${L('اتصدر للموقع', 'Issued to site')}${j.site_notified_at ? '' : ' — ' + L('مستني أمر التركيب', 'waiting for the installation order')}</span>` : ''}
      ${pm && j.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'} sm" data-jc="${i}:${c}">Code ${c}</button>`).join(' ') : ''}
      ${pm && j.status === 'approved' && j.client_code === 'B' ? `<button class="btn green sm" data-jc="${i}:A">${L('وصل Code A', 'Code A received')}</button>` : ''}</td></tr>
    ${j.client_comments || j.review_comments ? `<tr><td></td><td></td>${stage === 'detailing' ? '<td></td>' : ''}<td colspan="6" class="muted" style="font-size:12px">${j.client_comments ? '💬 ' + L('العميل', 'Client') + ': ' + esc(j.client_comments) : ''} ${j.review_comments ? ' — ' + L('المراجعة', 'Review') + ': ' + esc(j.review_comments) : ''}</td></tr>` : ''}`).join('')}</tbody></table></div>`
    : `<div class="empty">${L('لسه مفيش شغل — ابدأ المرحلة عشان توصل لرئيس القسم', 'Nothing yet — start the stage so it reaches the department head')}</div>`;
  $$('[data-jf]', el).forEach(b => b.onclick = async () => { const j = jobs[Number(b.dataset.jf)]; const fs = (await jobFiles(j.id)).filter(f => !isJunk(f) && !isInternal(f));
    // the job's files as folders: "Download all" in one ZIP, and the job's own folder on the Drive
    const m = modal({ title: `${p.project_no} — ${L(STAGES[stage].ar, STAGES[stage].en)} Rev${revS(j.rev)}`, body: '<div id="pm-fv"></div>' });
    const box = $('#pm-fv', m.el); if (!fs.length) { box.innerHTML = filesHtml(fs); return; }
    const onDrive = fs.some(f => !String(f.drive_id).startsWith('sb:'));
    folderViewer(box, fs.map(f => ({ ...f })), { title: L('الملفات', 'Files'), zip: `${p.project_no}_${stage}_Rev${revS(j.rev)}`, drive: onDrive ? () => driveFolderUrl(p.project_no, stage, j.id) : null }); });
  $$('[data-js]', el).forEach(b => b.onclick = () => pmSendPackage(p, stage, jobs[Number(b.dataset.js)], after));
  $$('[data-je]', el).forEach(b => b.onclick = () => pmErecOk(p, jobs[Number(b.dataset.je)], after));
  $$('[data-jc]', el).forEach(b => b.onclick = () => { const [i, c] = b.dataset.jc.split(':'); clientCode(p, stage, jobs[Number(i)], c, after); });
  $$('[data-jh]', el).forEach(b => b.onclick = () => pmHoldJob(p, stage, jobs[Number(b.dataset.jh)], after));
}
async function pmHoldJob(p, stage, j, after) {
  const { data: f } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); if (f) j = f;
  const tag = `${p.project_no} ${L(STAGES[stage].ar, STAGES[stage].en)} P${j.phase || 1} Rev${revS(j.rev)}`;
  const to = [...new Set(['dept:' + stage, j.assignee ? 'user:' + j.assignee : null].filter(Boolean))];
  if (!j.pm_hold) {
    const r = await prompt2(L('سبب الهولد (إجباري)', 'Hold reason (required)'), ''); if (r === null) return; if (!r.trim()) return toast(L('سبب الهولد إجباري', 'The hold reason is required'), true);
    const patch = { pm_hold: true, pm_hold_reason: r.trim(), pm_held_by_name: myName(), pm_held_at: new Date().toISOString() };
    if (j.work_state === 'running') Object.assign(patch, { work_state: 'paused', work_secs: nz(j.work_secs) + (j.seg_start && typeof workSecs === 'function' ? workSecs(j.seg_start, new Date()) : 0), seg_start: null, pause_reason: 'PM hold — ' + r.trim() });
    const { error } = await S.sb.from('eng_jobs').update(patch).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'hold:' + stage, `P${j.phase || 1} Rev${revS(j.rev)} — ${r.trim()}`);
    await notify(to, `⏸ ${tag}: ${L('مدير المشروع عمل هولد على الشغلانة دي — وقّف الشغل', 'the PM put this task on hold — stop work')} — ${r.trim()}`, { project_no: p.project_no, kind: 'eng' });
  } else {
    if (!(await confirmBox(L('فك الهولد عن الشغلانة دي؟ المهندس هيقدر يكمّل.', 'Lift the hold on this task? The engineer can carry on.')))) return;
    const { error } = await S.sb.from('eng_jobs').update({ pm_hold: false, pm_hold_reason: null }).eq('id', j.id); if (error) return fail(error);
    await logEvent({ pcode: p.project_no }, 'unhold:' + stage, `P${j.phase || 1} Rev${revS(j.rev)}`);
    await notify(to, `▶ ${tag}: ${L('الهولد اتشال — كمّلوا', 'the hold was lifted — carry on')}`, { project_no: p.project_no, kind: 'eng' });
  }
  refreshInbox(); after();
}
function clientCode(p, stage, j, code, after) {
  const m = modal({ title: `Code ${code} — ${p.project_no} ${L(STAGES[stage].ar, STAGES[stage].en)} Rev${revS(j.rev)}`,
    body: `<p>${code === 'C' ? L('Code C: الملف هيرجع لرئيس القسم ومعاه ملاحظات الاستشاري عشان يتعدّل ويتقدّم Rev جديد.', 'Code C: goes back to the department head with the consultant comments for a new revision.')
      : code === 'B' ? L('Code B: معتمد بملاحظات — الشغل يكمّل، والمرحلة تفضل 95% لحد ما ييجي Code A.', 'Code B: approved with comments — work continues; stage stays at 95% until Code A.')
      : L('Code A: معتمد نهائي — المرحلة تقفل 100%.', 'Code A: final approval — stage closes at 100%.')}</p>
      <div class="field"><label>${code === 'C' ? L('ملفات ملاحظات الاستشاري (Excel، PDF، صورة…)', 'Consultant comments (Excel, PDF, photo…)') : L('ملف الاعتماد (صورة / ملف)', 'Approval file (photo / file)')}</label><input type="file" id="cc-f" multiple></div>
      <div class="field"><label>${L('ملاحظات', 'Comments')}</label><textarea id="cc-n" rows="3"></textarea></div>`,
    foot: `<button class="btn green" id="cc-ok">${L('تسجيل', 'Save')}</button>` });
  $('#cc-ok', m.el).onclick = async () => {
    const fs = [...$('#cc-f', m.el).files], note = $('#cc-n', m.el).value.trim();
    if (code === 'C' && !fs.length && !note) return toast(L('ارفع ملاحظات الاستشاري أو اكتبها', 'Attach or write the consultant comments'), true);
    $('#cc-ok', m.el).disabled = true;
    try {
      if (fs.length) await attachFiles(p.project_no, stage, fs, { job_id: j.id, kind: code === 'C' ? 'client_comments' : 'approval' });
      const { error } = await S.sb.from('eng_jobs').update({ client_code: code, coded_at: new Date().toISOString(), status: code === 'C' ? 'code_c' : 'approved', client_comments: note || j.client_comments || null }).eq('id', j.id);
      if (error) throw error;
      if (code === 'C') { const { error: e2 } = await S.sb.from('eng_jobs').insert({ order_id: j.order_id, project_no: p.project_no, stage, rev: j.rev + 1, phase: j.phase || 1, ...(j.part ? { part: j.part } : {}), status: 'unassigned', client_comments: note || L('راجع ملفات ملاحظات العميل', 'see client comment files'),
          notes: 'Code C on Rev' + revS(j.rev), assignee: j.assignee, assignee_name: j.assignee_name }); if (e2) throw e2;
        if (fs.length) { const nj = (await S.sb.from('eng_jobs').select('id').eq('project_no', p.project_no).eq('stage', stage).order('id', { ascending: false }).limit(1).single()).data;
          if (nj) await S.sb.from('project_files').update({ job_id: nj.id }).eq('job_id', j.id).eq('kind', 'client_comments'); } }
      if (code !== 'C' && stage === 'detailing') await approveDetailing(p, j);
      if (code === 'A' && j.order_id) await S.sb.from('project_orders').update({ status: 'done', done_at: new Date().toISOString(), progress: 100 }).eq('id', j.order_id);
      await logEvent({ pcode: p.project_no }, 'order:' + stage + ':code' + code, note || ('Rev' + revS(j.rev)));
      m.close(); toast('Code ' + code + ' ✔'); refreshInbox(); after();
    } catch (e) { fail(e); $('#cc-ok', m.el).disabled = false; }
  };
}
async function approveDetailing(p, j) {
  const ph = j.phase || 1;
  const all = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', p.project_no).eq('phase', ph));
  const neu = all.filter(i => i.job_id === j.id), old = all.filter(i => i.job_id !== j.id && i.approved);
  const started = i => i.kind === 'part' ? !!i.cut : (FAB_ST.some(([k]) => i[k] && i[k] !== 'no') || !!i.ready_ship || (i.location && i.location !== 'factory'));
  const key = i => i.kind + '|' + i.mark + '|' + (i.kind === 'assembly' ? (i.piece_no || 1) : '');
  const same = (a, b) => (a.profile || '') === (b.profile || '') && Math.abs(nz(a.length_mm) - nz(b.length_mm)) < 1 && Math.abs(nz(a.weight_kg) - nz(b.weight_kg)) <= Math.max(0.5, nz(a.weight_kg) * 0.005) && nz(a.qty) === nz(b.qty);
  const nm = new Map(neu.filter(i => i.kind !== 'bolt').map(i => [key(i), i])), delOld = [], delNew = [], flags = {};
  if (neu.length) for (const o of old) {
    if (o.kind === 'bolt') { delOld.push(o.id); continue; }
    const n = nm.get(key(o));
    if (n && same(o, n)) { delNew.push(n.id); continue; }            // unchanged → the piece keeps its fabrication progress
    if (!started(o)) { delOld.push(o.id); continue; }                  // not started yet → replaced by the new revision
    const t = (n ? 'Changed' : 'Removed') + ' in Rev' + revS(j.rev); (flags[t] = flags[t] || []).push(o.id); if (n) delNew.push(n.id); }
  const chunk = async (ids, f) => { for (let i = 0; i < ids.length; i += 300) await f(ids.slice(i, i + 300)); };
  await chunk(delOld, ids => S.sb.from('fab_items').delete().in('id', ids));
  await chunk(delNew, ids => S.sb.from('fab_items').delete().in('id', ids));
  for (const [t, ids] of Object.entries(flags)) await chunk(ids, x => S.sb.from('fab_items').update({ rev_flag: t }).in('id', x));
  await S.sb.from('fab_items').update({ approved: true }).eq('project_no', p.project_no).eq('job_id', j.id);
  const nf = Object.values(flags).reduce((a, x) => a + x.length, 0);
  if (old.length) await logEvent({ pcode: p.project_no }, 'note', `Detailing P${ph} Rev${revS(j.rev)}: ${delNew.length} ${L('بدون تغيير', 'unchanged')}, ${delOld.length} ${L('اتبدلت', 'replaced')}${nf ? `, ${nf} ${L('في التصنيع ومحتاجة تعديل', 'in fabrication and need modification')}` : ''}`);
  const { data: fo } = await S.sb.from('project_orders').select('id').eq('project_no', p.project_no).eq('stage', 'fabrication').eq('phase', ph).neq('status', 'cancelled').limit(1).maybeSingle();
  if (!fo) await S.sb.from('project_orders').insert({ project_no: p.project_no, stage: 'fabrication', phase: ph, title: `Fabrication — Phase ${ph}`, status: 'issued', issued_name: ME().full_name || null, notes: `Detailing Phase ${ph} Rev${revS(j.rev)}` });
}
function pmFab(el, prog) {
  const f = prog.fab;
  el.innerHTML = f.asm || f.parts ? `<div class="card"><table class="grid"><thead><tr><th>${L('المرحلة', 'Stage')}</th><th>${L('الإنجاز بالوزن', 'Progress by weight')}</th></tr></thead><tbody>
      <tr><td>${L('القص (البارت ليست — 10% من التصنيع)', 'Cutting (part list — 10% of fabrication)')}</td><td>${pbar(f.cutPct, 200)}</td></tr>
      ${FAB_ST.map(([k, en, ar]) => `<tr><td>${L(ar, en)}</td><td>${pbar(f.st[k], 200)}</td></tr>`).join('')}
      <tr><td><b>${L('إجمالي التصنيع', 'Total fabrication')}</b></td><td>${pbar(f.total, 200)}</td></tr></tbody></table>
      <p class="muted">${f.asm} ${L('قطعة أسمبلي', 'assembly pieces')} (${fmt(f.wa / 1000, 2)} t) — ${f.parts} ${L('بند بارت', 'part lines')} (${fmt(f.wp / 1000, 2)} t) — ${f.ready} ${L('جاهزة للتحميل', 'ready for shipping')}
      ${f.hold ? ` — <span class="pill out">${f.hold} ${L('عليها هولد', 'on hold')}</span>` : ''}</p></div>`
    : `<div class="empty">${L('الأيتمز بتيجي هنا بعد ما الديتيلنج ياخد Code A أو B', 'Items arrive here once detailing gets Code A or B')}</div>`;
}
async function pmInst(el, p, prog) {
  const dns = await fetchAll(() => S.sb.from('delivery_notes').select('*').eq('project_no', p.project_no).order('id', { ascending: false })).catch(() => []);
  const t = prog.inst;
  el.innerHTML = `<div class="card"><table class="grid"><tbody>${INST_ST.map(([k, en, ar]) => `<tr><td>${L(ar, en)}</td><td>${pbar(t.st[k], 200)}</td></tr>`).join('')}
      <tr><td><b>${L('إجمالي التركيب', 'Total erection')}</b></td><td>${pbar(t.total, 200)}</td></tr></tbody></table>
      <p class="muted">${t.onSite} / ${t.asm} ${L('قطعة وصلت الموقع', 'pieces on site')}${t.missing ? ` — <span class="pill out">${t.missing} ${L('ناقصة', 'missing')}</span>` : ''}</p></div>
    <h3 class="sec">${L('إشعارات التسليم', 'Delivery notes')}</h3>${dnTable(dns)}`;
  wireDn(el, dns);
}
async function pmProc(el, p) {
  const [prs, pos] = await Promise.all([fetchAll(() => S.sb.from('pr_lines').select('*').eq('project_no', p.project_no).order('id')).catch(() => []),
    fetchAll(() => S.sb.from('v_pos').select('*').eq('project_no', p.project_no).order('id')).catch(() => [])]);
  el.innerHTML = `<h3 class="sec">${L('طلبات الشراء', 'Purchase requests')} (${prs.length})</h3><div id="pp-pr"></div><h3 class="sec">${L('أوامر الشراء', 'Purchase orders')} (${pos.length})</h3><div id="pp-po"></div>`;
  grid($('#pp-pr', el), { rows: prs, footer: false, cols: [{ key: 'pr_no', label: 'PR' }, { key: 'descr', label: L('الوصف', 'Description'), f: r => `<span class="ltr">${esc(r.descr || r.size || '')}</span>` },
    { key: 'ordered', label: L('الكمية', 'Qty'), num: true }, { key: 'requested_by', label: L('طلبه', 'Requested by') }, { key: 'source', label: L('من', 'From') }] });
  grid($('#pp-po', el), { rows: pos, footer: false, cols: [{ key: 'po_no', label: 'PO', f: r => `<b class="ltr">${esc(r.po_no)}</b>` }, { key: 'supplier_name', label: L('المورد', 'Supplier') },
    { key: 'total', label: L('الإجمالي', 'Total'), num: true }, { key: 'eta', label: L('التوريد المتوقع', 'ETA'), f: r => `<span class="num">${esc(r.eta || r.required_date || '')}</span>` },
    { key: 'delivery_status', label: L('الحالة', 'Status') }, { key: 'invoice_no', label: L('الفاتورة', 'Invoice') }] });
}
async function parseTekla(file, kind) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  const clean = v => v === null || v === undefined ? '' : String(v).replace(/ /g, ' ').trim();
  const num = v => { const n = Number(clean(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };
  const hi = raw.findIndex(r => r.some(c => /assembly\s*mark|partpos|part\s*pos/i.test(clean(c))));
  if (hi < 0) throw new Error(L('مش لاقي صف العناوين (Assembly Mark / PartPos) في الملف', 'Header row (Assembly Mark / PartPos) not found'));
  const H = raw[hi].map(clean), col = re => H.findIndex(h => re.test(h));
  const out = []; let total = 0, after = false;
  if (kind === 'assembly_list') {
    const c = { mark: col(/assembly\s*mark/i), qty: col(/^qty/i), desc: col(/description/i), main: col(/main\s*part|profile/i), len: col(/length/i), area: [col(/area.*(one|each|per|single|1)/i), col(/^(surface\s*|net\s*|gross\s*|paint(ing)?\s*)?area\b(?!.*(all|total))/i)   /* 2.34.2 (N93): "Net Area" too */, col(/surface/i)].find(i => i >= 0) ?? -1, aall: col(/area.*(all|total)/i), w: col(/weight.*one/i), wall: col(/weight.*all/i) };   // round 10: any Area header
    for (const r of raw.slice(hi + 1)) {
      const first = clean(r.find(v => clean(v) !== '')); if (!first) continue;
      if (after && /SANDWICH|METAL\s*DECK|CORRUG/i.test(r.map(clean).join(' '))) break;   // sheeting sections → purchase requests, not fabrication items
      if (/^total/i.test(first) || r.some(v => /assemblies/i.test(clean(v)))) { after = true; const t = r.map(num).filter(Boolean); total = Math.max(...t, 0); continue; }
      if (after || c.mark < 0 || !clean(r[c.mark]) || !num(r[c.qty])) { const txt = r.map(clean).filter(Boolean); const q = r.map(num).find(n => n > 0);
        if (txt.length && q && !/total/i.test(txt[0])) out.push({ kind: 'bolt', mark: txt.filter(t => isNaN(Number(t))).join(' ').slice(0, 200), qty: q, description: txt.filter(t => isNaN(Number(t))).slice(1).join(' ') || null }); continue; }
      out.push({ kind: 'assembly', mark: clean(r[c.mark]), qty: num(r[c.qty]), description: clean(r[c.desc]) || null, profile: clean(r[c.main]) || null, length_mm: num(r[c.len]) || null,
        area_m2: (c.area >= 0 ? num(r[c.area]) : 0) || (c.aall >= 0 ? num(r[c.aall]) / Math.max(1, num(r[c.qty])) : 0) || null, weight_kg: num(r[c.w]) || (c.wall >= 0 ? num(r[c.wall]) / Math.max(1, num(r[c.qty])) : null) });
    }
  } else {
    const c = { mark: col(/part\s*pos/i), prof: col(/profile/i), qty: col(/^no\.?$|^qty/i), mat: col(/material/i), len: col(/length/i), area: col(/area/i), w: col(/weight/i) };
    for (const r of raw.slice(hi + 1)) {
      const first = clean(r[c.mark]); if (!first) continue;
      if (/^total/i.test(first)) { total = num(r[c.w]) || Math.max(...r.map(num)); continue; }
      out.push({ kind: 'part', mark: first, profile: clean(r[c.prof]) || null, qty: num(r[c.qty]) || 1, material: clean(r[c.mat]) || null, length_mm: num(r[c.len]) || null, area_m2: num(r[c.area]) || null, weight_kg: num(r[c.w]) || null });
    }
  }
  out._total = total; return out;
}
async function importItems(j, kind, rows) {
  const k = kind === 'assembly_list' ? ['assembly'] : kind === 'bolt_list' ? ['bolt'] : ['part'];
  const ph = j.phase || 1;
  const old = await fetchAll(() => S.sb.from('fab_items').select('mark,kind,approved').eq('project_no', j.project_no).eq('phase', ph).in('kind', k));
  await S.sb.from('fab_items').delete().eq('project_no', j.project_no).eq('phase', ph).in('kind', k).eq('approved', false);    // unapproved earlier uploads of this phase are replaced
  const recs = [];
  for (const r of rows) {
    if (r.kind === 'assembly') for (let n = 1; n <= Math.max(1, Math.round(r.qty)); n++) recs.push({ ...r, qty: 1, piece_no: n, project_no: j.project_no, job_id: j.id, rev: j.rev, phase: ph });
    else recs.push({ ...r, project_no: j.project_no, job_id: j.id, rev: j.rev, phase: ph });
  }
  for (let i = 0; i < recs.length; i += 500) { const { error } = await S.sb.from('fab_items').insert(recs.slice(i, i + 500)); if (error) throw error; }
  if (old.length) { const om = new Set(old.map(o => o.kind + o.mark)), nm = new Set(rows.map(r => r.kind + r.mark));
    const add = [...nm].filter(x => !om.has(x)).length, rem = [...om].filter(x => !nm.has(x)).length;
    toast(`${L('مقارنة بالـ Rev السابق', 'Compared with previous rev')}: +${add} / −${rem}`); }
}

// ── from plan.js ──
{ const base = pmFab; pmFab = function (el, prog) { base(el, prog);
    const ph = [...new Set(prog.items.map(i => i.phase || 1))].sort((a, b) => a - b);
    if (ph.length > 1) el.insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec" style="margin-top:0">${L('أوامر التصنيع حسب الفيز', 'Fabrication orders by phase')}</h3><table class="grid"><tbody>${ph.map(x => { const f = fabProgress(prog.items.filter(i => (i.phase || 1) === x));
      return `<tr><td><b>Phase ${x}</b></td><td>${pbar(f.total, 200)}</td><td class="num">${fmt(f.wa / 1000, 2)} t</td><td>${f.ready}/${f.asm} ${L('جاهزة', 'ready')}</td></tr>`; }).join('')}</tbody></table></div>`);
    const d = document.createElement('div'); el.appendChild(d); const pn = prog.items[0]?.project_no; if (pn) outputChart(d, 'fabrication', 30, pn); }; }
{ const base = pmInst; pmInst = async function (el, p, prog) { await base(el, p, prog); const d = document.createElement('div'); el.appendChild(d); outputChart(d, 'installation', 30, p.project_no); }; }

// ── from r3.js ──
const STAGE_LBL = k => ({ cut: L('القص', 'Cutting'), ...Object.fromEntries(FAB_ST.map(([s, en, ar]) => [s, L(ar, en)])), ...Object.fromEntries(INST_ST.map(([s, en, ar]) => [s, L(ar, en)])) })[k] || k;
async function setStage({ items, stage, val, dept, pno, roles, title }) {
  const col = stage === 'cut' ? 'cut' : stage;
  if (val === 'yes') {
    const r = await workersModal({ title: title || `${STAGE_LBL(stage)} — ${pno}`, stage, items, roles }); if (!r) return false;
    const tw = items.reduce((a, i) => a + itemW(i), 0) || items.length, roleH = {}; r.workers.forEach(w => { roleH[w.role] = (roleH[w.role] || 0) + w.hours; });
    const recs = []; for (const i of items) { const sh = (itemW(i) || 1) / tw;
      for (const w of r.workers) recs.push({ item_id: i.id, project_no: pno, phase: i.phase || 1, dept, stage, role: w.role, employee_id: w.employee_id, person_name: w.name, hours: Math.round(w.hours * sh * 1000) / 1000,
        weight_kg: Math.round(itemW(i) * (roleH[w.role] ? w.hours / roleH[w.role] : 1) * 1000) / 1000, work_date: r.date, created_by_name: ME().full_name || null }); }
    await S.sb.from('stage_work').delete().in('item_id', items.map(i => i.id)).eq('stage', stage);
    for (let k = 0; k < recs.length; k += 400) { const { error } = await S.sb.from('stage_work').insert(recs.slice(k, k + 400)); if (error) throw error; }
    const at = r.date + 'T12:00:00.000Z';
    const patch = stage === 'cut' ? { cut: true, cut_at: at } : { [col]: 'yes', [col + '_at']: at }; patch.updated_at = new Date().toISOString();
    for (let k = 0; k < items.length; k += 300) { const { error } = await S.sb.from('fab_items').update(patch).in('id', items.slice(k, k + 300).map(i => i.id)); if (error) throw error; }
    return true;
  }
  const patch = stage === 'cut' ? { cut: false, cut_at: null } : { [col]: val, [col + '_at']: null }; patch.updated_at = new Date().toISOString();
  const { error } = await S.sb.from('fab_items').update(patch).in('id', items.map(i => i.id)); if (error) throw error;
  await S.sb.from('stage_work').delete().in('item_id', items.map(i => i.id)).eq('stage', stage);
  return true;
}
{ const order = ['pdash', 'pr_requests', 'pos', 'suppliers']; const ent = Object.entries(PAGES); for (const k of Object.keys(PAGES)) delete PAGES[k];
  const firstProc = ent.findIndex(([, v]) => v.g === 'proc');
  ent.forEach(([k, v], i) => { if (i === firstProc) order.forEach(o => { const e = ent.find(x => x[0] === o); if (e) PAGES[o] = e[1]; }); if (!order.includes(k)) PAGES[k] = v; }); }
// contract values and the payment schedule are kept WITH VAT; invoice requests are before VAT, and Accounts add it once
const noVat = v => hal(nz(v) / 1.15);
async function invoiceReqTab(el, code) {
  const [{ data: p }, reqs, cols] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(), fetchAll(() => S.sb.from('invoice_requests').select('*').eq('project_no', code).order('id')),
    fetchAll(() => S.sb.from('collections').select('*').eq('project_no', code).order('id')).catch(() => [])]);
  const cv = noVat(p?.contract_value), live = reqs.filter(r => r.status !== 'rejected'), pctUsed = cv ? live.reduce((a, r) => a + nz(r.amount), 0) / cv * 100 : live.reduce((a, r) => a + nz(r.pct), 0);
  const pm = can.pm();
  el.innerHTML = `<div class="card"><div class="kpis"><div class="kpi"><div class="v num">${money(cv)}</div><div class="l">${L('قيمة العقد (قبل الضريبة)', 'Contract value (before VAT)')}</div></div>
      <div class="kpi"><div class="v num">${fmt(pctUsed, 1)}%</div><div class="l">${L('اتطلب فواتير بيه', 'Already requested')}</div></div><div class="kpi"><div class="v num">${fmt(Math.max(0, 100 - pctUsed), 1)}%</div><div class="l">${L('فاضل من العقد', 'Remaining')}</div></div>
      <div class="kpi"><div class="v num">${money(cols.filter(c => c.status === 'collected').reduce((a, c) => a + nz(c.collected_amount), 0))}</div><div class="l">${L('اتحصّل', 'Collected')}</div></div></div>
    ${pm ? `<button class="btn green" id="ir-new">+ ${L('طلب فاتورة من الحسابات', 'Request an invoice from accounts')}</button>` : ''}</div><div id="ir-g"></div>`;
  grid($('#ir-g', el), { rows: reqs, footer: true, onRow: r => irOpen(r), cols: [{ key: 'created_at', label: L('التاريخ', 'Date'), f: r => `<span class="num">${esc(String(r.created_at).slice(0, 10))}</span>` }, { key: 'milestone', label: L('المرحلة', 'Milestone'), f: r => esc(MILESTONES[r.milestone] || r.milestone) },
    { key: 'pct', label: '%', num: true }, { key: 'amount', label: L('القيمة', 'Amount'), num: true, sum: true }, { key: 'description', label: L('الأعمال', 'Work done') }, { key: 'requested_by_name', label: L('طلبه', 'By') },
    { key: 'status', label: L('الحالة', 'Status'), f: r => `<span class="pill ${IR_ST[r.status][1]}">${esc(IR_ST[r.status][0])}</span>${r.reject_reason ? ` <span class="muted">${esc(r.reject_reason)}</span>` : ''}` },
    { key: 'inv', label: L('الفاتورة / التحصيل', 'Invoice / collection'), f: r => { const c = r.move_id ? cols.find(x => x.move_id === r.move_id) : null; const lk = r.status === 'issued' && r.move_id ? ` <span class="link">🧾 ${L('عرض / PDF', 'View / PDF')}</span>` : r.status === 'proforma' ? ` <span class="link">📄 PI</span>` : ''; return (c ? `<span class="ltr">${esc(c.inv_no || '')}</span> — ${collPill(c)}` : '') + lk; } }] });
  if (pm) $('#ir-new', el).onclick = () => {
    const m = modal({ title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${code}`, body: `<div class="form-grid">
        <div class="field"><label>${L('المرحلة', 'Milestone')}</label><select id="ir-m">${Object.entries(MILESTONES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="field"><label>${L('النسبة من العقد %', '% of the contract')}</label><input type="number" step="0.01" id="ir-p"></div>
        <div class="field"><label>${L('القيمة قبل الضريبة', 'Amount before VAT')}</label><input type="number" step="0.01" id="ir-a"></div>
        <div class="field span2"><label>${L('الأعمال اللي اتعملت', 'Work completed')}</label><textarea id="ir-d" rows="3"></textarea></div>
        <div class="field span2"><label>${L('المرفقات (المستخلص، شهادات الإنجاز، إشعارات التسليم…)', 'Attachments (progress claim, completion certificates, delivery notes…)')}</label><input type="file" id="ir-f" multiple></div></div>
        <p class="muted">${L('فاضل من العقد', 'Remaining of the contract')}: <b class="num">${fmt(Math.max(0, 100 - pctUsed), 1)}%</b> — ${money(Math.max(0, cv * (100 - pctUsed) / 100))} SAR</p>`, foot: `<button class="btn green" id="ir-ok">📤 ${L('إرسال للحسابات', 'Send to accounts')}</button>` });
    $('#ir-p', m.el).oninput = () => { if (cv) $('#ir-a', m.el).value = Math.round(cv * nz($('#ir-p', m.el).value)) / 100; };
    $('#ir-a', m.el).oninput = () => { if (cv) $('#ir-p', m.el).value = Math.round(nz($('#ir-a', m.el).value) / cv * 10000) / 100; };
    $('#ir-ok', m.el).onclick = async () => { const amt = Number($('#ir-a', m.el).value), pct = Number($('#ir-p', m.el).value) || null;
      if (!(amt > 0)) return toast(L('اكتب القيمة أو النسبة', 'Enter the amount or %'), true);
      if (pct && pctUsed + pct > 100.01 && !(await confirmBox(L('كده هتعدي 100% من العقد — تكمل؟', 'This goes beyond 100% of the contract — continue?')))) return;
      try { const { data: r, error } = await S.sb.from('invoice_requests').insert({ status: 'requested', project_no: code, milestone: $('#ir-m', m.el).value, pct, amount: amt, description: $('#ir-d', m.el).value.trim() || null, requested_by_name: ME().full_name || null }).select().single(); if (error) throw error;
        const fs = [...$('#ir-f', m.el).files]; if (fs.length) await attachFiles(code, 'accounts', fs, { job_id: r.id, kind: 'inv_request' });
        // 2.22: a request from here also closes the matching due payment of the schedule (the "⚠ invoice due" pill went on showing)
        try { const ds = await fetchAll(() => S.sb.from('pay_schedule').select('id,seq,event,status').eq('project_no', code).eq('status', 'due').order('seq')).catch(() => []);
          const hit = ds.find(x => (PAY_MS[x.event] || 'other') === r.milestone) || (ds.length === 1 ? ds[0] : null);
          if (hit) await S.sb.from('pay_schedule').update({ status: 'requested', ir_id: r.id }).eq('id', hit.id); } catch (e) { console.warn(e); }
        S._dueAt = 0; $('#pj-due')?.remove();
        await logEvent({ pcode: code }, 'note', `${L('طلب فاتورة', 'Invoice request')} ${MILESTONES[r.milestone]} ${pct ? pct + '% — ' : ''}${money(amt)} → ${L('الحسابات', 'accounts')}`);
        m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); invoiceReqTab(el, code); } catch (e) { fail(e); } };
  };
}

// ── from r4a.js ──
async function workersModal({ title, stage, items, roles }) {
  const ppl = await peopleList(); roles = roles || STAGE_ROLES[stage] || [['worker', 'Worker', 'عامل']];
  const W = roles.map(([r]) => ({ role: r, id: '', hours: '' })), tw = items.reduce((a, i) => a + itemW(i), 0);
  return new Promise(res => {
    const m = modal({ wide: true, title, body: `<p>${items.length} ${L('بند', 'items')} — <b class="num">${fmt(tw / 1000, 3)} t</b></p>
      <div class="form-grid"><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="wk-d" value="${today()}"></div></div>
      <table class="lines"><thead><tr><th>${L('الوظيفة', 'Role')}</th><th>${L('الشخص (من HR)', 'Person (from HR)')}</th><th>${L('عدد الساعات', 'Hours')}</th><th></th></tr></thead><tbody></tbody></table>
      <button class="btn ghost sm" id="wk-add">+ ${L('شخص', 'Person')}</button>
      <p class="muted">${L('الأسماء من بيانات HR بس (موظفين، شهريين، يومية). لو الشخص مش موجود، HR يضيفه الأول.', 'Names come from HR only (staff, monthly, daily). If someone is missing, HR adds him first.')}</p>`,
      foot: `<button class="btn green" id="wk-ok">✔ ${L('تسجيل', 'Record')}</button>` });
    const tb = $('tbody', m.el), allRoles = roles.concat(Object.values(STAGE_ROLES).flat().filter(r => !roles.some(x => x[0] === r[0])));
    const draw = () => { tb.innerHTML = W.map((w, i) => `<tr><td><select data-w="${i}" data-k="role">${allRoles.map(([k, en, ar]) => `<option value="${k}" ${k === w.role ? 'selected' : ''}>${esc(L(ar, en))}</option>`).join('')}</select></td>
        <td><select data-w="${i}" data-k="id" style="min-width:260px">${personOptions(ppl, w.id)}</select></td><td><input data-w="${i}" data-k="hours" type="number" min="0" step="0.5" value="${esc(w.hours)}" style="width:90px"></td>
        <td><span class="del-line" data-wx="${i}">✕</span></td></tr>`).join('');
      $$('[data-w]', tb).forEach(x => x.oninput = x.onchange = () => { W[Number(x.dataset.w)][x.dataset.k] = x.value.trim(); });
      $$('[data-wx]', tb).forEach(x => x.onclick = () => { W.splice(Number(x.dataset.wx), 1); draw(); }); };
    draw(); $('#wk-add', m.el).onclick = () => { W.push({ role: W[W.length - 1]?.role || roles[0][0], id: '', hours: '' }); draw(); };
    let done = false;
    $('#wk-ok', m.el).onclick = () => { const ws = W.filter(w => w.id).map(w => ({ role: w.role, hours: nz(w.hours), employee_id: Number(w.id), name: personName(ppl, w.id) }));
      if (!ws.length) return toast(L('اختار مين اشتغل', 'Pick who worked'), true); if (ws.some(w => !(w.hours > 0))) return toast(L('اكتب عدد الساعات لكل شخص', 'Enter the hours for every person'), true);
      done = true; m.close(); res({ date: $('#wk-d', m.el).value || today(), workers: ws }); };
    const x = $('.x', m.el); if (x) x.addEventListener('click', () => { if (!done) res(null); });
  });
}
async function procProgress(pno) {
  const [pos, prj] = await Promise.all([fetchAll(() => S.sb.from('v_pos').select('id,category,status,ordered_qty,received_qty,weight_kg,subtotal').eq('project_no', pno)).catch(() => []), S.sb.from('projects').select('proc_closed,proc_pct').eq('project_no', pno).maybeSingle().then(x => x.data || {})]);
  const live = pos.filter(p => p.status !== 'cancelled' && p.status !== 'draft'); let req = 0, rec = 0;
  for (const p of live) { const share = nz(p.ordered_qty) ? Math.min(nz(p.received_qty), nz(p.ordered_qty)) / nz(p.ordered_qty) : 0;
    const base = STEEL_CATS.includes(p.category) ? nz(p.weight_kg) / 1000 * 1e4 : nz(p.subtotal);   // tons weighted so steel and value both count
    req += base; rec += base * share; }
  let pct = req ? rec / req * 100 : 0; pct = Math.min(pct, 95);
  if (prj.proc_pct != null && !prj.proc_closed) pct = Math.min(Math.max(pct, 0), nz(prj.proc_pct) || pct);
  if (prj.proc_closed) pct = 100;
  return { pct, closed: !!prj.proc_closed };
}
{ const base = stageProgress; stageProgress = async function (pno) { const r = await base(pno); try { r.procurement = (await procProgress(pno)).pct; } catch (e) {} return r; }; }
{ const base = stageTab; stageTab = async function (B, p, t, o, prog, after) { await base(B, p, t, o, prog, after); if (t !== 'procurement') return;
    const pp = await procProgress(p.project_no);
    B.insertAdjacentHTML('afterbegin', `<div class="card"><b>${L('نسبة المشتريات', 'Procurement progress')}: ${pbar(pp.pct, 200)}</b>
      <span class="muted">${L('المستلم ÷ المطلوب (طن للحديد، قيمة للباقي) — بتقف عند 95% لحد ما مدير المشروع يقفلها.', 'Received ÷ ordered (tons for steel, value for the rest) — stops at 95% until the PM closes it.')}</span>
      ${pp.closed ? `<span class="pill in">🔒 ${L('مقفولة 100%', 'Closed 100%')}</span> ${isCEO() ? `<button class="btn ghost sm" id="pc-open">🔓 ${L('فتح تاني (CEO)', 'Reopen (CEO)')}</button>` : ''}` : can.pm() ? `<button class="btn green sm" id="pc-close">🔒 ${L('قفل المشتريات 100%', 'Close procurement 100%')}</button>` : ''}</div>`);
    const c = $('#pc-close', B); if (c) c.onclick = async () => { if (!(await confirmBox(L('قفل المشتريات للمشروع؟ مفيش طلبات شراء تاني إلا لو الـ CEO فتحها.', 'Close procurement? No more purchase requests unless the CEO reopens it.')))) return;
      const { error } = await S.sb.rpc('set_proc_close', { p_project: p.project_no, p_close: true, p_pct: null, p_reason: L('قفل من مدير المشروع', 'closed by the PM') }); if (error) return fail(error); after(); };
    const op = $('#pc-open', B); if (op) op.onclick = () => { const m = modal({ title: '🔓 ' + L('فتح المشتريات تاني', 'Reopen procurement'), body: `<div class="form-grid"><div class="field"><label>${L('النسبة بعد الفتح %', 'Progress after reopening %')}</label><input type="number" id="po-p" value="95"></div>
        <div class="field span2"><label>${L('السبب', 'Reason')} *</label><input id="po-r"></div></div>`, foot: `<button class="btn green" id="po-ok">${L('فتح', 'Reopen')}</button>` });
      $('#po-ok', m.el).onclick = async () => { const r = $('#po-r', m.el).value.trim(); if (!r) return toast(L('اكتب السبب', 'Write the reason'), true);
        const { error } = await S.sb.rpc('set_proc_close', { p_project: p.project_no, p_close: false, p_pct: Number($('#po-p', m.el).value) || 95, p_reason: r }); if (error) return fail(error);
        await notify(['pm', 'procurement'], `🔓 ${p.project_no}: ${L('الـ CEO فتح المشتريات تاني', 'the CEO reopened procurement')} — ${r}`, { project_no: p.project_no, kind: 'pm' }); m.close(); after(); }; }; }; }
async function procClosed(pno) { if (!pno) return false; const { data } = await S.sb.from('projects').select('proc_closed').eq('project_no', pno).maybeSingle(); return !!data?.proc_closed; }

// ── from r4c.js ──
const MISC_UNITS = ['m', 'LM', 'pcs', 'set', 'm²', 'kg', 't', 'lot'];
async function miscLookups() { if (!S._mlk) S._mlk = await fetchAll(() => S.sb.from('misc_lookups').select('*').order('name')).catch(() => []); return S._mlk; }
function miscCardHtml(C, ed) {
  const M = C.misc = C.misc || [];
  return `<div class="card" id="misc-card"><h3 class="sec" style="margin-top:0">E- Miscellaneous works <span class="muted" style="font-size:12px">(handrail, ladders, cage ladders …)</span></h3>
    ${M.length ? `<div class="tbl-wrap"><table class="lines"><thead><tr><th>#</th><th>Type</th><th>Material</th><th>Dimensions</th><th>Qty</th><th>Unit</th><th>Drawing</th><th>Notes</th>${ed ? '<th></th>' : ''}</tr></thead><tbody>
    ${M.map((x, i) => `<tr><td>${i + 1}</td><td><input data-mi="${i}.type" list="dl-mt" value="${esc(x.type || '')}" style="width:130px"></td><td><input data-mi="${i}.material" list="dl-mm" value="${esc(x.material || '')}" style="width:160px"></td>
      <td><input data-mi="${i}.dims" value="${esc(x.dims || '')}" placeholder="H 1100 × L …"></td><td><input type="number" data-mi="${i}.qty" value="${esc(x.qty ?? '')}" style="width:70px"></td>
      <td><select data-mi="${i}.unit">${MISC_UNITS.map(u => `<option ${u === x.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></td>
      <td><label class="chk"><input type="checkbox" data-mi="${i}.as_drawing" ${x.as_drawing ? 'checked' : ''}> As per drawing</label>${ed ? `<input type="file" data-mf="${i}" accept=".pdf,image/*" style="width:150px">` : ''}${(x.files || []).map(f => ` <span class="link" data-mdl="${esc(f.path)}">📎 ${esc(f.name)}</span>${drvA(f.path)}`).join('')}</td>
      <td><input data-mi="${i}.notes" value="${esc(x.notes || '')}"></td>${ed ? `<td><span class="del-line" data-mdel="${i}">✕</span></td>` : ''}</tr>`).join('')}</tbody></table></div>` : `<div class="muted">${L('مفيش أعمال متنوعة — دوس + لو الطلب فيه هاندريل أو سلالم…', 'No miscellaneous works — press + if the order has handrails, ladders…')}</div>`}
    ${ed ? `<button class="btn ghost sm" id="misc-add" style="margin-top:6px">+ Item</button>` : ''}
    <datalist id="dl-mt">${mlk('misc_type').map(v => `<option value="${esc(v)}">`).join('')}</datalist><datalist id="dl-mm">${mlk('misc_material').map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>`;
}
function miscCollect(C) {
  const M = C.misc = C.misc || [];
  $$('[data-mi]').forEach(el => { const [i, k] = el.dataset.mi.split('.'); const x = M[Number(i)]; if (!x) return; x[k] = el.type === 'checkbox' ? el.checked : k === 'qty' ? (Number(el.value) || null) : el.value.trim(); });
  $$('[data-mf]').forEach(el => { const x = M[Number(el.dataset.mf)]; if (x && el.files.length) x._file = el.files[0]; });
}
function miscWire(C, redraw, collect) {
  $$('[data-mdl]').forEach(a => a.onclick = () => downloadPath(a.dataset.mdl));
  const add = $('#misc-add'); if (add) add.onclick = () => { collect(); C.misc.push({ type: '', material: '', dims: '', qty: 1, unit: 'm', as_drawing: false, notes: '' }); redraw(); };
  $$('[data-mdel]').forEach(x => x.onclick = () => { collect(); C.misc.splice(Number(x.dataset.mdel), 1); redraw(); });
}
async function miscAfterSave(row, C) {   // uploads the item drawings and saves new custom types / materials
  let changed = false;
  for (const x of C.misc || []) { if (x._file) { const p = (await uploadFiles(row.pcode, 'rfq', [x._file]))[0]; x.files = (x.files || []).concat([{ name: x._file.name, path: p }]); delete x._file; changed = true; } }
  const lk = await miscLookups(), news = [];
  for (const x of C.misc || []) { if (x.type && !lk.some(l => l.kind === 'misc_type' && l.name === x.type)) news.push({ kind: 'misc_type', name: x.type }); if (x.material && !lk.some(l => l.kind === 'misc_material' && l.name === x.material)) news.push({ kind: 'misc_material', name: x.material }); }
  const uniq = [...new Map(news.map(n => [n.kind + n.name, n])).values()]; if (uniq.length) { await S.sb.from('misc_lookups').insert(uniq).then(() => {}, () => {}); S._mlk = null; }
  if (changed) await S.sb.from('rfqs').update({ charter: C, misc_items: C.misc }).eq('id', row.id); else await S.sb.from('rfqs').update({ misc_items: C.misc || [] }).eq('id', row.id).then(() => {}, () => {});
}
function miscView(C) {
  if (!(C.misc || []).length) return '';
  return `<h3 class="sec">E- Miscellaneous works</h3><table class="grid"><thead><tr><th>#</th><th>Type</th><th>Material</th><th>Dimensions</th><th>Qty</th><th>Drawing</th><th>Notes</th></tr></thead><tbody>
    ${C.misc.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.type)}</td><td>${esc(x.material)}</td><td>${esc(x.dims)}</td><td class="num">${fmt(x.qty)} ${esc(x.unit || '')}</td><td>${x.as_drawing ? 'As per drawing' : ''}${(x.files || []).map(f => ` <span class="link" data-mdl="${esc(f.path)}">📎 ${esc(f.name)}</span>${drvA(f.path)}`).join('')}</td><td>${esc(x.notes || '')}</td></tr>`).join('')}</tbody></table>`;
}
{ const base = charterView; charterView = function (r) { const h = base(r); const C = r.charter || {}; if (!(C.misc || []).length) return h; return h.replace(/<\/div>$/, miscView(C) + '</div>'); }; }
{ const base = editCharter; editCharter = async function (r) { await miscLookups(); return base(r); }; }
const PAY_EV = { contract: L('اعتماد العقد / دفعة مقدمة', 'Contract approval / advance'), design_ab: L('اعتماد التصميم Code A/B', 'Design approval Code A/B'), shop_ab: L('اعتماد الشوب دروينج', 'Shop drawings approval'),
  supply: L('التوريد / إشعار التسليم', 'Supply / delivery note'), erection: L('التركيب', 'Erection'), handover: L('التسليم النهائي', 'Handover'), other: L('أخرى', 'Other') };
const PAY_MS = { contract: 'advance', design_ab: 'design', shop_ab: 'design', supply: 'supply', erection: 'erection', handover: 'handover', other: 'other' };
const PS_ST2 = { waiting: [L('مستني الحدث', 'Waiting for the event'), 'gray'], due: [L('مستحقة — اطلب الفاتورة', 'Due — request the invoice'), 'ret'], requested: [L('اتطلبت فاتورة', 'Invoice requested'), 'ret'], invoiced: [L('اتعملت فاتورة', 'Invoiced'), 'in'], collected: [L('اتحصّلت', 'Collected'), 'in'] };
async function payEvents(pno) {   // which project events already happened
  const [jobs, dns, prog, ords, cons] = await Promise.all([fetchAll(() => S.sb.from('eng_jobs').select('stage,status,client_code').eq('project_no', pno)).catch(() => []),
    fetchAll(() => S.sb.from('delivery_notes').select('id').eq('project_no', pno)).catch(() => []), stageProgress(pno).catch(() => ({})),
    fetchAll(() => S.sb.from('project_orders').select('stage,status').eq('project_no', pno)).catch(() => []), fetchAll(() => S.sb.from('contracts').select('status').eq('pcode', pno)).catch(() => [])]);
  const ab = st => jobs.some(j => j.stage === st && (['approved'].includes(j.status) || ['A', 'B'].includes(j.client_code)));
  return { contract: cons.some(c => c.status === 'approved') || S.projects.some(p => p.project_no === pno), design_ab: ab('design'), shop_ab: ab('detailing'), supply: dns.length > 0,
    erection: nz(prog.installation) > 0, handover: nz(prog.installation) >= 99.9 || ords.some(o => o.stage === 'installation' && o.status === 'done'), other: false };
}
// The schedule RAFCO AI read from a contract, as rows WITH VAT like the contract value. The contract may state its amounts before VAT (vat_included: false).
// A payment with a % is that % of the contract value; its own amount is kept only where it says the same (the % is rounded, the amount is exact).
function aiPayRows(x, cv) {
  const k = x.vat_included === false ? 1.15 : 1, v = nz(cv) || hal(nz(x.contract_value) * k);
  return { v, rows: (x.payments || []).map(p => { const a = nz(p.amount) ? hal(nz(p.amount) * k) : null, c = v && nz(p.pct) ? hal(v * nz(p.pct) / 100) : null;
    return { description: p.description || '', pct: p.pct ?? (v && a ? Math.round(a / v * 10000) / 100 : null), amount: c != null && (a == null || Math.abs(a - c) > c * 0.005) ? c : a, event: PAY_EV[p.event] ? p.event : 'other' }; }) };
}
// The payments must add up to the contract value, both with VAT: returns the sum when they don't, otherwise 0
function paySumOff(rows, v) { if (!nz(v)) return 0; const t = hal(rows.reduce((a, r) => a + (nz(r.amount) || v * nz(r.pct) / 100), 0)); return Math.abs(t - v) > Math.max(1, v * 0.005) ? t : 0; }
const paySumAsk = (t, v) => confirmBox(L(`مجموع الدفعات ${money(t)} وقيمة العقد ${money(v)}، والاتنين المفروض شامل الضريبة.${Math.abs(t * 1.15 - v) <= Math.max(1, v * 0.005) ? ' شكل الدفعات مكتوبة قبل الضريبة.' : ''} الفواتير بتتحسب من الدفعات. تكمل برضه؟`, `The payments add up to ${money(t)} and the contract value is ${money(v)}; both should be with VAT.${Math.abs(t * 1.15 - v) <= Math.max(1, v * 0.005) ? ' The payments look like they are before VAT.' : ''} Invoices are worked out from the payments. Continue anyway?`));
async function readSchedule(pno, contract) {
  try { const f = await getBlob(contract.file_path); const x = await aiRead('payment_schedule', [f], `Project ${pno}, contract value ${contract.value ? contract.value + ' (with 15% VAT)' : ''}`);
    if (!x.found || !(x.payments || []).length) throw new Error(x.notes || 'not found');
    await S.sb.from('pay_schedule').insert(aiPayRows(x, contract.value).rows.map((p, i) => ({ project_no: pno, seq: x.payments[i].seq || i + 1, ...p, description: p.description || null, status: 'waiting', source: 'ai' })));
    await S.sb.from('contracts').update({ schedule_status: 'read' }).eq('id', contract.id);
    await notify('sales', `💰 ${pno}: ${L('RAFCO AI قرأ جدول الدفعات من العقد — راجعه وأكده', 'RAFCO AI read the payment schedule from the contract — review and confirm')}`, { project_no: pno, kind: 'pm' });
    return true;
  } catch (e) { await S.sb.from('contracts').update({ schedule_status: 'manual_needed' }).eq('id', contract.id);
    await notify('sales', `💰 ${pno}: ${L('مقدرتش أقرا جدول الدفعات من العقد — ادخله يدوي', 'could not read the payment schedule from the contract — enter it manually')} (${String(e.message || e).slice(0, 80)})`, { project_no: pno, kind: 'pm' }); return false; }
}
async function paySchedTab(el, pno) {
  const [{ data: p }, { data: con }] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', pno).maybeSingle(), S.sb.from('contracts').select('*').eq('pcode', pno).eq('status', 'approved').order('id', { ascending: false }).limit(1).maybeSingle()]);
  let rows = await paySchedCheck(pno);
  const sales = can.sales() || isCEO(), pm = can.pm(), cv = nz(p?.contract_value || con?.value), redraw = () => paySchedTab(el, pno);
  const confirmed = rows.length && rows.every(r => r.confirmed_by_name);
  el.innerHTML = `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>💰 ${L('جدول الدفعات', 'Payment schedule')}</b><span class="muted">${L('قيمة العقد (شامل الضريبة)', 'Contract value (incl. VAT)')}: <b class="num">${money(cv)}</b></span>
      ${confirmed ? `<span class="pill in">✔ ${L('متأكد', 'Confirmed')}</span>` : rows.length ? `<span class="pill ret">${L('محتاج تأكيد السيلز', 'Needs sales confirmation')}</span>` : ''}<div class="grow"></div>
      ${sales && con?.file_path && !rows.length ? `<button class="btn ghost sm" id="ps-ai">✨ ${L('اقرأ من العقد', 'Read from the contract')}</button>` : ''}${sales ? `<button class="btn ghost sm" id="ps-add">+ ${L('دفعة', 'Payment')}</button>` : ''}
      ${sales && rows.length && !confirmed ? `<button class="btn green sm" id="ps-cf">✔ ${L('تأكيد الجدول', 'Confirm the schedule')}</button>` : ''}</div>
    ${con?.schedule_status === 'manual_needed' && !rows.length ? `<div class="msg wait">${L('مقدرناش نقرا جدول الدفعات من العقد — السيلز يدخله يدوي.', 'The schedule could not be read from the contract — sales enters it manually.')}</div>` : ''}
    <table class="grid"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>%</th><th>${L('القيمة شامل الضريبة', 'Amount incl. VAT')}</th><th>${L('مربوطة بـ', 'Linked to')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="num">${r.seq}</td><td>${esc(r.description || '')}${r.source === 'ai' ? ' <span class="muted">✨</span>' : ''}</td><td class="num">${r.pct ?? ''}</td><td class="num">${money(r.amount)}</td><td>${esc(PAY_EV[r.event] || r.event)}</td>
      <td><span class="pill ${PS_ST2[r.status][1]}">${esc(PS_ST2[r.status][0])}</span></td>
      <td>${pm && r.status === 'due' ? `<button class="btn green sm" data-irq="${r.id}">🧾 ${L('اطلب الفاتورة', 'Request invoice')}</button>` : ''}${sales && ['waiting', 'due'].includes(r.status) ? ` <span class="link" data-pse="${r.id}">✎</span> <span class="del-line" data-psd="${r.id}">✕</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${L('مفيش جدول دفعات لسه', 'No payment schedule yet')}</td></tr>`}</tbody>
    ${rows.length ? `<tfoot><tr class="tot"><td colspan="2"></td><td class="num">${fmt(rows.reduce((a, r) => a + nz(r.pct), 0), 1)}%</td><td class="num">${money(rows.reduce((a, r) => a + nz(r.amount), 0))}</td><td colspan="3"></td></tr></tfoot>` : ''}</table></div>`;
  const ai = $('#ps-ai', el); if (ai) ai.onclick = async () => { ai.disabled = true; ai.textContent = L('RAFCO AI بيقرا العقد…', 'RAFCO AI is reading…'); await readSchedule(pno, con); refreshInbox(); redraw(); };
  const edit = r => { const m = modal({ title: r ? `${L('دفعة', 'Payment')} ${r.seq}` : L('دفعة جديدة', 'New payment'), body: `<div class="form-grid"><div class="field"><label>#</label><input type="number" id="pe-s" value="${esc(r?.seq ?? rows.length + 1)}"></div>
      <div class="field span2"><label>${L('الوصف', 'Description')}</label><input id="pe-d" value="${esc(r?.description || '')}"></div><div class="field"><label>%</label><input type="number" step="0.01" id="pe-p" value="${esc(r?.pct ?? '')}"></div>
      <div class="field"><label>${L('القيمة شامل الضريبة', 'Amount incl. VAT')}</label><input type="number" step="0.01" id="pe-a" value="${esc(r?.amount ?? '')}"></div>
      <div class="field span2"><label>${L('مربوطة بحدث', 'Linked to event')}</label><select id="pe-e">${Object.entries(PAY_EV).map(([k, v]) => `<option value="${k}" ${k === r?.event ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>`, foot: `<button class="btn green" id="pe-ok">${L('حفظ', 'Save')}</button>` });
    $('#pe-p', m.el).oninput = () => { if (cv) $('#pe-a', m.el).value = Math.round(cv * nz($('#pe-p', m.el).value)) / 100; };
    $('#pe-a', m.el).oninput = () => { if (cv) $('#pe-p', m.el).value = Math.round(nz($('#pe-a', m.el).value) / cv * 10000) / 100; };
    $('#pe-ok', m.el).onclick = async () => { const row = { project_no: pno, seq: Number($('#pe-s', m.el).value) || 1, description: $('#pe-d', m.el).value.trim() || null, pct: Number($('#pe-p', m.el).value) || null, amount: Number($('#pe-a', m.el).value) || null, event: $('#pe-e', m.el).value, confirmed_by_name: null };
      if (!row.amount && !row.pct) return toast(L('اكتب النسبة أو القيمة', 'Enter % or amount'), true);
      const { error } = r ? await S.sb.from('pay_schedule').update(row).eq('id', r.id) : await S.sb.from('pay_schedule').insert({ ...row, status: 'waiting', source: 'manual' }); if (error) return fail(error); m.close(); redraw(); }; };
  if ($('#ps-add', el)) $('#ps-add', el).onclick = () => edit(null);
  $$('[data-pse]', el).forEach(a => a.onclick = () => edit(rows.find(r => r.id === Number(a.dataset.pse))));
  $$('[data-psd]', el).forEach(a => a.onclick = async () => { if (!(await confirmBox(L('حذف الدفعة؟', 'Delete the payment?')))) return; await S.sb.from('pay_schedule').delete().eq('id', Number(a.dataset.psd)); redraw(); });
  const cf = $('#ps-cf', el); if (cf) cf.onclick = async () => { const tp = rows.reduce((a, r) => a + nz(r.pct), 0);
    if (Math.abs(tp - 100) > 0.5 && !(await confirmBox(`${L('مجموع النسب', 'Total %')} = ${fmt(tp, 1)}% — ${L('تأكد برضه؟', 'confirm anyway?')}`))) return;
    const off = paySumOff(rows, cv); if (off && !(await paySumAsk(off, cv))) return;
    for (const r of rows) await S.sb.from('pay_schedule').update({ confirmed_by_name: myName() }).eq('id', r.id);
    if (con) await S.sb.from('contracts').update({ schedule_status: 'confirmed' }).eq('id', con.id);
    await logEvent({ pcode: pno }, 'note', L('جدول الدفعات اتأكد من السيلز', 'payment schedule confirmed by sales')); await paySchedCheck(pno); refreshInbox(); redraw(); };
  $$('[data-irq]', el).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === Number(b.dataset.irq)), gross = nz(r.amount) || (cv && nz(r.pct) ? hal(cv * nz(r.pct) / 100) : 0);
    const m = modal({ title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${pno} — ${L('دفعة', 'payment')} ${r.seq}`, body: `<div class="form-grid"><div class="field"><label>${L('المرحلة', 'Milestone')}</label><input value="${esc(PAY_EV[r.event])}" disabled></div>
        <div class="field"><label>%</label><input type="number" step="0.01" id="ir-p" value="${esc(r.pct ?? '')}"></div><div class="field"><label>${L('القيمة قبل الضريبة', 'Amount before VAT')}</label><input type="number" step="0.01" id="ir-a" value="${gross ? noVat(gross) : ''}"><div class="muted" id="ir-g" style="font-size:12px"></div></div>
        <div class="field span2"><label>${L('الأعمال اللي اتعملت', 'Work completed')}</label><textarea id="ir-d" rows="3">${esc(r.description || '')}</textarea></div>
        <div class="field span2"><label>${L('المرفقات', 'Attachments')}</label><input type="file" id="ir-f" multiple></div></div>`, foot: `<button class="btn green" id="ir-ok">📤 ${L('إرسال للحسابات', 'Send to accounts')}</button>` });
    const show = () => { $('#ir-g', m.el).textContent = L(`مع ضريبة 15%: ${money(hal(nz($('#ir-a', m.el).value) * 1.15))} — الدفعة في الجدول شامل الضريبة: ${money(gross)}`, `With 15% VAT: ${money(hal(nz($('#ir-a', m.el).value) * 1.15))} — payment in the schedule incl. VAT: ${money(gross)}`); }; $('#ir-a', m.el).oninput = show; show();
    $('#ir-ok', m.el).onclick = async () => { const amt = Number($('#ir-a', m.el).value); if (!(amt > 0)) return toast(L('اكتب القيمة', 'Enter the amount'), true);
      try { const { data: ir, error } = await S.sb.from('invoice_requests').insert({ status: 'requested', project_no: pno, milestone: PAY_MS[r.event] || 'other', pct: Number($('#ir-p', m.el).value) || null, amount: amt, description: $('#ir-d', m.el).value.trim() || null, requested_by_name: myName() }).select().single(); if (error) throw error;
        const fs = [...$('#ir-f', m.el).files]; if (fs.length) await attachFiles(pno, 'accounts', fs, { job_id: ir.id, kind: 'inv_request' });
        await S.sb.from('pay_schedule').update({ status: 'requested', ir_id: ir.id }).eq('id', r.id); S._dueAt = 0; $('#pj-due')?.remove();
        await logEvent({ pcode: pno }, 'note', `${L('طلب فاتورة', 'Invoice request')} — ${L('دفعة', 'payment')} ${r.seq}: ${money(amt)}`); m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); redraw(); } catch (e) { fail(e); } }; });
  // first time sales opens a project with a contract file and no schedule → read it automatically
  if (sales && con?.file_path && !rows.length && !con.schedule_status) { con.schedule_status = 'reading'; readSchedule(pno, con).then(() => { refreshInbox(); redraw(); }); }
}

// ── from r4e.js ──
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
async function pageTrips(scope) {
  const trs = await fetchAll(() => S.sb.from('transport_requests').select('*').order('id', { ascending: false })).catch(() => []);
  const rows = scope === 'inst' ? trs.filter(t => ['scheduled', 'departed', 'delivered'].includes(t.status)) : trs;
  $('#page').innerHTML = `<div class="page-head"><h1>🚚 ${scope === 'inst' ? L('جدول الشحنات للمواقع', 'Deliveries schedule') : L('طلبات النقل والرحلات', 'Transport requests & trips')}</h1></div>
    <div class="kpis">${['requested', 'prod_ok', 'store_ok', 'rent_requested', 'fleet', 'scheduled', 'departed'].map(k => `<div class="kpi"><div class="v num">${trs.filter(t => t.status === k).length}</div><div class="l">${TR_ST[k][0]}</div></div>`).join('')}</div><div id="tr-g"></div>`;
  grid($('#tr-g'), { rows, footer: true, onRow: t => openTrip(t.id), cols: trCols() });
}

// ── from r5.js ──
async function refFiles(table, id) {
  const rows = await fetchAll(() => S.sb.from('project_files').select('*').eq('ref_table', table).eq('ref_id', id).order('id')).catch(() => []);
  if (table === 'vehicles') rows.push(...(await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', -id).in('kind', ['registration', 'insurance'])).catch(() => [])));
  return rows;
}
function fabProgress(items) {
  const parts = items.filter(i => i.kind === 'part'), asm = items.filter(i => i.kind === 'assembly');
  const wp = parts.reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0), wc = parts.filter(i => i.cut).reduce((a, i) => a + nz(i.weight_kg) * nz(i.qty), 0);
  const wa = asm.reduce((a, i) => a + nz(i.weight_kg), 0);
  const st = {}; FAB_ST.forEach(([k]) => { const ap = asm.filter(i => i[k] !== 'na'), w = ap.reduce((a, i) => a + nz(i.weight_kg), 0);
    st[k] = w ? ap.filter(i => i[k] === 'yes').reduce((a, i) => a + nz(i.weight_kg), 0) / w * 100 : (asm.length ? 100 : 0); });
  const asmDone = wa ? asm.reduce((a, i) => { const ap = FAB_ST.filter(([k]) => i[k] !== 'na'); return a + nz(i.weight_kg) * (ap.length ? ap.filter(([k]) => i[k] === 'yes').length / ap.length : 1); }, 0) / wa : 0;
  const cutPct = wp ? wc / wp * 100 : 0, total = (wp ? cutPct * 0.10 : 0) + asmDone * (wp ? 90 : 100);
  return { total, cutPct, st, wp, wa, ready: asm.filter(i => i.ready_ship).length, asm: asm.length, parts: parts.length, hold: asm.filter(i => FAB_ST.some(([k]) => i[k] === 'hold')).length,
    readyPct: wa ? asm.filter(i => i.ready_ship).reduce((a, i) => a + nz(i.weight_kg), 0) / wa * 100 : 0 };
}
async function pmInstItems(el, pno, f = 'all') {
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).in('kind', ['assembly', 'sheet']).order('mark').order('piece_no')).catch(() => []);
  const loc = i => i.location || (i.ready_ship ? 'store' : 'factory');
  const F = { all: [L('الكل', 'All'), () => true], site: [L('في الموقع', 'On site'), i => loc(i) === 'site'], transit: [L('في الطريق', 'In transit'), i => loc(i) === 'transit'], store: [L('في المخزن', 'In store'), i => loc(i) === 'store'],
    factory: [L('لسه في المصنع', 'Still in the factory'), i => loc(i) === 'factory'], missing: [L('ناقصة', 'Missing'), i => i.received === 'missing'], done: [L('اتسلمت للعميل', 'Handed over'), i => i.st_handover === 'yes'] };
  const list = items.filter(F[f][1]);
  el.innerHTML = `<div class="tabs">${Object.entries(F).map(([k, [n, fn]]) => `<a data-pf="${k}" class="${k === f ? 'active' : ''}">${n} (${items.filter(fn).length})</a>`).join('')}</div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th><th>${L('المكان', 'Where')}</th><th>${L('الاستلام', 'Received')}</th>
      ${INST_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${list.slice(0, 1500).map(i => { const l = LOC_LBL[loc(i)] || LOC_LBL.factory; return `<tr><td class="ltr"><b>${esc(i.mark)}</b>${i.kind === 'assembly' ? '-' + (i.piece_no || 1) : ''}</td><td class="ltr">${esc(i.profile || i.description || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(nz(i.weight_kg) * (i.kind === 'sheet' ? nz(i.qty) || 1 : 1), 1)}</td>
      <td><span class="pill ${l[1]}">${l[0]}</span></td><td>${i.received === 'yes' ? ynh('yes') : i.received === 'missing' ? `<span class="pill out">✖ ${L('ناقصة', 'missing')}</span>` : ''}</td>${INST_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    ${list.length > 1500 ? `<p class="muted">${L('بيظهر أول 1500 — استخدم الفلاتر', 'First 1500 shown — use the filters')}</p>` : ''}${!list.length ? `<div class="empty">—</div>` : ''}`;
  $$('[data-pf]', el).forEach(a => a.onclick = () => pmInstItems(el, pno, a.dataset.pf));
}
{ const base = stageTab; stageTab = async function (B, p, t, o, prog, after) { await base(B, p, t, o, prog, after);
    if (t !== 'fabrication' && t !== 'installation') return;
    B.insertAdjacentHTML('beforeend', `<h3 class="sec">${t === 'fabrication' ? '🏭 ' + L('حالة كل قطعة في التصنيع — زي ما الإنتاج بيسجلها', 'Every piece in fabrication — as production records it') : '🏗 ' + L('حالة كل قطعة في الشحن والتركيب — زي ما التركيبات بتسجلها', 'Every piece in shipping and erection — as installation records it')}</h3><div id="pm-items" class="ro-view"></div>`);
    const el = $('#pm-items', B);
    try { if (t === 'fabrication') await fabProject(p.project_no, el); else await pmInstItems(el, p.project_no); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message || e)}</div>`; } }; }

// ── from r5b.js ──
{ const baseSet = setStage; setStage = async function (o) { if (o.dept !== 'installation' || o.val !== 'yes' || !o.pno) return baseSet(o);
    const team = (await teamOf(o.pno)).filter(t => t.employee_id); if (!team.length) { toast(L('مفيش فريق متعيّن للمشروع — مدير التركيبات يعيّنه الأول', 'No site team assigned — the installation manager assigns it first'), true); return false; }
    const ppl = await peopleAll(), ids = new Set(team.map(t => String(t.employee_id)));
    const saved = [S._people, S._peopleAt]; S._people = ppl.filter(p => ids.has(String(p.id))); S._peopleAt = Date.now(); S._wmPno = o.pno;
    try { return await baseSet(o); } finally { [S._people, S._peopleAt] = saved; S._wmPno = null; } }; }
{ const baseW = workersModal; workersModal = async function (o) { const r = await baseW(o); if (!r || !S._wmPno) return r;
    const att = await fetchAll(() => S.sb.from('site_attendance').select('employee_id,present').eq('project_no', S._wmPno).eq('work_date', r.date)).catch(() => []);
    const here = new Set(att.filter(a => a.present).map(a => String(a.employee_id))), bad = r.workers.filter(w => !here.has(String(w.employee_id)));
    if (bad.length && !(await confirmBox(`${bad.map(w => w.name).join('، ')}: ${L('مش متسجل حضوره في الموقع يوم', 'not marked present at site on')} ${r.date}. ${L('تكمل؟', 'Continue?')}`))) return null;
    return r; }; }

// ── from r6.js ──
async function projMoney(el, pno) {
  const [{ data: pm }, rs, iv] = await Promise.all([S.sb.rpc('project_money', { p_project: pno }), fetchAll(() => S.sb.from('sales_receipts').select('*').eq('project_no', pno).order('rdate', { ascending: false })).catch(() => []), S.sb.rpc('project_invoices', { p_project: pno })]);
  const x = (pm || [])[0] || {}, invName = Object.fromEntries((iv.data || []).map(v => [v.id, v.name]));
  const con = nz(x.contract), inv = nz(x.invoiced), col = nz(x.collected);   // all with VAT; invoiced = invoices less credit notes
  el.innerHTML = `<div class="kpis">${kpi(money(con), L('قيمة العقد (شامل الضريبة)', 'Contract value (incl. VAT)'))}${kpi(money(inv), L('اتفوتر (بعد خصم الإشعارات الدائنة)', 'Invoiced (less credit notes)'))}${kpi(money(con - inv), L('لسه ما اتفوترش من العقد', 'Contract not invoiced yet'), con && con - inv < -0.01 ? 'hot' : '')}${kpi(money(col), L('اتحصّل', 'Collected'))}${kpi(money(inv - col), L('مستحق دلوقتي (مفوتر ومش محصّل)', 'Due now (invoiced, not collected)'), inv - col > 0 ? 'hot' : '')}${kpi(money(con - col), L('باقي تحصيله من العقد كله', 'Left to collect on the whole contract'))}</div>
    ${hasRole('sales', 'pm', 'accountant', 'dept_head') ? `<button class="btn green" id="pmo-new">💰 ${L('تسجيل دفعة محصّلة', 'Record a collected payment')}</button>` : ''}<h3 class="sec">${L('الدفعات المحصّلة', 'Collected payments')}</h3><div id="pmo-g"></div>`;
  receiptGrid($('#pmo-g', el), rs, invName, () => projMoney(el, pno));
  if ($('#pmo-new', el)) $('#pmo-new', el).onclick = () => receiptForm(pno, () => projMoney(el, pno));
}
{ const base = issueOrder; issueOrder = function (p, stage) { const r = base(p, stage); if (stage !== 'installation') return r;
    try { const box = lastModal().bg, fg = box && $('.form-grid', box); if (!fg) return r; const sh = siteHours(p);
      fg.insertAdjacentHTML('beforeend', `<div class="field span2"><h3 class="sec" style="margin:6px 0 0">⏰ ${L('مواعيد الموقع', 'Site hours')}</h3></div>
        <div class="field"><label>${L('الشغل من', 'Work from')}</label><input type="time" id="io-sf" value="${esc(sh.from)}"></div><div class="field"><label>${L('لحد', 'Until')}</label><input type="time" id="io-st" value="${esc(sh.to)}"></div>
        <div class="field"><label>${L('السماحية لحد', 'Grace until')}</label><input type="time" id="io-sg" value="${esc(sh.grace)}"></div><div class="field"><label>${L('الأوفر تايم يبدأ من', 'Overtime starts at')}</label><input type="time" id="io-so" value="${esc(sh.ot_from)}"></div>
        <div class="field span2"><label>📍 ${L('إحداثيات الموقع (اختياري — lat, lng)', 'Site coordinates (optional — lat, lng)')}</label><input id="io-ll" class="ltr" placeholder="26.43, 50.10" value="${p.site_lat != null ? esc(p.site_lat + ', ' + p.site_lng) : ''}"></div>
        <div class="field span2 muted">${L('الوردية 9 ساعات شغل + ساعة راحة مش محسوبة. الأوفر تايم: العمال والمشرفين 10 ريال للساعة، مهندس الموقع الأساسي ÷ 30 ÷ 9 للساعة. لو الإحداثيات فاضية، أول حضور في الموقع بيسجّلها.', 'Shift = 9 working hours + a 1-hour unpaid break. Overtime: workers and supervisors 10 SAR/hour, site engineers basic ÷ 30 ÷ 9 per hour. If the coordinates are empty, the first site attendance records them.')}</div>`);
      $('#io-ok', box).addEventListener('click', async () => { const ll = $('#io-ll', box).value.split(',').map(s => Number(s.trim()));
        const patch = { site_hours: { from: $('#io-sf', box).value || SH_DEF.from, to: $('#io-st', box).value || SH_DEF.to, grace: $('#io-sg', box).value || SH_DEF.grace, ot_from: $('#io-so', box).value || SH_DEF.ot_from } };
        if (ll.length === 2 && ll.every(n => isFinite(n) && n)) { patch.site_lat = ll[0]; patch.site_lng = ll[1]; }
        const { error } = await S.sb.from('projects').update(patch).eq('project_no', p.project_no); if (error) console.warn(error); }, true);
    } catch (e) { console.warn(e); }
    return r; }; }

// ── from r8.js ──
{ const base = flowSteps; flowSteps = function (st) { return base({ est_rejected: 'new', complaint: 'new', est_reject_review: 'new' }[st] || st); }; }
{ const base = editCharter;
  editCharter = async function (r) {
    if (r && S.profile?.role === 'sales' && !['new', 'est_rejected'].includes(r.status))
      return toast(L('الأوردر اتستلم من الاستيميشن — مينفعش يتعدل. لو في تغيير ابعته في المحادثة أو كلّم الاستيميشن.', 'Estimation has accepted the order — it cannot be edited now.'), true);
    S._salesPick = null; return base(r);
  }; }
{ const base = flowActions;
  flowActions = function (r) {
    const eng = S.page === 'estim', ceo = S.profile?.role === 'admin', sales = can.sales() && !eng, est = can.est();
    const b = [];
    if (r.status === 'new' && est && eng) b.push(['est_reject', L('✖ رفض الأوردر', '✖ Reject the order'), 'red']);
    if (r.status === 'est_rejected' && sales) { b.push(['s_revise', L('✎ تعديل وإعادة إرسال', '✎ Revise & resend'), 'green']); b.push(['s_complain', L('📣 شكوى للمدير', '📣 Complain to the CEO'), 'ghost']); b.push(['s_cancel', L('إلغاء الأوردر', 'Cancel the order'), 'red']); }
    if (r.status === 'est_reject_review' && ceo) { b.push(['rr_ok', L('✔ أكد الرفض', '✔ Confirm the rejection'), 'red']); b.push(['rr_back', L('↩ رجّعه للتسعير', '↩ Back to pricing'), 'green']); }
    if (r.status === 'complaint' && ceo) { b.push(['c_back', L('↩ رجّعه للتسعير بملاحظتي', '↩ Back to pricing with my note'), 'green']); b.push(['c_agree', L('✔ موافق على الرفض', '✔ Agree with the rejection'), 'ghost']); }
    if (r.status === 'quote_review' && ceo) { b.push(['q_view', L('📄 شوف العرض', '📄 View the quotation'), 'ghost']); b.push(['q_ok', L('✔ اعتماد العرض', '✔ Approve'), 'green']);
      b.push(['q_back', L('↩ رجّعه بملاحظات', '↩ Return with notes'), 'ghost']); b.push(['q_edit', L('✎ تعديل العرض', '✎ Edit the quotation'), 'ghost']); }
    return base(r) + b.map(([k, t, c]) => `<button class="btn ${c}" data-fa="${k}">${t}</button>`).join('');
  }; }
{ const base = wireFlow;
  wireFlow = function (r) {
    base(r);
    const setSt = async (st, kind, note, after) => { const { error } = await S.sb.from('rfqs').update({ status: st }).eq('id', r.id); if (error) return fail(error);
      if (kind) await logEvent(r, kind, note || ''); if (after) await after(); refreshInbox(); openRfq(r.id); };
    const ask = async (t, need = true) => { const n = await prompt2(t); if (need && !n) { if (n !== null) toast(L('الكومنت إجباري', 'A comment is required'), true); return null; } return n; };
    const latestDoc = async () => (await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle()).data;
    const act = {
      est_reject: async () => { const n = await ask(L('سبب رفض الأوردر (هيروح للسيلز)', 'Why is the order rejected? (goes to Sales)')); if (!n) return;
        // 2.33 (N64): the rejection goes to the CEO first; Sales sees nothing until he confirms (a CEO rejection is final at once)
        if (isCEO()) return setSt('est_rejected', 'est:reject', n, () => notify(rfqOwner(r), `✖ ${r.pcode}: الأوردر اترفض — ${n}`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id }));
        setSt('est_reject_review', 'est:reject', n, () => notify('ceo', `✖ ${r.pcode}: الاستيميشن عايز يرفض الأوردر — ${n} — أكد الرفض أو رجّعه للتسعير`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id })); },
      rr_ok: async () => { const n = await prompt2(L('ملاحظة للسيلز (اختياري)', 'Note to Sales (optional)')); if (n === null) return;
        const e = (await S.sb.from('rfq_events').select('note').eq('rfq_id', r.id).eq('kind', 'est:reject').order('id', { ascending: false }).limit(1).maybeSingle().then(x => x, () => ({}))).data;
        setSt('est_rejected', 'ceo:agree', n || L('المدير أكد الرفض', 'The CEO confirmed the rejection'), () => notify(rfqOwner(r), `✖ ${r.pcode}: الأوردر اترفض${e?.note ? ' — ' + e.note : ''}${n ? ' (ملاحظة المدير: ' + n + ')' : ''} — عدّل الأوردر أو الغيه`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      rr_back: async () => { const n = await ask(L('ملاحظتك للاستيميشن', 'Your note to Estimation')); if (!n) return;
        setSt('new', 'ceo:back', n, () => notify('engineering', `↩ ${r.pcode}: المدير رجّع الأوردر للتسعير بدل الرفض — ${n}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id })); },
      s_revise: () => editCharter(r),
      s_cancel: async () => { const n = await prompt2(L('سبب الإلغاء', 'Reason for cancelling')); if (n === null) return; setSt('cancelled', 'sales:cancel', n); },
      s_complain: async () => { const n = await ask(L('الشكوى للمدير — ليه شايف إن الأوردر يتسعّر؟', 'Your complaint to the CEO — why should it be priced?')); if (!n) return;
        setSt('complaint', 'sales:complaint', n, () => notify('ceo', `📣 ${r.pcode}: شكوى من السيلز على رفض الاستيميشن — ${n}`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id })); },
      c_back: async () => { const n = await ask(L('ملاحظتك للاستيميشن', 'Your note to Estimation')); if (!n) return;
        setSt('new', 'ceo:back', n, () => notify(['engineering', ...rfqOwner(r)], `↩ ${r.pcode}: المدير رجّع الأوردر للتسعير — ${n}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id })); },
      c_agree: async () => { const n = await prompt2(L('ملاحظة للسيلز (اختياري)', 'Note to Sales (optional)')); if (n === null) return;
        setSt('est_rejected', 'ceo:agree', n || L('المدير موافق على الرفض', 'The CEO agrees with the rejection'), () => notify(rfqOwner(r), `✖ ${r.pcode}: المدير موافق على رفض الاستيميشن${n ? ' — ' + n : ''} — عدّل الأوردر أو الغيه`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      q_view: async () => { const d = await latestDoc(); if (!d?.pdf_path && !d?.docx_path) return toast(L('مفيش ملف', 'No file'), true); downloadPath(d.docx_path || d.pdf_path); },   // 2.29 (N40): Word first (to edit), PDF if there is no Word
      q_ok: async () => { const d = await latestDoc(); if (!d) return toast(L('مفيش عرض', 'No quotation'), true);
        const n = await prompt2(L('ملاحظة للسيلز (اختياري)', 'Note to Sales (optional)')); if (n === null) return;
        const { error } = await S.sb.from('quote_docs').update({ approved_at: new Date().toISOString(), approved_by_name: myName(), ceo_note: n || null }).eq('id', d.id); if (error) return fail(error);
        setSt('quote_ready', 'ceo:approve', `Rev${revS(d.rev)}${n ? ' — ' + n : ''}`, () => notify(rfqOwner(r), `📄 ${r.pcode}: المدير اعتمد عرض السعر Rev${revS(d.rev)} — ابعته للعميل${n ? ' (' + n + ')' : ''}`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id })); },
      q_back: async () => { const n = await ask(L('ملاحظاتك على العرض (هترجع للاستيميشن)', 'Your notes on the quotation (back to Estimation)')); if (!n) return;
        const d = await latestDoc(); if (d) await S.sb.from('quote_docs').update({ ceo_note: n }).eq('id', d.id);
        setSt('estimating', 'ceo:return', n, () => notify('engineering', `↩ ${r.pcode}: المدير رجّع عرض السعر بملاحظات — ${n}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id })); },
      q_edit: () => { S._openQuoteDraft = r.id; S.page = 'estim'; openRfq(r.id, 'quotes'); }
    };
    $$('[data-fa]').forEach(x => { if (act[x.dataset.fa]) x.onclick = () => act[x.dataset.fa](); });
  }; }
// quotation payment terms ("Fabrication Amount: 50% advance payment with PO, 50% upon material readiness …") → schedule rows
function quotePayRows(D, cv) {
  const items = D.items || [], tot = items.reduce((a, i) => a + nz(i.amount), 0) || 1;
  const erect = items.filter(i => /erection|تركيب/i.test(i.desc || '')).reduce((a, i) => a + nz(i.amount), 0);
  const ev = t => /advance|with\s*(the\s*)?p\.?o|signing|contract|down\s*payment|مقدم/i.test(t) ? 'contract' : /erection\s*(start|commence)/i.test(t) ? 'erection'
    : /erection|install|handover|completion|تسليم/i.test(t) ? (/handover|final/i.test(t) ? 'handover' : 'erection') : /shop\s*draw/i.test(t) ? 'shop_ab' : /design|approval\s*code/i.test(t) ? 'design_ab'
    : /readiness|deliver|supply|dispatch|material|ship/i.test(t) ? 'supply' : 'other';
  const out = [];
  for (const line of D.payment || []) {
    const t = String(line), share = /^\s*erection\s+amount/i.test(t) ? erect / tot : /^\s*(fabrication|supply|material)[^:]*amount/i.test(t) ? (tot - erect) / tot : 1;
    const head = (t.match(/^\s*([^:]{3,40}):/) || [])[1] || '';
    for (const part of t.replace(/^[^:]{3,40}:/, '').split(/[,;]|\band\b(?=\s*\d)/)) { const m = part.match(/(\d+(?:\.\d+)?)\s*%/); if (!m) continue;
      const pct = Math.round(Number(m[1]) * share * 100) / 100; if (!pct) continue;
      const desc = `${head ? head.trim() + ' — ' : ''}${part.replace(/\s+/g, ' ').trim()}`;
      out.push({ description: desc.slice(0, 160), pct, amount: cv ? Math.round(cv * pct) / 100 : null, event: ev(part) }); } }
  return out;
}
// 2.26 (N25): contract type, required when the contract is submitted; shown highlighted to project management
const CT_TYPES = [['lump', 'Lump Sum (مقطوعية)', 'Lump Sum'], ['ton', 'Per Ton (بالطن)', 'Per Ton'], ['m2', 'Per m² (بالمتر المسطح)', 'Per m²']];
function submitContract(r) {
  let rows = [], src = 'manual';
  const m = modal({ wide: true, title: L('رفع العقد للاعتماد — ', 'Contract for approval — ') + r.pcode, body: `<div class="form-grid">
      <div class="field"><label>${L('قيمة العقد SAR (شامل الضريبة) *', 'Contract value SAR (incl. VAT) *')}</label><input id="ct-v" class="ltr" value="${esc(r.doc_total ? Math.round(r.doc_total * 1.15 * 100) / 100 : '')}"></div>
      <div class="field"><label>${L('رقم أمر الشراء / العقد', 'PO / contract no.')}</label><input id="ct-po" class="ltr"></div>
      <div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="ct-d" value="${today()}"></div>
      <div class="field"><label>${L('نوع العقد *', 'Contract type *')}</label><select id="ct-t"><option value="">—</option>${CT_TYPES.map(([k, a2, e2]) => `<option value="${k}">${L(a2, e2)}</option>`).join('')}</select></div>
      <div class="field span2"><label>${L('ملف العقد / PO *', 'Contract / PO file *')}</label><input type="file" id="ct-f" multiple></div>
      <div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="ct-n"></div></div>
    <h3 class="sec">💰 ${L('جدول الدفعات (إجباري)', 'Payment schedule (required)')}</h3>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><button class="btn ghost sm" id="ct-q">📄 ${L('هات الدفعات من الكوتيشن', 'Take them from the quotation')}</button><button class="btn ghost sm" id="ct-ai">✨ ${L('اقرأ الجدول من العقد بـ RAFCO AI', 'Read it from the contract with RAFCO AI')}</button>
      <button class="btn ghost sm" id="ct-add">+ ${L('دفعة', 'Payment')}</button><span class="muted" id="ct-st"></span></div>
    <div id="ct-rows"></div>
    <p class="muted" style="font-size:12px">${L('كل دفعة مربوطة بمرحلة: مدير المشروع بيجيله تنبيه "قربت" لما المرحلة توصل 80% و"مستحقة" عند 100% بزرار طلب الفاتورة. مدير المشروع بيشوف الجدول بس من غير تعديل.', 'Each payment is linked to a stage: the PM gets a "close" alert at 80 % and "due" at 100 % with the invoice-request button. The PM can only view the schedule.')}</p>`,
    foot: `<button class="btn green" id="ct-ok">${L('إرسال للاعتماد', 'Send for approval')}</button>` });
  const cv = () => nz($('#ct-v', m.el).value);
  const draw = () => {
    const tp = rows.reduce((a, x) => a + nz(x.pct), 0);
    $('#ct-rows', m.el).innerHTML = `<table class="grid"><thead><tr><th>#</th><th>${L('الوصف', 'Description')}</th><th>%</th><th>${L('القيمة شامل الضريبة', 'Amount incl. VAT')}</th><th>${L('مربوطة بـ', 'Linked to')}</th><th></th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr><td class="num">${i + 1}</td><td><input data-k="description" data-i="${i}" value="${esc(x.description || '')}"></td>
        <td><input type="number" step="0.01" data-k="pct" data-i="${i}" value="${esc(x.pct ?? '')}" style="width:80px"></td><td><input type="number" step="0.01" data-k="amount" data-i="${i}" value="${esc(x.amount ?? '')}" style="width:120px"></td>
        <td><select data-k="event" data-i="${i}">${Object.entries(PAY_EV).map(([k, v]) => `<option value="${k}" ${k === x.event ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><span class="del-line" data-del="${i}">✕</span></td></tr>`).join('') || `<tr><td colspan="6" class="empty">${L('ادخل الدفعات أو خلي RAFCO AI يقراها من العقد', 'Enter the payments or let RAFCO AI read them')}</td></tr>`}</tbody>
      ${rows.length ? `<tfoot><tr class="tot"><td colspan="2"></td><td class="num ${Math.abs(tp - 100) > 0.5 ? 'neg' : ''}">${fmt(tp, 1)}%</td><td class="num">${money(rows.reduce((a, x) => a + nz(x.amount), 0))}</td><td colspan="2"></td></tr></tfoot>` : ''}</table>`;
    $$('[data-k]', m.el).forEach(e => e.onchange = () => { const x = rows[Number(e.dataset.i)], k = e.dataset.k; x[k] = ['pct', 'amount'].includes(k) ? (e.value === '' ? null : Number(e.value)) : e.value;
      if (k === 'pct' && cv()) x.amount = Math.round(cv() * nz(x.pct)) / 100; if (k === 'amount' && cv()) x.pct = Math.round(nz(x.amount) / cv() * 10000) / 100; draw(); });
    $$('[data-del]', m.el).forEach(e => e.onclick = () => { rows.splice(Number(e.dataset.del), 1); draw(); });
  };
  draw();
  $('#ct-add', m.el).onclick = () => { rows.push({ description: '', pct: null, amount: null, event: rows.length ? 'supply' : 'contract' }); draw(); };
  // 2.22: the payment terms of the last released quotation → schedule rows (fabrication / erection parts by their share of the price)
  $('#ct-q', m.el).onclick = async () => {
    const st = $('#ct-st', m.el);
    try { const { data: d } = await S.sb.from('quote_docs').select('rev,data').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
      const D = d?.data; if (!D || !(D.payment || []).length) throw new Error(L('مفيش شروط دفع في آخر كوتيشن صادر', 'No payment terms in the last released quotation'));
      rows = quotePayRows(D, cv()); if (!rows.length) throw new Error(L('مقدرتش أفهم نسب الدفع من الكوتيشن — ادخلها يدوي', 'Could not read the % from the quotation — enter them by hand'));
      src = 'quote'; st.textContent = L(`✔ اتجابت من الكوتيشن Rev${revS(d.rev)} — راجع المراحل`, `✔ Taken from quotation Rev${revS(d.rev)} — review the stages`); draw();
    } catch (e) { st.textContent = '✖ ' + (e.message || e); } };
  $('#ct-ai', m.el).onclick = async () => {
    const f = $('#ct-f', m.el).files[0]; if (!f) return toast(L('اختار ملف العقد الأول', 'Choose the contract file first'), true);
    const st = $('#ct-st', m.el), b = $('#ct-ai', m.el); b.disabled = true; st.textContent = L('RAFCO AI بيقرا العقد…', 'RAFCO AI is reading…');
    try { const x = await aiRead('payment_schedule', [{ blob: f, name: f.name }], `Project ${r.pcode}, contract value ${cv() ? cv() + ' (with 15% VAT)' : ''}`);
      if (!x.found || !(x.payments || []).length) throw new Error(x.notes || L('مالقيتش جدول دفعات في الملف', 'No payment schedule found'));
      const y = aiPayRows(x, cv()); if (!cv() && y.v) $('#ct-v', m.el).value = y.v; rows = y.rows;
      src = 'ai'; st.textContent = L('✔ اتقرا — راجع النسب والمراحل', '✔ Read — review the % and stages'); draw();
    } catch (e) { st.textContent = '✖ ' + (e.message || e); } finally { b.disabled = false; }
  };
  $('#ct-ok', m.el).onclick = async () => {
    const v = cv(), fs = [...$('#ct-f', m.el).files], tp = rows.reduce((a, x) => a + nz(x.pct), 0);
    if (!TEST_MODE() && (!v || !fs.length)) return toast(L('القيمة وملف العقد مطلوبين', 'Value and file are required'), true);
    if (nz(r.doc_total) && Math.abs(v - nz(r.doc_total)) < 1 && !(await confirmBox(L(`القيمة ${money(v)} هي إجمالي الكوتيشن قبل الضريبة. الخانة دي شامل الضريبة (${money(hal(v * 1.15))})، والفواتير بتتحسب منها. تكمل بالقيمة دي؟`, `${money(v)} is the quotation total before VAT. This field is with VAT (${money(hal(v * 1.15))}), and invoices are worked out from it. Continue with this value?`)))) return;
    if (!$('#ct-t', m.el).value) return toast(L('اختار نوع العقد: Lump Sum / Per Ton / Per m²', 'Choose the contract type'), true);
    if (!rows.length) return toast(L('جدول الدفعات إجباري', 'The payment schedule is required'), true);
    if (rows.some(x => !nz(x.pct) && !nz(x.amount))) return toast(L('كل دفعة لازم ليها نسبة أو قيمة', 'Every payment needs a % or an amount'), true);
    if (Math.abs(tp - 100) > 0.5 && !(TEST_MODE() && await confirmBox(`${L('مجموع النسب', 'Total %')} = ${fmt(tp, 1)}% — ${L('تيست: تكمل برضه؟', 'test: continue?')}`))) return toast(`${L('مجموع النسب لازم يبقى 100% — دلوقتي', 'The total must be 100 % — now')} ${fmt(tp, 1)}%`, true);
    const off = paySumOff(rows, v); if (off && !(await paySumAsk(off, v))) return;
    $('#ct-ok', m.el).disabled = true;
    try {
      const paths = fs.length ? await uploadFiles(r.pcode, 'contract', fs) : [null];
      const { error } = await S.sb.from('contracts').insert({ rfq_id: r.id, pcode: r.pcode, value: v, po_no: $('#ct-po', m.el).value.trim() || null, po_date: $('#ct-d', m.el).value || null, file_path: paths[0], notes: $('#ct-n', m.el).value.trim() || null, schedule_status: 'confirmed', contract_type: $('#ct-t', m.el).value });
      if (error) throw error;
      await S.sb.from('pay_schedule').delete().eq('project_no', r.pcode).eq('status', 'waiting');   // a re-submitted contract replaces the old schedule
      const { error: e2 } = await S.sb.from('pay_schedule').insert(rows.map((x, i) => ({ project_no: r.pcode, seq: i + 1, description: x.description || null, pct: x.pct, amount: x.amount ?? (v && x.pct ? Math.round(v * x.pct) / 100 : null), event: x.event, status: 'waiting', source: src, confirmed_by_name: myName() })));
      if (e2) throw e2;
      await S.sb.from('rfqs').update({ status: 'contract_review' }).eq('id', r.id);
      await logEvent(r, 'note', `${L('العقد اتبعت للاعتماد مع جدول دفعات', 'Contract sent for approval with a payment schedule of')} ${rows.length} ${L('دفعات', 'payments')}`);
      await notify('ceo', `📑 ${r.pcode}: ${L('عقد بانتظار اعتمادك', 'contract awaiting your approval')} — ${money(v)}`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id });
      m.close(); toast(L('اتبعت للاعتماد', 'Sent for approval')); refreshInbox(); openRfq(r.id);
    } catch (e) { fail(e); $('#ct-ok', m.el).disabled = false; }
  };
}
PS_ST2.near = [L('قربت (80%)', 'Close (80 %)'), 'ret'];
async function paySchedCheck(pno, rows) {
  rows = rows || await fetchAll(() => S.sb.from('pay_schedule').select('*').eq('project_no', pno).order('seq')).catch(() => []);
  const w = rows.filter(r => ['waiting', 'near'].includes(r.status) && r.confirmed_by_name);
  if (w.length) { const pc = await payPct(pno);
    for (const r of w) { const p = nz(pc[r.event]), lab = `${L('الدفعة', 'Payment')} ${r.seq} (${PAY_EV[r.event] || r.event}) ${r.pct ? r.pct + '% — ' : ''}${money(r.amount)}`;
      if (p >= 99.9) { await S.sb.from('pay_schedule').update({ status: 'due', due_at: new Date().toISOString() }).eq('id', r.id); r.status = 'due';
        await notify(['pm', 'sales'], `💰 ${pno}: ${lab} — ${L('بقت مستحقة، اطلب الفاتورة', 'is now due — request the invoice')}`, { project_no: pno, kind: 'pm' }); }
      else if (p >= 80 && r.status === 'waiting') { await S.sb.from('pay_schedule').update({ status: 'near', near_at: new Date().toISOString() }).eq('id', r.id); r.status = 'near';
        await notify(['pm', 'sales'], `⏳ ${pno}: ${lab} — ${L('قربت تستحق', 'is getting close')} (${fmt(p, 0)}%)`, { project_no: pno, kind: 'pm' }); } } }
  const irs = await fetchAll(() => S.sb.from('invoice_requests').select('id,status,move_id').eq('project_no', pno)).catch(() => []), cols = await fetchAll(() => S.sb.from('collections').select('move_id,status').eq('project_no', pno)).catch(() => []);
  for (const r of rows.filter(x => x.ir_id)) { const ir = irs.find(i => i.id === r.ir_id); if (!ir) continue; const c = cols.find(x => x.move_id === ir.move_id);
    const st = c?.status === 'collected' ? 'collected' : ir.status === 'issued' ? 'invoiced' : ir.status === 'rejected' ? 'due' : 'requested';
    if (st !== r.status) { await S.sb.from('pay_schedule').update({ status: st }).eq('id', r.id); r.status = st; } }
  return rows;
}
{ const base = paySchedTab;
  paySchedTab = async function (el, pno) {
    await base(el, pno);
    if (!(can.sales() || isCEO())) { ['#ps-add', '#ps-ai', '#ps-cf'].forEach(s => $(s, el)?.remove()); $$('[data-pse],[data-psd]', el).forEach(x => x.remove()); }
  }; }

// ── from r10.js ──
{ const base = stageControls; stageControls = function (p, stage, o, pm) {
    let h = base(p, stage, o, pm); if (o?.status === 'hold') h = h.replace(/▶ (تشتغل|Working)/, '▶ Unhold — ' + L('فك الهولد', 'resume')); return h; }; }
async function setOrder(o, st, after) {
  let hold_reason = o.hold_reason || null;
  if (st === 'hold') { hold_reason = await prompt2(L('سبب الهولد (إجباري)', 'Hold reason (required)')); if (hold_reason === null) return; if (!hold_reason.trim()) return toast(L('سبب الهولد إجباري', 'The hold reason is required'), true); }
  if (st === 'cancelled' && !(await confirmBox(L('كنسل المرحلة دي؟', 'Cancel this stage?')))) return;
  const patch = { status: st, hold_reason: st === 'hold' ? hold_reason : null };
  if (st === 'hold') Object.assign(patch, { held_at: new Date().toISOString(), held_by_name: myName() });
  if (st === 'started' && !o.started_at) patch.started_at = new Date().toISOString(); if (st === 'done') patch.done_at = new Date().toISOString();
  const { error } = await S.sb.from('project_orders').update(patch).eq('id', o.id); if (error) return fail(error);
  if (st === 'cancelled') await S.sb.from('eng_jobs').update({ status: 'cancelled' }).eq('order_id', o.id).in('status', ['unassigned', 'assigned']);
  const dn = L(STAGES[o.stage]?.ar, STAGES[o.stage]?.en), to = (STAGES[o.stage]?.role || []).concat(['dept:' + o.stage]);
  if (st === 'hold') { await logEvent({ pcode: o.project_no }, 'hold:' + o.stage, hold_reason); await notify(to, `⏸ ${o.project_no}: ${L('مدير المشروع عمل هولد على', 'the PM put on hold')} ${dn} — ${hold_reason}`, { project_no: o.project_no, kind: 'pm' }); }
  if (o.status === 'hold' && st === 'started') { await logEvent({ pcode: o.project_no }, 'unhold:' + o.stage, ''); await notify(to, `▶ ${o.project_no}: ${L('الهولد اتشال من', 'the hold was lifted on')} ${dn} — ${L('كمّلوا', 'carry on')}`, { project_no: o.project_no, kind: 'pm' }); }
  await loadHolds(); refreshInbox(); after();
}
{ const base = stageTab; stageTab = async function (B, p, stage, o, prog, after) { await base(B, p, stage, o, prog, after);
    if (o?.status === 'hold') { $$('.pbar', B).forEach(x => x.classList.add('hold')); $('.card', B)?.insertAdjacentHTML('afterend', `<div class="msg wait">⏸ ${L('المرحلة عليها هولد', 'This stage is on hold')}: <b>${esc(o.hold_reason || '')}</b> <span class="muted">(${esc(o.held_by_name || '')} ${esc(String(o.held_at || '').slice(0, 10))})</span></div>`); } }; }
{ const base = setStage; setStage = async function (o) { await loadHolds(); const h = heldOf(o?.pno, o?.dept);
    if (h) return toast(`⏸ ${L('المرحلة دي عليها هولد من مدير المشروع', 'This stage is on hold by the PM')}: ${h.hold_reason || ''}`, true); return base(o); }; }

// ── from r11.js ──
const DET_OK = ['released', 'sent', 'approved'];
async function detReleased(pno) { const { count } = await S.sb.from('eng_jobs').select('id', { count: 'exact', head: true }).eq('project_no', pno).eq('stage', 'detailing').in('status', DET_OK); return (count || 0) > 0; }

// ── from r12.js ──
const GATE_FREE = ['consumables', 'spare_parts', 'tools', 'apartment', 'vehicle_rent'];
const gateNeeded = p => !!p.project_no && p.project_no !== '1001' && !GATE_FREE.includes(p.category || '');
async function projGate(pno) { if (!pno) return null; const os = await fetchAll(() => S.sb.from('project_orders').select('id,status,issued_at').eq('project_no', pno).eq('stage', 'procurement')).catch(() => []);   // 2.34.2 (N98): project_orders has issued_at, not created_at — the gate never opened
  const o = os.find(x => x.status !== 'cancelled'); return o ? { proc_open_at: o.issued_at || true } : null; }
{ const base = stageControls; stageControls = function (p, stage, o, pm) { let h = base(p, stage, o, pm);
    if (stage === 'procurement') { h = h.replace(`▶ ${L('ابدأ المرحلة', 'Start this stage')}`, `🔓 ${L('افتح المشتريات للمشروع', 'Open procurement for the project')}`);
      if (!o || o.status === 'cancelled') h += ` <span class="muted" style="font-size:12px">${L('قبل الفتح: أوامر الشراء بتتعمل Draft بس ومش بتتعتمد (ما عدا المستهلكات والصيانة والعِدد).', 'Before opening: POs can only be drafts and cannot be approved (except consumables, maintenance and tools).')}</span>`; }
    return h; }; }
{ const base = wireFlow; wireFlow = function (r) { base(r);
    const b = $('[data-fa="revise"]'); if (!b) return;
    b.onclick = () => { const m = modal({ title: L('العميل طلب تعديل', 'Client asked for revision') + ' — ' + r.pcode, body: `<div class="field"><label>${L('الكومنتات / التعديل المطلوب', 'Comments / requested changes')} *</label><textarea id="rv-n" rows="4"></textarea></div>
        <div class="field"><label>📁 Revised files (${L('من العميل', 'from the client')})</label><div class="up-row"><input type="file" id="rv-f" multiple><label class="btn ghost sm">📁 Attach folder<input type="file" id="rv-d" webkitdirectory directory multiple hidden></label></div>
        <div class="muted" style="font-size:12px">${L('بتتحفظ في Folders › Client Files › RevNN وبتظهر للاستيميشن كـ New', 'Saved in Folders › Client Files › RevNN, shown to Estimation as New')}</div></div>`, foot: `<button class="btn green" id="rv-ok">${L('إرسال للاستيميشن', 'Send to Estimation')}</button>` });
      $('#rv-ok', m.el).onclick = async () => { const n = $('#rv-n', m.el).value.trim(); if (!n) return toast(L('الكومنت إجباري', 'A comment is required'), true);
        const fs = [...$('#rv-f', m.el).files, ...$('#rv-d', m.el).files]; $('#rv-ok', m.el).disabled = true;
        try { let tag = ''; if (fs.length) { const rv = await revisionFiles(r); await rv.put(fs); tag = ` — 📁 Folders › Client Files › ${rv.rev} (${fs.length})`; }
          await logEvent(r, 'client:revise', n + tag); const { error } = await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id); if (error) throw error;
          await notify(['engineering', 'dept:estimation'], `↩ ${r.pcode}: ${L('العميل طلب تعديل', 'client asked for revision')} — ${n}${tag}`, { project_no: r.pcode, kind: 'rfq_e', ref: r.id });
          m.close(); refreshInbox(); openRfq(r.id); } catch (e) { fail(e); $('#rv-ok', m.el).disabled = false; } }; }; }; }
{ const base = wireFlow; wireFlow = function (r) { base(r); const b = $('[data-fa="q_view"]'); if (!b) return;
    b.onclick = async () => { const { data: d } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }).limit(1).maybeSingle(); if (!d?.data) return toast(L('مفيش عرض', 'No quotation'), true);
      quotePreview(d.data, r); const { foot } = lastModal(); if (foot && (d.docx_path || d.pdf_path)) { foot.innerHTML = `${d.docx_path ? '<button class="btn ghost" id="qv-w">Word</button>' + drvA(d.docx_path) : ''}${d.pdf_path ? '<button class="btn ghost" id="qv-p">PDF</button>' + drvA(d.pdf_path) : ''}`;
        $('#qv-w', foot)?.addEventListener('click', () => downloadPath(d.docx_path)); $('#qv-p', foot)?.addEventListener('click', () => downloadPath(d.pdf_path)); } }; }; }
{ const base = paySchedTab; paySchedTab = async function (el, pno) { await base(el, pno);
    // simpler: a list of the project invoices under the schedule
    const iv = ((await S.sb.rpc('project_invoices', { p_project: pno })).data || []);
    if (iv.length) { el.insertAdjacentHTML('beforeend', `<div class="card"><b>🧾 ${L('الفواتير', 'Invoices')}</b> ${iv.map(v => `<span class="link ltr" data-ivw="${v.id}" style="margin-inline-start:10px">${esc(v.name)} — ${money(v.amount_total)}${nz(v.amount_paid) >= nz(v.amount_total) - 0.01 ? ' ✔ Paid' : ''}</span>`).join('')}</div>`);
      $$('[data-ivw]', el).forEach(a => a.onclick = () => invoiceView(Number(a.dataset.ivw))); } }; }
{ const base = projMoney; projMoney = async function (el, pno) { await base(el, pno); const b = $('#pmo-new', el); if (b && ME().role === 'sales') { b.textContent = '💰 Payment received'; b.onclick = () => go('sales_collect'); } }; }
{ const base = setStage; setStage = async function (o) {
    if (o.dept === 'fabrication' && o.val === 'yes' && QC_PREV[o.stage]) { const bad = o.items.filter(i => qcBlocked(i, o.stage));
      if (bad.length) { toast(`${bad.length} ${L('قطعة مستنية QC OK على المرحلة اللي قبلها', 'pieces are waiting for QC OK on the previous stage')}: ${bad.slice(0, 5).map(i => i.mark + '-' + (i.piece_no || 1)).join('، ')}`, true); return false; } }
    const r = await base(o);
    // 2.26: the QA notice (with the marks) is sent by r19.js for every finish path
    return r; }; }
{ const base = issueOrder; issueOrder = function (p, stage) { const r = base(p, stage); if (stage !== 'installation') return r;
    try { const box = lastModal().bg; if (!box) return r;
      ['#io-sf', '#io-st', '#io-sg', '#io-so'].forEach(s => { const f = $(s, box)?.closest('.field'); if (f) f.style.display = 'none'; });
      $$('.field', box).forEach(f => { if (/مواعيد الموقع|Site hours|الوردية 9|9 working hours/i.test(f.textContent) && !f.querySelector('#io-ll')) f.style.display = 'none'; });
      const ll = $('#io-ll', box); if (ll) { ll.closest('.field').style.display = 'none';
        ll.closest('.field').insertAdjacentHTML('afterend', `<div class="field span2"><label>📍 ${L('لينك الموقع على Google Maps', 'Site location — Google Maps link')}</label><div style="display:flex;gap:6px"><input id="io-map" class="ltr" style="flex:1" placeholder="https://maps.app.goo.gl/… / https://www.google.com/maps/@26.43,50.10" value="${esc(p.site_map || '')}"><button type="button" class="btn ghost sm" id="io-mo">🗺 ${L('افتح', 'Open')}</button></div><div class="muted" id="io-mll" style="font-size:12px"></div></div>`);
        const upd = () => { const g = mapsLL($('#io-map', box).value); ll.value = g ? `${g.lat}, ${g.lng}` : ''; $('#io-mll', box).textContent = g ? `✔ ${g.lat}, ${g.lng}` : ($('#io-map', box).value ? L('اللينك المختصر بيتحفظ زي ما هو — الإحداثيات بتتسجل من أول حضور في الموقع', 'Short link kept as is — coordinates come from the first site attendance') : ''); };
        $('#io-map', box).oninput = upd; upd(); $('#io-mo', box).onclick = () => { const v = $('#io-map', box).value.trim(); if (v) window.open(v, '_blank'); };
        $('#io-ok', box)?.addEventListener('click', async () => { const v = $('#io-map', box).value.trim(); if (v) await S.sb.from('projects').update({ site_map: v }).eq('project_no', p.project_no); }, true); }
    } catch (e) { console.warn(e); }
    return r; }; }
transportTab = async function (el, pno) {
  const [items, trs, { data: P }] = await Promise.all([fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).in('kind', ['assembly', 'bolt']).eq('approved', true).order('mark').order('piece_no')).catch(() => []),
    fetchAll(() => S.sb.from('transport_requests').select('*').eq('project_no', pno).order('id', { ascending: false })).catch(() => []), S.sb.from('projects').select('site_map,site_lat,site_lng').eq('project_no', pno).maybeSingle()]);
  const busy = new Set(trs.filter(t => !['cancelled', 'delivered'].includes(t.status)).flatMap(t => t.item_ids || []));
  const asm = items.filter(i => i.kind === 'assembly'), bolts0 = items.filter(i => i.kind === 'bolt'), bolts = await boltSupply(pno, bolts0);
  const st = i => i.location === 'site' ? ['🏗 ' + L('في الموقع', 'On site'), 'in'] : i.location === 'transit' ? ['🚚 ' + L('في الطريق', 'In transit'), 'ret'] : i.ready_ship ? [busy.has(i.id) ? L('في طلب نقل', 'In a transport request') : L('جاهز للشحن', 'Ready for shipping'), busy.has(i.id) ? 'ret' : 'in'] : [L('في التصنيع', 'In fabrication'), 'gray'];
  const pm = can.pm(), ready = asm.filter(i => i.ready_ship && !['site', 'transit'].includes(i.location) && !busy.has(i.id)), bReady = bolts.filter(b => b.st[0] === 'rec' && !['site', 'transit'].includes(b.location) && !busy.has(b.id));
  el.innerHTML = `<div class="card"><h3 class="sec" style="margin-top:0">🚚 ${L('طلبات النقل', 'Transport requests')}</h3><div id="tt-g"></div></div>
    <div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>${L('حالة الأسمبليات', 'Assemblies status')}</b><span class="muted">${asm.length} ${L('قطعة', 'pcs')} — ${ready.length} ${L('جاهزة للشحن', 'ready for shipping')}</span><div class="grow"></div>
      ${pm && (ready.length || bReady.length) ? `<button class="btn green sm" id="tt-req">🚚 ${L('طلب نقل للمحدد', 'Request transport for the selected')}</button>` : ''}</div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${FAB_ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}<th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
    ${asm.map(i => { const s = st(i); return `<tr data-m="${esc(String(i.mark).toLowerCase())}"><td>${pm && ready.includes(i) ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>-${i.piece_no || 1}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>${FAB_ST.map(([k]) => `<td>${ynh(i[k])}</td>`).join('')}<td><span class="pill ${s[1]}">${esc(s[0])}</span></td></tr>`; }).join('')}</tbody></table></div></div>
    <div class="card"><b>🔩 Bolts to ship</b> <span class="muted">${L('البولتس مالهاش مراحل تصنيع — بتتشحن مع نفس طلب النقل. اللي اتوردت المصنع بس هي اللي تتحدد.', 'Bolts have no fabrication stages — they ship with the same request. Only bolts received at the factory can be selected.')}</span>
      <div class="tbl-wrap"><table class="grid"><thead><tr><th></th><th>${L('الصنف', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('التوريد', 'Supply')}</th><th>${L('الشحن', 'Shipping')}</th></tr></thead><tbody>
      ${bolts.map(b => `<tr><td>${pm && bReady.includes(b) ? `<input type="checkbox" data-bid="${b.id}">` : ''}</td><td class="ltr">${esc(b.mark)}</td><td class="num">${fmt(b.qty)}</td><td><span class="pill ${b.st[2]}">${esc(b.st[1])}</span></td><td>${b.location === 'site' ? '🏗 ' + L('في الموقع', 'On site') : b.location === 'transit' ? '🚚 ' + L('في الطريق', 'In transit') : busy.has(b.id) ? L('في طلب نقل', 'In a request') : '—'}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${L('مفيش بولت ليست', 'No bolt list')}</td></tr>`}</tbody></table></div></div>`;
  grid($('#tt-g', el), { rows: trs, footer: false, onRow: t => openTrip(t.id, () => transportTab(el, pno)), cols: trCols() });
  const rq = $('#tt-req', el); if (rq) rq.onclick = () => { const ids = $$('[data-id]:checked', el).map(x => Number(x.dataset.id)), bids = $$('[data-bid]:checked', el).map(x => Number(x.dataset.bid));
    if (!ids.length && !bids.length) return toast(L('حدد القطع', 'Select pieces'), true); const sel = asm.filter(i => ids.includes(i.id)), w = sel.reduce((a, i) => a + nz(i.weight_kg), 0);
    const m = modal({ title: `🚚 ${L('طلب نقل', 'Transport request')} — ${pno}`, body: `<p>${sel.length} ${L('قطعة', 'pcs')}${bids.length ? ` + ${bids.length} ${L('بند بولتس', 'bolt lines')}` : ''} — <b class="num">${fmt(w / 1000, 3)} t</b></p><div class="form-grid"><div class="field span2"><label>${L('الوجهة', 'Destination')}</label><input id="tq-d" value="${esc(pname(pno) + ' — SITE')}"></div>
        <div class="field span2"><label>📍 Location (Google Maps)</label><div style="display:flex;gap:6px"><input id="tq-l" class="ltr" style="flex:1" value="${esc(mapsUrl(P))}" placeholder="https://maps.app.goo.gl/…"><button type="button" class="btn ghost sm" id="tq-lo">🗺 ${L('افتح على الخريطة', 'Open on the map')}</button></div></div>
        <div class="field"><label>${L('مطلوب يوصل', 'Needed on')}</label><input type="date" id="tq-n" value="${today()}"></div><div class="field span2"><label>${L('ملاحظات', 'Notes')}</label><input id="tq-x"></div></div>`, foot: `<button class="btn green" id="tq-ok">📤 ${L('إرسال للإنتاج', 'Send to production')}</button>` });
    $('#tq-lo', m.el).onclick = () => { const v = $('#tq-l', m.el).value.trim(); if (v) window.open(v, '_blank'); };
    $('#tq-ok', m.el).onclick = async () => { try { const { count } = await S.sb.from('transport_requests').select('id', { count: 'exact', head: true });
        const { data: t, error } = await S.sb.from('transport_requests').insert({ tr_no: `TR-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(4, '0')}`, project_no: pno, item_ids: ids.concat(bids), items_text: [...new Set(sel.map(i => i.mark))].join(', ').slice(0, 900), weight_kg: Math.round(w * 10) / 10,
          destination: $('#tq-d', m.el).value.trim() || null, location_url: $('#tq-l', m.el).value.trim() || null, needed_date: $('#tq-n', m.el).value || null, notes: $('#tq-x', m.el).value.trim() || null, status: 'requested', requested_by_name: myName() }).select().single(); if (error) throw error;
        if (bids.length) await S.sb.from('fab_items').update({ ready_ship: true, location: 'store' }).in('id', bids);
        await logEvent({ pcode: pno }, 'trip:requested', `${t.tr_no} — ${sel.length} pcs${bids.length ? ' + ' + bids.length + ' bolts' : ''}`);
        await notify(['fabrication', 'dept:fabrication'], `🚚 ${t.tr_no} ${pno}: ${L('مدير المشروع طالب شحن', 'the PM requests shipping')} ${sel.length} ${L('قطعة', 'pcs')} — ${L('مطلوب موافقة الإنتاج', 'production approval needed')}`, { project_no: pno, kind: 'fab_ship', ref: t.id });
        m.close(); toast(`✔ ${t.tr_no}`); refreshInbox(); transportTab(el, pno); } catch (e) { fail(e); } }; };
};
{ const base = wireFlow; wireFlow = function (r) { base(r); const b = $('[data-fa="sent"]'); if (b && can.sales()) b.insertAdjacentHTML('beforebegin', `<button class="btn green" data-fa="mail_client">✉ Send to client</button>`); const mb = $('[data-fa="mail_client"]'); if (mb) mb.onclick = () => sendToClient(r); }; }

// ── from r13.js ──
const varLabel = r => r?.var_of ? `${r.var_of} — Revision ${String(r.var_no || 1).padStart(2, '0')}` : (r?.pcode || '');
async function newVariation(r) {
  if (!(await confirmBox(`${L('فتح Variation جديدة على المشروع', 'Open a new variation on project')} ${r.pcode}؟ ${L('(العميل بعت تعديل / شغل إضافي)', '(client modification / extra work)')}`))) return;
  const { data: pcode, error } = await S.sb.rpc('next_var_pcode', { p_parent: r.pcode }); if (error) return fail(error);
  const var_no = Number(String(pcode).split('-V').pop()) || 1;
  editCharter({ pcode, var_of: r.pcode, var_no, client_id: r.client_id, project_name: r.project_name, location: r.location, end_user: r.end_user, engineer: r.engineer, charter: r.charter, received_date: today(), notes: `Variation — Revision ${String(var_no).padStart(2, '0')}: ` });
}
{ const base = wireFlow; wireFlow = function (r) { base(r);
    const ob = $('[data-fa="open_proj"]'); if (ob && r.var_of) ob.onclick = () => openProject(r.var_of, 'var');
    if (r.status === 'won' && !r.var_of && can.sales() && S.page !== 'estim' && !$('[data-fa="variation"]')) { (ob || $('[data-fa]'))?.insertAdjacentHTML('afterend', `<button class="btn ghost" data-fa="variation">🔁 ${L('Variation — تعديل / شغل إضافي', 'Variation — change / extra work')}</button>`);
      $('[data-fa="variation"]')?.addEventListener('click', () => newVariation(r)); } }; }

// ── from r14.js ──
{ const base = transportTab; transportTab = async function (el, pno) { await base(el, pno); const box = document.createElement('div'); el.prepend(box); roadInto(box, { project_no: pno }); }; }
{ const base = pageTrips; pageTrips = async function (scope) { await base(scope); const h = $('#page .page-head'); if (h) { const box = document.createElement('div'); h.after(box); roadInto(box); } }; }
{ const ORDER = ['st_fab', 'st_weld', 'st_blast', 'st_paint'];
  const base = setStage; setStage = async function (o) {
    if (o?.dept === 'fabrication' && o.val === 'yes' && ORDER.indexOf(o.stage) > 0 && o.items?.length) {
      const { data: fresh, error } = await S.sb.from('fab_items').select('id,mark,piece_no,qc,st_fab,st_weld,st_blast,st_paint').in('id', o.items.map(i => i.id));
      if (error) { fail(error); return false; }
      const why = { notdone: [], wait: [], rej: [] };
      for (const i of fresh || []) {
        let p = ORDER.indexOf(o.stage) - 1; while (p >= 0 && i[ORDER[p]] === 'na') p--;
        if (p < 0) continue; const pk = ORDER[p], q = (i.qc || {})[pk], tag = `${i.mark}-${i.piece_no || 1}`;
        if (i[pk] !== 'yes') why.notdone.push(`${tag} (${STAGE_LBL(pk)})`);
        else if (q?.st === 'rej') why.rej.push(`${tag} (${STAGE_LBL(pk)})`);
        else if (q?.st !== 'ok') why.wait.push(`${tag} (${STAGE_LBL(pk)})`);
      }
      const n = why.notdone.length + why.wait.length + why.rej.length;
      if (n) {
        const part = (arr, t) => arr.length ? `<p><b>${t} (${arr.length}):</b> <span class="ltr">${esc(arr.slice(0, 15).join('، '))}${arr.length > 15 ? ' …' : ''}</span></p>` : '';
        modal({ title: '⛔ ' + L('مينفعش تنقل للمرحلة دي', 'Cannot move to this stage'),
          body: `<p>${L('أي قطعة لازم تكون خلّصت المرحلة اللي قبلها وأخدت QC OK عليها قبل ما تتنقل للمرحلة اللي بعدها.', 'Each piece must have finished the stage before it and got QC OK on it before it moves on.')}</p>
            ${part(why.notdone, L('المرحلة اللي قبلها لسه ما خلصتش', 'Previous stage not done yet'))}${part(why.wait, L('مستنية QC OK على المرحلة اللي قبلها', 'Waiting for QC OK on the previous stage'))}${part(why.rej, L('مرفوضة من QC — لازم تتصلّح وتتفحص تاني', 'Rejected by QC — fix and re-inspect'))}
            <p class="muted">${n === o.items.length ? '' : L('شيل القطع دي من التحديد وكمّل بالباقي.', 'Untick these pieces and carry on with the rest.')}</p>` });
        return false;
      }
    }
    return base(o);
  }; }
{ const base = pmFab; pmFab = function (el, prog) { base(el, prog);
    const pno = S._pjCode || $('#page .page-head h1')?.textContent?.match(/P\d{4}/)?.[0]; if (!pno) return;
    el.insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec">🕘 ${L('سجل القطع — فحوصات QC والمراحل لحد الشحن', 'Item history — QC checks and stages up to shipping')}</h3>
      <input type="search" id="ih-q" placeholder="${L('اكتب المارك (مثلاً C3)', 'Type the mark (e.g. C3)')}" class="ltr"><div id="ih-r"></div></div>`);
    const R = $('#ih-r', el);
    const draw = async () => { const q = $('#ih-q', el).value.trim();
      let rows;
      if (q) rows = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,kind,profile,qc').eq('project_no', pno).eq('approved', true).ilike('mark', q + '%').in('kind', ['assembly', 'part']).order('mark').order('piece_no').limit(60)).catch(() => []);
      else { const rej = await fetchAll(() => S.sb.from('qc_checks').select('item_id').eq('project_no', pno).eq('result', 'rej')).catch(() => []); const ids = [...new Set(rej.map(r => r.item_id))].slice(0, 60);
        rows = ids.length ? await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,kind,profile,qc').in('id', ids).order('mark')).catch(() => []) : []; }
      R.innerHTML = rows.length ? `${q ? '' : `<p class="muted">${L('القطع اللي اترفضت من QC مرة واحدة على الأقل:', 'Pieces rejected by QC at least once:')}</p>`}<div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>QC</th><th></th></tr></thead><tbody>
        ${rows.map(i => { const qs = Object.entries(i.qc || {}), rj = qs.filter(([, v]) => v?.st === 'rej'); return `<tr><td class="ltr"><b>${esc(i.mark)}${i.kind === 'part' ? '' : '-' + (i.piece_no || 1)}</b></td><td class="ltr">${esc(i.profile || '')}</td>
          <td>${rj.length ? `<span class="pill out">✖ ${rj.length}</span>` : qs.length ? '<span class="pill in">✔</span>' : '—'}</td><td><button class="btn ghost sm" data-ih="${i.id}">🕘 ${L('السجل', 'History')}</button></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="muted">${q ? L('مفيش قطع بالمارك ده', 'No piece with that mark') : L('مفيش قطع اترفضت من QC', 'No QC rejects')}</div>`;
      $$('[data-ih]', R).forEach(b => b.onclick = () => itemHistory(Number(b.dataset.ih))); };
    let t; $('#ih-q', el).oninput = () => { clearTimeout(t); t = setTimeout(draw, 350); }; draw();
  }; }
const CT_DEPTS = [['commercial', 'Commercial / Procurement', 'تجاري / مشتريات'], ['technical', 'Technical office', 'مكتب فني'], ['qa', 'QA/QC', 'الجودة'], ['project', 'Project management', 'إدارة المشروع'],
  ['installation', 'Installation', 'التركيبات'], ['site', 'Site', 'الموقع'], ['accounts', 'Accounts', 'الحسابات'], ['other', 'Other', 'أخرى']];
const ctDept = k => { const d = CT_DEPTS.find(x => x[0] === k); return d ? L(d[2], d[1]) : (k || ''); };
const canCt = () => isCEO() || can.sales() || can.pm() || qaCan();
async function loadContacts(pno) { return pno ? fetchAll(() => S.sb.from('project_contacts').select('*').eq('project_no', pno).order('dept').order('id')).catch(() => []) : []; }
async function contactsPanel(el, pno, opt = {}) {
  const rows = await loadContacts(pno), ed = canCt();
  const client = opt.client_id ? (S.clients || []).find(c => c.id === opt.client_id) : null;
  el.innerHTML = `<div class="card ct-card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 class="sec" style="margin:0">📇 ${L('جهات اتصال العميل', 'Client contacts')} <span class="muted">(${rows.length})</span></h3><div class="grow"></div>
      ${ed ? `<button class="btn green sm" id="ct-add">+ ${L('إضافة', 'Add')}</button>` : ''}</div>
    <p class="muted" style="font-size:12px;margin:4px 0">${L('لستة واحدة للمشروع — السيلز ومدير المشروع والجودة بيضيفوا عليها، وكل "Send to client" بيختار منها.', 'One list per project — Sales, the PM and QC add to it; every "Send to client" picks from it.')}</p>
    ${rows.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Position')}</th><th>${L('القسم', 'Department')}</th><th>E-mail</th><th>${L('موبايل', 'Mobile')}</th><th>${L('أضافه', 'Added by')}</th><th></th></tr></thead><tbody>
      ${rows.map(c => `<tr><td>${esc(c.name || '')}</td><td>${esc(c.position || '')}</td><td>${esc(ctDept(c.dept))}</td><td class="ltr">${esc(c.email || '')}</td><td class="ltr">${esc(c.phone || '')}</td><td class="muted">${esc(c.added_by_name || '')}</td>
        <td style="white-space:nowrap">${ed ? `<button class="btn ghost sm" data-cte="${c.id}">✎</button> <button class="btn ghost sm" data-ctd="${c.id}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="muted">${L('لسه مفيش جهات اتصال', 'No contacts yet')}${client?.email && ed ? ` — <a class="link" id="ct-cl">${L('أضف إيميل العميل من بياناته', 'add the client e-mail from its record')} (<span class="ltr">${esc(client.email)}</span>)</a>` : ''}</div>`}</div>`;
  const form = c => { const m = modal({ title: c ? '✎ ' + L('تعديل جهة اتصال', 'Edit contact') : '+ ' + L('جهة اتصال للعميل', 'Client contact'), body: `<div class="form-grid">
      <div class="field"><label>${L('الاسم', 'Name')}</label><input id="cf-n" value="${esc(c?.name || '')}"></div><div class="field"><label>${L('الوظيفة', 'Position')}</label><input id="cf-p" value="${esc(c?.position || '')}" placeholder="Project Manager / QA Engineer…"></div>
      <div class="field"><label>${L('القسم عند العميل', 'Client department')}</label><select id="cf-d">${CT_DEPTS.map(([k, en, ar]) => `<option value="${k}" ${k === (c?.dept || opt.dept || 'commercial') ? 'selected' : ''}>${L(ar, en)}</option>`).join('')}</select></div>
      <div class="field"><label>E-mail *</label><input id="cf-e" class="ltr" type="email" value="${esc(c?.email || '')}"></div><div class="field"><label>${L('موبايل', 'Mobile')}</label><input id="cf-m" class="ltr" value="${esc(c?.phone || '')}"></div></div>`,
      foot: `${c ? '' : `<button class="btn ghost" id="cf-more">${L('حفظ وإضافة غيره', 'Save & add another')}</button>`}<button class="btn green" id="cf-ok">${L('حفظ', 'Save')}</button>` });
    const save = async more => { const row = { name: $('#cf-n', m.el).value.trim() || null, position: $('#cf-p', m.el).value.trim() || null, dept: $('#cf-d', m.el).value, email: $('#cf-e', m.el).value.trim().toLowerCase(), phone: $('#cf-m', m.el).value.trim() || null };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return toast(L('اكتب إيميل صحيح', 'Enter a valid e-mail'), true);
      const { error } = c ? await S.sb.from('project_contacts').update(row).eq('id', c.id) : await S.sb.from('project_contacts').insert({ ...row, project_no: pno, client_id: opt.client_id || null, added_by_name: myName() });
      if (error) return fail(error); m.close(); await contactsPanel(el, pno, opt); if (more) form(null); };
    $('#cf-ok', m.el).onclick = () => save(false); $('#cf-more', m.el)?.addEventListener('click', () => save(true)); };
  $('#ct-add', el)?.addEventListener('click', () => form(null));
  $('#ct-cl', el)?.addEventListener('click', async () => { const { error } = await S.sb.from('project_contacts').insert({ project_no: pno, client_id: client.id, name: client.contact_person || client.name || null, dept: 'commercial', email: String(client.email).toLowerCase(), phone: client.phone || null, added_by_name: myName() }); if (error) return fail(error); contactsPanel(el, pno, opt); });
  $$('[data-cte]', el).forEach(b => b.onclick = () => form(rows.find(c => c.id === Number(b.dataset.cte))));
  $$('[data-ctd]', el).forEach(b => b.onclick = async () => { if (!(await confirmBox(L('حذف جهة الاتصال دي؟', 'Delete this contact?')))) return; const { error } = await S.sb.from('project_contacts').delete().eq('id', Number(b.dataset.ctd)); if (error) return fail(error); contactsPanel(el, pno, opt); });
}
async function pmSendPackage(p, stage, j, after) {
  const lbl = L(STAGES[stage].ar, STAGES[stage].en), tag = `${p.project_no} ${STAGES[stage].en} P${j.phase || 1} Rev${revS(j.rev)}`;
  const markSent = async how => { const { error } = await S.sb.from('eng_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', j.id); if (error) throw error;
    await logEvent({ pcode: p.project_no }, 'order:' + stage + ':sent', `P${j.phase || 1} Rev${revS(j.rev)}${how ? ' — ' + how : ''}`); refreshInbox(); after(); };
  const m = modal({ title: `📤 ${lbl} — P${j.phase || 1} Rev${revS(j.rev)} — ${L('للعميل', 'to the client')}`, body: `<p>${L('تبعته بالإيميل من هنا (الإيميل والمرفقات بيتجهزوا أوتوماتيك)، ولا اتبعت خلاص بطريقة تانية؟', 'E-mail it from here (mail and attachments are prepared automatically), or was it already sent another way?')}</p>`,
    foot: `<button class="btn ghost" id="ps-done">✔ ${L('اتبعت خلاص (من غير إيميل)', 'Already sent (no e-mail)')}</button><button class="btn green" id="ps-mail">✉ ${L('ابعت بالإيميل', 'Send by e-mail')}</button>` });
  $('#ps-done', m.el).onclick = async () => { m.close(); try { await markSent(''); } catch (e) { fail(e); } };
  $('#ps-mail', m.el).onclick = async () => { m.close(); const fs = await jobFiles(j.id);
    const fileChoices = fs.filter(f => !isTeklaData(f)).map(f => ({ name: f.name, path: fileRef(f), size: f.size, on: /\.pdf$/i.test(f.name) }));
    const html = `Dear Sir,<br><br>Please find attached the <b>${esc(STAGES[stage].en)} package — Phase ${j.phase || 1} Rev${revS(j.rev)}</b> for project <b>${esc(p.project_no)} — ${esc(p.name || '')}</b>, submitted for your review and approval.<br><br>Best regards,`;
    composeToClient({ pno: p.project_no, dept: 'technical', subject: `${tag} — ${p.name || ''} — For Approval`, html, fileChoices, words: `${p.project_no} ${p.name || ''}`, title: `📤 ${tag}`, onSent: () => markSent(L('بالإيميل', 'by e-mail')) }); };
}

// N111: the head of Estimation & Design opens a new RFQ from the estimation list; after saving (or going back)
// he stays in Estimation, never in the Sales pages
{ const baseGo = go; go = function (p, ...a) { if (S._estNew) { S._estNew = false; if (p === 'rfqs') p = 'estim'; } return baseGo(p, ...a); }; }
{ const baseOpen = openRfq; openRfq = function (id, tab, ...a) { if (S._estNew) { S._estNew = false; S.page = 'estim'; return baseOpen(id, 'est', ...a); } return baseOpen(id, tab, ...a); }; }
