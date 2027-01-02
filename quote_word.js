/* RAFCO ERP — "the final quotation is ready in Word": it is uploaded inside its order, the program reads it, fills the order's data from it and keeps the
   quotation ready, waiting for one button: "release to Sales".
   - The reading is plain code over RAFCO's own quotation form (jiWord in job_import.js, and the price table here). RAFCO AI is not asked, so it costs nothing.
   - The client's copy is the uploaded Word itself, never one made again from the template.
   - Nothing is saved before the person confirms, and the release keeps the approval there was: the CEO's own release goes to Sales, anybody else's goes to the CEO first.
   - Until the release the Word lies in the estimation folder, so Sales see it only after it is released.
   No new table: the record is quote_docs.data._wq. Loaded after price_steps.js and job_import.js. */
'use strict';
const QW = { rfq: null, docs: [], at: 0, steps: null };
const QW_OPEN = ['new', 'estimating', 'quote_review', 'quote_ready', 'quoted', 'revised', 'hold'];
const qwT = v => String(v ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
// 1,190,000.00 / $ 142,535.00 / SAR 5,000 / (10,000) / Included → a number, or null
function qwNum(v) { let t = qwT(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٬/g, ',').replace(/٫/g, '.'); if (/^(included|incl\.?|مشمول|شامل|free)$/i.test(t)) return 0;
  const neg = /^\(.*\)$/.test(t); t = t.replace(/^\(|\)$/g, '').replace(/(SAR|SR|USD|EUR|AED|ريال|\$|€)\.?/gi, '').replace(/[,\s]/g, '').replace(/\/-$/, ''); return /^-?\d*\.?\d+$/.test(t) ? Number(t) * (neg ? -1 : 1) : null; }
// one clear size in mm: "25,000 O/O", "±7,000 (low eave)". Anything with two sizes in it ("B1: 31,100 / B2: 29,950") is left to the person
const qwMm = v => { const m = /^[±~+\s]*([\d,]+(?:\.\d+)?)\s*(?:mm)?\s*(?:[oc]\/[oc])?\s*(?:\(.*\))?$/is.exec(qwT(v)); const n = m ? Number(m[1].replace(/,/g, '')) : 0; return n > 300 ? Math.round(n) : null; };

// ---------------------------------------------------------------- reading ----------------------------------------------------------------
function qwTables(u8) {
  const xml = new PizZip(u8).file('word/document.xml').asText(), W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', doc = new DOMParser().parseFromString(xml, 'application/xml'), kids = (e, t) => [...e.children].filter(x => x.localName === t);
  const text = p => [...p.getElementsByTagNameNS(W, '*')].map(x => x.localName === 't' ? x.textContent : x.localName === 'br' ? '\n' : x.localName === 'tab' ? ' ' : '').join('');
  return [...doc.getElementsByTagNameNS(W, 'tbl')].map(t => kids(t, 'tr').map(r => kids(r, 'tc').map(c => [...c.getElementsByTagNameNS(W, 'p')].map(text).join('\n').trim())));
}
// the price table: every form RAFCO's quotations use (with or without unit, quantity and rate; 1.1 or 05-15 A as numbers; per house; options after the total)
function qwPrices(tabs) {
  const H = { price: /price|amount|total|السعر|الإجمالي|القيمة/i, desc: /desc|البيان|الوصف|البند/i, unit: /^unit$|^الوحدة$/i, qty: /^(qty|quantity)|الكمية/i, rate: /(price|rate).*(unit|m2|m²)|unit\s*(price|rate)|^rate|سعر الوحدة/i }, found = [];
  for (const t of tabs) {
    const h = t.findIndex(r => r.length >= 3 && r.some(c => H.desc.test(c)) && H.price.test(r[r.length - 1])); if (h < 0) continue;
    const head = t[h], ix = k => head.findIndex(c => H[k].test(qwT(c))), at = { desc: ix('desc'), unit: ix('unit'), qty: ix('qty'), rate: ix('rate') }, items = []; let total = null, label = '';
    for (const r of t.slice(h + 1)) {
      const first = qwT(r.find(c => qwT(c))), v = r.length > 1 ? qwNum(r[r.length - 1]) : null;
      if (/\bvat\b|ضريبة/i.test(first) && !/excl|before|without|قبل|بدون|غير شامل/i.test(first)) break;
      if (/^(grand |net |final )?total\b|^(ال)?إجمالي/i.test(first)) { if (v != null) { total = v; label = first; } continue; }
      if (v == null || /^sub[\s-]*total/i.test(first) || (total != null && !/discount|خصم/i.test(r.join(' ')))) continue;
      const full = r.length === head.length, g = k => (full && at[k] >= 0 ? qwT(r[at[k]]) : ''), qty = qwNum(g('qty')) || 1, rate = qwNum(g('rate'));
      items.push({ desc: (full ? r[at.desc] : r.slice(0, -1).filter(c => qwT(c)).join(' ')).trim(), unit: g('unit') || 'L.S.', qty, unit_price: rate != null && Math.abs(rate * qty - v) <= Math.max(1, Math.abs(v) * 0.005) ? rate : v / qty, amount: v });
    }
    if (items.length || total != null) { const all = t.flat().join(' '); found.push({ items, total, label, cur: /USD|US Dollar|\$/i.test(all) ? 'USD' : /EUR|€/.test(all) ? 'EUR' : /\bAED\b/.test(all) ? 'AED' : 'SAR' }); }
  }
  const P = found[0] || { items: [], total: null, label: '', cur: 'SAR' }, sum = P.items.reduce((a, i) => a + i.amount, 0), k = P.total && sum ? P.total / sum : 1; P.more = found.length > 1;
  // "price per house" with a total for 16 houses
  if (k > 1.5 && k < 1000 && Math.abs(k - Math.round(k)) < 1e-6) { P.times = Math.round(k); P.items.forEach(i => { i.qty *= P.times; i.amount *= P.times; }); }
  P.items.forEach(i => { i.off = P.total == null && /^\W*(option|optional|provisional|اختياري)/i.test(i.desc); });
  return P;
}
const QW_ROW = [[/^(structure|frame) type/i, 'frame_type'], [/^no\. of diff/i, 'frames_types'], [/^(eave|low clear|clear) height/i, 'eave_height'], [/^bay spacing/i, 'bay_spacing'], [/^(roof )?dead load/i, 'dead_load'], [/^(roof )?collateral/i, 'collateral'], [/^(roof )?live load/i, 'live_load'], [/^seismic/i, 'seismic'], [/^other loads/i, 'other_loads'], [/^crane/i, 'crane']];
function qwBuildings(tabs, list) {   // jiWord's buildings, with the walls, the panels and the other names of the same rows
  const T = tabs.filter(t => /building parameters/i.test(t[0]?.[0] || '')); if (!list?.length || T.length !== list.length) return list || [];
  return list.map((b, i) => { b = { ...b }; for (const r of T[i].map(x => x.map(qwT))) {
    const w = /^(FEW|BEW|RSW|LSW)$/i.exec(r[0]); if (w && r.length >= 4) { const k = w[1].toLowerCase(); b[k + '_len'] = r[1]; b[k + '_h'] = r[2]; b[k + '_desc'] = r[3]; continue; }
    const p = /^(roof|wall)$/i.exec(r[0]); if (p && r.length >= 6) { const k = p[1].toLowerCase(); ['panel', 'thk', 'ral', 'ins', 'ins_thk'].forEach((x, j) => { b[`${k}_${x}`] = r[j + 1]; }); continue; }
    r.forEach((c, j) => { const f = QW_ROW.find(([re]) => re.test(c)); if (f && r[j + 1] && !b[f[1]]) b[f[1]] = r[j + 1]; }); } return b; });
}
function qwRead(u8) {
  let tabs; try { tabs = qwTables(u8); } catch (e) { throw new Error(L('الملف مش بيتفتح كوورد. احفظه من الوورد بصيغة docx وجرّب تاني', 'The file does not open as Word. Save it from Word as docx and try again')); }
  const w = jiWord(u8), P = qwPrices(tabs), D = { ...(w?.D || {}) }; delete D.items; for (const k of Object.keys(D)) if (typeof D[k] === 'string' && k !== 'scope_title') D[k] = qwT(D[k]);
  D.buildings = qwBuildings(tabs, D.buildings); return { known: !!w, rev: w?.rev ?? null, D, P };
}

// ---------------------------------------------------------------- what the order gets ----------------------------------------------------------------
const QW_DEF = new Set(Object.values(CH_BLD_DEF).concat(CH_PAINT).map(v => v.toLowerCase())), qwBlank = v => !qwT(v) || /^as per (drawing|quotation)$/i.test(qwT(v)) || QW_DEF.has(String(v).trim().toLowerCase());
const qwSame = (a, b) => qwT(a).toLowerCase() === qwT(b).toLowerCase(), qwMid = n => n.toLocaleString('en-US');
const qwJobNo = ref => /^\d{1,2}\.\d{1,4}\.\d{2,}/.test(ref || '');
// one line per thing that changes: { k, label, was, now, on, set(row, C) }. On by default, except the name the order is known by
function qwChanges(r, D, clash) {
  const out = [], C = r.charter?.buildings ? r.charter : null, add = (k, label, was, now, set, on = true) => { if (qwT(now) && !qwSame(was, now)) out.push({ k, label, was: qwBlank(was) ? '' : qwT(was), now: qwT(now), on: on || !qwT(was), set }); };
  add('location', L('الموقع', 'Location'), r.location, D.location, (row) => { row.location = D.location; });
  add('project_name', L('اسم المشروع', 'Project name'), r.project_name, D.project_title, (row) => { row.project_name = D.project_title; }, false);
  if (qwJobNo(D.ref) && !clash && (!r.job_no || r.job_no === r.pcode)) add('job_no', L('رقم التسعيرة', 'Quotation no.'), '', D.ref, row => { row.job_no = D.ref; });
  add('painting', L('الدهان', 'Painting'), C?.painting, D.finish_main, (row, c) => { c.painting = D.finish_main; });
  if (D.scope_title) { const has = /erect|install|تركيب/i.test(D.scope_title), was = C ? !!C.scope?.installation : null, t = v => v == null ? '' : v ? L('داخل', 'Included') : L('مش داخل', 'Not included'); add('installation', L('التركيب', 'Erection'), t(was), t(has), (row, c) => { c.scope = { ...c.scope, installation: has }; }); }
  const B = D.buildings || [], have = C?.buildings || [];
  B.forEach((b, i) => {
    const old = have.find(x => qwSame(x.name, b.name)) || (have.length === B.length ? have[i] : null), g = {}, seen = [], put = (k, v, label) => { if (!qwT(v) || /^-+$/.test(qwT(v)) || qwSame(old?.[k], v)) return; g[k] = qwT(v); seen.push([label, old && !qwBlank(old[k]) ? qwT(old[k]) : '', qwT(v)]); };
    for (const [k, l] of [['width', L('العرض', 'Width')], ['length', L('الطول', 'Length')], ['eave_height', L('الارتفاع', 'Eave')]]) { const n = qwMm(b[k]); if (n && n !== qwMm(old?.[k])) put(k, qwMid(n), l); }
    put('main_frames', b.frame_type, L('الفريم', 'Frames')); put('width_module', b.width_module, L('البحور', 'Width module')); put('bay_spacing', b.bay_spacing, L('الباكيات', 'Bays')); put('roof_slope', b.roof_slope, L('الميل', 'Slope')); put('roof_cladding', b.roof_panel, L('السقف', 'Roof')); put('wall_cladding', b.wall_panel, L('الحوائط', 'Walls'));
    const loads = Object.fromEntries([['dead_load', b.dead_load], ['live_load', b.live_load], ['collateral', b.collateral], ['wind_speed', b.wind], ['crane', b.crane]].filter(x => qwT(x[1]))), name = old?.name || b.name;
    if (!seen.length) return;
    out.push({ k: 'b' + i, label: `${L('مبنى', 'Building')} ${name}`, was: seen.filter(s => s[1]).map(s => `${s[0]}: ${s[1]}`).join(' · '), now: seen.map(s => `${s[0]}: ${s[2]}`).join(' · '), on: true, b: { name, g, loads },
      set: (row, c) => { let x = c.buildings.find(y => y.name === name); if (!x) { x = { name, ...Object.fromEntries(CH_BLD.map(([k]) => [k, ''])), roof_cladding: 'As per quotation', wall_cladding: 'As per quotation' }; c.buildings.push(x); } Object.assign(x, g); } });
  });
  return out;
}
// the revision it is kept under: the one written on the file, unless that one already left the house
const qwOpenDoc = (r, d) => !d.data?._sq && d.status === 'draft' && (!d.released_at || (!d.approved_at && ['new', 'estimating', 'quote_review'].includes(r.status)));
function qwRev(r, docs, rev) { const last = docs[0]; if (!last) return { rev: rev ?? 0 }; if (rev != null && rev > last.rev) return { rev }; if ((rev == null || rev === last.rev) && qwOpenDoc(r, last)) return { rev: last.rev, old: last }; return { rev: last.rev + 1, moved: rev != null }; }
function qwData(r, x, price, rev) {
  const D = x.D, S0 = k => D[k] || '', on = x.P.items.filter(i => !i.off), sum = hal(on.reduce((a, i) => a + i.amount, 0)), own = x.P.cur === 'SAR' && on.length && Math.abs(sum - price) <= 1;
  let items = own ? on.map(({ off, ...i }) => ({ ...i, amount: hal(i.amount) })) : [{ desc: `As per the attached quotation ${S0('ref')}`.trim(), unit: 'L.S.', qty: 1, unit_price: price, amount: price }];
  if (own) { const d = hal(price - items.reduce((a, i) => a + i.amount, 0)); if (d) { const big = items.reduce((a, i) => i.amount > a.amount ? i : a); big.amount = hal(big.amount + d); big.unit_price = big.amount / big.qty; } }   // a rounded total stays the printed one
  const opts = own ? x.P.items.filter(i => i.off).map(i => `Option, not in the total: ${i.desc.split('\n')[0]} = SAR ${n2(i.amount)}`) : [];
  const out = { rev: revS(rev), ref: S0('ref') || r.pcode, date: S0('date') || dotDate(today()), client: S0('client') || (S.clients || []).find(c => c.id === r.client_id)?.name || '', project_title: S0('project_title') || r.project_name || '', location: S0('location') || r.location || '' };
  for (const k of ['attn', 'scope_title', 'scope_subtitle', 'finish_cold', 'finish_main', 'supply_days', 'supply_period', 'erection_period', 'validity']) out[k] = S0(k);
  return { ...out, buildings: D.buildings || [], mezz: [], ladders: [], fascia: [], fascia_remarks: '', items, notes: [...(D.notes || []), ...opts], payment: D.payment || [] };
}

// ---------------------------------------------------------------- the window ----------------------------------------------------------------
const qwDocs = async id => fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', id).order('rev', { ascending: false }));
function qwWindow(r0) {
  if (!sqCanEdit()) return toast(L('رفع الكوتيشن للاستيميشن والمدير بس', 'Only Estimation and the CEO upload the quotation'), true);
  let x = null, r = r0, docs = [], ests = [], ch = [], clash = null, doubt = [], rv = null, file = null, busy = false, turn = 0;
  const m = modal({ wide: true, title: `📄 ${L('ارفع الكوتيشن النهائي', 'Upload the final quotation')} — ${esc(r.pcode || '')}`, foot: `<button class="btn green" id="qw-go" disabled>✔ ${L('اقفل البيانات وجهّز الكوتيشن', 'Fill the order and prepare the quotation')}</button><span class="muted" id="qw-miss"></span>`,
    body: `<label class="qw-file"><input type="file" id="qw-f" accept=".docx"><span>${L('ملف الوورد اللي هيروح للعميل. البرنامج بيقراه من غير RAFCO AI، يعني من غير تكلفة، ومفيش حاجة بتتسجل قبل ما تراجع.', 'The Word file the client gets. It is read without RAFCO AI, so at no cost, and nothing is saved before you review it.')}</span></label><div id="qw-st"></div>` });
  const st = h => { $('#qw-st', m.el).innerHTML = h; }, go = $('#qw-go', m.el), price = () => qwNum($('#qw-p', m.el)?.value || ''), say = t => { $('#qw-miss', m.el).textContent = t; };
  const ready = () => { const o = []; if (x) { if (!(price() > 0)) o.push(L('السعر', 'the price')); if (doubt.length && !$('#qw-sure', m.el)?.checked) o.push(L('تأكيد إن الملف بتاع الأوردر ده', 'that the file belongs to this order')); } go.disabled = busy || !x || !!o.length; say(x && o.length ? L('ناقص: ', 'Missing: ') + o.join('، ') : ''); };
  const sums = () => { const s = hal(x.P.items.filter(i => !i.off).reduce((a, i) => a + i.amount, 0)), p = price(), own = x.P.cur === 'SAR', b = $('#qw-sum', m.el); if (!b) return;
    b.innerHTML = `${p > 0 ? `${L('شامل الضريبة', 'With VAT')}: <b class="num">${n2(hal(p + hal(p * 0.15)))}</b>` : ''}${own && x.P.items.length && p !== s ? ` <button type="button" class="btn ghost sm" id="qw-use">${L('مجموع البنود المتعلّمة', 'Sum of the ticked lines')}: ${n2(s)}</button>` : ''}${p > 0 && !(own && Math.abs(s - p) <= 1) ? `<div class="msg wait">⚠ ${L('السعر ده مش مجموع البنود، فهيتسجل سطر واحد "حسب الكوتيشن المرفقة"', 'This price is not the sum of the lines, so it is kept as one line, "as per the attached quotation"')}</div>` : ''}`;
    $('#qw-use', b)?.addEventListener('click', () => { $('#qw-p', m.el).value = n2(s); sums(); ready(); }); };
  const show = () => {
    const D = x.D, P = x.P, warn = [], est = ests.reduce((a, e) => a + nz(e.results?.total), 0), sum = hal(P.items.reduce((a, i) => a + i.amount, 0)), sure = P.cur === 'SAR' && P.total > 0;
    if (!x.known) warn.push(L('الملف مش على نموذج كوتيشن رافكو، فبياناته ما اتقرتش. اكتب السعر، والملف نفسه هو اللي هيروح للعميل', 'The file is not on RAFCO’s quotation form, so its data was not read. Type the price; the file itself goes to the client'));
    if (P.cur !== 'SAR') warn.push(L(`الأسعار في الملف بالـ ${P.cur}${P.total ? ` (${n2(P.total)})` : ''} والبرنامج بالريال. اكتب السعر بالريال`, `The prices in the file are in ${P.cur}${P.total ? ` (${n2(P.total)})` : ''} and the program works in SAR. Type the price in SAR`));
    else if (P.total == null && P.items.length) warn.push(L('مفيش إجمالي مكتوب في الملف. علّم على البنود اللي داخلة في السعر، أو اكتب السعر بإيدك', 'The file has no written total. Tick the lines that are in the price, or type it'));
    else if (P.total != null && P.items.length && Math.abs(sum - P.total) > 1) warn.push(L(`مجموع البنود ${n2(sum)} والإجمالي المكتوب ${n2(P.total)}. راجع الملف`, `The lines add up to ${n2(sum)} and the written total is ${n2(P.total)}. Check the file`));
    else if (P.total == null) warn.push(L('السعر ما اتقراش من الملف. اكتبه بإيدك', 'The price was not read from the file. Type it'));
    if (P.more) warn.push(L('في الملف أكتر من جدول أسعار. اتاخد الأول بس، راجع السعر', 'The file has more than one price table. Only the first is used; check the price'));
    if (rv.moved) warn.push(L(`الملف مكتوب عليه Rev${revS(x.rev)}، بس الأوردر عليه Rev${revS(docs[0].rev)} خلاص، فهيتسجل Rev${revS(rv.rev)}. لو رايح للعميل عدّل الرقم في الوورد`, `The file says Rev${revS(x.rev)}, but the order already has Rev${revS(docs[0].rev)}, so it is kept as Rev${revS(rv.rev)}. If it goes to the client, change the number in the Word`));
    { const n = /rev[\s._-]*(\d{1,2})(?!\d)/i.exec(file.name); if (n && x.rev != null && Number(n[1]) !== x.rev) warn.push(L(`اسم الملف فيه Rev${revS(Number(n[1]))} والمكتوب جواه Rev${revS(x.rev)}. اللي جواه هو اللي العميل بيشوفه، راجعه`, `The file’s name says Rev${revS(Number(n[1]))} and the page inside says Rev${revS(x.rev)}. The client sees the one inside; check it`)); }
    { const q = (D.buildings || []).filter(b => ['width', 'length', 'eave_height'].some(k => qwT(b[k]) && qwMm(b[k]) == null)).map(b => b.name); if (q.length) warn.push(L(`مقاسات ${q.join('، ')} مكتوبة في الملف بأكتر من رقم، فاللي مش واضح منها ما اتكتبش في الأوردر. اكتبه بإيدك من بيانات الأوردر`, `Sizes of ${q.join(', ')} have more than one number in the file, so the unclear ones are not written in the order. Type them in the order’s data`)); }
    if (rv.old) warn.push(L(`هيتحط مكان مسودة Rev${revS(rv.old.rev)} الموجودة على الأوردر`, `It replaces the Rev${revS(rv.old.rev)} draft on the order`));
    if (est > 0 && sure && Math.abs(est - P.total) > 1) warn.push(L(`الاستيميشن في البرنامج ${n2(est)} والكوتيشن ${n2(P.total)}. سعر الكوتيشن هو اللي هيتاخد، والاستيميشن مش هيتغير`, `The estimation here is ${n2(est)} and the quotation ${n2(P.total)}. The quotation’s price is taken; the estimation stays as it is`));
    const tick = P.cur === 'SAR' && P.total == null, rest = [[L('العميل', 'Client'), D.client], ['Attn', D.attn], [L('التاريخ', 'Date'), D.date], [L('نطاق العمل', 'Scope'), [D.scope_title, D.scope_subtitle].filter(Boolean).join(' ')], [L('مدة التوريد', 'Supply'), D.supply_period || D.supply_days], [L('مدة التركيب', 'Erection'), D.erection_period], [L('الصلاحية', 'Validity'), D.validity], [L('الدفع', 'Payment'), (D.payment || []).join('\n')], [L('الملاحظات', 'Notes'), (D.notes || []).length ? L(`${D.notes.length} ملاحظة`, `${D.notes.length} notes`) : '']];
    st(`${doubt.length ? `<div class="msg err" id="qw-doubt">⚠ ${doubt.join('<br>')}<label class="chk"><input type="checkbox" id="qw-sure"> ${L('راجعت، والملف ده بتاع الأوردر ده', 'I checked: this file belongs to this order')}</label></div>` : x.known ? `<div class="msg ok">✔ ${L('الملف اتقرا', 'The file was read')}: <b class="ltr">${esc(D.ref || '')} Rev${revS(rv.rev)}</b></div>` : ''}
      ${warn.length ? `<div class="msg wait" id="qw-warn">${warn.map(w => '⚠ ' + esc(w)).join('<br>')}</div>` : ''}
      <h3 class="sec">${L('السعر', 'Price')}</h3>${P.items.length ? `<div class="tbl-wrap qw-items"><table class="lines"><tbody>${P.items.map((i, n) => `<tr>${tick ? `<td><input type="checkbox" data-qi="${n}" ${i.off ? '' : 'checked'} aria-label="${L('داخل في السعر', 'In the price')}"></td>` : ''}<td class="ltr" style="text-align:start">${esc(i.desc.split('\n')[0].slice(0, 140))}</td><td class="num">${fmt(i.qty, 2)} ${esc(i.unit)}</td><td class="num">${n2(i.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="qw-price"><label for="qw-p">${L('السعر قبل الضريبة (ريال)', 'Price before VAT (SAR)')}</label><input id="qw-p" class="ltr" inputmode="decimal" value="${sure ? n2(P.total) : ''}"><span id="qw-sum"></span></div>
      ${ch.length ? `<h3 class="sec">${L('بيانات الأوردر اللي هتتكتب', 'What is written in the order')}</h3><div class="tbl-wrap"><table class="lines" id="qw-ch"><thead><tr><th></th><th>${L('البيان', 'Item')}</th><th>${L('دلوقتي', 'Now')}</th><th>${L('من الكوتيشن', 'From the quotation')}</th></tr></thead><tbody>${ch.map((c, i) => `<tr><td><input type="checkbox" data-qc="${i}" ${c.on ? 'checked' : ''} aria-label="${esc(c.label)}"></td><td>${esc(c.label)}</td><td class="muted"><bdi>${esc(c.was) || '—'}</bdi></td><td><bdi>${esc(c.now)}</bdi></td></tr>`).join('')}</tbody></table></div>` : x.known ? `<div class="muted">✔ ${L('بيانات الأوردر زي الكوتيشن', 'The order’s data is the same as the quotation')}</div>` : ''}
      ${x.known ? `<details class="qw-rest"><summary>${L('باقي اللي اتقرا من الكوتيشن', 'The rest of what was read')}</summary><table class="lines"><tbody>${rest.map(([k, v]) => `<tr><td>${k}</td><td style="white-space:pre-line"><bdi>${esc(v) || `<span class="muted">${L('مش مكتوب في الملف', 'not in the file')}</span>`}</bdi></td></tr>`).join('')}</tbody></table></details>` : ''}`);
    $('#qw-p', m.el).oninput = () => { sums(); ready(); }; $('#qw-sure', m.el)?.addEventListener('change', ready);
    $$('[data-qi]', m.el).forEach(b => b.onchange = () => { x.P.items[b.dataset.qi].off = !b.checked; sums(); }); $$('[data-qc]', m.el).forEach(b => b.onchange = () => { ch[b.dataset.qc].on = b.checked; });
    sums(); ready();
  };
  $('#qw-f', m.el).onchange = async e => {
    const f = e.target.files[0], my = ++turn; x = null; ready(); if (!f) return st(''); st(`<div class="loading">${L('بيقرا الملف…', 'Reading the file…')}</div>`);
    try {
      if (!/\.docx$/i.test(f.name)) throw new Error(L('لازم ملف وورد docx. لو عندك doc قديم افتحه واحفظه docx', 'It must be a Word docx file. Open an old doc and save it as docx'));
      await loadScript('pizzip.min.js'); const u8 = new Uint8Array(await f.arrayBuffer()), y = qwRead(u8);
      const [row, dd, es] = await Promise.all([S.sb.from('rfqs').select('*').eq('id', r0.id).single(), qwDocs(r0.id), fetchAll(() => S.sb.from('estimations').select('building,results').eq('rfq_id', r0.id))]); if (row.error) throw row.error;
      const ref = y.D.ref || ''; let hit = null; if (ref) for (const [c, v] of [['job_no', jiNos(ref)], ['pcode', [ref]]]) { const q = await S.sb.from('rfqs').select('id,pcode,project_name').in(c, v); if (q.error) throw q.error; hit = hit || (q.data || []).find(o => String(o.id) !== String(r0.id)) || null; }
      if (my !== turn) return;
      r = { ...r0, ...row.data }; docs = dd; ests = es; clash = hit; file = f; doubt = [];
      if (!QW_OPEN.includes(r.status)) throw new Error(L('الأوردر ده عدّى مرحلة الكوتيشن، فمينفعش يترفع عليه كوتيشن جديدة', 'This order is past the quotation stage'));
      const mine = [r.pcode, ...jiNos(r.job_no || '')].filter(Boolean).some(n => jiNos(ref).includes(n)) || (ref && jiNos(ref).some(n => String(r.project_name || '').includes(n))), cl = (S.clients || []).find(c => c.id === r.client_id), names = [cl?.name, cl?.name_ar].map(jiName).filter(Boolean), nm = jiName(y.D.client || '');
      if (clash && !mine) doubt.push(L(`رقم الكوتيشن ${esc(ref)} متسجل على أوردر تاني: ${esc(clash.pcode)} — ${esc(clash.project_name || '')}`, `Quotation ${esc(ref)} is registered on another order: ${esc(clash.pcode)} — ${esc(clash.project_name || '')}`));
      else if (ref && !mine && /^P\d{4,}/.test(ref)) doubt.push(L(`الملف مكتوب عليه ${esc(ref)} والأوردر ده ${esc(r.pcode)}`, `The file says ${esc(ref)} and this order is ${esc(r.pcode)}`));
      if (nm && names.length && !mine && !/department|procurement/.test(nm) && !names.some(a => a.split(' ').some(w => w.length > 2 && nm.split(' ').includes(w)))) doubt.push(L(`العميل في الملف "${esc(y.D.client)}" وعلى الأوردر "${esc(cl.name)}"`, `The client in the file is "${esc(y.D.client)}" and on the order "${esc(cl.name)}"`));
      rv = qwRev(r, docs, y.rev); ch = qwChanges(r, y.D, clash); x = y; show();
    } catch (er) { if (my === turn) { x = null; st(`<div class="msg err" id="qw-err">✖ ${esc(errText(er))}</div>`); ready(); } }
  };
  go.onclick = () => { run(); };   // returns nothing: see job_import.js on the one-press guard
  async function run() {
    if (busy || !x || go.disabled) return; busy = true; go.disabled = true; $('#qw-f', m.el).disabled = true; let kept = false;
    try {
      say(L('بيرفع الملف…', 'Uploading the file…')); const p = price(), now = new Date().toISOString(), fresh = await qwDocs(r.id);
      if ((fresh[0]?.id || null) !== (docs[0]?.id || null) || (fresh[0]?.updated_at || null) !== (docs[0]?.updated_at || null)) throw new Error(L('الكوتيشن اتغيرت دلوقتي من حد تاني. اختار الملف من جديد', 'The quotation was just changed by someone else. Choose the file again'));
      const path = await putFile(r.pcode, 'estimation', `Final_quotation_Rev${revS(rv.rev)}_${file.name}`, file); say(L('بيسجّل البيانات…', 'Saving…'));
      // the order first leaves "new": a change while it is new is announced as an edit by Sales
      const back = ['new', 'quote_review'].includes(r.status); if (back) { const { error } = await S.sb.from('rfqs').update({ status: 'estimating' }).eq('id', r.id); if (error) throw error; r.status = 'estimating'; }
      const data = { ...qwData(r, x, p, rv.rev), _wq: { file: file.name, path, by: myName(), at: now } }, row = { rfq_id: r.id, rev: rv.rev, data, total: hal(data.items.reduce((a, i) => a + i.amount, 0)), status: 'draft', updated_at: now, docx_path: null, pdf_path: null, pdf_error: null, released_at: null, approved_at: null, approved_by_name: null };
      const q = rv.old ? await S.sb.from('quote_docs').update(row).eq('id', rv.old.id).select('id') : await S.sb.from('quote_docs').insert(row).select('id'); if (q.error) throw q.error; if (!q.data?.length) throw new Error(L('الكوتيشن ما اتسجلتش. راجع صلاحيتك', 'The quotation was not saved. Check your permission')); kept = true;
      const on = ch.filter(c => c.on), up = {}, C = r.charter?.buildings ? JSON.parse(JSON.stringify(r.charter)) : { ...newCharter(), ...(r.charter || {}), buildings: [], painting: '' }, was = JSON.stringify(C); on.forEach(c => c.set(up, C)); if (JSON.stringify(C) !== was) up.charter = C;
      const blds = on.filter(c => c.b).map(c => c.b); if (blds.length) { const old = await fetchAll(() => S.sb.from('est_buildings').select('*').eq('rfq_id', r.id));
        for (const b of blds) { const g = b.g, rec = { ...b.loads }, o = old.find(y => qwSame(y.name, b.name)); for (const k of ['width', 'length', 'eave_height']) if (g[k]) rec[k] = mmToM(g[k]);
          for (const [k, c] of [['spans', 'width_module'], ['bay_spacing', 'bay_spacing'], ['roof_slope', 'roof_slope'], ['frame_type', 'main_frames'], ['end_walls', 'wall_cladding'], ['side_walls', 'wall_cladding']]) if (g[c]) rec[k] = g[c];
          const { error } = o ? await S.sb.from('est_buildings').update(rec).eq('id', o.id) : await S.sb.from('est_buildings').insert({ rfq_id: r.id, name: b.name, sort: C.buildings.findIndex(y => y.name === b.name), ...rec }); if (error) throw error; } }
      // last, so that choosing the file again after a broken save still finds what is left to write
      if (Object.keys(up).length) { const { error } = await S.sb.from('rfqs').update(up).eq('id', r.id); if (error) throw error; }
      await logEvent(r, 'note', `📄 ${L('الكوتيشن النهائي اترفع وورد وجاهز', 'The final quotation was uploaded in Word and is ready')} Rev${revS(rv.rev)} — ${n2(row.total)} SAR — ${file.name}${on.length ? ` — ${L('اتحدّث', 'updated')}: ${on.map(c => c.label).join('، ')}` : ''} — ${myName()}`);
      busy = false; m.close(); QW.at = 0; if (typeof refreshInbox === 'function') refreshInbox(); toast(L('الكوتيشن جاهزة. فاضل زرار الرفع للسيلز ✔', 'The quotation is ready. Only the release to Sales is left ✔')); openRfq(r.id, 'quotes');
    } catch (e) { busy = false; $('#qw-f', m.el).disabled = false; go.disabled = false; say('');
      const t = errText(e) + (kept ? ' — ' + L('الكوتيشن نفسها اتسجلت، بس بيانات الأوردر ما كملتش. اختار الملف تاني علشان تكمل', 'The quotation itself is saved, but the order’s data is not complete. Choose the file again to finish') : ''); $('#qw-err', m.el)?.remove(); $('#qw-st', m.el).insertAdjacentHTML('afterbegin', `<div class="msg err" id="qw-err">✖ ${esc(t)}</div>`); if (kept) { x = null; go.disabled = true; QW.at = 0; } }
  }
}

// ---------------------------------------------------------------- release: the same steps as "issue the quotation" (quote.js), with the uploaded Word ----------------------------------------------------------------
async function qwRelease(r, d, btn) {
  const ceo = S.profile?.role === 'admin', rev = revS(d.rev), W = d.data._wq;
  if (!(await confirmBox(`${ceo ? L('ترفع الكوتيشن للسيلز؟', 'Release the quotation to Sales?') : L('تبعت الكوتيشن للمدير يعتمدها؟ بعد اعتماده بتروح للسيلز.', 'Send the quotation to the CEO? After the approval it goes to Sales.')}\n${r.pcode} — Rev${rev} — ${n2(d.total)} SAR (${L('قبل الضريبة', 'before VAT')})`))) return;
  if (btn) { btn.disabled = true; btn.textContent = L('بيرفع…', 'Releasing…'); }
  try {
    const { data: now, error: e0 } = await S.sb.from('quote_docs').select('released_at,updated_at').eq('id', d.id).maybeSingle(); if (e0) throw e0; if (!now || now.released_at || now.updated_at !== d.updated_at) { toast(L('الكوتيشن اتغيرت أو اترفعت خلاص', 'The quotation was changed or already released'), true); QW.at = 0; return openRfq(r.id, 'quotes'); }
    const base = `RAFCO_Quotation_${r.pcode || r.job_no}_${String(d.data.project_title || r.project_name || '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 80)}_Rev${rev}`, { blob } = await getBlob(W.path), u8 = new Uint8Array(await blob.arrayBuffer());
    const docx = await putFile(r.pcode, 'quotation', base + '.docx', new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })); let pdf = null, why = null;
    if (window.desktop?.docxToPdf) try { const p = await window.desktop.docxToPdf(u8, base + '.pdf'); if (p?.error) throw new Error(p.error); pdf = await putFile(r.pcode, 'quotation', base + '.pdf', new Blob([p.pdf], { type: 'application/pdf' })); } catch (e) { why = String(e.message || e).slice(0, 500); }
    const t = new Date().toISOString(), { data: rel, error } = await S.sb.from('quote_docs').update({ docx_path: docx, pdf_path: pdf, pdf_error: why, released_at: t, approved_at: ceo ? t : null, approved_by_name: ceo ? S.profile.full_name || S.profile.email || '' : null }).eq('id', d.id).is('released_at', null).select('id'); if (error) throw error;
    if (!rel?.length) { toast(L('العرض ده اتصدر قبل كده ✔', 'This quotation was already released ✔')); return; }
    { const { error: e } = await S.sb.from('quote_docs').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', d.rev).in('status', ['draft', 'sent']); if (e) throw e; }
    { const { error: e } = await S.sb.from('rfqs').update({ status: ceo ? 'quote_ready' : 'quote_review' }).eq('id', r.id); if (e) throw e; }
    await logEvent(r, 'note', `Quotation Rev${rev} released (uploaded Word)${ceo ? ' (approved by the CEO)' : ' — waiting for the CEO approval'}`);
    if (ceo) await notify(rfqOwner(r), `📄 ${r.pcode}: عرض السعر Rev${rev} جاهز — ابعته للعميل`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id }); else await notify('ceo', `📄 ${r.pcode}: عرض سعر Rev${rev} صدر من الاستيميشن — مستني اعتمادك`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id });
    QW.at = 0; refreshInbox(); toast((ceo ? L('الكوتيشن اترفعت للسيلز ✔', 'The quotation is with Sales ✔') : L('الكوتيشن عند المدير للاعتماد ✔', 'The quotation is with the CEO for approval ✔')) + (why ? ' — ' + L('الـ PDF ما اتعملش: ', 'PDF not made: ') + pdfErrAr(why) : pdf ? '' : ' — ' + L('الـ PDF بيتعمل من برنامج الكمبيوتر', 'The PDF is made from the desktop program'))); openRfq(r.id, 'quotes');
  } catch (e) { fail(e); if (btn) { btn.disabled = false; btn.textContent = L('جرّب تاني', 'Try again'); } }
}

// ---------------------------------------------------------------- the card on the Estimation and Quotation tabs ----------------------------------------------------------------
function qwCard(host, r, docs) {
  const d = docs[0], W = d?.data?._wq, ceo = S.profile?.role === 'admin', wait = W && !d.released_at, open = QW_OPEN.includes(r.status); if (!W && !open) { host.innerHTML = ''; return false; }
  const up = (t, c) => open ? `<button type="button" class="btn ${c}" data-qw="up">📄 ${t}</button>` : '', see = `<button type="button" class="btn ghost" data-qw="see">👁 ${L('البيانات', 'Data')}</button><button type="button" class="btn ghost" data-qw="word">⬇ Word</button>`;
  host.innerHTML = wait ? `<div class="qw-card ready"><div><b>✔ ${L('الكوتيشن جاهزة ومستنية الرفع للسيلز', 'The quotation is ready, waiting for the release to Sales')}</b><div><span class="ltr">Rev${revS(d.rev)}</span> · ${L('قبل الضريبة', 'Before VAT')} <b class="num">${n2(d.total)}</b> · <bdi class="muted">${esc(W.file)}</bdi></div>${ceo ? '' : `<div class="muted">${L('بتعدي على المدير يعتمدها الأول', 'The CEO approves it first')}</div>`}</div><div class="qw-act"><button type="button" class="btn green" data-qw="go">📤 ${ceo ? L('ارفع للسيلز', 'Release to Sales') : L('ابعت للمدير', 'Send to the CEO')}</button>${see}${up(L('ملف تاني بداله', 'Another file instead'), 'ghost')}</div></div>`
    : W ? `<div class="qw-card"><div><b>${d.approved_at ? '✔ ' + L('الكوتيشن عند السيلز', 'The quotation is with Sales') : r.status === 'quote_review' ? '⏳ ' + L('الكوتيشن عند المدير للاعتماد', 'The quotation is with the CEO') : '↩ ' + L('الكوتيشن رجعت للتعديل', 'The quotation came back for changes')}</b><div><span class="ltr">Rev${revS(d.rev)}</span> · ${L('قبل الضريبة', 'Before VAT')} <b class="num">${n2(d.total)}</b></div></div><div class="qw-act">${see}${up(L('ارفع ملف معدّل', 'Upload a changed file'), 'ghost')}</div></div>`
    : `<div class="qw-card"><div><b>${L('عندك الكوتيشن النهائي جاهز في وورد؟', 'Is the final quotation ready in Word?')}</b><div class="muted">${L('ارفعه، والبرنامج يقراه ويكمّل بيانات الأوردر ويجهّز الكوتيشن، من غير تكلفة RAFCO AI.', 'Upload it: the program reads it, completes the order and prepares the quotation, at no RAFCO AI cost.')}</div></div><div class="qw-act">${up(L('ارفع الكوتيشن النهائي', 'Upload the final quotation'), '')}</div></div>`;
  const act = { up: () => qwWindow(r), go: b => { qwRelease(r, d, b); }, see: () => quotePreview(d.data, r), word: () => downloadPath(d.docx_path || W.path) };
  $$('[data-qw]', host).forEach(b => b.onclick = () => { act[b.dataset.qw](b); }); return !!W;
}
if (typeof psDraw === 'function') { const base = psDraw; psDraw = function (B, c) {
  base(B, c); if (!c.ed || !sqCanEdit()) return; const ps = $('#ps', B), host = document.createElement('div'); host.id = 'qw'; ps.before(host);
  const put = () => { if (!host.isConnected) return; const closed = qwCard(host, c.r, QW.docs) && QW.steps !== c.r.id; ps.hidden = closed;
    if (closed) { host.insertAdjacentHTML('beforeend', `<button type="button" class="btn ghost sm" id="qw-steps">${L('افتح خطوات التسعير', 'Open the pricing steps')}</button>`); $('#qw-steps', host).onclick = () => { QW.steps = c.r.id; put(); }; } };
  if (QW.rfq === c.r.id && Date.now() - QW.at < 30000) return put();
  const id = c.r.id; qwDocs(id).then(d => { QW.rfq = id; QW.docs = d; QW.at = Date.now(); put(); }).catch(e => console.warn(e)); }; }
{ const base = tabWordQuotes; tabWordQuotes = async function (B, r, blds, legacy) { await base(B, r, blds, legacy); if (!sqCanEdit() || !$('#wq-grid', B)) return;
  const d = await qwDocs(r.id).catch(() => null); if (!d || !$('#wq-grid', B)) return; const host = document.createElement('div'); host.id = 'qw'; qwCard(host, r, d); $('#qw', B)?.remove(); B.prepend(host); }; }
// an uploaded quotation is changed in its Word, not in the editor: the editor would make the client another file than the uploaded one
{ const base = editQuote; editQuote = async function (r, blds, ests, doc, prev, rev) { if (doc?.data?._wq) return doc.released_at ? openReleasedQuote(doc, r) : quotePreview(doc.data, r); return base(r, blds, ests, doc, prev, rev); }; }
{ const base = buildQuoteDraft; buildQuoteDraft = function (r, client, blds, ests, prev, rev) { const D = base(r, client, blds, ests, prev, rev); if (prev) delete D._wq; return D; }; }
