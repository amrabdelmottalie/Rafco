// ======================================================================
//  r22.js — round 24 (2.26)
//  N35 section weights: a full library (European incl. hollow, British, American W) filtered by standard and
//      family, with search; custom sections stay; the library is loaded once into the sections table.
//  N20 production "who worked": daily / company-sponsored / monthly chips + group headers (search was there).
//  N27 project documents: one place with the project's folders (as on the Drive). PM, CEO and accounts see every
//      folder; other departments see their own folders.
// ======================================================================
const SEC_STD = [['EN', L('أوروبي', 'European')], ['US', L('أمريكي', 'American')], ['BS', L('بريطاني', 'British')], ['CN', L('صيني', 'Chinese')], ['JP', L('ياباني', 'Japanese')], ['CF', L('كولد فورم', 'Cold-formed')], ['custom', L('خاص', 'Custom')]];
const SEC_FAM = [['I/H', L('قطاعات I / H', 'I / H sections')], ['Channel', L('مجاري', 'Channels')], ['Angle', L('زوايا', 'Angles')], ['Hollow', L('مواسير ومربعات ومستطيلات', 'Hollow sections')], ['Cold', L('C / Z مدادات', 'C / Z purlins')], ['Other', L('أخرى', 'Other')]];
async function secReload() { const sec = await fetchAll(() => S.sb.from('sections').select('*')); S.sectionRows = sec; S.sections = Object.fromEntries(sec.map(s => [s.type + s.size, Number(s.kg_m)])); return sec; }
async function secLoadLibrary(rows) {
  const have = new Set(rows.map(r => r.type + '|' + r.size)), lib = window.SECTIONS_LIB || [];
  const add = lib.filter(x => !have.has(x[0] + '|' + x[1])).map(([type, size, kg_m, std, family, h, b, tw, tf, area]) => ({ type, size, kg_m, std, family, h, b, tw, tf, area }));
  for (let i = 0; i < add.length; i += 300) { const { error } = await S.sb.from('sections').insert(add.slice(i, i + 300)); if (error) throw error; }
  // existing rows that are in the library get their standard / family / dimensions (weights entered by the store stay)
  for (const [type, size, , std, family, h, b, tw, tf, area] of lib.filter(x => have.has(x[0] + '|' + x[1]))) await S.sb.from('sections').update({ std, family, h, b, tw, tf, area }).eq('type', type).eq('size', size).eq('std', 'custom');
  return add.length;
}
pageSections = async function () {
  let rows = await secReload(); const canEd = hasR(['admin', 'storekeeper']) || isAdm();
  if (canEd && (window.SECTIONS_LIB || []).length && !rows.some(r => r.std && r.std !== 'custom')) { try { const n = await secLoadLibrary(rows); rows = await secReload(); if (n) toast(`✔ ${n} ${L('قطاع اتضاف من المكتبة', 'sections added from the library')}`); } catch (e) { console.warn(e); } }
  let std = S._secStd || 'EN', fam = '';
  $('#page').innerHTML = `<div class="page-head"><h1>${L('أوزان القطاعات (kg/m)', 'Section weights (kg/m)')}</h1><div class="grow"></div>${canEd ? `<button class="btn green" id="sc-new">+ ${L('قطاع', 'Section')}</button>` : ''}</div>
    <p class="muted">${L('المكتبة: أوروبي (IPE، IPN، HEA/HEB/HEM، HD، HP، UPN، UPE، U، الزوايا، المواسير والمربعات والمستطيلات)، بريطاني (UB، UC، UBP)، أمريكي W. الوزن بيتحسب منها أوتوماتيك في طلبات الشراء والنستنج والمخزن.', 'Library: European (IPE, IPN, HEA/HEB/HEM, HD, HP, UPN, UPE, U, angles, hollow), British (UB, UC, UBP), American W. Weights feed PRs, nesting and the store.')}</p>
    <div class="chips" id="sc-std">${SEC_STD.map(([k, t]) => `<span class="chip ${k === std ? 'on' : ''}" data-s="${k}">${t} <span class="muted">(${rows.filter(r => (r.std || 'custom') === k).length})</span></span>`).join('')}</div>
    <div class="chips" id="sc-fam"></div><div class="filters"><div><input type="search" id="sc-q" placeholder="${L('بحث: IPE300، W310x310، L100x100x10…', 'Search: IPE300, W310x310, L100x100x10…')}"></div></div><div id="sc-grid"></div>`;
  const draw = () => { const q = $('#sc-q').value.trim().toLowerCase().replace(/\s+/g, ''), inStd = rows.filter(r => (r.std || 'custom') === std);
    $('#sc-fam').innerHTML = `<span class="chip ${!fam ? 'on' : ''}" data-f="">${L('كل الأنواع', 'All')}</span>` + SEC_FAM.filter(([k]) => inStd.some(r => (r.family || 'Other') === k)).map(([k, t]) => `<span class="chip ${fam === k ? 'on' : ''}" data-f="${k}">${t}</span>`).join('');
    $$('#sc-fam .chip').forEach(c => c.onclick = () => { fam = c.dataset.f; draw(); });
    const rs = (q ? rows.filter(r => (r.type + r.size).toLowerCase().replace(/\s+/g, '').includes(q)) : inStd.filter(r => !fam || (r.family || 'Other') === fam))
      .sort((a, b) => a.type.localeCompare(b.type) || (parseFloat(a.size) || 0) - (parseFloat(b.size) || 0) || String(a.size).localeCompare(String(b.size)));
    if (!inStd.length && !q && (std === 'CN' || std === 'JP' || std === 'CF')) { $('#sc-grid').innerHTML = `<div class="empty">${std === 'CF' ? L('مقاسات المدادات C / Z بتاعة رافكو — ضيفها بـ "+ قطاع" (مواصفة: كولد فورم).', 'RAFCO C / Z purlin sizes — add them with "+ Section" (standard: cold-formed).') : L('القطاعات الصيني (HW / HM / HN) والياباني (JIS) مش في مصدر مفتوح موثوق — ممكن نستوردها من كتالوج القطاعات بتاع Tekla عندك، أو ضيفها بـ "+ قطاع".', 'Chinese (HW / HM / HN) and Japanese (JIS) sections are not in a reliable open source — they can be imported from your Tekla profile catalog, or added with "+ Section".')}</div>`; return; }
    grid($('#sc-grid'), { rows: rs, pageSize: 100, onRow: canEd ? r => edit(r) : null, cols: [{ key: 'name', label: L('القطاع', 'Section'), f: r => `<b class="ltr">${esc(r.type)}${/^\d/.test(r.size) && !/^(L|W|UB|UC|UBP|CHS|RHS|SHS)$/.test(r.type) ? '' : ' '}${esc(r.size)}</b>` },
      { key: 'kg_m', label: 'kg/m', num: true }, { key: 'h', label: 'h mm', num: true }, { key: 'b', label: 'b mm', num: true }, { key: 'tw', label: 'tw', num: true }, { key: 'tf', label: 'tf', num: true }, { key: 'area', label: 'A mm²', num: true },
      { key: 'std', label: L('المواصفة', 'Standard'), f: r => esc((SEC_STD.find(x => x[0] === (r.std || 'custom')) || [])[1] || r.std || '') }] }); };
  $$('#sc-std .chip').forEach(c => c.onclick = () => { std = S._secStd = c.dataset.s; fam = ''; $$('#sc-std .chip').forEach(x => x.classList.toggle('on', x === c)); draw(); });
  $('#sc-q').oninput = draw; draw();
  const edit = r => { const m = modal({ title: r ? L('تعديل قطاع', 'Edit section') : L('قطاع جديد', 'New section'), body: `<div class="form-grid">
      <div class="field"><label>${L('النوع', 'Type')}</label><input id="sc-t" class="ltr" list="sc-tl" value="${esc(r?.type || '')}"><datalist id="sc-tl">${[...new Set(rows.map(x => x.type))].map(t => `<option value="${esc(t)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('المقاس (زي ما بيتكتب في الحركة)', 'Size (as written in the movements)')}</label><input id="sc-s" class="ltr" value="${esc(r?.size || '')}"></div>
      <div class="field"><label>${L('الوزن kg/m', 'Weight kg/m')}</label><input id="sc-w" class="ltr" value="${esc(r?.kg_m ?? '')}"></div>
      <div class="field"><label>${L('المواصفة', 'Standard')}</label><select id="sc-sd">${SEC_STD.map(([k, t]) => `<option value="${k}" ${(r?.std || (r ? 'custom' : std)) === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>${L('النوع العام', 'Family')}</label><select id="sc-f">${SEC_FAM.map(([k, t]) => `<option value="${k}" ${(r?.family || 'Other') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>`,
      foot: `<button class="btn green" id="sc-save">${L('حفظ', 'Save')}</button><div class="grow"></div>${r && isAdm() ? `<button class="btn red" id="sc-del">${L('حذف', 'Delete')}</button>` : ''}` });
    $('#sc-save', m.el).onclick = async () => { const row = { type: $('#sc-t', m.el).value.trim().toUpperCase(), size: $('#sc-s', m.el).value.trim(), kg_m: Number($('#sc-w', m.el).value), std: $('#sc-sd', m.el).value, family: $('#sc-f', m.el).value };
      if (!row.type || !row.size || !(row.kg_m > 0)) return toast(L('بيانات غير صحيحة', 'Invalid data'), true);
      const { error } = r ? await S.sb.from('sections').update(row).eq('type', r.type).eq('size', r.size) : await S.sb.from('sections').insert(row); if (error) return fail(error);
      m.close(); toast('✔'); pageSections(); };
    if ($('#sc-del', m.el)) $('#sc-del', m.el).onclick = async () => { if (!(await confirmBox(L('حذف القطاع؟', 'Delete the section?')))) return; const { error } = await S.sb.from('sections').delete().eq('type', r.type).eq('size', r.size); if (error) return fail(error); m.close(); pageSections(); }; };
  if ($('#sc-new')) $('#sc-new').onclick = () => edit(null);
};
if (PAGES.sections) PAGES.sections.r = () => pageSections();

// ---------- N20 production: worker categories on "who worked" ----------
{ const base = dailyProject; dailyProject = async function (dept, pno, day, el, canLog, ...a) { await base(dept, pno, day, el, canLog, ...a);
    const box = $('.dl-people', el); if (!box || box.dataset.cats) return; box.dataset.cats = '1';
    const ppl = await peopleAll().catch(() => []), ty = id => (ppl.find(p => String(p.id) === String(id))?.emp_type) || 'staff';
    const labs = $$('label.chk', box); labs.forEach(l => { l.dataset.cat = ty($('[data-e]', l)?.dataset.e); });
    const cnt = k => labs.filter(l => l.dataset.cat === k).length;
    box.insertAdjacentHTML('beforebegin', `<div class="chips tm-cats"><span class="chip on" data-cat="">${L('الكل', 'All')} (${labs.length})</span>${Object.entries(CAT3).map(([k, t]) => `<span class="chip" data-cat="${k}">${t} (${cnt(k)})</span>`).join('')}</div>`);
    ['daily', 'staff', 'monthly'].forEach(k => { const ls = labs.filter(l => l.dataset.cat === k); if (!ls.length) return; const h = document.createElement('div'); h.className = 'tm-gh'; h.dataset.cat = k; h.textContent = CAT3[k]; box.appendChild(h); ls.forEach(l => box.appendChild(l)); });
    let cat = ''; const q = $('#dl-wq', el);
    const apply = () => { const v = (q?.value || '').trim().toLowerCase(); labs.forEach(l => { l.style.display = (!cat || l.dataset.cat === cat) && (!v || l.dataset.n.includes(v)) ? '' : 'none'; });
      $$('.tm-gh', box).forEach(h => { h.style.display = labs.some(l => l.dataset.cat === h.dataset.cat && l.style.display !== 'none') ? '' : 'none'; }); };
    $$('.tm-cats .chip', el).forEach(c => c.onclick = () => { cat = c.dataset.cat; $$('.tm-cats .chip', el).forEach(x => x.classList.toggle('on', x === c)); apply(); });
    if (q) { q.placeholder = L('بحث بالاسم', 'Search by name'); q.oninput = apply; } }; }

// ---------- N27 project documents ----------
const PD_FOLDERS = [['rfq', '01 Client Files'], ['quotation', '02 Contract & Quotation'], ['contract', '02 Contract & Quotation'], ['estimation', '03 Estimation'], ['design', '04 Design'], ['detailing', '05 Detailing'],
  ['qa', '06 QA-QC'], ['procurement', '07 Procurement'], ['fabrication', '08 Fabrication'], ['delivery', '09 Installation'], ['installation', '09 Installation'], ['accounts', '10 Accounts'], ['store', '11 Store'], ['project', '00 Project']];
function pdMyFolders() {
  if (isAdm() || isCEO() || pmRole() || hasR(['accountant']) || ME().dept === 'accounts') return null;   // everything
  const r = ME().role, d = ME().dept || '', has = x => r === x || d === x || headOf(x);
  const f = new Set();
  if (has('storekeeper') || has('store')) ['store', 'procurement'].forEach(x => f.add(x));
  if (has('qa')) f.add('qa'); if (has('design')) f.add('design'); if (has('detailing')) f.add('detailing');
  if (has('procurement')) ['procurement', 'store'].forEach(x => f.add(x)); if (has('fabrication')) ['fabrication', 'detailing', 'store'].forEach(x => f.add(x));
  if (has('installation')) ['delivery', 'installation'].forEach(x => f.add(x)); if (has('sales')) ['rfq', 'quotation', 'contract'].forEach(x => f.add(x));
  if (has('estimation') || has('engineering')) ['rfq', 'estimation', 'design', 'detailing'].forEach(x => f.add(x));
  return f;
}
async function projectDocs(pno, el) {
  const own = pdMyFolders(), lbl = k => (PD_FOLDERS.find(x => x[0] === k) || [k, k])[1];
  const [pf, legacy] = await Promise.all([fetchAll(() => S.sb.from('project_files').select('*').eq('pcode', pno)).catch(() => []), listFiles(pno).catch(() => [])]);
  const seen = new Set(), rows = [];
  pf.forEach(f => { const path = fileRef(f); if (seen.has(path)) return; seen.add(path); rows.push({ ...f, folder: f.folder || 'project', path }); });
  legacy.forEach(x => { if (seen.has(x.path)) return; seen.add(x.path); rows.push({ name: x.name, path: x.path, folder: x.folder || 'project', created_at: x.at, uploaded_by_name: x.by }); });
  const vis = rows.filter(r => !isTeklaData(r) && (!own || own.has(r.folder))).map(r => ({ ...r, name: `${lbl(r.folder)}/${r.name}` }));
  const box = el || modal({ wide: true, title: `📁 ${L('مستندات المشروع', 'Project documents')} — ${pno} ${pname(pno) || ''}`, body: '<div id="pd-b"></div>' }).el.querySelector('#pd-b');
  if (!vis.length) { box.innerHTML = `<div class="empty">${L('مفيش مستندات', 'No documents')}${own ? ' ' + L('في فولدرات قسمك', 'in your department folders') : ''}</div>`; return; }
  folderViewer(box, vis, { title: pno, zip: `${pno}_documents` });
}
{ const base = openProject; openProject = async function (code, ...a) { await base(code, ...a);
    const h = $('#page .page-head'); if (!h || $('#pd-btn')) return; h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="pd-btn">📁 ${L('مستندات المشروع', 'Project documents')}</button>`); $('#pd-btn').onclick = () => projectDocs(code); }; }
PAGES.acc_projdocs = { t: 'مستندات المشاريع', ico: '📁', g: 'acc', r: async () => {
  $('#page').innerHTML = `<div class="page-head"><h1>📁 ${L('مستندات المشاريع', 'Project documents')}</h1></div><div class="filters"><div>${projSel('apd-p')}</div></div><div id="apd-b"></div>`;
  $('#apd-p').onchange = e => { if (e.target.value) projectDocs(e.target.value, $('#apd-b')); }; } };
