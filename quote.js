/* RAFCO ERP — built-in RAFCO Word quotation (same template, constants and variables) + RAFCO AI spec extraction */
'use strict';

const loadScript = src => new Promise((res, rej) => {
  if (document.querySelector(`script[data-lz="${src}"]`)) return res();
  const s = document.createElement('script'); s.src = src; s.dataset.lz = src; s.onload = res; s.onerror = () => rej(new Error('تعذر تحميل ' + src)); document.head.appendChild(s);
});
// 2.23.2: the 3.5 MB quotation template is not inside every update any more — loaded on demand from the
// app-updates bucket (assets/qt-<hash>/) and kept in IndexedDB, so it downloads once per template change.
window.assetUrl = p => {
  const sb = typeof S !== 'undefined' && S.sb;
  if (sb) return sb.storage.from('app-updates').getPublicUrl(p).data.publicUrl;
  throw new Error('assetUrl: not connected');
};
const assetDb = () => new Promise((res, rej) => { const q = indexedDB.open('rafco-assets', 1); q.onupgradeneeded = () => q.result.createObjectStore('a'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const assetGet = async k => { try { const db = await assetDb(); return await new Promise(r => { const g = db.transaction('a').objectStore('a').get(k); g.onsuccess = () => r(g.result); g.onerror = () => r(undefined); }); } catch (e) { return undefined; } };
const assetPut = async (k, v, prefix) => { try { const db = await assetDb(); await new Promise(r => { const t = db.transaction('a', 'readwrite'), st = t.objectStore('a');
  if (prefix) { const c = st.openCursor(); c.onsuccess = () => { const cur = c.result; if (!cur) return; if (String(cur.key).startsWith(prefix) && cur.key !== k) cur.delete(); cur.continue(); }; }
  st.put(v, k); t.oncomplete = r; t.onerror = r; }); } catch (e) { /* cache is optional */ } };
const qtFromText = t => { const a = t.indexOf('"'), b = t.lastIndexOf('"'); return a >= 0 && b > a ? t.slice(a + 1, b) : ''; };
let QT_LOADING = null;
async function loadQuoteTemplate() {
  if (window.QUOTE_TEMPLATE_B64) return;
  if (QT_LOADING) return QT_LOADING;
  return (QT_LOADING = (async () => {
    const RA = window.REMOTE_ASSETS;
    if (RA && RA.qt) {
      const key = 'qt:' + RA.qtH;
      let t = await assetGet(key);
      if (!t) {
        try {
          const r = await fetch(assetUrl(RA.qt + '/quote_template.js'));
          if (!r.ok) throw new Error('HTTP ' + r.status);
          t = await r.text();
          if (crypto.subtle) { const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, '0')).join(''); if (h !== RA.qtH) throw new Error('checksum'); }
          await assetPut(key, t, 'qt:');
        } catch (e) { t = null; console.warn('quote template download', e); }
      }
      if (t) { window.QUOTE_TEMPLATE_B64 = qtFromText(t); if (window.QUOTE_TEMPLATE_B64) return; }
    }
    await loadScript('quote_template.js');   // web build / first installer still carry the file
    if (!window.QUOTE_TEMPLATE_B64) throw new Error('تعذر تحميل قالب الكوتيشن — اتأكد من النت وجرب تاني');
  })().finally(() => { QT_LOADING = null; }));
}
const needQuoteLibs = () => Promise.all([loadScript('pizzip.min.js'), loadScript('docxtemplater.min.js'), loadQuoteTemplate()]);

// ---------------- constants of the RAFCO quotation (from the issued quotations) ----------------
const QT_NOTES = [
  'All dimensions provided according to RFQ.',
  'The above contract price is by Lumpsum & SQM based on the received BOQ.',
  'Method of Assembling the plates will be determined with the client after the acceptance of the quotation.',
  'All provided prices above are on Lumpsum & SQM basis, according to the received drawings, any additional work not indicated required variation.',
  '3rd parties tests & inspections are out of price estimation, “RAFCO” committed to factory ITP and provided MTC’s & data sheet submitted by suppliers ONLY.',
  'All surveying works will be done by RAFCO.',
  'Transportation included.',
  'Unloading at site is your scope.',
  'Electricity at the site must be provided by your side.',
  'Cancellation Clause: 80% of total order value if cancelled after fabrication.',
  "Any dispute between Client's P.O and RAFCO Quotation shall be solved based on RAFCO quotation's terms & conditions, otherwise variation is required.",
  'Default Ral for sheeting panels is 9003, any change of colour requires a variation.',
  'Sandwich panel thickness is 50 mm.',
  "Steel colour is as per the client's choice, with no effect on the price.",
  'Seismic loads are considered in the design.',
  'Erection equipment (cranes and manlifts) is provided by RAFCO within the price. Scaffolding is by the client.'
];
const QT_PAYMENT = ['Fabrication Amount: 50% advance payment with PO, 50% upon material readiness at factory before delivery.',
  'Erection Amount: 50% upon erection start, 50% upon erection completion.', 'All payments may be partial.'];
const QT_DEF = {
  scope_title: 'DESIGN, DETAILING, FABRICATION, SUPPLY & ERECTION OF', finish_cold: 'Cold formed galvanized.', finish_main: '1 coat primer.',
  supply_days: '20-30 Working days', supply_period: '20-30 working days from PO issuing, shop drawing approval and second payment.',
  erection_period: '15-20 working days, from readiness material delivery & MIR approval.',
  validity: '7 days (because of the current Geopolitical circumstances, all prices will be reviewed once P.O will be issued)'
};
const QT_BLD = {
  frame_type: 'Clear Span', frames_types: '1', remarks_params: 'All Base Connection will be Pinned', roof_slope: '1:10', min_thk: 'Web: 4.00 mm\nFlange: 5.00 mm', remarks2: '',
  dead_load: 'Self-weight', collateral: '0.15', live_load: '0.60', seismic: 'As per SBC 301-2018', wind: '46*', other_loads: '**',
  loads_remarks: '*-3 Sec. Gust Wind Speed (Exposure B)\n**Temperature Load +30 (max.) and -30(min.) degree Celsius',
  few_len: 'Full', few_h: 'Full', few_desc: 'Sandwich panel', bew_len: 'Full', bew_h: 'Full', bew_desc: 'Sandwich panel',
  rsw_len: 'Full', rsw_h: 'Full', rsw_desc: 'Sandwich panel', lsw_len: 'Full', lsw_h: 'Full', lsw_desc: 'Sandwich panel',
  roof_panel: 'Sandwich panel', roof_thk: '0.40', roof_ral: '9003', roof_ins: 'PIR', roof_ins_thk: '50',
  wall_panel: 'Sandwich panel', wall_thk: '0.40', wall_ral: '9003', wall_ins: 'PIR', wall_ins_thk: '50', panel_remarks: ''
};
// building description table (RAFCO standard) — [key, label, optional]
const n2 = v => Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mm = m => (m === null || m === undefined || m === '' || isNaN(Number(m))) ? '' : Math.round(Number(m) * 1000).toLocaleString('en-US') + ' O/O';
const revS = n => String(n).padStart(2, '0');
const dotDate = d => { const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}.${m}.${y}`; };


// flat roof / wall areas from the building geometry (m²): roof = W × L / cos(slope), walls = 2 (W + L) × H
function qtAreas(buildings, ests) {
  let roof = 0, wall = 0; const nm = v => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
  for (const b of buildings) { const e = (ests || []).find(x => x.building === b.name)?.results || {};
    const W = (nm(b.width) || nz(e.width) * 1000) / 1000, Ln = (nm(b.length) || nz(e.length) * 1000) / 1000, H = (nm(b.eave_height) || nz(e.height) * 1000) / 1000;
    const sm = String(b.roof_slope || '1:10').match(/1\s*:\s*([\d.]+)/), sl = sm ? 1 / Number(sm[1]) : 0.1;
    roof += nz(e.roof_m2) || W * Ln * Math.sqrt(1 + sl * sl); wall += nz(e.wall_m2) || 2 * (W + Ln) * H + W * W * sl / 2; }
  return { roof, wall };
}
// ---------------- prefill a new revision ----------------
function buildQuoteDraft(r, client, blds, ests, prev, rev) {
  if (prev) return { ...JSON.parse(JSON.stringify(prev.data)), rev: revS(rev), date: dotDate(today()) };
  const names = [...new Set(ests.map(e => e.building).concat(blds.map(b => b.name)))];
  const buildings = names.map(nm => {
    const b = blds.find(x => x.name === nm) || {}, e = ests.find(x => x.building === nm)?.results || {};
    return { ...QT_BLD, name: nm, frame_type: b.frame_type || QT_BLD.frame_type, width: mm(b.width || e.width), length: mm(b.length || e.length), eave_height: b.eave_height || e.height ? Math.round((b.eave_height || e.height) * 1000).toLocaleString('en-US') : '',
      width_module: b.spans || '', bay_spacing: b.bay_spacing || '', roof_slope: b.roof_slope || QT_BLD.roof_slope,
      dead_load: b.dead_load || QT_BLD.dead_load, live_load: b.live_load || QT_BLD.live_load, collateral: b.collateral || QT_BLD.collateral, wind: b.wind_speed || QT_BLD.wind,
      few_desc: b.end_walls || QT_BLD.few_desc, bew_desc: b.end_walls || QT_BLD.bew_desc, rsw_desc: b.side_walls || QT_BLD.rsw_desc, lsw_desc: b.side_walls || QT_BLD.lsw_desc,
      roof_panel: e.roof_type ? String(e.roof_type) : QT_BLD.roof_panel, wall_panel: e.wall_type ? String(e.wall_type) : QT_BLD.wall_panel };
  });
  // price lines from the built-in estimate (same lines as RAFCO's quotations)
  const sum = k => ests.reduce((a, e) => a + nz(e.results?.[k]?.total), 0), q = k => ests.reduce((a, e) => a + nz(e.results?.[k]?.qty), 0);
  const area = ests.reduce((a, e) => a + nz(e.results?.area), 0);
  const geo = buildings.map(b => `${b.name}:\n(Length = ${b.length.replace(' O/O', '')} mm o/o,\nWidth = ${b.width.replace(' O/O', '')} mm o/o,\nEave Height = ${b.eave_height} mm).`).join('\n');
  const items = [];
  const supply = sum('supply') + sum('deck');
  items.push({ desc: `Fabrication, supply for: -\n- Pre-engineered Building as above mentioned.\n1. Building Geometry:\n${geo}\nThe design is in our scope, and the detailing will be ready for fabrication by us.${area ? `\nTotal Area = ${fmt(area, 1)} m2` : ''}`, unit: 'No.', qty: 1, unit_price: supply, amount: supply });
  if (sum('erection')) items.push({ desc: 'Erection', unit: 'No.', qty: 1, unit_price: sum('erection'), amount: sum('erection') });
  { const A = qtAreas(buildings, ests), rq = Math.round(q('roof') || A.roof), wq = Math.round(q('wall') || A.wall), ru = q('roof') ? sum('roof') / q('roof') : 0, wu = q('wall') ? sum('wall') / q('wall') : 0;
    const spec = (p, t, i, it) => [p || 'Sandwich panel', t && t !== '--' ? t + ' mm skin' : '', i && i !== '--' ? (it ? it + ' mm ' : '') + i + ' insulation' : ''].filter(Boolean).join(', ');
    const b0 = buildings[0] || {};
    items.push({ desc: `Roof to be covered with ${/corrug/i.test(b0.roof_panel || '') ? 'Corrugated sheet' : 'Sandwich Panel'} (${spec(b0.roof_panel, b0.roof_thk, b0.roof_ins, b0.roof_ins_thk)}) with accessories, gutter, and downspouts for all Buildings.`, unit: 'M2', qty: rq, unit_price: ru, amount: rq * ru, _k: 'roof' });
    items.push({ desc: `Walls to be covered with ${/corrug/i.test(b0.wall_panel || '') ? 'Corrugated sheet' : 'Sandwich Panel'} (${spec(b0.wall_panel, b0.wall_thk, b0.wall_ins, b0.wall_ins_thk)}) with accessories.`, unit: 'M2', qty: wq, unit_price: wu, amount: wq * wu, _k: 'wall' }); }
  const D0 = {
    ...QT_DEF, ref: (r.pcode || r.job_no), project_title: r.project_name || '', rev: revS(rev), date: dotDate(today()), client: client.name || '', attn: client.contact_person || '',
    location: r.location || '', scope_subtitle: (r.scope || 'PEB') + (r.project_name ? ' - ' + r.project_name : ''),
    buildings, mezz: [], ladders: [], fascia: [], fascia_remarks: '', items, notes: QT_NOTES.slice(), payment: QT_PAYMENT.slice()
  };
  return applyCharter(D0, r);
}
// the Project Charter Sales filled → quotation texts
function applyCharter(D, r) {
  const C = r.charter; if (!C || !C.buildings) return D;
  const sc = C.scope || {};
  const parts = [sc.design && 'DESIGN', sc.shop && 'DETAILING', sc.fabrication && 'FABRICATION', (sc.delivery || sc.purchasing) && 'SUPPLY', sc.installation && 'ERECTION'].filter(Boolean);
  if (parts.length) D.scope_title = (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' & ' + parts[parts.length - 1] : parts[0]) + ' OF';
  if (C.painting) D.finish_main = C.painting.split('\n').map(x => x.trim()).filter(x => x && !/^touch-up/i.test(x)).join(' ');
  const num = v => { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return n ? Math.round(n > 300 ? n : n * 1000).toLocaleString('en-US') : ''; };
  const real = v => v && !/^as per drawing$/i.test(String(v).trim());
  for (const cb of C.buildings) {
    let b = D.buildings.find(x => x.name === cb.name); if (!b) { b = { ...QT_BLD, name: cb.name }; D.buildings.push(b); }
    if (num(cb.width)) b.width = num(cb.width) + ' O/O'; if (num(cb.length)) b.length = num(cb.length) + ' O/O'; if (num(cb.eave_height)) b.eave_height = num(cb.eave_height);
    for (const [k, t] of [['main_frames', 'frame_type'], ['width_module', 'width_module'], ['bay_spacing', 'bay_spacing'], ['roof_slope', 'roof_slope']]) if (cb[k]) b[t] = cb[k];
    if (cb.roof_cladding) b.roof_panel = cb.roof_cladding;
    if (C.wp && !C.wp.wall) { for (const k of ['wall_panel', 'wall_thk', 'wall_ral', 'wall_ins', 'wall_ins_thk']) b[k] = '--'; for (const w of ['few', 'bew', 'rsw', 'lsw']) b[w + '_desc'] = 'Open / by others'; }
    else if (cb.wall_cladding) { b.wall_panel = cb.wall_cladding; for (const w of ['few', 'bew', 'rsw', 'lsw']) b[w + '_desc'] = /sandwich/i.test(cb.wall_cladding) ? 'Sandwich panel' : cb.wall_cladding; }
    if (C.wp && !C.wp.roof) for (const k of ['roof_panel', 'roof_thk', 'roof_ral', 'roof_ins', 'roof_ins_thk']) b[k] = '--';
    if (real(cb.int_bracing) || real(cb.ext_bracing)) b.remarks2 = [real(cb.int_bracing) && 'Internal bracing: ' + cb.int_bracing, real(cb.ext_bracing) && 'External bracing: ' + cb.ext_bracing].filter(Boolean).join('; ');
  }
  if (!sc.installation) { D.items = D.items.filter(i => !/^erection$/i.test(i.desc)); D.erection_period = 'Not included'; }
  if (C.wp && !C.wp.roof) D.items = D.items.filter(i => !/^roof to be covered/i.test(i.desc));
  if (C.wp && !C.wp.wall) D.items = D.items.filter(i => !/^walls to be covered/i.test(i.desc));
  return D;
}

// ---------------- quotations tab ----------------
async function tabWordQuotes(B, r, blds, legacy) {
  const ed = ['engineering', 'admin'].includes(estRole());
  const [docs, ests] = await Promise.all([fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false })),
    fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', r.id).order('building'))]);
  const next = docs.length ? docs[0].rev + 1 : 0;
  B.innerHTML = `${ed ? `<div style="margin-bottom:10px;display:flex;gap:8px;align-items:center"><button class="btn green" id="wq-new">+ عرض سعر Word — Rev${revS(next)}</button>
      <span class="muted">${docs.length ? 'الريفيجن الجديد بيبدأ من آخر عرض' : 'العرض بيتملي من الاستيميشن والمباني وثوابت عروض رافكو'}</span></div>` : ''}
    <div id="wq-grid"></div>${legacy.length ? '<h3 class="sec">عروض قديمة (PDF)</h3><div id="wq-legacy"></div>' : ''}`;
  grid($('#wq-grid', B), { footer: false, rows: docs, onRow: d => editQuote(r, blds, ests, d),
    cols: [{ key: 'rev', label: 'Rev', f: d => `<b class="ltr">Rev${revS(d.rev)}</b>` }, { key: 'updated_at', label: 'التاريخ', f: d => `<span class="num">${esc(String(d.updated_at || d.created_at || '').slice(0, 10))}</span>` },
      { key: 'attn', label: 'Attn', f: d => esc(d.data?.attn || '') }, { key: 'total', label: 'قبل الضريبة', num: true },
      { key: 'status', label: 'الحالة', f: d => `<span class="pill ${d.status === 'accepted' ? 'in' : d.status === 'rejected' ? 'out' : 'gray'}">${esc(Q_ST[d.status] || d.status)}</span>` },
      { key: 'released_at', label: 'الإصدار', f: d => d.released_at ? `<span class="pill in">صدر ${esc(String(d.released_at).slice(0, 10))}</span>` : '<span class="pill ret">مسودة</span>' },
      { key: 'pdf_path', label: 'الملف', f: d => d.pdf_path || d.docx_path ? `<span class="link" data-qf="${d.id}">${d.pdf_path ? 'PDF' : 'Word'}</span>${drvA(d.pdf_path || d.docx_path)}` : '' }] });
  $$('[data-qf]', B).forEach(a => a.onclick = ev => { ev.stopPropagation(); const d = docs.find(x => String(x.id) === a.dataset.qf); downloadPath(d.pdf_path || d.docx_path); });
  if (legacy.length) grid($('#wq-legacy', B), { footer: false, rows: legacy, onRow: q => quoteActions(r, q),
    cols: [{ key: 'rev', label: 'Rev', f: q => `<span class="ltr">Rev${revS(q.rev)}</span>` }, { key: 'quote_date', label: 'التاريخ' }, { key: 'total', label: 'الإجمالي شامل الضريبة', num: true }] });
  if (ed) $('#wq-new', B).onclick = () => editQuote(r, blds, ests, null, docs[0], next);
  if (S._openQuoteDraft === r.id && docs[0]) { S._openQuoteDraft = null; editQuote(r, blds, ests, docs[0]); }
}

// ---------------- the editor ----------------
async function editQuote(r, blds, ests, doc, prev, rev) {
  const ed = ['sales', 'engineering', 'admin'].includes(estRole()), rel = ['engineering', 'admin'].includes(estRole());
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const D = doc ? JSON.parse(JSON.stringify(doc.data)) : buildQuoteDraft(r, client, blds, ests, prev, rev);
  const theRev = doc ? doc.rev : rev;
  let bi = 0;
  const B = $('#w-body');
  const inp = (path, v, opt = {}) => opt.area ? `<textarea data-p="${path}" rows="${opt.rows || 2}" class="ltr" ${ed ? '' : 'disabled'}>${esc(v ?? '')}</textarea>` : `<input data-p="${path}" class="ltr" value="${esc(v ?? '')}" ${ed ? '' : 'disabled'}>`;
  const H = [['ref', 'Ref (Job No.)'], ['rev', 'Rev'], ['date', 'Date'], ['client', 'Client'], ['attn', 'Attn', 1], ['project_title', 'Project', 1], ['location', 'Location'],
    ['scope_title', 'Scope title'], ['scope_subtitle', 'Scope subtitle'], ['finish_cold', 'Finishing — cold formed'], ['finish_main', 'Finishing — main members'],
    ['supply_days', 'Supply period (Section 4)'], ['supply_period', 'Fabrication & Supply time'], ['erection_period', 'Erection time'], ['validity', 'Validity']];
  function totals() { const t = hal(D.items.reduce((a, i) => a + nz(i.amount), 0)), v = hal(t * 0.15); return { t, v, g: hal(t + v) }; }
  function draw() {
    const T = totals(), b = D.buildings[bi];
    B.innerHTML = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
        <span class="link" id="qe-back">→ عروض الأسعار</span><h3 style="margin:0" class="ltr">RAFCO_Quotation_${esc((r.pcode || r.job_no))} — Rev${esc(D.rev)}</h3><div class="grow"></div>
        <button class="btn ghost" id="qe-prev">👁 Preview</button>${ed ? '<button class="btn ai" id="qe-chk" title="RAFCO AI يقارن مواصفاتك بملفات العميل">✨ Check specs by RAFCO AI</button><button class="btn ghost" id="qe-save">حفظ مسودة</button><button class="btn ghost" id="qe-word">تحميل Word</button>' : '<button class="btn ghost" id="qe-word">تحميل Word</button>'}
        ${rel ? `<button class="btn green" id="qe-rel">📄 ${window.desktop?.docxToPdf ? 'إصدار الكوتيشن PDF وإرساله للسيلز' : 'إصدار الكوتيشن (Word) وإرساله للسيلز'}</button>` : ''}${doc?.pdf_path ? '<button class="btn ghost" id="qe-pdf">PDF</button>' + drvA(doc?.pdf_path) : ''}
        ${doc && ed ? `<select id="qe-st" class="btn ghost" style="padding:6px">${['draft', 'sent', 'accepted', 'rejected', 'superseded'].map(s => `<option value="${s}" ${doc.status === s ? 'selected' : ''}>${Q_ST[s]}</option>`).join('')}</select>` : ''}
      </div>
      ${D._sq ? sqPointsHtml(D, ed) : ''}<div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">بيانات العرض</h3><div class="form-grid">${H.map(([k, l]) => `<div class="field ${['supply_period', 'erection_period', 'validity', 'scope_title'].includes(k) ? 'span2' : ''}"><label>${l}</label>${inp(k, D[k])}</div>`).join('')}</div></div>
      <div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">10) Building description</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">${D.buildings.map((x, i) => `<button class="btn ${i === bi ? '' : 'ghost'} sm" data-b="${i}">${esc(x.name || '?')}</button>`).join('')}
          ${ed ? '<button class="btn ghost sm" id="qe-badd">+ مبنى</button>' + (D.buildings.length > 1 ? '<button class="btn red sm" id="qe-bdel">حذف المبنى</button>' : '') : ''}</div>
        ${b && typeof qt3dEditorHtml === 'function' ? qt3dEditorHtml(b, ed) : ''}
        ${b ? `<div class="form-grid">${QB_FIELDS.map(([k, l, , area]) => k === '§' ? `<div class="span2" style="grid-column:1/-1"><b>${esc(l)}</b></div>` : `<div class="field ${area ? 'span2' : ''}"><label>${esc(l)}</label>${inp('b.' + k, b[k], { area })}</div>`).join('')}</div>` : ''}
        ${!b && D._sq ? `<div class="field"><label>Section 10 — job without a building: one line each</label>${inp('sq_desc', D.sq_desc, { area: true, rows: 10 })}</div>` : ''}
      </div>
      ${Object.entries(QT_SUB).map(([k, s]) => `<div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">${s.t} ${D[k].length ? '' : '<span class="muted">(مش موجود — مش هيظهر في العرض)</span>'}</h3>
        ${D[k].length ? `<table class="lines"><thead><tr><th>#</th>${s.cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>${D[k].map((row, i) => `<tr><td>${i + 1}</td>${s.cols.map(c => `<td>${inp(`${k}.${i}.${c[0]}`, row[c[0]])}</td>`).join('')}<td>${ed ? `<span class="del-line" data-del="${k}.${i}">✕</span>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
        ${k === 'fascia' && D.fascia.length ? `<div class="field"><label>Fascia remarks</label>${inp('fascia_remarks', D.fascia_remarks)}</div>` : ''}
        ${ed ? `<button class="btn ghost sm" data-add="${k}">+ ${s.t}</button>` : ''}</div>`).join('')}
      <div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">Section 11 — Prices ${ed ? `<select id="qe-mode" style="margin-inline-start:10px"><option value="normal" ${D.price_mode !== 'boq' ? 'selected' : ''}>Normal — my items</option><option value="boq" ${D.price_mode === 'boq' ? 'selected' : ''} ${(r.boq?.items || []).length ? '' : 'disabled'}>BOQ pricing — client items${(r.boq?.items || []).length ? ` (${r.boq.items.length})` : ' (no BOQ)'}</option></select>` : ''}</h3>
        <table class="lines"><thead><tr><th>#</th><th>Description</th><th style="width:70px">Unit</th><th style="width:80px">Qty</th><th style="width:120px">Price / Unit</th><th style="width:130px">Total Price</th><th></th></tr></thead>
        <tbody>${D.items.map((it, i) => `<tr><td>${i + 1}</td><td>${inp(`items.${i}.desc`, it.desc, { area: true, rows: Math.min(10, String(it.desc || '').split('\n').length + 1) })}</td>
          <td>${inp(`items.${i}.unit`, it.unit)}</td><td>${inp(`items.${i}.qty`, it.qty)}</td><td>${inp(`items.${i}.unit_price`, it.unit_price === '' ? '' : Math.round(nz(it.unit_price) * 10000) / 10000)}</td>
          <td class="num"><b data-amt="${i}">${n2(it.amount)}</b></td><td>${ed ? `<span class="del-line" data-del="items.${i}">✕</span>` : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td></td><td>TOTAL (SAR)</td><td></td><td></td><td></td><td class="num" id="qe-t">${n2(T.t)}</td><td></td></tr>
          <tr><td></td><td>Vat 15% (SAR)</td><td></td><td></td><td></td><td class="num" id="qe-v">${n2(T.v)}</td><td></td></tr>
          <tr><td></td><td>Total with Vat 15% (SAR)</td><td></td><td></td><td></td><td class="num" id="qe-g">${n2(T.g)}</td><td></td></tr></tfoot></table>
        <div class="muted ltr" id="qe-w" style="margin:6px 0">Only / ${esc(numWords(T.g))} SAR</div>
        ${ed ? '<button class="btn ghost sm" data-add="items">+ بند</button>' : ''}</div>
      <div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">الملاحظات بعد جدول الأسعار (كل سطر = ملاحظة)</h3>${inp('notes', D.notes.join('\n'), { area: true, rows: 12 })}
        <h3 class="sec">شروط الدفع (كل سطر = بند)</h3>${inp('payment', D.payment.join('\n'), { area: true, rows: 4 })}</div>`;
    wire();
  }
  function setPath(p, v) {
    const ps = p.split('.');
    if (ps[0] === 'b') { D.buildings[bi][ps[1]] = v; return; }
    if (p === 'notes' || p === 'payment') { D[p] = v.split('\n').map(s => s.trim()).filter(Boolean); return; }
    if (ps.length === 1) { D[p] = v; return; }
    const row = D[ps[0]][Number(ps[1])]; row[ps[2]] = v;
    if (ps[0] === 'items' && (ps[2] === 'qty' || ps[2] === 'unit_price')) {
      row.amount = nz(row.qty) * nz(row.unit_price); const el = $(`[data-amt="${ps[1]}"]`, B); if (el) el.textContent = n2(row.amount);
      const T = totals(); $('#qe-t', B).textContent = n2(T.t); $('#qe-v', B).textContent = n2(T.v); $('#qe-g', B).textContent = n2(T.g); $('#qe-w', B).textContent = `Only / ${numWords(T.g)} SAR`;
    }
  }
  function wire() {
    $('#qe-back', B).onclick = () => openRfq(r.id, 'quotes');
    $$('[data-p]', B).forEach(el => el.addEventListener('input', () => setPath(el.dataset.p, el.value)));
    $$('[data-b]', B).forEach(x => x.onclick = () => { bi = Number(x.dataset.b); draw(); });
    $('#qe-word', B).onclick = () => issue();
    $('#qe-prev', B).onclick = () => quotePreview(D, r);
    if (D._sq) sqPointsWire(D, B, () => draw());
    if (typeof chkMarks === 'function') chkMarks(D, B, bi, ed, () => draw());
    if (typeof qt3dWire === 'function') qt3dWire(B, D.buildings[bi], ed, () => draw(), ests);
    const rb = $('#qe-rel', B); if (rb) rb.onclick = () => release();
    const pb = $('#qe-pdf', B); if (pb) pb.onclick = () => downloadPath(doc.pdf_path);
    if (!ed) return;
    $('#qe-badd', B).onclick = () => { D.buildings.push({ ...QT_BLD, name: 'B' + revS(D.buildings.length + 1) }); bi = D.buildings.length - 1; draw(); };
    const bd = $('#qe-bdel', B); if (bd) bd.onclick = async () => { if (await confirmBox(`حذف ${D.buildings[bi].name} من العرض؟`)) { D.buildings.splice(bi, 1); bi = 0; draw(); } };
    $$('[data-add]', B).forEach(x => x.onclick = () => { const k = x.dataset.add; D[k].push(k === 'items' ? { desc: '', unit: 'No.', qty: 1, unit_price: 0, amount: 0 } : k === 'ladders' ? { type: 'With cage', qty: 1 } : {}); draw(); });
    $$('[data-del]', B).forEach(x => x.onclick = () => { const [k, i] = x.dataset.del.split('.'); D[k].splice(Number(i), 1); draw(); });
    $('#qe-save', B).onclick = () => save().then(ok => ok && toast('تم حفظ المسودة'));
    $('#qe-chk', B).onclick = () => specCheck(D, r, () => draw());
    $('#qe-mode', B).onchange = async () => { const m = $('#qe-mode', B).value; if (!(await confirmBox(m === 'boq' ? 'جدول الأسعار هيبقى بنود الـ BOQ بأسعار الوحدات اللي اتكتبت في تاب BOQ. تكمل؟' : 'جدول الأسعار هيرجع للبنود الأربعة الديفولت. تكمل؟'))) { $('#qe-mode', B).value = D.price_mode || 'normal'; return; }
      D.price_mode = m; const { data: fr } = await S.sb.from('rfqs').select('boq').eq('id', r.id).maybeSingle(); if (fr?.boq) r.boq = fr.boq;
      if (m === 'boq') D.items = (r.boq?.items || []).map(x => ({ desc: [x.ref, x.description].filter(Boolean).join(' — '), unit: x.unit || '', qty: x.qty ?? '', unit_price: nz(x.rate), amount: nz(x.qty) * nz(x.rate) }));
      else if (D._sq) D.items = sqItems(D._sq.pkg);
      else { const ests = await fetchAll(() => S.sb.from('estimations').select('*').eq('rfq_id', r.id)); D.items = buildQuoteDraft(r, client, blds, ests, null, theRev).items; }
      draw(); };
    const st = $('#qe-st', B); if (st) st.onchange = async () => {
      const { error } = await S.sb.from('quote_docs').update({ status: st.value }).eq('id', doc.id); if (error) return fail(error); doc.status = st.value;
      if (st.value === 'rejected') await S.sb.from('rfqs').update({ status: 'lost' }).eq('id', r.id);
      toast('تم'); if (st.value === 'accepted') winRfq({ ...r }, [{ total: totals().g, status: 'accepted', id: null }]);
    };
  }
  function missing() {
    const out = [];
    for (const [k, l, opt] of H) if (!opt && !String(D[k] ?? '').trim()) out.push(l);
    D.buildings.forEach(b => QB_FIELDS.forEach(([k, l, opt]) => { if (k !== '§' && !opt && !String(b[k] ?? '').trim()) out.push(`${b.name || 'Building'}: ${l}`); }));
    if (!D.buildings.length && !(D._sq && String(D.sq_desc || '').trim())) out.push('Building description');
    if (!D.items.length) out.push('Prices');
    D.items.forEach((it, i) => { if (!String(it.desc || '').trim()) out.push(`Item ${i + 1}: Description`); if (!nz(it.amount)) out.push(`Item ${i + 1}: Price`); });
    for (const [k, s] of Object.entries(QT_SUB)) D[k].forEach((row, i) => s.cols.forEach(([c, l, opt]) => { if (!opt && !String(row[c] ?? '').trim()) out.push(`${s.t} ${i + 1}: ${l}`); }));
    if (!D.payment.length) out.push('Payment terms');
    return out;
  }
  async function save() {
    const row = { rfq_id: r.id, rev: theRev, data: D, total: totals().t, updated_at: new Date().toISOString() };
    if (doc) { if (!(await editGuard('quote_docs', doc.id, doc.updated_at))) return false;
      const { error } = await S.sb.from('quote_docs').update(row).eq('id', doc.id); if (error) { fail(error); return false; } doc.updated_at = row.updated_at; }
    else { const { data, error } = await S.sb.from('quote_docs').insert({ ...row, status: 'draft' }).select().single(); if (error) { fail(error); return false; } doc = data;
      await S.sb.from('quote_docs').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', theRev).in('status', ['draft', 'sent']); }
    return true;
  }
  async function release() {
    if (D._sq && sqLeft(D._sq)) { $('#sq-qpts', B)?.scrollIntoView?.(); return toast(L(`لسه ${sqLeft(D._sq)} نقطة مفتوحة ما اتعلّمتش`, `${sqLeft(D._sq)} open point(s) not ticked`), true); }
    const miss = missing();
    if (miss.length && !TEST_MODE()) return modal({ title: 'خانات ناقصة في العرض', body: `<p>لازم تتملي قبل الإصدار (لو مش معروفة اكتب "To be agreed" أو "--"):</p><ul class="ltr" style="max-height:50vh;overflow:auto">${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` });
    if (miss.length && !(await confirmBox(`تيست: في ${miss.length} خانة ناقصة في العرض. تكمل الإصدار برضه؟`))) return;
    if (!D._sq && D.price_mode !== 'boq') { const es = await fetchAll(() => S.sb.from('estimations').select('building,results').eq('rfq_id', r.id)), none = estNoPrice(es).map(e => e.building);
      if (none.length && !(await confirmBox(`⚠ ${L('المباني دي من غير سعر في الاستيميشن، والعرض بيكتبها للعميل من غير ما يحسبها', 'These buildings have no price in the estimation, and the quotation lists them without charging for them')}: ${none.join(', ')}\n\n${L('تصدر العرض برضه؟', 'Release the quotation anyway?')}`))) return; }
    if (!(await save())) return;
    const base = qName();
    const st = toast ? toast('جاري إصدار العرض…') : null;
    try {
      { const { data: now } = await S.sb.from('quote_docs').select('released_at').eq('id', doc.id).maybeSingle(); if (now?.released_at) { toast(L('العرض ده اتصدر قبل كده ✔', 'This quotation was already released ✔')); return; } }
      await needQuoteLibs();
      const blob = await renderQuoteDocx(D);
      const docxPath = await putFile(r.pcode, 'quotation', base + '.docx', new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
      let pdfPath = null, error;
      if (window.desktop?.docxToPdf) {
        const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), base + '.pdf');
        if (res?.error) throw new Error('تحويل PDF: ' + pdfErrAr(res.error));
        pdfPath = await putFile(r.pcode, 'quotation', base + '.pdf', new Blob([res.pdf], { type: 'application/pdf' }));
      }
      // record the release and move the order FIRST — on a phone, opening the file can stop the page
      let rel; ({ data: rel, error } = await S.sb.from('quote_docs').update({ docx_path: docxPath, pdf_path: pdfPath, released_at: new Date().toISOString() }).eq('id', doc.id).is('released_at', null).select('id')); if (error) throw error;
      if (!(rel || []).length) { toast(L('العرض ده اتصدر قبل كده ✔', 'This quotation was already released ✔')); return; }   // 2.16: released once only
      await S.sb.from('quote_docs').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', theRev).in('status', ['draft', 'sent']);
      // the CEO approves every released quotation before Sales gets it (round 8 note 3); his own release is approved at once
      const ceo = S.profile?.role === 'admin';
      if (ceo) await S.sb.from('quote_docs').update({ approved_at: new Date().toISOString(), approved_by_name: S.profile.full_name || S.profile.email || '' }).eq('id', doc.id);
      else await S.sb.from('quote_docs').update({ approved_at: null, approved_by_name: null }).eq('id', doc.id);
      if (!['won', 'contract_review'].includes(r.status)) { const { error: e3 } = await S.sb.from('rfqs').update({ status: ceo ? 'quote_ready' : 'quote_review' }).eq('id', r.id); if (e3) throw e3; }
      await logEvent(r, 'note', `Quotation Rev${D.rev} released${ceo ? ' (approved by the CEO)' : ' — waiting for the CEO approval'}`);
      if (typeof notify === 'function') { if (ceo) await notify(r.created_by ? ['user:' + r.created_by] : ['sales'], `📄 ${r.pcode}: عرض السعر Rev${D.rev} جاهز — ابعته للعميل`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id });
        else await notify('ceo', `📄 ${r.pcode}: عرض سعر Rev${D.rev} صدر من الاستيميشن — مستني اعتمادك`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id }); }
      refreshInbox(); toast((ceo ? 'تم إصدار العرض واعتماده واتبعت للسيلز ✔' : 'تم إصدار العرض ✔ — اتبعت للمدير للاعتماد قبل السيلز') + (pdfPath ? '' : ' — الـ PDF هيتعمل أوتوماتيك أول ما البرنامج يتفتح على الكمبيوتر')); openRfq(r.id, 'quotes');
      setTimeout(() => download(blob, base + '.docx'), 600);   // 2.29 (N40): the Word opens first, to edit; the PDF is kept for sending
    } catch (e) { fail(e); }
  }
  async function issue() {
    const miss = missing();
    if (miss.length && !TEST_MODE()) return modal({ title: 'خانات ناقصة في العرض', body: `<p>لازم تتملي قبل الإصدار (لو مش معروفة اكتب "To be agreed" أو "--"):</p><ul class="ltr" style="max-height:50vh;overflow:auto">${miss.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` });
    if (miss.length && !(await confirmBox(`تيست: في ${miss.length} خانة ناقصة في العرض. تكمل الإصدار برضه؟`))) return;
    if (ed && !(await save())) return;
    try {
      { const { data: now } = await S.sb.from('quote_docs').select('released_at').eq('id', doc.id).maybeSingle(); if (now?.released_at) { toast(L('العرض ده اتصدر قبل كده ✔', 'This quotation was already released ✔')); return; } }
      await needQuoteLibs();
      const blob = await renderQuoteDocx(D);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = qName() + '.docx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast('تم تحميل Word');
    } catch (e) { fail(e); }
  }
  function qName() { return `RAFCO_Quotation_${(r.pcode || r.job_no)}_${String(D.project_title || r.project_name || '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().replace(/\s+/g, '_')}_Rev${D.rev}`; }
  function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  draw();
}

async function renderQuoteDocx(D) {
  const bin = atob(window.QUOTE_TEMPLATE_B64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const zip = new PizZip(u8);
  const doc = new docxtemplater(zip, { paragraphLoop: true, linebreaks: true, nullGetter: () => '' });
  const t = D.items.reduce((a, i) => a + nz(i.amount), 0);
  const sn = a => a.map((x, i) => ({ ...x, sn: i + 1 }));
  doc.render({
    ...D, buildings: D.buildings,
    has_mezz: D.mezz.length > 0, mezz: sn(D.mezz), has_ladder: D.ladders.length > 0, ladders: sn(D.ladders), has_fascia: D.fascia.length > 0, fascia: D.fascia,
    items: D.items.map((it, i) => ({ sn: i + 1, desc: it.desc, unit: it.unit, qty: it.qty, unit_price: nz(it.unit_price) ? Number(it.unit_price).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : '', amount: n2(it.amount) })),
    total: n2(hal(t)), vat: n2(hal(hal(t) * 0.15)), grand: n2(hal(hal(t) + hal(hal(t) * 0.15))), words: numWords(hal(hal(t) + hal(hal(t) * 0.15))) + ' SAR'
  });
  // round 10: repeated template sections duplicate the bookmarks (same w:id, unpaired start/end) → Word says "unreadable content". Drop them all.
  const z = doc.getZip();
  Object.keys(z.files).filter(n => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n)).forEach(n => {
    const x = z.file(n).asText(), y = x.replace(/<w:bookmarkStart\b[^>]*\/>/g, '').replace(/<w:bookmarkEnd\b[^>]*\/>/g, ''); if (y !== x) z.file(n, y); });
  quoteFrameFix(z);
  if (typeof qt3dInject === 'function') await qt3dInject(z, D);   // N10: 3D view + schedule instead of the description table
  return z.generate({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
// round 14: the page border (pgBorders, max 31pt from the page edge) ran through the letterhead banner and footer.
// Replace it with a double-line rectangle in the default header, drawn between the banner (≈105pt) and the footer (≈59pt).
function quoteFrameFix(z) {
  const d = z.file('word/document.xml'); if (!d) return;
  let dx = d.asText(); if (!/<w:pgBorders\b/.test(dx)) return;
  const sect = dx.slice(dx.lastIndexOf('<w:sectPr'));
  const rid = (sect.match(/<w:headerReference w:type="default" r:id="([^"]+)"/) || [])[1]; if (!rid) return;
  const rels = z.file('word/_rels/document.xml.rels').asText();
  const tgt = (rels.match(new RegExp('Id="' + rid + '"[^>]*Target="([^"]+)"')) || rels.match(new RegExp('Target="([^"]+)"[^>]*Id="' + rid + '"')) || [])[1]; if (!tgt) return;
  const hn = 'word/' + tgt.replace(/^\/?word\//, ''), h = z.file(hn); if (!h) return;
  const pw = +(sect.match(/<w:pgSz w:w="(\d+)"/) || [0, 11906])[1] / 20, ph = +(sect.match(/w:h="(\d+)"/) || [0, 16838])[1] / 20;
  const E = pt => Math.round(pt * 12700), X = 15, TOP = 106, BOT = 62;
  const w = pw - 2 * X, hh = ph - TOP - BOT;
  const run = `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251640000" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${E(X)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${E(TOP)}</wp:posOffset></wp:positionV><wp:extent cx="${E(w)}" cy="${E(hh)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="90901" name="RAFCO Page Frame"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${E(w)}" cy="${E(hh)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="22225" cmpd="dbl"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:rect style="position:absolute;margin-left:${X}pt;margin-top:${TOP}pt;width:${w.toFixed(1)}pt;height:${hh.toFixed(1)}pt;z-index:-251640000;mso-position-horizontal-relative:page;mso-position-vertical-relative:page" filled="f" strokeweight="1.75pt"><v:stroke linestyle="thinThin"/></v:rect></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
  const hx = h.asText(), m = hx.match(/<w:p\b[^>]*>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?/); if (!m) return;
  const i = m.index + m[0].length;
  z.file(hn, hx.slice(0, i) + run + hx.slice(i));
  // body text must start under the banner too (template top margin is 0 → text slid under the letterhead)
  // the cover letter is padded with empty lines; drop two so the bigger top margin doesn't push "Attn:" to the next page
  dx = dx.replace(/<w:p w14:paraId="(?:23731BB7|11FAF793)"[^>]*>(?:(?!<w:p\b)(?!<w:t[ >])[\s\S])*?<\/w:p>/g, '');
  const cut = dx.lastIndexOf('<w:sectPr');
  const tail = dx.slice(cut).replace(/<w:pgBorders\b[\s\S]*?<\/w:pgBorders>/g, '').replace(/(<w:pgMar\b[^>]*\bw:top=")(\d+)"/, (a, p1, v) => p1 + Math.max(+v, 2140) + '"');
  z.file('word/document.xml', dx.slice(0, cut) + tail);
}

// ---------------- RAFCO AI: read the project files and fill the specs ----------------
function askClaude(D, r, after) {
  const m = modal({ title: '✨ RAFCO AI — استنتاج مواصفات المشروع', wide: true,
    body: `<p>اختار ملفات المشروع (أوتوكاد، PDF، صور، إكسل، وورد، إيميل أو ZIP). RAFCO AI هيقرأها ويملأ وصف المباني والأحمال والحوائط والتغطية والميزانين والسلالم والفاشيا.
      الأسعار ومدد التوريد والتركيب وشروط الدفع والتشطيب مش بتتغير — دي بتاعتك.</p>
      <input type="file" id="ai-f" multiple>
      <div class="field" style="margin-top:8px"><label>ملاحظة لـ RAFCO AI (اختياري) — مثلاً: "المبنى B02 بس" أو "الحوائط بلوك من الغير"</label><input id="ai-h"></div>
      <div class="muted" style="font-size:12px">الملفات بتتبعت للسيرفر بتاعنا وهو اللي بيكلم RAFCO AI (المفتاح مش موجود على الجهاز).</div>
      <div id="ai-st" style="margin-top:10px"></div>`,
    foot: `<button class="btn green" id="ai-go">ابدأ</button>` });
  $('#ai-go', m.el).onclick = async () => {
    const fs = [...$('#ai-f', m.el).files]; if (!fs.length) return toast('اختار ملف على الأقل', true);
    const st = $('#ai-st', m.el); $('#ai-go', m.el).disabled = true; st.innerHTML = '<div class="loading">RAFCO AI بيقرأ الملفات… (ممكن ياخد دقيقة)</div>';
    try {
      const pk = await aiPack(fs.map(f => ({ blob: f, name: f.name }))); if (!pk.files.length) throw new Error(pk.skipped.map(x => `${x.name}: ${x.why}`).join(' — '));
      const files = await aiBody(pk);
      const { data, error } = await S.sb.functions.invoke('extract-specs', { body: { files, hint: $('#ai-h', m.el).value, current: { project_title: D.project_title, location: D.location, buildings: D.buildings.map(b => b.name) } } });
      if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch (e) {} throw new Error(msg); }
      if (data?.error) throw new Error(data.error);
      const x = data.specs || {};
      applySpecs(D, x);
      m.close(); after();
      modal({ title: 'RAFCO AI ملأ المواصفات', body: `<p>راجع الخانات قبل الإصدار.</p>${x.summary ? `<div class="card ltr" style="white-space:pre-wrap">${esc(x.summary)}</div>` : ''}${(x.questions || []).length ? `<h3 class="sec">أسئلة / تعارضات لازم تتأكد منها</h3><ul class="ltr">${x.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}${aiFilesHtml(pk)}` });
    } catch (e) { st.innerHTML = `<div class="msg err">${esc(e.message || e)}</div>`; $('#ai-go', m.el).disabled = false; }
  };
}
function applySpecs(D, x) {
  const keep = v => v !== null && v !== undefined && String(v).trim() !== '';
  for (const k of ['project_title', 'location', 'scope_subtitle']) if (keep(x[k])) D[k] = String(x[k]);
  if (keep(x.client) && !D.client) D.client = x.client;
  if (Array.isArray(x.buildings) && x.buildings.length) {
    D.buildings = x.buildings.map((nb, i) => {
      const old = D.buildings.find(b => String(b.name).trim().toLowerCase() === String(nb.name || '').trim().toLowerCase()) || D.buildings[i] || QT_BLD;
      const out = { ...QT_BLD, ...old };
      for (const [k] of QB_FIELDS) if (k !== '§' && keep(nb[k])) out[k] = String(nb[k]);
      return out;
    });
  }
  for (const k of Object.keys(QT_SUB)) if (Array.isArray(x[k])) D[k] = x[k].map(row => Object.fromEntries(QT_SUB[k].cols.map(([c]) => [c, keep(row[c]) ? String(row[c]) : ''])));
  if (keep(x.fascia_remarks)) D.fascia_remarks = x.fascia_remarks;
  if (Array.isArray(x.extra_notes)) for (const n of x.extra_notes) if (keep(n) && !D.notes.includes(n)) D.notes.push(String(n));
  // first price line: refresh the building geometry text
  if (D.items[0] && /Building Geometry/.test(D.items[0].desc)) {
    const geo = D.buildings.map(b => `${b.name}:\n(Length = ${String(b.length).replace(' O/O', '')} mm o/o,\nWidth = ${String(b.width).replace(' O/O', '')} mm o/o,\nEave Height = ${b.eave_height} mm).`).join('\n');
    D.items[0].desc = D.items[0].desc.replace(/1\. Building Geometry:\n[\s\S]*?(\nThe design is in our scope)/, `1. Building Geometry:\n${geo}$1`);
  }
}

// Sales: released quotations only — view / download / send, no editing (note 5)
async function tabReleasedQuotes(B, r) {
  const docs = (await fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }))).filter(d => d.released_at && (d.approved_at || S.profile?.role === 'admin'));
  B.innerHTML = docs.length ? `<div class="muted" style="margin-bottom:8px">${L('العروض اللي صدرت من الاستيميشن — للاطلاع والتحميل والإرسال للعميل', 'Quotations released by Estimation — view, download and send')}</div><div id="rq-grid"></div>`
    : `<div class="empty">⏳ ${L('لسه مفيش عرض سعر صادر — هيظهر هنا أول ما الاستيميشن يصدره', 'No released quotation yet — it will appear here once Estimation releases it')}</div>`;
  if (!docs.length) return;
  grid($('#rq-grid', B), { footer: false, rows: docs, onRow: d => openReleasedQuote(d, r),   // N113: click a quotation → open / PDF / Word
    cols: [{ key: 'rev', label: 'Rev', f: d => `<b class="ltr">Rev${revS(d.rev)}</b>` }, { key: 'released_at', label: L('تاريخ الإصدار', 'Released'), f: d => `<span class="num">${esc(String(d.released_at).slice(0, 10))}</span>` },
      { key: 'total', label: L('قبل الضريبة', 'Before VAT'), num: true }, { key: 'status', label: L('الحالة', 'Status'), f: d => `<span class="pill ${d.status === 'sent' ? 'in' : 'gray'}">${esc(Q_ST[d.status] || d.status)}</span>` },
      { key: 'f', label: L('الملف', 'File'), f: d => `${d.pdf_path ? `<span class="link" data-rqp="${d.id}">PDF</span>${drvA(d.pdf_path)}` : ''} ${d.docx_path ? `<span class="link" data-rqw="${d.id}">Word</span>${drvA(d.docx_path)}` : ''}` }] });
  $$('[data-rqp]', B).forEach(a => a.onclick = ev => { ev.stopPropagation(); downloadPath(docs.find(x => String(x.id) === a.dataset.rqp).pdf_path); });
  $$('[data-rqw]', B).forEach(a => a.onclick = ev => { ev.stopPropagation(); downloadPath(docs.find(x => String(x.id) === a.dataset.rqw).docx_path); });
}
