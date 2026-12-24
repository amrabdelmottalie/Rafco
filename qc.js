/* RAFCO ERP — Quality — QA documents & QC checks
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from r4b.js ──
async function pageQaLib() {
  const docs = await fetchAll(() => S.sb.from('qa_docs').select('*').order('id', { ascending: false })).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>📄 ${L('كل مستندات الجودة', 'All QA documents')}</h1></div><div id="ql-g"></div>`;
  grid($('#ql-g'), { rows: docs, footer: false, onRow: d => qaDocModal(d, pageQaLib), cols: [{ key: 'project_no', label: L('المشروع', 'Project'), f: d => `<b class="ltr">${esc(d.project_no)}</b>` }, { key: 'kind', label: L('المستند', 'Document'), f: d => esc(qaLabel(d.kind)) },
    { key: 'rev', label: 'Rev', num: true }, { key: 'status', label: L('الحالة', 'Status'), f: d => `<span class="pill ${QA_ST[d.status][1]}">${esc(QA_ST[d.status][0])}</span>` }, { key: 'prepared_by_name', label: L('أعدّه', 'By') }] });
}

// ── from r5.js ──
async function pageQaProjects() {
  const [ps, docs] = await Promise.all([fetchAll(() => S.sb.from('projects').select('project_no,name,qa_started_at,status').not('qa_started_at', 'is', null).order('project_no')).catch(() => []), fetchAll(() => S.sb.from('qa_docs').select('*')).catch(() => [])]);
  $('#page').innerHTML = `<div class="page-head"><h1>🧪 ${L('مشاريع الجودة QA/QC', 'QA / QC projects')}</h1></div><div id="qp-g"></div>`;
  await pickProject($('#qp-g'), async () => ps.map(p => { const l = Object.values(qaLast(docs.filter(d => d.project_no === p.project_no))).filter(d => d.status !== 'not_needed');
    return { code: p.project_no, name: p.name, extra: `${l.filter(d => ['A', 'B'].includes(d.status)).length}/${l.length} ${L('معتمد', 'approved')}` }; }), (code, el) => qaPanel(el, code), S._pick);
}

// ── from r12.js ──
const QC_ST = [['cut', 'Check cutting', 'فحص القص'], ['st_fab', 'Check fabrication', 'فحص التجميع'], ['st_weld', 'Check welding', 'فحص اللحام'], ['st_blast', 'Check blasting', 'فحص الساند بلاست'], ['st_paint', 'Check painting', 'فحص الدهان'], ['ship', 'Check before shipping', 'فحص قبل الشحن']];
async function pageQC() {
  $('#page').innerHTML = `<div class="page-head"><h1>🔍 QC — ${L('فحص مراحل التصنيع', 'Fabrication stage checks')}</h1></div><div id="qc"></div>`;
  await pickProject($('#qc'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('approved', true).eq('kind', 'assembly')); return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, qcProject, S._qcPick);
}
async function qcProject(pno, el, kind = 'assembly') {
  S._qcPick = pno;
  const items = await fetchAll(() => S.sb.from('fab_items').select('*').eq('project_no', pno).eq('approved', true).eq('kind', kind === 'part' ? 'part' : 'assembly').order('mark').order('piece_no'));
  const ST = kind === 'part' ? QC_ST.slice(0, 1) : QC_ST.slice(1), done = (i, k) => k === 'cut' ? !!i.cut : k === 'ship' ? !!i.ready_ship : i[k] === 'yes';
  const wait = items.filter(i => ST.some(([k]) => done(i, k) && !qcOf(i, k))).length, rej = items.filter(i => ST.some(([k]) => qcOf(i, k)?.st === 'rej')).length;
  el.innerHTML = `<div class="card"><b>${pno} — ${esc(pname(pno))}</b> <span class="pill ret">${L('مستني فحص', 'Waiting for QC')}: ${wait}</span> <span class="pill out">${L('مرفوض', 'Rejected')}: ${rej}</span></div>
    <div class="tabs"><a data-qk="assembly" class="${kind !== 'part' ? 'active' : ''}">${L('الأسمبلي', 'Assemblies')}</a><a data-qk="part" class="${kind === 'part' ? 'active' : ''}">${L('البارت — القص', 'Parts — cutting')}</a></div>
    ${canQC() ? `<div class="bulk"><select id="qc-s">${ST.map(([k, en, ar]) => `<option value="${k}">${L(ar, en)}</option>`).join('')}</select><button class="btn green sm" data-qv="ok">✔ QC OK</button><button class="btn red sm" data-qv="rej">✖ Reject</button>
      <label class="chk"><input type="checkbox" id="fw-all"> ${L('تحديد الكل', 'Select all')}</label><input type="search" id="fw-q" placeholder="${L('بحث بالمارك', 'Search mark')}"></div>` : ''}
    <div class="tbl-wrap"><table class="grid qc-t"><thead><tr><th></th><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>${L('الطول', 'Length')}</th><th>${L('الوزن kg', 'Weight kg')}</th>${ST.map(([, en, ar]) => `<th>${L(ar, en)}</th>`).join('')}</tr></thead><tbody>
    ${items.map(i => `<tr data-iid="${i.id}" data-m="${esc(String(i.mark).toLowerCase())}"><td>${canQC() ? `<input type="checkbox" data-id="${i.id}">` : ''}</td><td class="ltr"><b>${esc(i.mark)}</b>${kind === 'part' ? '' : '-' + (i.piece_no || 1)}</td><td class="ltr">${esc(i.profile || '')}</td><td class="num">${fmt(i.length_mm)}</td><td class="num">${fmt(i.weight_kg, 1)}</td>
      ${ST.map(([k]) => { const q = qcOf(i, k); return `<td>${done(i, k) ? `<span class="pill gray">${L('اتعمل', 'Done')}</span>` : i[k] === 'na' ? '<span class="muted">N/A</span>' : '<span class="muted">—</span>'} ${q ? (q.st === 'ok' ? `<div class="qc-ok">✔ ${esc(shortName(q.by))} <span class="muted">${esc(dtShort(q.at))}</span></div>` : `<div class="qc-rej">✖ ${esc(q.note || '')} — ${esc(shortName(q.by))} <span class="muted">${esc(dtShort(q.at))}</span></div>`) : done(i, k) ? '<div class="qc-p">QC …</div>' : ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
  $$('[data-qk]', el).forEach(a => a.onclick = () => qcProject(pno, el, a.dataset.qk));
  if (!canQC()) return;
  const all = $('#fw-all', el); all.onchange = () => $$('tbody tr', el).filter(tr => tr.style.display !== 'none').forEach(tr => { const c = $('input[data-id]', tr); if (c) c.checked = all.checked; });
  $$('[data-qv]', el).forEach(b => b.onclick = async () => { const ids = $$('input[data-id]:checked', el).map(x => Number(x.dataset.id)); if (!ids.length) return toast(L('حدد قطع', 'Select pieces'), true);
    const k = $('#qc-s', el).value, sel = items.filter(i => ids.includes(i.id)), notDone = sel.filter(i => !done(i, k));
    if (notDone.length) return toast(`${notDone.length} ${L('قطعة المرحلة دي لسه ماتعملتش في الإنتاج', 'pieces have not done this stage in production yet')}`, true);
    // the check form: note (required on reject) + photos of the problem; date and time are set automatically
    const form = await qcCheckForm(b.dataset.qv, sel, k); if (!form) return; const note = form.note || null;
    if (k === 'ship' && b.dataset.qv === 'ok' && !(await mySign())) return;   // 2.16: QC signs the delivery note electronically
    const rec = { st: b.dataset.qv, by: myName(), at: new Date().toISOString(), note, ...(form.inspector ? { inspector: form.inspector } : {}) };
    let photos = []; try { for (const f of form.files) photos.push(await putFile(pno, 'qa', `QC_${k}_${today()}_${f.name}`, f)); } catch (e) { return fail(e); }
    if (photos.length) rec.photos = photos.length;
    try { for (const i of sel) { const qc = { ...(i.qc || {}), [k]: rec }; const patch = { qc, updated_at: new Date().toISOString() };
        if (rec.st === 'rej') { if (k === 'cut') Object.assign(patch, { cut: false, cut_at: null }); else if (k === 'ship') Object.assign(patch, { ready_ship: false, ready_at: null, location: 'factory' }); else Object.assign(patch, { [k]: 'no', [k + '_at']: null }); }
        const { error } = await S.sb.from('fab_items').update(patch).eq('id', i.id); if (error) throw error; }
      // the permanent record of every check (the item keeps only the latest one)
      const hist = sel.map(i => ({ item_id: i.id, project_no: pno, mark: i.mark, piece_no: i.piece_no || null, kind: i.kind || kind, stage: k, result: rec.st, note, photos, checked_by: S.user.id, checked_by_name: myName(), checked_at: rec.at, ...(form.inspector ? { inspector: form.inspector } : {}) }));
      for (let x = 0; x < hist.length; x += 300) { const { error } = await S.sb.from('qc_checks').insert(hist.slice(x, x + 300)); if (error) throw error; }
      const lbl = L(QC_ST.find(x => x[0] === k)[2], QC_ST.find(x => x[0] === k)[1]);
      await logEvent({ pcode: pno }, 'note', `QC ${lbl}: ${rec.st === 'ok' ? 'OK' : 'Reject — ' + note} — ${sel.length} ${L('قطعة', 'pcs')} (${myName()})`);
      if (rec.st === 'rej') await notify(['fabrication', 'dept:fabrication'], `✖ QC ${pno}: ${sel.length} ${L('قطعة مرفوضة', 'pieces rejected')} (${lbl}) — ${note} — ${L('اعمل الشغل تاني', 'rework them')}`, { project_no: pno, kind: 'fab' });
      toast('✔'); qcProject(pno, el, kind); } catch (e) { fail(e); } });
}

// ── from r14.js ──
function qcCheckForm(st, sel, k) {
  return new Promise(res => {
    const lbl = (QC_ST.find(x => x[0] === k) || [k, k, k]);
    const m = modal({ title: `${st === 'ok' ? '✔ QC OK' : '✖ QC Reject'} — ${L(lbl[2], lbl[1])} — ${sel.length} ${L('قطعة', 'pcs')}`,
      body: `${qcNameField('qf-by', L('مين من الجودة فحص واستلم', 'Who in Quality checked and received'))}<p class="ltr muted">${esc(sel.slice(0, 12).map(i => i.mark + (i.kind === 'part' ? '' : '-' + (i.piece_no || 1))).join('، '))}${sel.length > 12 ? ' …' : ''}</p>
        <div class="field"><label>${st === 'rej' ? L('المشكلة / سبب الرفض *', 'Problem / reject reason *') : L('ملاحظة (اختياري)', 'Note (optional)')}</label><textarea id="qf-n" rows="3"></textarea></div>
        <div class="field"><label>📷 ${L('صور (اختياري)', 'Photos (optional)')}</label><input type="file" id="qf-f" accept="image/*" multiple capture="environment"><div id="qf-pv" class="qc-thumbs"></div></div>
        <div class="muted" style="font-size:12px">🕘 ${L('التاريخ والوقت بيتسجلوا أوتوماتيك', 'Date and time are recorded automatically')}: <span class="num">${esc(dtShort(new Date().toISOString()))}</span> — ${esc(myName())}</div>`,
      foot: `<button class="btn ${st === 'ok' ? 'green' : 'red'}" id="qf-ok">${st === 'ok' ? '✔ QC OK' : '✖ Reject'}</button>` });
    let done = false; const fin = v => { if (done) return; done = true; res(v); };
    $('#qf-f', m.el).onchange = e => { $('#qf-pv', m.el).innerHTML = [...e.target.files].map(f => `<img src="${URL.createObjectURL(f)}">`).join(''); };
    qcNameBind(m.el);
    $('#qf-ok', m.el).onclick = () => { const inspector = qcNameGet(m.el, 'qf-by'); if (inspector === null) return; const note = $('#qf-n', m.el).value.trim(); if (st === 'rej' && !note) return toast(L('اكتب المشكلة', 'Describe the problem'), true);
      const files = [...$('#qf-f', m.el).files]; m.close(); fin({ note, files, inspector }); };
    new MutationObserver((_, o) => { if (!document.body.contains(m.el)) { o.disconnect(); fin(null); } }).observe(document.body, { childList: true, subtree: true });
  });
}

/* ── QC — gates, stage order, item history, QA document types ── */

// ── from r4b.js ──
async function qaBar(pno) {
  const docs = await fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', pno).order('id')).catch(() => []); if (!docs.length) return '';
  const last = Object.values(qaLast(docs)).filter(d => d.status !== 'not_needed');
  const fin = last.find(d => d.kind === 'finishing')?.finishing;
  return `<div class="qa-bar"><b>🧪 QA/QC</b>${last.map(d => `<span class="pill ${QA_ST[d.status][1]}" data-qad="${d.id}" style="cursor:pointer">${esc(QA_KINDS[d.kind]?.[0].split(' —')[0] || d.kind)} Rev${d.rev}: ${esc(QA_ST[d.status][0])}</span>`).join('')}
    ${fin ? `<span class="muted">${esc(fin.system === 'galvanizing' ? 'Galvanizing' : 'Painting')} ${esc(fin.type || '')}${fin.total_dft ? ' — DFT ' + esc(fin.total_dft) + ' µm' : ''}</span>` : ''}</div>`;
}

// ── from r10.js ──
async function loadQaTypes() { try { const ts = await fetchAll(() => S.sb.from('qa_doc_types').select('*').order('created_at')); ts.forEach(t => { QA_KINDS[t.key] = [t.en, t.ar || t.en]; }); } catch (e) { /* */ } }
loadQaTypes();
function qaPicker(pno, last, after, { start = false } = {}) {
  const m = modal({ title: start ? L('ابدأ QA — المستندات المطلوبة', 'Start QA — required documents') : L('المستندات المطلوبة للمشروع', 'Documents required for the project'), body: `
    ${start ? `<label class="chk"><input type="radio" name="qp-m" value="pick" checked> ${L('أنا هحدد المستندات', 'I choose the documents')}</label> <label class="chk"><input type="radio" name="qp-m" value="self"> ✋ Check by yourself — ${L('مدير الجودة يحدد بنفسه', 'the QA manager decides')}</label><hr>` : ''}
    <div id="qp-l">${Object.keys(QA_KINDS).map(k => `<div><label class="chk"><input type="checkbox" data-k="${esc(k)}" ${last[k] && last[k].status !== 'not_needed' ? 'checked' : ''}> ${esc(qaLabel(k))}</label></div>`).join('')}</div>
    <div class="form-grid" style="margin-top:8px"><div class="field"><label>${L('نوع مستند جديد (إنجليزي)', 'New document type (English)')}</label><input id="qp-en" class="ltr"></div><div class="field"><label>${L('بالعربي', 'Arabic')}</label><input id="qp-ar"></div></div>
    <button class="btn ghost sm" id="qp-add">+ ${L('ضيف النوع (بيتحفظ للمشاريع الجاية)', 'Add the type (kept for future projects)')}</button>`,
    foot: `<button class="btn green" id="qp-ok">${start ? '▶ ' + L('ابدأ وبلّغ مدير الجودة', 'Start and notify QA') : L('حفظ', 'Save')}</button>` });
  const self = () => start && $('input[name=qp-m]:checked', m.el)?.value === 'self';
  $$('input[name=qp-m]', m.el).forEach(x => x.onchange = () => { $('#qp-l', m.el).style.opacity = self() ? .4 : 1; });
  $('#qp-add', m.el).onclick = async () => { const en = $('#qp-en', m.el).value.trim(), ar = $('#qp-ar', m.el).value.trim(); if (!en) return toast(L('اكتب اسم النوع', 'Enter the type name'), true);
    const key = 'c_' + en.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30); if (QA_KINDS[key]) return toast(L('النوع موجود', 'Already exists'), true);
    const { error } = await S.sb.from('qa_doc_types').insert({ key, en, ar: ar || null, created_by_name: myName() }); if (error) return fail(error);
    QA_KINDS[key] = [en, ar || en]; $('#qp-l', m.el).insertAdjacentHTML('beforeend', `<div><label class="chk"><input type="checkbox" data-k="${esc(key)}" checked> ${esc(qaLabel(key))}</label></div>`); $('#qp-en', m.el).value = $('#qp-ar', m.el).value = ''; };
  $('#qp-ok', m.el).onclick = async () => { try {
      if (start) { const { error } = await S.sb.from('projects').update({ qa_started_at: new Date().toISOString(), qa_self: self() }).eq('project_no', pno); if (error) throw error; await logEvent({ pcode: pno }, 'qa:started', self() ? 'check by yourself' : ''); }
      if (!self()) for (const x of $$('[data-k]', m.el)) { const k = x.dataset.k, d = last[k];
        if (x.checked && !d) await S.sb.from('qa_docs').insert({ project_no: pno, kind: k, rev: 0, status: 'required' });
        else if (x.checked && d?.status === 'not_needed') await S.sb.from('qa_docs').update({ status: 'required' }).eq('id', d.id);
        else if (!x.checked && d && ['required', 'in_progress'].includes(d.status)) await S.sb.from('qa_docs').update({ status: 'not_needed' }).eq('id', d.id); }
      if (start) await notify('qa', `🧪 ${pno} — ${pname(pno)}: ${self() ? L('مدير المشروع بدأ الجودة وقال: Check by yourself — حدد المستندات المطلوبة بنفسك', 'the PM started QA/QC: check by yourself — choose the required documents') : L('مدير المشروع بدأ الجودة وحدد المستندات المطلوبة', 'the PM started QA/QC and chose the required documents')}`, { project_no: pno, kind: 'qa' });
      m.close(); refreshInbox(); after(); } catch (e) { fail(e); } };
}

// ── from r12.js ──
const canQC = () => isAdm() || hasR(['qa']) || ME().dept === 'qa';
const qcOf = (i, k) => (i.qc || {})[k] || null;
const QC_PREV = { st_weld: 'st_fab', st_blast: 'st_weld', st_paint: 'st_blast' };
function qcBlocked(i, k) { let p = QC_PREV[k]; while (p && i[p] === 'na') p = QC_PREV[p]; if (!p) return null; if (i[p] !== 'yes') return null; const q = qcOf(i, p); return q?.st === 'ok' ? null : p; }

// ── from r14.js ──
const QC_STAGE_ORDER = [['cut', 'Cutting', 'القص'], ['st_fab', 'Fabrication', 'التجميع'], ['st_weld', 'Welding', 'اللحام'], ['st_blast', 'Sand Blasting', 'الساند بلاست'], ['st_paint', 'Painting', 'الدهان'], ['ship', 'Before shipping', 'قبل الشحن']];
async function itemHistory(id) {
  const { data: i } = await S.sb.from('fab_items').select('*').eq('id', id).maybeSingle(); if (!i) return toast(L('القطعة مش موجودة', 'Item not found'), true);
  const [checks, work, dn] = await Promise.all([
    fetchAll(() => S.sb.from('qc_checks').select('*').eq('item_id', id).order('checked_at')).catch(() => []),
    fetchAll(() => S.sb.from('stage_work').select('stage,person_name,role,hours,work_date').eq('item_id', id)).catch(() => []),
    i.dn_id ? S.sb.from('delivery_notes').select('*').eq('id', i.dn_id).maybeSingle().then(r => r.data, () => null) : null]);
  const tag = i.mark + (i.kind === 'part' ? '' : '-' + (i.piece_no || 1));
  const stages = QC_STAGE_ORDER.filter(([k]) => i.kind === 'part' ? k === 'cut' : k !== 'cut');
  const doneOf = k => k === 'cut' ? (i.cut ? i.cut_at || true : null) : k === 'ship' ? (i.ready_ship ? i.ready_at || true : null) : (i[k] === 'yes' ? i[k + '_at'] || true : i[k] === 'na' ? 'na' : null);
  const rows = stages.map(([k, en, ar]) => { const d = doneOf(k), ws = work.filter(w => w.stage === k), cs = checks.filter(c => c.stage === k), last = cs[cs.length - 1];
    const state = d === 'na' ? '<span class="muted">N/A</span>' : last ? (last.result === 'ok' ? '<span class="pill in">QC ✔</span>' : '<span class="pill out">✖ ' + L('مرفوضة', 'Rejected') + '</span>') : d ? '<span class="pill ret">' + L('مستنية QC', 'Waiting QC') + '</span>' : '<span class="muted">—</span>';
    return `<div class="ih-st"><div class="ih-h"><b>${L(ar, en)}</b> ${state}${d && d !== 'na' && d !== true ? ` <span class="muted num">${L('اتعمل', 'done')} ${esc(String(d).slice(0, 10))}</span>` : ''}
        ${ws.length ? `<span class="muted"> — ${esc([...new Set(ws.map(w => w.person_name))].join('، '))} · ${fmt(ws.reduce((a, w) => a + nz(w.hours), 0), 1)}h</span>` : ''}</div>
      ${cs.length ? `<div class="ih-cs">${cs.map((c, n) => `<div class="ih-c ${c.result}"><span class="num">${n + 1}.</span> ${c.result === 'ok' ? '✔ OK' : '✖ Reject'} — <span class="num">${esc(dtShort(c.checked_at))}</span> — ${esc(c.inspector ? c.inspector + ' (' + L('سجّلها', 'recorded by') + ' ' + (c.checked_by_name || '') + ')' : c.checked_by_name || '')}
          ${c.note ? `<div>${esc(c.note)}</div>` : ''}${(c.photos || []).length ? `<div class="qc-thumbs">${c.photos.map(p => `<img data-ph="${esc(p)}" alt="📷" title="${L('دوس للتكبير', 'click to enlarge')}">`).join('')}</div>` : ''}</div>`).join('')}</div>` : ''}</div>`; }).join('');
  const ship = dn ? `<div class="ih-st"><div class="ih-h"><b>🚚 ${L('الشحن', 'Shipping')}</b> <span class="pill in">DN ${esc(dn.dn_no || '')}</span> <span class="muted">${esc(dn.truck_no || '')} — ${esc(dn.driver_name || '')} — <span class="num">${esc(dtShort(dn.issued_at || dn.created_at))}</span>${(dn.received_at || dn.recv_at) ? ` — ${L('اتستلمت في الموقع', 'received at site')} <span class="num">${esc(dtShort(dn.received_at || dn.recv_at))}</span>` : ''}</span></div></div>` : '';
  const m = modal({ wide: true, title: `🕘 ${L('سجل القطعة', 'Item history')} — ${i.project_no} — ${tag}`,
    body: `<div class="form-grid ro"><div><label>Mark</label><b class="ltr">${esc(tag)}</b></div><div><label>${L('القطاع', 'Profile')}</label><span class="ltr">${esc(i.profile || '')}</span></div><div><label>${L('الطول', 'Length')}</label>${fmt(i.length_mm)} mm</div><div><label>${L('الوزن', 'Weight')}</label>${fmt(i.weight_kg, 1)} kg</div>
      <div><label>${L('عدد فحوصات QC', 'QC checks')}</label>${checks.length} (${checks.filter(c => c.result === 'rej').length} ${L('رفض', 'rejected')})</div><div><label>${L('المكان', 'Location')}</label>${esc(i.location || 'factory')}</div></div>
      <div class="ih">${rows}${ship}</div>${!checks.length && Object.keys(i.qc || {}).length ? `<p class="muted">${L('الفحوصات القديمة قبل التحديث ده محفوظ منها آخر نتيجة بس.', 'Checks before this update kept only their latest result.')}</p>` : ''}` });
  $$('[data-ph]', m.el).forEach(async img => { try { const { blob } = await getBlob(img.dataset.ph); img.src = URL.createObjectURL(blob); img.onclick = () => modal({ wide: true, title: '📷 ' + tag, body: `<img src="${img.src}" style="max-width:100%">` }); } catch (e) { img.alt = '⚠'; } });
}
