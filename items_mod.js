/* RAFCO ERP 2.22 — items catalog (item cards with a real code), stock value at moving average cost, heat traceability,
   supplier offers comparison on a purchase request, three-way match (PO / received / invoiced) before a supplier invoice is approved. */
const ITEM_CAT = { material: ['خامات (حديد)', 'Material (steel)'], sheeting: ['ساندويتش / شيتنج', 'Sheeting'], consumable: ['مستهلكات', 'Consumables'], spare: ['قطع غيار', 'Spare parts'],
  service: ['خدمة (تصميم، تصنيع، تركيب…)', 'Service (design, fabrication, erection…)'], asset: ['أصل', 'Asset'], other: ['أخرى', 'Other'] };
// the store section of an item: from its category first, then from its name and type (the catalog has no section column)
const ITEM_SEC = { steel: ['ماتريال (حديد)', 'Material (steel)'], paint: ['دهانات', 'Paints'], consumable: ['مستهلكات', 'Consumables'], tool: ['عِدد وأدوات', 'Tools'], fastener: ['مسامير وأنكورات (Fasteners)', 'Fasteners'],
  sheet: ['ميتال ديك وبانل وصاج معرّج', 'Metal deck, panels and corrugated sheet'], spare: ['قطع غيار', 'Spare parts'], other: ['أخرى', 'Other'] };
const SEC_RE = [
  ['tool', /\b(drill(ing)? (machine|bits?)|drill bits?|grinder|spanner|wrench|hammer|pliers|screw ?driver|tape measure|measuring tape|chisel|hack ?saw|brush(es)?|roller|spray gun|ladder|clamps?|sockets?|tool ?(box|kit|s)?|welding machine)\b|(?<!\p{L})(ال)?(مفتاح|شاكوش|بنطة|بنط|فرشة|فرش|رول دهان|كماشة|مفك|عدة|عِدة|أدوات|ادوات|صاروخ|شنيور)(?!\p{L})/iu],
  ['paint', /\b(paints?|primer|epoxy|thinner|polyurethane|top ?coat|mid ?coat|zinc rich|hardener|enamel|sigma(cover|dur|zinc)|jotun|hempel|jota\w+|hardtop)\b|(?<!\p{L})(ال)?(دهان|بويه|بوية|برايمر|تنر|ثنر|ايبوكسي|إيبوكسي)(?!\p{L})/iu],
  ['fastener', /\b(bolts?|nuts?|washers?|screws?|anchors?|anchor rods?|rivets?|fasteners?|shear studs?|stud bolts?|threaded rods?)\b|(?<!\p{L})(ال)?(مسمار|مسامير|صامولة|صواميل|وردة|ورد|برغي|براغي|أنكور|انكور|جاويط|فيشر)(?!\p{L})/iu],
  ['sheet', /\b(metal deck|deck(ing)?( sheets?)?|sandwich|panels?|corrugated|sheeting|cladding|flashings?|ridge cap|gutter|trims?)\b|(?<!\p{L})(ال)?(ميتال ديك|بانل|ساندو?يتش|معرج|معرّج|شينكو|فلاشن)(?!\p{L})/iu]];
const SEC_CONS = /\b(consumables?|welding|electrodes?|wire|discs?|disks?|gas|oxygen|argon|acetylene|co2|gloves?|tapes?|grit|flux)\b|(?<!\p{L})(ال)?(مستهلكات|سلك|أسلاك|ديسك|ديسكات|غاز|أكسجين|اكسجين|ارجون|جوانتي|شريط|الكترود)(?!\p{L})/iu;
const SEC_CAT = { spare: 'spare', service: 'other', asset: 'other', sheeting: 'sheet' };
function itemSec(i) {
  if (SEC_CAT[i.category]) return SEC_CAT[i.category];
  const t = [i.name, i.name_ar, i.type].filter(Boolean).join(' '), hit = SEC_RE.find(([, re]) => re.test(t));
  // everything received in the store gets a "material" card by itself, so the category alone does not mean steel: a steel type does
  if (i.type && Calc.TYPES.includes(i.type) && i.type !== 'CORRUGATED SHEET') return 'steel';
  return hit ? hit[0] : i.category === 'consumable' || SEC_CONS.test(t) ? 'consumable' : i.category === 'material' && (i.type || i.thk || /\b(plates?|beam|angle|pipe|tube|channel|rod|bar|ipe|hea|heb|upn|shs|rhs|chs)\b|حديد|صاج|زاوية|ماسورة|كمرة/i.test(t)) ? 'steel' : 'other';
}
const secOptions = () => `<option value="">${L('كل الأقسام', 'All sections')}</option>${Object.entries(ITEM_SEC).map(([k, v]) => `<option value="${k}">${esc(L(v[0], v[1]))}</option>`).join('')}`;
// the section of every stock line, from its catalog card (the same answer as in the catalog), or from its own description when it has none
function stockSecs(rows, cards) { const by = Object.fromEntries(cards.map(c => [c.mat_code || c.code, c])); rows.forEach(r => { const c = by[r.code]; r.card = c || null; r.sec = itemSec(c || { name: r.descr, type: r.type, thk: r.thk, category: 'material' }); }); return rows; }
let ITEMS = null;
async function itemsLoad(force) { if (!ITEMS || force) ITEMS = await fetchAll(() => S.sb.from('items').select('*').order('code')).catch(() => []); return ITEMS; }
const canItems = () => isCEO() || hasR(['admin', 'accountant', 'storekeeper', 'procurement']);

async function pageItems() {
  if (!ACC.accs.length) await accLoad().catch(() => {});
  const [its, cost] = await Promise.all([itemsLoad(true), fetchAll(() => S.sb.from('v_item_cost').select('*')).catch(() => [])]);
  const C = Object.fromEntries(cost.map(c => [c.code, c]));
  const rows = its.map(i => { const c = C[i.mat_code || i.code] || {}; return { ...i, on_hand: nz(c.on_hand), rafco: nz(c.rafco_on_hand), avg: nz(c.avg_price), avg_kg: nz(c.avg_price_kg), value: Math.round(nz(c.on_hand) * nz(c.avg_price) * 100) / 100, last_in: c.last_in || '' }; });
  $('#page').innerHTML = `<div class="page-head"><h1>📇 ${L('كتالوج الأصناف', 'Items catalog')}</h1><div class="grow"></div><button class="btn ghost" id="it-heat">🔥 ${L('تتبّع Heat No.', 'Heat trace')}</button>
      <button class="btn ghost" id="it-xl">⬇ Excel</button>${isStoreEd() ? `<button class="btn ghost" id="it-op">📥 ${L('رصيد أول المدة', 'Opening stock')}</button>` : ''}${canItems() ? `<button class="btn green" id="it-new">+ ${L('صنف', 'Item')}</button>` : ''}</div>
    <p class="muted">${L('كل صنف ليه كارت بكود ثابت: بيتستخدم في الفواتير دلوقتي وفي المخزن بعدين. أصناف الحديد بتتعمل أوتوماتيك من كود المخزن (MT-…). التكلفة = متوسط مرجّح من كل الاستلامات.', 'Every item has a card with a fixed code: used on invoices now and in the store later. Steel items are created automatically from the store code (MT-…). Cost = weighted average of all receipts.')}</p>
    <div class="filters"><div><label>${L('قسم المخزن', 'Store section')}</label><select id="it-sec">${secOptions()}</select></div>
      <div><label>${L('الفئة', 'Category')}</label><select id="it-c"><option value="">${L('الكل', 'All')}</option>${Object.entries(ITEM_CAT).map(([k, v]) => `<option value="${k}">${esc(L(v[0], v[1]))}</option>`).join('')}</select></div>
      <div><label class="chk"><input type="checkbox" id="it-s"> ${L('اللي ليه رصيد بس', 'With stock only')}</label></div></div><div id="it-g"></div>`;
  const g = grid($('#it-g'), { rows: [], footer: true, filters: true, onRow: i => itemCard(i), cols: [{ key: 'code', label: L('الكود', 'Code'), f: i => `<b class="ltr">${esc(i.code)}</b>` },
    { key: 'name', label: L('الصنف', 'Item'), f: i => `${esc(i.name)}${i.name_ar ? `<div class="muted">${esc(i.name_ar)}</div>` : ''}` }, { key: 'category', label: L('الفئة', 'Category'), v: i => L(...(ITEM_CAT[i.category] || [i.category, i.category])) },
    { key: 'sec', label: L('قسم المخزن', 'Store section'), v: i => L(...ITEM_SEC[itemSec(i)]) }, { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'on_hand', label: L('الرصيد', 'On hand'), num: true }, { key: 'avg', label: L('متوسط التكلفة', 'Avg cost'), num: true },
    { key: 'value', label: L('قيمة المخزون', 'Stock value'), num: true, sum: true }, { key: 'sale_price', label: L('سعر البيع', 'Sale price'), num: true }, { key: 'last_in', label: L('آخر وارد', 'Last in') },
    { key: 'active', label: '', f: i => i.active ? '' : `<span class="pill gray">${L('موقوف', 'Inactive')}</span>` }] });
  const filter = () => { const c = $('#it-c').value, s = $('#it-s').checked, k = $('#it-sec').value; g.set(rows.filter(i => (!c || i.category === c) && (!k || itemSec(i) === k) && (!s || i.on_hand > 0))); };
  $('#it-op')?.addEventListener('click', openingStock); $('#it-sec').onchange = filter; $('#it-c').onchange = filter; $('#it-s').onchange = filter; filter();
  $('#it-new')?.addEventListener('click', () => itemCard(null));
  $('#it-xl').onclick = () => exportXlsx(rows, [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'name_ar', label: 'Arabic name' }, { key: 'category', label: 'Category' }, { key: 'sec', label: 'Store section', x: i => ITEM_SEC[itemSec(i)][1] }, { key: 'unit', label: 'Unit' },
    { key: 'on_hand', label: 'On hand' }, { key: 'avg', label: 'Avg cost' }, { key: 'avg_kg', label: 'Avg cost / kg' }, { key: 'value', label: 'Stock value' }, { key: 'sale_price', label: 'Sale price' }, { key: 'purchase_price', label: 'Purchase price' }], 'Items_catalog');
  $('#it-heat').onclick = heatTrace;
}
// ---------- opening stock of RAFCO's own store (project 1001), for goods that did not come through a purchase order ----------
// The CEO opens it for the count and closes it after (app_settings.opening_items_on, closed until he opens it). It writes ordinary store movements.
const OPEN_V = 'رصيد بدايه', OPEN_PNO = '1001';
const isStoreEd = () => typeof hasR === 'function' ? hasR(['storekeeper', 'admin']) : ['storekeeper', 'admin'].includes(ME().role);   // hasR: a head of Stores counts too
async function openingStock() {
  const flag = async () => { const { data, error } = await S.sb.from('app_settings').select('value').eq('key', 'opening_items_on').maybeSingle(); if (error) throw error; return data?.value === true || data?.value === 'true'; };
  const opened = () => fetchAll(() => S.sb.from('movements').select('id,code,qty_in,price,note,mv_date,created_at').eq('project_no', OPEN_PNO).eq('voucher', OPEN_V).order('id'));
  let on, its, stock, ops;
  try { [on, its, stock, ops] = await Promise.all([flag(), itemsLoad(true), fetchAll(() => S.sb.from('v_stock').select('code,balance,rafco_balance').order('code')), opened()]); } catch (e) { return fail(e); }
  const codeOf = i => i.mat_code || i.code, B = Object.fromEntries(stock.map(x => [x.code, x]));
  let done = new Map(); const index = () => { done = new Map(); ops.forEach(o => done.set(o.code, [...(done.get(o.code) || []), o])); }; index();
  const list = its.filter(i => i.active !== false && !['service', 'asset'].includes(i.category) && codeOf(i)), typed = new Map();   // typed: item id → {q, p, n}, kept while the filter changes
  const m = modal({ wide: true, title: `📥 ${L('رصيد أول المدة — ستوك رافكو', 'Opening stock — RAFCO store')}`, body: `
    ${isAdm() ? `<label class="chk"><input type="checkbox" id="os-on" ${on ? 'checked' : ''}> ${L('مفتوح لأمين المخزن (اقفله بعد ما التسجيل يخلص)', 'Open for the store keeper (close it when the count is entered)')}</label>` : ''}
    <div class="msg wait" id="os-lock">🔒 ${L('التسجيل مقفول. المدير بيفتحه من نفس الشاشة دي.', 'Entry is closed. The CEO opens it from this same screen.')}</div>
    <p class="muted">${L('اكتب الكمية الموجودة فعلاً ومش متسجلة في البرنامج، زي اللي اتشرى كاش. الكمية بتتزود على رصيد رافكو (1001)، ومش بتعمل أمر شراء ولا فاتورة.', 'Enter the quantity that is really there and not yet recorded, such as cash purchases. It is added to the RAFCO balance (1001) and makes no purchase order or invoice.')}</p>
    <div class="filters"><div><label>${L('قسم المخزن', 'Store section')}</label><select id="os-sec">${secOptions()}</select></div>
      <div><label>${L('بحث بالكود أو الاسم', 'Search by code or name')}</label><input type="search" id="os-q"></div>
      <div><label>${L('التاريخ', 'Date')}</label><input type="date" id="os-d" value="${today()}"></div>
      <label class="chk"><input type="checkbox" id="os-done"> ${L('اللي اتسجله رصيد بس', 'Recorded only')}</label></div>
    <div id="os-t"></div>`, foot: `<button class="btn green" id="os-ok">${L('حفظ الرصيد', 'Save')}</button><span class="muted" id="os-n"></span>` });
  const el = s => $(s, m.el), may = () => on && isStoreEd(), mine = o => may() && (isAdm() || Date.now() - new Date(o.created_at) < 30 * 864e5);   // older openings: the CEO only
  const count = () => { const n = [...typed.values()].filter(x => x.q !== '').length; el('#os-n').textContent = n ? `${n} ${L('صنف هيتسجل', 'items to record')}` : ''; el('#os-ok').disabled = !n || !may(); };
  const draw = () => {
    el('#os-lock').style.display = on ? 'none' : '';
    const k = el('#os-sec').value, q = el('#os-q').value.trim().toLowerCase(), rec = el('#os-done').checked, dis = may() ? '' : 'disabled';
    const rs = list.filter(i => (!k || itemSec(i) === k) && (!rec || done.has(codeOf(i))) && (!q || [i.code, i.mat_code, i.name, i.name_ar, i.barcode].some(x => String(x || '').toLowerCase().includes(q)))), view = rs.slice(0, 200);
    el('#os-t').innerHTML = rs.length ? `<div class="tbl-wrap"><table class="lines"><thead><tr><th>${L('الكود', 'Code')}</th><th>${L('الصنف', 'Item')}</th><th>${L('الوحدة', 'Unit')}</th><th>${L('رصيد رافكو دلوقتي', 'RAFCO balance now')}</th><th>${L('اتسجل أول المدة', 'Opening recorded')}</th>
        <th style="width:110px">${L('الكمية', 'Quantity')}</th><th style="width:110px">${L('سعر الوحدة', 'Unit price')}</th><th style="width:190px">${L('ملاحظة / رقم الإيصال', 'Note / receipt no.')}</th></tr></thead><tbody>
      ${view.map(i => { const c = codeOf(i), t = typed.get(i.id) || {}, d = done.get(c) || [], inp = (f, x) => `<input data-i="${i.id}" data-f="${f}" class="${f === 'n' ? '' : 'ltr'}" ${f === 'n' ? '' : 'inputmode="decimal"'} value="${esc(t[f] ?? '')}" ${x} ${dis}>`;
        return `<tr><td class="ltr">${esc(c)}</td><td>${esc(i.name)}${i.name_ar ? `<div class="muted">${esc(i.name_ar)}</div>` : ''}</td><td>${esc(i.unit || '')}</td><td class="num">${fmt(nz(B[c]?.rafco_balance))}</td>
          <td class="num">${d.map(o => `<div><span title="${esc([o.mv_date, o.note].filter(Boolean).join(' — '))}">${fmt(o.qty_in)}</span> ${mine(o) ? `<span class="link" data-fix="${o.id}">✎</span>` : ''}</div>`).join('')}</td>
          <td>${inp('q', '')}</td><td>${inp('p', '')}</td><td>${inp('n', '')}</td></tr>`; }).join('')}</tbody></table></div>
      ${rs.length > view.length ? `<p class="muted">${L(`بيظهر أول 200 من ${rs.length}. استخدم القسم أو البحث.`, `The first 200 of ${rs.length} are shown. Use the section or the search.`)}</p>` : ''}` : `<div class="empty">${L('مفيش أصناف', 'No items')}</div>`;
    $$('input[data-i]', el('#os-t')).forEach(x => x.oninput = () => { const id = Number(x.dataset.i), t = typed.get(id) || { q: '', p: '', n: '' }; t[x.dataset.f] = x.value.trim(); typed.set(id, t); count(); });
    $$('[data-fix]', el('#os-t')).forEach(a => a.onclick = () => fix(ops.find(o => o.id === Number(a.dataset.fix))));
    count();
  };
  const reload = async () => { [stock, ops] = await Promise.all([fetchAll(() => S.sb.from('v_stock').select('code,balance,rafco_balance').order('code')), opened()]); Object.keys(B).forEach(k => delete B[k]); stock.forEach(x => { B[x.code] = x; }); index(); draw(); };
  const num = s => { const n = Number(String(s).replace(/,/g, '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.')); return String(s).trim() === '' ? null : n; };
  // a typing mistake is corrected on the same line, never below what was already issued from it
  const fix = o => { const f = modal({ title: `✎ ${o.code}`, body: `<div class="form-grid"><div class="field"><label>${L('الكمية', 'Quantity')}</label><input id="of-q" class="ltr" value="${esc(o.qty_in)}"></div><div class="field"><label>${L('سعر الوحدة', 'Unit price')}</label><input id="of-p" class="ltr" value="${esc(o.price ?? '')}"></div>
      <div class="field span2"><label>${L('ملاحظة / رقم الإيصال', 'Note / receipt no.')}</label><input id="of-n" value="${esc(o.note || '')}"></div></div>`, foot: `<button class="btn green" id="of-ok">${L('حفظ', 'Save')}</button>` });
    $('#of-ok', f.el).onclick = async () => { const q = num($('#of-q', f.el).value), p = num($('#of-p', f.el).value);
      if (q == null || !(q >= 0) || (p != null && !(p >= 0))) return toast(L('الرقم مش صحيح', 'The number is not valid'), true);
      try { if (!(await flag())) { on = false; f.close(); draw(); return toast(L('التسجيل اتقفل', 'Entry was closed'), true); }
        await reload(); const now = ops.find(x => x.id === o.id); if (!now) { f.close(); return; }
        if (nz(B[o.code]?.rafco_balance) - nz(now.qty_in) + q < -1e-9) return toast(L('الكمية دي أقل من اللي اتصرف من الصنف', 'That is less than what was already issued'), true);
        const { data, error } = await S.sb.from('movements').update({ qty_in: q, price: p, note: $('#of-n', f.el).value.trim() || null }).eq('id', o.id).select('id'); if (error) throw error;
        if (!data?.length) throw new Error(L('التعديل ما اتحفظش', 'The change was not saved'));
        f.close(); toast('✔'); await reload(); } catch (e) { fail(e); } }; };
  el('#os-sec').onchange = draw; el('#os-q').oninput = draw; el('#os-done').onchange = draw;
  if (el('#os-on')) el('#os-on').onchange = async e => { const v = e.target.checked; const { error } = await S.sb.from('app_settings').upsert({ key: 'opening_items_on', value: v, updated_at: new Date().toISOString() }); if (error) { e.target.checked = !v; return fail(error); } on = v; draw(); };
  el('#os-ok').onclick = async () => {
    const rows = []; for (const [id, t] of typed) { if (t.q === '') { if (t.p || t.n) return toast(L('فيه صنف ليه سعر أو ملاحظة من غير كمية', 'An item has a price or note but no quantity'), true); continue; }
      const i = list.find(x => x.id === id), q = num(t.q), p = num(t.p); if (!(q > 0) || (p != null && !(p >= 0))) return toast(`${L('الرقم مش صحيح', 'The number is not valid')}: ${i.name}`, true);
      rows.push({ mv_date: el('#os-d').value || today(), voucher: OPEN_V, project_no: OPEN_PNO, code: codeOf(i), descr: i.name, type: i.type || null, grade: i.grade || null, thk: i.thk ?? null, size: i.size || null, length: i.length ?? null, unit_wt: i.unit_wt ?? null,
        qty_in: q, qty_out: 0, qty_ret: 0, price: p, store: 'RAFCO ALJUBAIL', note: t.n || null }); }
    if (!rows.length) return;
    const free = rows.filter(r => r.price == null).length, more = rows.filter(r => done.has(r.code)), seen = new Set(ops.map(o => o.id));   // more: recorded before, this is added on top
    if (!(await confirmBox(`${L('هيتسجل رصيد أول المدة لـ', 'Opening stock will be recorded for')} ${rows.length} ${L('صنف', 'items')}.${free ? ` ${free} ${L('منهم من غير سعر، ومش هيدخلوا في قيمة المخزون.', 'have no price and will not count in the stock value.')}` : ''}${more.length ? ` ⚠ ${L('الأصناف دي متسجلها رصيد قبل كده، والكمية الجديدة هتتزود عليه', 'These already have an opening; the new quantity is added to it')}: ${more.slice(0, 5).map(r => `${r.descr} (+${fmt(r.qty_in)})`).join('، ')}${more.length > 5 ? '…' : ''}.` : ''} ${L('تكمل؟', 'Continue?')}`))) return;
    el('#os-ok').disabled = true;
    try { if (!(await flag())) { on = false; draw(); return toast(L('التسجيل اتقفل', 'Entry was closed'), true); }
      ops = await opened(); index(); const twice = rows.filter((r, k) => (done.get(r.code) || []).some(o => !seen.has(o.id)) || rows.findIndex(x => x.code === r.code) !== k);
      if (twice.length) { draw(); return toast(`${L('الصنف ده حد سجله رصيد دلوقتي، راجعه الأول', 'Someone has just recorded this item, check it first')}: ${twice.map(r => r.descr).slice(0, 3).join('، ')}`, true); }
      const { data, error } = await S.sb.from('movements').insert(rows).select('id'); if (error) throw error;
      typed.clear(); toast(`✔ ${data.length} ${L('صنف', 'items')}`); await reload(); } catch (e) { fail(e); } finally { count(); } };
  draw();
}
function itemCard(i) {
  const ro = !canItems(), dis = ro ? 'disabled' : '';
  const f = (k, lb, t = 'text', sp) => `<div class="field ${sp ? 'span2' : ''}"><label>${lb}</label><input id="ic-${k}" type="${t}" ${t === 'number' ? 'step="any"' : ''} value="${esc(i?.[k] ?? '')}" ${dis}></div>`;
  const accSel = (k, pred) => `<select id="ic-${k}" ${dis}><option value=""></option>${(typeof coaReal === 'function' ? coaReal() : ACC.accs).filter(a => !a.is_group && a.active !== false && pred(a)).map(a => `<option value="${a.id}" ${a.id === i?.[k] ? 'selected' : ''}>${esc(a.code)} ${esc(L(a.name_ar || a.name, a.name))}</option>`).join('')}</select>`;
  const m = modal({ wide: true, title: i ? `📇 ${i.code} — ${i.name}` : L('كارت صنف جديد', 'New item card'), body: `<div class="form-grid">
      <div class="field"><label>${L('الكود', 'Code')}</label><input id="ic-code" class="ltr" value="${esc(i?.code || '')}" placeholder="${L('أوتوماتيك', 'automatic')}" ${i ? 'disabled' : dis}></div>
      <div class="field"><label>${L('الفئة', 'Category')}</label><select id="ic-category" ${dis}>${Object.entries(ITEM_CAT).map(([k, v]) => `<option value="${k}" ${k === (i?.category || 'material') ? 'selected' : ''}>${esc(L(v[0], v[1]))}</option>`).join('')}</select></div>
      ${f('name', L('اسم الصنف (English)', 'Item name (English)') + ' *', 'text', 1)}${f('name_ar', L('اسم الصنف بالعربي', 'Item name (Arabic)'), 'text', 1)}
      ${f('unit', L('الوحدة', 'Unit'))}${f('barcode', L('الباركود', 'Barcode'))}${f('sale_price', L('سعر البيع', 'Sale price'), 'number')}${f('purchase_price', L('سعر الشراء', 'Purchase price'), 'number')}
      <div class="field"><label>${L('الضريبة %', 'VAT %')}</label><select id="ic-vat" ${dis}><option value="15">15%</option><option value="0" ${nz(i?.vat) === 0 && i ? 'selected' : ''}>0%</option></select></div>
      ${f('mat_code', L('كود المخزن (MT-…)', 'Store code (MT-…)'))}
      <div class="field"><label>${L('حساب الإيراد', 'Income account')}</label>${accSel('income_account_id', a => isIncome(a.type))}</div>
      <div class="field"><label>${L('حساب المصروف / التكلفة', 'Expense / cost account')}</label>${accSel('expense_account_id', a => isExpense(a.type) || String(a.type).startsWith('asset'))}</div>
      ${f('type', L('النوع', 'Type'))}${f('grade', L('الرتبة', 'Grade'))}${f('thk', L('السمك', 'Thickness'), 'number')}${f('size', L('المقاس', 'Size'))}${f('length', L('الطول m', 'Length m'), 'number')}${f('unit_wt', L('وزن الوحدة kg', 'Unit weight kg'), 'number')}
      ${f('note', L('ملاحظات', 'Notes'), 'text', 1)}<div class="field"><label class="chk"><input type="checkbox" id="ic-active" ${i?.active === false ? '' : 'checked'} ${dis}> ${L('شغال', 'Active')}</label></div></div><div id="ic-st"></div>`,
    foot: ro ? '' : `<button class="btn green" id="ic-ok">${L('حفظ', 'Save')}</button>` });
  if (i) (async () => { const code = i.mat_code || i.code; const [ms, c] = await Promise.all([fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,qty_in,qty_out,qty_ret,price,heat_no,po_inv,supplier').eq('code', code).order('mv_date', { ascending: false }).limit(200)).catch(() => []),
      S.sb.from('v_item_cost').select('*').eq('code', code).maybeSingle().then(r => r.data)]);
    if (!ms.length || !$('#ic-st', m.el)) return;
    $('#ic-st', m.el).innerHTML = `<h3 class="sec">📦 ${L('حركة الصنف', 'Item movement')} — ${L('الرصيد', 'On hand')} <b class="num">${fmt(c?.on_hand)}</b> — ${L('متوسط التكلفة', 'Avg cost')} <b class="num">${money(c?.avg_price)}</b></h3><div id="ic-mg"></div>`;
    grid($('#ic-mg', m.el), { rows: ms, footer: false, pageSize: 50, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'voucher', label: L('السند', 'Voucher') }, { key: 'project_no', label: L('المشروع', 'Project') },
      { key: 'qty_in', label: L('وارد', 'In'), num: true }, { key: 'qty_out', label: L('منصرف', 'Out'), num: true }, { key: 'qty_ret', label: L('مرتجع', 'Ret'), num: true }, { key: 'price', label: L('السعر', 'Price'), num: true },
      { key: 'heat_no', label: 'Heat' }, { key: 'po_inv', label: 'PO' }, { key: 'supplier', label: L('المورد', 'Supplier') }] }); })().catch(() => {});
  $('#ic-ok', m.el)?.addEventListener('click', async () => { const v = k => $('#ic-' + k, m.el).value.trim(), n = k => v(k) === '' ? null : Number(v(k));
    const row = { name: v('name'), name_ar: v('name_ar') || null, category: v('category'), unit: v('unit') || null, barcode: v('barcode') || null, sale_price: n('sale_price'), purchase_price: n('purchase_price'), vat: Number(v('vat')),
      mat_code: v('mat_code') || null, income_account_id: n('income_account_id'), expense_account_id: n('expense_account_id'), type: v('type') || null, grade: v('grade') || null, thk: n('thk'), size: v('size') || null, length: n('length'), unit_wt: n('unit_wt'),
      note: v('note') || null, active: $('#ic-active', m.el).checked };
    if (!row.name) return toast(L('اسم الصنف مطلوب', 'The item name is required'), true);
    if (!i && v('code')) row.code = v('code');
    const { data, error } = i ? await S.sb.from('items').update(row).eq('id', i.id).select().single() : await S.sb.from('items').insert({ ...row, created_by_name: myName() }).select().single(); if (error) return fail(error);
    m.close(); toast('✔ ' + data.code); ITEMS = null; if (S.page === 'items' || S.page === 'acc_items') go(S.page); });
}
// pick an item for an invoice line
function pickItem(sale) {
  return new Promise(async res => { const its = (await itemsLoad()).filter(i => i.active !== false); let done = false;
    const m = modal({ wide: true, title: L('اختار صنف من الكتالوج', 'Pick an item from the catalog'), body: `<input type="search" id="pi-q" placeholder="${L('ابحث بالكود أو الاسم', 'Search by code or name')}" style="width:100%"><div id="pi-g" style="margin-top:8px"></div>`, onClose: () => { if (!done) res(null); } });
    const g = grid($('#pi-g', m.el), { rows: [], footer: false, pageSize: 50, onRow: i => { done = true; m.close(); res(i); }, cols: [{ key: 'code', label: L('الكود', 'Code'), f: i => `<b class="ltr">${esc(i.code)}</b>` },
      { key: 'name', label: L('الصنف', 'Item') }, { key: 'unit', label: L('الوحدة', 'Unit') }, { key: 'p', label: L('السعر', 'Price'), num: true, v: i => nz(sale ? i.sale_price : i.purchase_price) }] });
    const f = () => { const q = $('#pi-q', m.el).value.trim().toLowerCase(); g.set(its.filter(i => !q || [i.code, i.name, i.name_ar, i.barcode].some(x => String(x || '').toLowerCase().includes(q))).slice(0, 500)); };
    $('#pi-q', m.el).oninput = f; f(); setTimeout(() => $('#pi-q', m.el)?.focus(), 50); });
}
// heat number traceability: where did a heat go (receipt → projects), and which remnants carry it
async function heatTrace() {
  const h = await prompt2('Heat No.', ''); if (!h) return;
  const [ms, rs] = await Promise.all([fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,code,descr,qty_in,qty_out,po_inv,supplier,mtc_path,heat_no').ilike('heat_no', `%${h.trim()}%`).order('mv_date')).catch(() => []),
    fetchAll(() => S.sb.from('remnants').select('code,kind,thk,width_mm,length_mm,status,used_project,heat_no').ilike('heat_no', `%${h.trim()}%`)).catch(() => [])]);
  const codes = [...new Set(ms.filter(x => nz(x.qty_in) > 0).map(x => x.code))];
  const outs = codes.length ? await fetchAll(() => S.sb.from('movements').select('mv_date,voucher,project_no,code,qty_out').in('code', codes).gt('qty_out', 0).order('mv_date')).catch(() => []) : [];
  const m = modal({ wide: true, title: `🔥 Heat ${h}`, body: `<h3 class="sec">${L('الاستلام', 'Receipt')}</h3><div id="ht-a"></div><h3 class="sec">${L('اتصرف لـ (نفس الكود)', 'Issued to (same code)')}</h3><div id="ht-b"></div><h3 class="sec">♻ ${L('بواقي', 'Remnants')}</h3><div id="ht-c"></div>` });
  grid($('#ht-a', m.el), { rows: ms, footer: false, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'code', label: L('الكود', 'Code') }, { key: 'descr', label: L('الوصف', 'Description') }, { key: 'qty_in', label: L('وارد', 'In'), num: true },
    { key: 'po_inv', label: 'PO' }, { key: 'supplier', label: L('المورد', 'Supplier') }, { key: 'heat_no', label: 'Heat' }, { key: 'mtc', label: 'MTC', f: x => x.mtc_path ? `<span class="link" data-mtc="${esc(x.mtc_path)}">📜</span>${drvA(x.mtc_path)}` : '' }] });
  grid($('#ht-b', m.el), { rows: outs, footer: false, cols: [{ key: 'mv_date', label: L('التاريخ', 'Date') }, { key: 'project_no', label: L('المشروع', 'Project'), f: x => `<span class="ltr">${esc(x.project_no)}</span> ${esc(pname(x.project_no))}` }, { key: 'code', label: L('الكود', 'Code') }, { key: 'qty_out', label: L('منصرف', 'Out'), num: true }] });
  grid($('#ht-c', m.el), { rows: rs, footer: false, cols: [{ key: 'code', label: L('الكود', 'Code') }, { key: 'kind', label: L('النوع', 'Kind') }, { key: 'status', label: L('الحالة', 'Status') }, { key: 'used_project', label: L('اتستخدم في', 'Used in') }] });
  $$('[data-mtc]', m.el).forEach(a => a.onclick = () => downloadPath(a.dataset.mtc));
}

// ---------- supplier offers comparison on a purchase request ----------
async function offersModal(pr, lines) {
  await reloadSuppliers();
  const load = () => fetchAll(() => S.sb.from('supplier_offers').select('*').eq('pr_id', pr.id).order('id'));
  let offs = await load();
  const m = modal({ wide: true, title: `📊 ${L('مقارنة عروض الموردين', 'Supplier offers comparison')} — ${pr.pr_no}`, body: `<div id="of-t"></div>`,
    foot: `<button class="btn ghost" id="of-add">+ ${L('عرض مورد', 'Supplier offer')}</button>` });
  const draw = () => {
    const pr1 = (o, l) => { const x = (o.lines || []).find(y => y.pr_line_id === l.id); return x && x.price !== '' && x.price != null ? Number(x.price) : null; };
    const qty = l => Math.max(0, nz(l.ordered) - nz(l.store_qty)), tot = o => lines.reduce((a, l) => a + (pr1(o, l) ?? 0) * qty(l), 0);
    const best = l => { const ps = offs.map(o => pr1(o, l)).filter(p => p != null && p > 0); return ps.length ? Math.min(...ps) : null; };
    const minTot = offs.length ? Math.min(...offs.map(tot).filter(t => t > 0)) : 0;
    $('#of-t', m.el).innerHTML = offs.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>#</th><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th>
      ${offs.map(o => `<th>${esc(o.supplier_name || '')}<div class="muted" style="font-weight:normal">${esc(o.offer_no || '')} ${o.delivery_days ? '— ' + o.delivery_days + L(' يوم', ' days') : ''}</div>${o.selected ? '<span class="pill in">✔</span>' : ''}</th>`).join('')}</tr></thead><tbody>
      ${lines.map((l, i) => `<tr><td>${i + 1}</td><td class="ltr">${esc(l.descr || l.code || '')}</td><td class="num">${fmt(qty(l))} ${esc(l.unit || '')}</td>
        ${offs.map(o => { const p = pr1(o, l), b = best(l); return `<td class="num" style="${p != null && b != null && Math.abs(p - b) < 1e-9 ? 'background:#dcfce7;font-weight:bold' : ''}">${p != null ? money(p) : '—'}</td>`; }).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td colspan="3">${L('الإجمالي', 'Total')}</td>${offs.map(o => `<td class="num" style="${tot(o) === minTot ? 'color:#15803d' : ''}">${money(tot(o))}${o.vat_incl ? ' <span class="muted">' + L('شامل', 'incl.') + '</span>' : ''}</td>`).join('')}</tr>
      <tr><td colspan="3">${L('الدفع / الصلاحية', 'Payment / validity')}</td>${offs.map(o => `<td>${esc(o.payment_terms || '')}${o.validity ? '<br>' + esc(o.validity) : ''}</td>`).join('')}</tr>
      <tr><td colspan="3"></td>${offs.map(o => `<td>${o.file_path ? `<span class="link" data-of-f="${o.id}">📎</span>${drvA(o.file_path)} ` : ''}<span class="link" data-of-e="${o.id}">✎</span> <button class="btn green sm" data-of-w="${o.id}">🏆 ${L('اختار', 'Choose')}</button></td>`).join('')}</tr></tfoot></table></div>
      <p class="muted">${L('الأخضر = أقل سعر في البند. "اختار" بيحط أسعار المورد في قائمة الأسعار ويفتح أمر الشراء بيها.', 'Green = lowest price on the line. "Choose" puts the supplier prices on the price list and opens the PO with them.')}</p>`
      : `<div class="empty">${L('لسه مفيش عروض — دوس "+ عرض مورد"', 'No offers yet — click "+ Supplier offer"')}</div>`;
    $$('[data-of-f]', m.el).forEach(a => a.onclick = () => downloadPath(offs.find(o => o.id === Number(a.dataset.ofF)).file_path));
    $$('[data-of-e]', m.el).forEach(a => a.onclick = () => offerForm(offs.find(o => o.id === Number(a.dataset.ofE))));
    $$('[data-of-w]', m.el).forEach(b => b.onclick = async () => { const o = offs.find(x => x.id === Number(b.dataset.ofW));
      try { const pl = lines.map(l => ({ l, p: pr1(o, l) })).filter(x => x.l.code && x.p != null);
        for (const x of pl) { await S.sb.from('price_list').delete().eq('code', x.l.code).eq('supplier_id', o.supplier_id);
          const { error: pe } = await S.sb.from('price_list').insert({ code: x.l.code, supplier_id: o.supplier_id, descr: x.l.descr, unit: x.l.unit, price: x.p, source: 'offer ' + (o.offer_no || o.id), updated_at: new Date().toISOString() }); if (pe) console.warn(pe); }
        await S.sb.from('supplier_offers').update({ selected: false }).eq('pr_id', pr.id); await S.sb.from('supplier_offers').update({ selected: true }).eq('id', o.id);
        m.close(); await prToPo(pr, lines); const s = $('#tp-s'); if (s && o.supplier_id) { s.value = String(o.supplier_id); s.dispatchEvent(new Event('change')); } } catch (e) { fail(e); } });
  };
  const offerForm = o => { const f = modal({ wide: true, title: o ? `${o.supplier_name} — ${o.offer_no || ''}` : L('عرض مورد جديد', 'New supplier offer'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('المورد', 'Supplier')} *</label><select id="so-s">${supplierOptions(o?.supplier_id || '')}</select></div>
      <div class="field"><label>${L('رقم العرض', 'Offer no.')}</label><input id="so-n" value="${esc(o?.offer_no || '')}"></div><div class="field"><label>${L('التاريخ', 'Date')}</label><input type="date" id="so-d" value="${esc(o?.offer_date || today())}"></div>
      <div class="field"><label>${L('مدة التوريد (يوم)', 'Delivery (days)')}</label><input type="number" id="so-dd" value="${esc(o?.delivery_days ?? '')}"></div><div class="field"><label>${L('شروط الدفع', 'Payment terms')}</label><input id="so-pt" value="${esc(o?.payment_terms || '')}"></div>
      <div class="field"><label>${L('صلاحية العرض', 'Validity')}</label><input id="so-v" value="${esc(o?.validity || '')}"></div><div class="field"><label class="chk"><input type="checkbox" id="so-vat" ${o?.vat_incl ? 'checked' : ''}> ${L('الأسعار شامل الضريبة', 'Prices incl. VAT')}</label></div>
      <div class="field span2"><label>📎 ${L('ملف العرض', 'Offer file')}</label><input type="file" id="so-f"></div></div>
      <table class="lines"><thead><tr><th>${L('البند', 'Line')}</th><th>${L('الكمية', 'Qty')}</th><th style="width:130px">${L('سعر الوحدة', 'Unit price')}</th><th>${L('ملاحظة', 'Note')}</th></tr></thead><tbody>
      ${lines.map(l => { const x = (o?.lines || []).find(y => y.pr_line_id === l.id) || {}; return `<tr><td class="ltr">${esc(l.descr || l.code || '')}</td><td class="num">${fmt(Math.max(0, nz(l.ordered) - nz(l.store_qty)))} ${esc(l.unit || '')}</td>
        <td><input type="number" step="any" data-sp="${l.id}" value="${esc(x.price ?? '')}"></td><td><input data-sn="${l.id}" value="${esc(x.note || '')}"></td></tr>`; }).join('')}</tbody></table>`,
      foot: `${o ? `<button class="btn red" id="so-del">${L('حذف', 'Delete')}</button>` : ''}<button class="btn green" id="so-ok">${L('حفظ', 'Save')}</button>` });
    $('#so-ok', f.el).onclick = async () => { const sid = Number($('#so-s', f.el).value) || null; if (!sid) return toast(L('اختار المورد', 'Choose the supplier'), true);
      const ls = lines.map(l => ({ pr_line_id: l.id, price: $(`[data-sp="${l.id}"]`, f.el).value === '' ? null : Number($(`[data-sp="${l.id}"]`, f.el).value), note: $(`[data-sn="${l.id}"]`, f.el).value.trim() || null }));
      const file = $('#so-f', f.el).files[0]; let path = o?.file_path || null; if (file) path = (await attachFiles(pr.project_no || 'PROC', 'procurement', [file], { kind: 'offer' }))[0];
      const row = { pr_id: pr.id, supplier_id: sid, supplier_name: (S.suppliers || []).find(s => s.id === sid)?.name || null, offer_no: $('#so-n', f.el).value.trim() || null, offer_date: $('#so-d', f.el).value || null,
        delivery_days: Number($('#so-dd', f.el).value) || null, payment_terms: $('#so-pt', f.el).value.trim() || null, validity: $('#so-v', f.el).value.trim() || null, vat_incl: $('#so-vat', f.el).checked, file_path: path, lines: ls,
        total: lines.reduce((a, l) => a + nz(ls.find(x => x.pr_line_id === l.id)?.price) * Math.max(0, nz(l.ordered) - nz(l.store_qty)), 0), by_name: myName() };
      const { error } = o ? await S.sb.from('supplier_offers').update(row).eq('id', o.id) : await S.sb.from('supplier_offers').insert(row); if (error) return fail(error); f.close(); offs = await load(); draw(); };
    $('#so-del', f.el)?.addEventListener('click', async () => { if (!(await confirmBox(L('تمسح العرض؟', 'Delete the offer?')))) return; await S.sb.from('supplier_offers').delete().eq('id', o.id); f.close(); offs = await load(); draw(); });
  };
  $('#of-add', m.el).onclick = () => offerForm(null);
  draw();
}

// ---------- three-way match before approving a supplier invoice ----------
async function poMatchCheck(poId, amount) {
  try { const { data } = await S.sb.rpc('po_match', { p_po: poId }); const x = (data || [])[0]; if (!x) return true;
    const after = nz(x.invoiced) + nz(amount), rec = nz(x.received), ord = nz(x.ordered), msgs = [];
    if (rec > 0 && after > rec * 1.01 + 1) msgs.push(`${L('الفواتير هتبقى أكبر من قيمة اللي اتستلم فعلاً', 'Invoices would exceed the value actually received')}: ${money(after)} > ${money(rec)}`);
    if (rec === 0) msgs.push(L('مفيش استلام متسجل على أمر الشراء ده لسه', 'Nothing is recorded as received on this PO yet'));
    if (ord > 0 && after > ord * 1.01 + 1) msgs.push(`${L('الفواتير أكبر من قيمة أمر الشراء', 'Invoices exceed the PO value')}: ${money(after)} > ${money(ord)}`);
    if (!msgs.length) return true;
    return await confirmBox(`⚠ ${L('مطابقة أمر الشراء / الاستلام / الفاتورة', 'PO / receipt / invoice match')}\n${msgs.join('\n')}\n\n${L('أمر الشراء', 'PO')}: ${money(ord)} — ${L('المستلم', 'Received')}: ${money(rec)} — ${L('المعتمد قبل كده', 'Approved before')}: ${money(x.invoiced)}\n${L('تعتمد برضه؟', 'Approve anyway?')}`);
  } catch (e) { console.warn(e); return true; }
}

PAGES.acc_items = { t: 'كتالوج الأصناف', ico: '📇', r: () => pageItems(), g: 'acc' };
PAGES.items = { t: 'كتالوج الأصناف', ico: '📇', r: () => pageItems(), g: 'store' };
Object.assign(EN, { 'كتالوج الأصناف': 'Items catalog' });
