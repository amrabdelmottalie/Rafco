/* RAFCO ERP — box entry 12: tools, consumables and touch-up paint go from the store straight to a site on their own paper (SDN), without production.
   Server side: 2_store_to_site.sql. The stock goes down when the store issues the paper; the site signs in the program, or its signed paper is attached. */
'use strict';
SD_KIND.sdn = [L('دليفري من المخزن للموقع', 'Store delivery to site'), 'SDN'];
SD_ST.wait_site = [L('مستني استلام الموقع', 'Waiting for the site'), 'ret'];
const sdnCanRecv = () => !posIs('viewer') && (isInst() || hasR(['pm', 'admin']));
const sdnFrom = s => s === '1001' ? L('ستوك رافكو', 'RAFCO stock') : L('رصيد المشروع', 'Project stock');
const sdnBlank = () => { const v = document.createElement('input'); v.type = 'file'; v.accept = 'application/pdf,image/*'; return v; };

async function pageSdn(site) {
  const ds = await fetchAll(() => S.sb.from('store_docs').select('*').eq('kind', 'sdn').order('id', { ascending: false })).catch(e => { fail(e); return []; });
  const can = !site && isStoreEd() && !posIs('viewer');
  $('#page').innerHTML = `<div class="page-head"><h1>🧰 ${site ? L('وارد من المخزن', 'Incoming from the store') : L('دليفري من المخزن للموقع', 'Store delivery to site')}</h1><div class="grow"></div>${can ? `<button class="btn green" id="sn-new">+ ${L('دليفري جديد', 'New delivery')}</button>` : ''}</div>
    <p class="muted">${site ? L('العِدد والمستهلكات اللي المخزن بعتها للموقع. افتح المستند واكتب اللي وصل فعلاً.', 'Tools and consumables the store sent to the site. Open the paper and enter what really arrived.')
      : L('للعِدد والمستهلكات والتاتش أب، من غير ما تعدي على الإنتاج. الرصيد بيتخصم أول ما المستند يتعمل.', 'For tools, consumables and touch-up paint, without production. The stock goes down as soon as the paper is made.')}</p><div id="sn-g"></div>`;
  grid($('#sn-g'), { rows: ds, footer: false, filters: true, onRow: d => storeDocOpen(d), cols: [{ key: 'doc_no', label: L('الرقم', 'No.'), f: d => `<b class="ltr">${esc(d.doc_no)}</b>` }, { key: 'project_no', label: L('المشروع', 'Project'), v: d => `${d.project_no} ${pname(d.project_no) || ''}` },
    { key: 'n', label: L('الأصناف', 'Items'), v: d => (d.data?.lines || []).map(l => `${l.descr} × ${fmt(l.qty)}`).join('، ') }, { key: 'rc', label: L('المستلم', 'Receiver'), v: d => d.s2_name || d.data?.receiver || '' },
    { key: 'status', label: L('الحالة', 'Status'), v: d => SD_ST[d.status]?.[0] || d.status, f: d => `<span class="pill ${SD_ST[d.status]?.[1]}">${esc(SD_ST[d.status]?.[0] || d.status)}</span>` }, { key: 'created_at', label: L('التاريخ', 'Date'), v: d => String(d.created_at).slice(0, 10) }] });
  if (can) $('#sn-new').onclick = () => sdnNew();
}
PAGES.store_site = { t: 'دليفري من المخزن للموقع', ico: '🧰', g: 'store', r: () => pageSdn(false) };
PAGES.inst_store = { t: 'وارد من المخزن', ico: '🧰', g: 'inst', r: () => pageSdn(true) };
Object.assign(EN, { 'دليفري من المخزن للموقع': 'Store delivery to site', 'وارد من المخزن': 'Incoming from the store' });
NOTICE_OPEN.sdn = async n => { const id = Number(n.ref); await go(isStoreEd() && !isCEO() ? 'store_site' : 'inst_store'); return storeDocOpen(id); };

async function sdnNew() {
  let stock; try { const [v, cards] = await Promise.all([fetchAll(() => S.sb.from('v_stock').select('*').order('code')), itemsLoad(true)]); stock = stockSecs(v, cards); } catch (e) { return fail(e); }
  const pick = {}; let bal = {};   // pick['code|src'] = qty
  const m = modal({ wide: true, title: `🧰 ${L('دليفري جديد من المخزن للموقع', 'New store delivery to site')}`, body: `<div class="form-grid"><div class="field"><label>${L('المشروع', 'Project')} *</label>${projSel('sn-p')}</div><div class="field"><label>${L('المكان في الموقع', 'Place at the site')}</label><input id="sn-to"></div>
      <div class="field"><label>${L('المستلم (مهندس الموقع أو المشرف)', 'Receiver (site engineer or supervisor)')} *</label><input id="sn-r"></div><div class="field"><label>${L('السواق', 'Driver')}</label><input id="sn-d"></div><div class="field"><label>${L('رقم العربية', 'Truck no.')}</label><input id="sn-t" class="ltr"></div><div class="field"><label>${L('ملاحظات', 'Notes')}</label><input id="sn-n"></div></div>
      <div class="filters"><div><label>${L('قسم المخزن', 'Store section')}</label><select id="sn-sec">${secOptions()}</select></div><div><label>${L('بحث بالكود أو الاسم', 'Search code or name')}</label><input type="search" id="sn-q"></div><label class="chk"><input type="checkbox" id="sn-only"> ${L('اللي اخترته بس', 'Chosen only')}</label></div>
      <div id="sn-l" class="tbl-wrap" style="max-height:340px"></div>
      <div style="margin-top:12px"><label class="chk" style="display:flex;gap:8px;align-items:center;justify-content:flex-start"><input type="checkbox" id="sn-pp" style="width:auto;margin:0"> ${L('الموقع استلم ووقّع على ورق خلاص', 'The site has already received and signed on paper')}</label></div>
      <div class="form-grid" id="sn-pb" style="display:none"><div class="field"><label>${L('صورة المستند الموقّع', 'Signed paper')} *</label><input type="file" id="sn-f" accept="application/pdf,image/*"></div><div class="field"><label>${L('رقم المستند الورقي', 'Paper no.')}</label><input id="sn-pn" class="ltr"></div></div>`,
    foot: `<b id="sn-c" style="margin-inline-end:auto"></b><button class="btn green" id="sn-ok">📤 ${L('اعمل الدليفري واخصم من الرصيد', 'Make the delivery and take it off the stock')}</button>` });
  const rows = () => stock.flatMap(r => [['1001', nz(r.rafco_balance)], ['p', bal[r.code] || 0]].filter(([, b]) => b > 1e-9).map(([src, b]) => ({ ...r, src, b, k: r.code + '|' + src, nm: r.card?.name || r.descr || r.code })));
  const count = () => { const n = Object.values(pick).filter(q => q !== '').length; $('#sn-c', m.el).textContent = n ? `${n} ${L('صنف', 'items')}` : ''; };
  const draw = () => { const sec = $('#sn-sec', m.el).value, q = $('#sn-q', m.el).value.trim().toLowerCase(), only = $('#sn-only', m.el).checked;
    const rs = rows().filter(r => (!sec || r.sec === sec) && (!q || [r.code, r.nm, r.descr, r.card?.name_ar].some(x => String(x || '').toLowerCase().includes(q))) && (!only || (pick[r.k] ?? '') !== ''));
    $('#sn-l', m.el).innerHTML = rs.length ? `<table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('قسم المخزن', 'Store section')}</th><th>${L('من', 'From')}</th><th>${L('الرصيد', 'Stock')}</th><th style="width:120px">${L('الكمية', 'Qty')}</th></tr></thead><tbody>${rs.slice(0, 200).map(r => `<tr><td><span class="ltr">${esc(r.code)}</span> ${esc(r.nm)}</td><td>${esc(L(...ITEM_SEC[r.sec]))}</td><td>${esc(sdnFrom(r.src))}</td><td class="num">${fmt(r.b)} ${esc(r.card?.unit || '')}</td>
      <td><input type="number" step="any" min="0" max="${r.b}" data-sn="${esc(r.k)}" value="${esc(pick[r.k] ?? '')}"></td></tr>`).join('')}</tbody></table>${rs.length > 200 ? `<p class="muted">${L('ظاهر أول 200 صنف. دوّر بالاسم أو القسم.', 'The first 200 are shown. Search by name or section.')}</p>` : ''}` : `<p class="muted">${L('مفيش أصناف ليها رصيد هنا', 'No items in stock here')}</p>`;
    $$('[data-sn]', m.el).forEach(x => x.oninput = () => { pick[x.dataset.sn] = x.value; count(); }); count(); };
  $('#sn-p', m.el).onchange = async e => { Object.keys(pick).filter(k => k.endsWith('|p')).forEach(k => delete pick[k]); const p = e.target.value, b = p ? await projBalance(p) : {}; if ($('#sn-p', m.el).value !== p) return; bal = b; draw(); };
  $('#sn-sec', m.el).onchange = draw; $('#sn-q', m.el).oninput = draw; $('#sn-only', m.el).onchange = draw; $('#sn-pp', m.el).onchange = e => { $('#sn-pb', m.el).style.display = e.target.checked ? '' : 'none'; }; draw();
  $('#sn-ok', m.el).onclick = async () => {
    const pno = $('#sn-p', m.el).value, receiver = $('#sn-r', m.el).value.trim(), paper = $('#sn-pp', m.el).checked, f = $('#sn-f', m.el).files[0], by = Object.fromEntries(rows().map(r => [r.k, r]));
    const ls = Object.entries(pick).filter(([, q]) => q !== '').map(([k, q]) => ({ r: by[k], qty: Number(q) }));
    if (!pno) return toast(L('اختار المشروع', 'Choose the project'), true); if (!receiver) return toast(L('اكتب اسم المستلم', 'Enter the receiver'), true); if (!ls.length) return toast(L('اكتب كمية لصنف واحد على الأقل', 'Enter a quantity for at least one item'), true);
    const bad = ls.find(l => !l.r || !(l.qty > 0) || l.qty > l.r.b + 1e-9); if (bad) return toast(`${bad.r?.nm || ''}: ${L('الكمية لازم تبقى أكبر من صفر وما تزيدش عن الرصيد', 'the quantity must be above zero and within the stock')}`, true);
    if (paper && !f) return toast(L('ارفع صورة المستند الموقّع', 'Attach the signed paper'), true);
    if (!(await confirmBox(`${ls.length} ${L('صنف هيتخصموا من الرصيد لمشروع', 'items will leave the stock for project')} ${pno}. ${L('تكمل؟', 'Continue?')}`))) return; if (!(await mySign())) return;
    try { const paper_path = paper ? await putFile(pno, 'store', `SDN_${f.name}`, f) : null;
      const { data: d, error } = await S.sb.rpc('store_site_issue', { p: { project_no: pno, to_place: $('#sn-to', m.el).value, receiver, driver: $('#sn-d', m.el).value, truck: $('#sn-t', m.el).value, note: $('#sn-n', m.el).value, paper_path, paper_no: paper ? $('#sn-pn', m.el).value : null,
        lines: ls.map(l => ({ code: l.r.code, qty: l.qty, src: l.r.src === 'p' ? pno : '1001' })) } }); if (error) throw error;
      m.close(); toast(`${d.doc_no} ✔ ${L('الرصيد اتخصم', 'the stock is updated')}`); refreshInbox(); if (S.page === 'store_site') pageSdn(false); storeDocOpen(d.id); if (paper) storeDocArchive(d); } catch (e) { fail(e); } };
}
function sdnReceive(d) {
  const ls = d.data?.lines || [], m = modal({ wide: true, title: `📥 ${d.doc_no} — ${L('استلام في الموقع', 'Receipt at site')}`, body: `<table class="lines"><thead><tr><th>${L('الصنف', 'Item')}</th><th>${L('اتبعت', 'Sent')}</th><th style="width:130px">${L('وصل فعلاً', 'Arrived')}</th></tr></thead><tbody>${ls.map(l => `<tr><td>${esc(l.descr)}</td><td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td><td><input type="number" step="any" min="0" max="${l.qty}" data-g="${l.i}"></td></tr>`).join('')}</tbody></table>
      <button class="btn ghost sm" id="sr-all">✔ ${L('كله وصل', 'All arrived')}</button><div class="field"><label>${L('سبب الفرق (مطلوب لو وصل أقل)', 'Reason for a difference (required if less)')}</label><input id="sr-n"></div>`, foot: `<button class="btn green" id="sr-ok">✔ ${L('استلمت، وقّع', 'Received, sign')}</button>` });
  $('#sr-all', m.el).onclick = () => ls.forEach(l => { $(`[data-g="${l.i}"]`, m.el).value = l.qty; });
  $('#sr-ok', m.el).onclick = async () => { const rs = ls.map(l => ({ l, v: $(`[data-g="${l.i}"]`, m.el).value })), n = $('#sr-n', m.el).value.trim(); if (rs.some(r => r.v === '')) return toast(L('اكتب اللي وصل لكل صنف', 'Enter what arrived for every item'), true);
    if (rs.some(r => Number(r.v) < r.l.qty) && !n) return toast(L('اكتب سبب الفرق', 'Enter the reason for the difference'), true); if (!(await mySign())) return;
    const { data, error } = await S.sb.rpc('store_site_receive', { p_doc: d.id, p_lines: rs.map(r => ({ i: r.l.i, got: Number(r.v) })), p_note: n || null }); if (error) return fail(error);
    m.close(); toast(L('الاستلام اتسجل ✔', 'Receipt recorded ✔')); storeDocArchive(data); refreshInbox(); if (['inst_store', 'store_site'].includes(S.page)) go(S.page); };
}
function sdnPaper(d) { const inp = sdnBlank(); inp.onchange = async () => { const f = inp.files[0]; if (!f) return; const no = await prompt2(L('رقم المستند الورقي (اختياري)', 'Paper no. (optional)'));
    try { const path = await putFile(d.project_no, 'store', `${d.doc_no}_${f.name}`, f); const { error } = await S.sb.rpc('store_site_paper', { p_doc: d.id, p_path: path, p_no: no }); if (error) throw error; toast(L('اتقفل بالمستند الموقّع ✔', 'Closed with the signed paper ✔')); refreshInbox(); if (S.page === 'store_site') go(S.page); } catch (e) { fail(e); } }; inp.click(); }
async function sdnCancel(d) { const why = await prompt2(L('سبب الإلغاء. الكميات هترجع للرصيد *', 'Reason. The quantities go back to the stock *')); if (!why) return; const { error } = await S.sb.rpc('store_site_cancel', { p_doc: d.id, p_reason: why }); if (error) return fail(error); toast(L('اتلغى والكميات رجعت ✔', 'Cancelled, the quantities are back ✔')); refreshInbox(); if (S.page === 'store_site') go(S.page); }

{ const base = storeDocHtml; storeDocHtml = async function (d) { if (d.kind !== 'sdn') return base(d); const D = d.data || {}, e = v => esc(v ?? ''), [a, b] = await Promise.all([d.s1_by, d.s2_by].map(u => u ? signOf(u).catch(() => null) : null));
    const box = (t, s, n, at, x = '') => `<div class="sdb"><div class="sdb-t">${t}</div><div class="sdb-s">${s?.sign ? `<img src="${e(s.sign)}" alt="">` : x}</div><div class="sdb-n">${e(n)}</div><div class="sdb-d">${at ? e(dtSign(at)) : ''}</div></div>`, got = (D.lines || []).some(l => l.got != null);
    return `<div class="sd-doc"><h2 class="sd-h">Store Delivery Note / ${e(SD_KIND.sdn[0])}</h2><table class="sd-i"><tr><td>No. / الرقم</td><td class="ltr"><b>${e(d.doc_no)}</b></td><td>Date / التاريخ</td><td class="ltr">${e(dtSign(d.created_at))}</td></tr>
      <tr><td>Project / المشروع</td><td>${e(d.project_no)} ${e(pname(d.project_no) || '')}</td><td>Place / المكان</td><td>${e(D.to_place)}</td></tr><tr><td>Receiver / المستلم</td><td>${e(D.receiver)}</td><td>Driver, truck / السواق والعربية</td><td>${e([D.driver, D.truck].filter(Boolean).join(' — '))}</td></tr>${D.paper_no ? `<tr><td>Paper no. / المستند الورقي</td><td colspan="3" class="ltr">${e(D.paper_no)}</td></tr>` : ''}</table>
      <table class="sd-t"><thead><tr><th>#</th><th>Code / الكود</th><th>Item / الصنف</th><th>Qty / الكمية</th>${got ? '<th>Received / وصل</th>' : ''}</tr></thead><tbody>${(D.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${e(l.code)}</td><td>${e(l.descr)}</td><td class="num">${fmt(l.qty)} ${e(l.unit)}</td>${got ? `<td class="num">${l.got == null ? '—' : l.got < l.qty ? `<b>${fmt(l.got)}</b>` : fmt(l.got)}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${[D.note, D.site_note, D.cancel && `${L('سبب الإلغاء', 'Cancelled because')}: ${D.cancel} (${D.cancel_by || ''})`].filter(Boolean).map(x => `<p>${e(x)}</p>`).join('')}<p class="sd-st">${e(SD_ST[d.status]?.[0] || d.status)}</p>
      <div class="sd-sign">${box('Store / المخازن', a, d.s1_name, d.s1_at)}${box('Site / الموقع', b, d.s2_name || '', d.s2_at, D.paper_path ? 'Signed on paper / موقّع على ورق' : '')}</div></div>`; }; }
{ const base = storeDocOpen; storeDocOpen = async function (x) { const d = typeof x === 'object' ? x : (await S.sb.from('store_docs').select('*').eq('id', x).maybeSingle()).data; await base(d || x); if (d?.kind !== 'sdn') return;
    const md = $$('.modal-bg').pop(), foot = $('.modal-f', md); if (!foot) return; const close = () => md.remove(), add = (id, cls, t, fn) => { foot.insertAdjacentHTML('beforeend', `<button class="btn ${cls}" id="${id}">${t}</button>`); $('#' + id, foot).onclick = () => { close(); fn(d); }; };
    if (d.data?.paper_path) { foot.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="sn-vp">📎 ${L('المستند الموقّع', 'Signed paper')}</button>${drvA(d.data.paper_path)}`); $('#sn-vp', foot).onclick = () => sdOpenPath(d.data.paper_path); }
    const ed = isStoreEd() && !posIs('viewer'); if (d.status === 'wait_site' && sdnCanRecv()) add('sn-rc', '', '✔ ' + L('سجّل الاستلام', 'Record the receipt'), sdnReceive);
    if (d.status === 'wait_site' && ed) add('sn-ap', 'ghost', '📎 ' + L('ارفع المستند الموقّع', 'Attach the signed paper'), sdnPaper);
    if (ed && (d.status === 'wait_site' || (d.status === 'done' && isCEO()))) add('sn-cx', 'red', L('إلغاء', 'Cancel'), sdnCancel); }; }
