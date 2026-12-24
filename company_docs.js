/* RAFCO ERP — box entry 9: general company documents (approvals, ISO…) on a tab above Quality's documents, and links a client opens without an account.
   Server side: 3_company_docs.sql and the edge function company-link. A link holds chosen documents only, ends on a date, and can be switched off. */
'use strict';
const CD_CAT = { approval: ['اعتمادات سابقة', 'Approvals'], iso: ['شهادات (ISO وغيرها)', 'Certificates (ISO, others)'], profile: ['بروفايل الشركة', 'Company profile'], other: ['أخرى', 'Other'] };
const CD_PAGE = 'https://amrabdelmottalie.github.io/Rafco/company_share.html';
const cdCan = () => qaCan() && !(typeof posIs === 'function' && posIs('viewer'));
const cdUrl = k => CD_PAGE + '#' + k.token, cdLive = k => k.active && new Date(k.expires_at) > new Date();
const cdBlob = async d => { const { data, error } = await S.sb.storage.from('company-docs').download(d.file_path); if (error) throw error; return data; };
async function cdOpen(d) {
  try { const u = URL.createObjectURL(await cdBlob(d)); if (!window.open(u, '_blank')) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.click(); } setTimeout(() => URL.revokeObjectURL(u), 300000); } catch (e) { fail(e); } }
async function cdCopy(t) { try { await navigator.clipboard.writeText(t); toast(L('اللينك اتنسخ ✔', 'Link copied ✔')); } catch { await prompt2(L('انسخ اللينك', 'Copy the link'), t); } }

{ const base = pageQaLib; pageQaLib = async function () {
    const tabs = on => `<div class="tabs" id="cd-tabs"><a data-cd="p" class="${on === 'p' ? 'active' : ''}">📄 ${L('مستندات المشاريع', 'Project documents')}</a><a data-cd="c" class="${on === 'c' ? 'active' : ''}">🏢 ${L('مستندات الشركة', 'Company documents')}</a></div>`;
    const bind = () => $$('#cd-tabs [data-cd]').forEach(a => a.onclick = () => { S._cdTab = a.dataset.cd; pageQaLib(); });
    if (S._cdTab !== 'c') { await base(); $('#page').insertAdjacentHTML('afterbegin', tabs('p')); return bind(); }
    $('#page').innerHTML = tabs('c') + '<div id="cd-b"></div>'; bind(); await cdPage($('#cd-b')); }; }

async function cdPage(el) {
  const can = cdCan(); let docs, links = [];
  try { docs = await fetchAll(() => S.sb.from('company_papers').select('*').eq('active', true).order('id', { ascending: false })); if (can) links = await fetchAll(() => S.sb.from('company_links').select('*').order('id', { ascending: false })); } catch (e) { return fail(e); }
  const again = () => cdPage(el), byId = Object.fromEntries(docs.map(d => [d.id, d]));
  el.innerHTML = `<div class="page-head"><h1>🏢 ${L('مستندات الشركة العامة', 'General company documents')}</h1><div class="grow"></div>${can ? `<button class="btn ghost" id="cd-link">🔗 ${L('لينك للعميل', 'Link for a client')}</button><button class="btn green" id="cd-add">+ ${L('ارفع مستند', 'Upload a document')}</button>` : ''}</div>
    <p class="muted">${L('كل الموظفين يقدروا يفتحوا المستندات دي من هنا. العميل بيشوف اللي في اللينك بتاعه بس.', 'Every employee can open these documents here. A client sees only what is in their link.')}</p><div id="cd-g"></div>
    ${can ? `<h3 class="sec">🔗 ${L('لينكات العملاء', 'Client links')}</h3><div id="cd-k"></div>` : ''}`;
  grid($('#cd-g', el), { rows: docs, footer: false, onRow: d => cdDoc(d, again), cols: [{ key: 'title', label: L('المستند', 'Document'), f: d => `<b dir="auto">${esc(d.title)}</b>` }, { key: 'cat', label: L('النوع', 'Type'), v: d => L(...(CD_CAT[d.cat] || CD_CAT.other)) },
    { key: 'valid_to', label: L('ساري لحد', 'Valid until'), f: d => d.valid_to ? `<span class="num ${d.valid_to < today() ? 'neg' : ''}">${esc(d.valid_to)}</span>${d.valid_to < today() ? ` <span class="pill out">${L('منتهي', 'Expired')}</span>` : ''}` : '—' },
    { key: 'created_by_name', label: L('رفعه', 'By') }, { key: 'created_at', label: L('التاريخ', 'Date'), f: d => `<span class="num">${esc(String(d.created_at || '').slice(0, 10))}</span>` }] });
  if (!can) return;
  $('#cd-add', el).onclick = () => cdUpload(again); $('#cd-link', el).onclick = () => cdNewLink(docs, again);
  grid($('#cd-k', el), { rows: links, footer: false, onRow: k => cdLink(k, byId, again), cols: [{ key: 'title', label: L('اللينك لمين', 'Link for'), f: k => `<b dir="auto">${esc(k.title)}</b>` }, { key: 'n', label: L('المستندات', 'Documents'), v: k => k.doc_ids.map(i => byId[i]?.title || L('(اتشال)', '(removed)')).join('، ') },
    { key: 'st', label: L('الحالة', 'Status'), f: k => cdLive(k) ? `<span class="pill in">${L('شغال', 'On')}</span>` : `<span class="pill gray">${k.active ? L('انتهى', 'Ended') : L('مقفول', 'Off')}</span>` }, { key: 'expires_at', label: L('لحد', 'Until'), f: k => `<span class="num">${esc(String(k.expires_at).slice(0, 10))}</span>` },
    { key: 'opens', label: L('اتفتح كام مرة', 'Times opened'), num: true }, { key: 'last_open_at', label: L('آخر مرة', 'Last opened'), f: k => k.last_open_at ? `<span class="num">${esc(dtShort(k.last_open_at))}</span>` : '—' }] });
}
function cdUpload(after) {
  const m = modal({ title: L('ارفع مستند للشركة', 'Upload a company document'), body: `<div class="form-grid"><div class="field span2"><label>${L('اسم المستند', 'Document name')} *</label><input id="cu-t" maxlength="200"></div>
    <div class="field"><label>${L('النوع', 'Type')}</label><select id="cu-c">${Object.entries(CD_CAT).map(([k, v]) => `<option value="${k}">${esc(L(...v))}</option>`).join('')}</select></div><div class="field"><label>${L('ساري لحد (اختياري)', 'Valid until (optional)')}</label><input type="date" id="cu-v"></div>
    <div class="field span2"><label>${L('الملف (PDF أو صورة، لحد 50 ميجا)', 'File (PDF or picture, up to 50 MB)')} *</label><input type="file" id="cu-f" accept="application/pdf,image/png,image/jpeg"></div></div>`, foot: `<button class="btn green" id="cu-ok">⬆ ${L('ارفع', 'Upload')}</button>` });
  $('#cu-f', m.el).onchange = e => { const f = e.target.files[0]; if (f && !$('#cu-t', m.el).value) $('#cu-t', m.el).value = f.name.replace(/\.[^.]+$/, ''); };
  $('#cu-ok', m.el).onclick = async () => { const f = $('#cu-f', m.el).files[0], title = $('#cu-t', m.el).value.trim(); if (!f || !title) return toast(L('اختار الملف واكتب اسمه', 'Choose the file and name it'), true);
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(f.type)) return toast(L('PDF أو صورة PNG / JPG بس', 'PDF, PNG or JPG only'), true); if (f.size > 5e7) return toast(L('الملف أكبر من 50 ميجا', 'The file is over 50 MB'), true);
    try { const path = `${crypto.randomUUID()}.${{ 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' }[f.type]}`;
      const up = await S.sb.storage.from('company-docs').upload(path, f, { contentType: f.type }); if (up.error) throw up.error;
      const { error } = await S.sb.from('company_papers').insert({ title, cat: $('#cu-c', m.el).value, valid_to: $('#cu-v', m.el).value || null, file_path: path, file_name: f.name, size: f.size, created_by_name: myName() }); if (error) throw error;
      m.close(); toast(L('اترفع ✔', 'Uploaded ✔')); after(); } catch (e) { fail(e); } };
}
function cdDoc(d, after) {
  if (!cdCan()) return cdOpen(d);
  const m = modal({ title: `📄 ${d.title}`, body: `<p>${esc(L(...(CD_CAT[d.cat] || CD_CAT.other)))} — <span class="ltr">${esc(d.file_name)}</span></p><p class="muted">${L('لو شلته، بيختفي من هنا ومن كل لينكات العملاء اللي فيها.', 'Removing it takes it away from here and from every client link that has it.')}</p>`,
    foot: `<button class="btn green" id="co-o">📂 ${L('افتح', 'Open')}</button><button class="btn red" id="co-x">${L('شيل المستند', 'Remove')}</button>` });
  $('#co-o', m.el).onclick = () => { m.close(); cdOpen(d); };
  $('#co-x', m.el).onclick = async () => { if (!(await confirmBox(`${L('تشيل', 'Remove')} "${d.title}"؟`))) return; const { error } = await S.sb.from('company_papers').update({ active: false }).eq('id', d.id); if (error) return fail(error); m.close(); toast(L('اتشال ✔', 'Removed ✔')); after(); };
}
const cdDay = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
function cdNewLink(docs, after) {
  if (!docs.length) return toast(L('ارفع مستند الأول', 'Upload a document first'), true);
  const m = modal({ title: `🔗 ${L('لينك جديد لعميل', 'New link for a client')}`, body: `<div class="form-grid"><div class="field"><label>${L('اسم العميل أو عنوان اللينك (العميل بيشوفه)', 'Client or title (the client sees it)')} *</label><input id="cl-t" maxlength="200"></div><div class="field"><label>${L('شغال لحد (سنة بالكتير)', 'Works until (one year at most)')}</label><input type="date" id="cl-e" value="${cdDay(30)}" min="${cdDay(1)}" max="${cdDay(364)}"></div></div>
      <div class="msg wait">⚠ ${L('أي حد معاه اللينك يقدر يفتح المستندات اللي هتختارها، من غير حساب. تقدر تقفله في أي وقت.', 'Anyone with the link can open the documents you choose, without an account. You can switch it off at any time.')}</div>
      ${docs.map(d => `<div><label class="chk"><input type="checkbox" data-cl="${d.id}"> <span dir="auto">${esc(d.title)}</span>${d.valid_to && d.valid_to < today() ? ` <span class="pill out">${L('منتهي', 'Expired')}</span>` : ''}</label></div>`).join('')}`, foot: `<button class="btn green" id="cl-ok">🔗 ${L('اعمل اللينك', 'Make the link')}</button>` });
  $('#cl-ok', m.el).onclick = async () => { const ids = $$('[data-cl]:checked', m.el).map(x => Number(x.dataset.cl)), title = $('#cl-t', m.el).value.trim(), e = $('#cl-e', m.el).value;
    if (!title || !ids.length) return toast(L('اكتب العنوان وعلّم على المستندات', 'Enter the title and tick the documents'), true); if (!e || e <= today() || e > cdDay(364)) return toast(L('اختار تاريخ من بكرة لحد سنة', 'Choose a date from tomorrow up to a year'), true);
    const { data, error } = await S.sb.from('company_links').insert({ title, doc_ids: ids, expires_at: new Date(e + 'T23:59:59').toISOString(), created_by_name: myName() }).select().single(); if (error) return fail(error);
    m.close(); after(); cdLink(data, Object.fromEntries(docs.map(d => [d.id, d])), after); };
}
function cdLink(k, byId, after) {
  const m = modal({ title: `🔗 ${k.title}`, body: `<div class="field"><label>${L('ابعت اللينك ده للعميل', 'Send this link to the client')}</label><input class="ltr" id="ck-u" readonly value="${esc(cdUrl(k))}"></div>
      <ul>${k.doc_ids.map(i => `<li dir="auto">${esc(byId[i]?.title || L('(مستند اتشال، العميل مش شايفه)', '(removed, the client does not see it)'))}</li>`).join('')}</ul><p class="muted">${cdLive(k) ? L('شغال لحد', 'Works until') + ' ' + esc(String(k.expires_at).slice(0, 10)) : k.active ? L('انتهى', 'Ended') : L('مقفول، العميل مش هيفتحه', 'Off, the client cannot open it')} — ${L('اتفتح', 'Opened')} ${k.opens || 0}</p>`,
    foot: `<button class="btn green" id="ck-c">📋 ${L('انسخ اللينك', 'Copy the link')}</button>${k.active ? `<button class="btn red" id="ck-x">🚫 ${L('اقفل اللينك', 'Switch it off')}</button>` : new Date(k.expires_at) > new Date() ? `<button class="btn ghost" id="ck-x">↺ ${L('افتحه تاني', 'Switch it on again')}</button>` : ''}` });
  $('#ck-c', m.el).onclick = () => cdCopy(cdUrl(k)); $('#ck-u', m.el).onclick = e => e.target.select();
  $('#ck-x', m.el)?.addEventListener('click', async () => { const { error } = await S.sb.from('company_links').update({ active: !k.active }).eq('id', k.id); if (error) return fail(error); m.close(); toast(k.active ? L('اللينك اتقفل ✔', 'Switched off ✔') : L('اللينك اتفتح ✔', 'Switched on ✔')); after(); });
}
