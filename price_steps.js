/* RAFCO ERP — Estimation in five steps on one screen: read the files, review, design, price, quotation.
   It sits above the estimation that was there before and only presses its buttons: the sheet, the design, the prices and the approval are the same functions.
   It also shows what RAFCO AI cost on this order, and the limit the CEO set for one order (app_settings.ai_price_cap). */
'use strict';
const PS_PRICE = { 'claude-opus-5-6': [4, 20, 0.2, 5], 'claude-sonnet-5-6': [2, 10, 0.1, 2.5], 'claude-sonnet-5-5': [2, 10, 0.1, 2.5], 'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125] };   // USD per million: input, output, cache read, cache write
const psCost = (m, u) => { const p = PS_PRICE[m]; return p && u ? (nz(u.input_tokens) * p[0] + nz(u.output_tokens) * p[1] + nz(u.cache_read_input_tokens) * p[2] + nz(u.cache_creation_input_tokens) * p[3]) / 1e6 : 0; };
const psUsd = v => '$' + (v > 0 && v < 0.01 ? '0.01' : nz(v).toFixed(2));
const PS = { rfq: null, spent: 0, cap: null, pick: null, draw: null, edit: {}, b: null };   // edit: typed in the steps and not saved yet

// what RAFCO AI cost on this order. A person reads only their own answers; the server writes the total of the order in each answer
async function psLoadCost(rfq) {
  const [jobs, set] = await Promise.all([
    fetchAll(() => S.sb.from('ai_jobs').select('id,mode,usage:result->usage,model:result->model,cost_usd:result->cost_usd,order_cost_usd:result->order_cost_usd').eq('rfq_id', rfq).order('id')).catch(() => []),
    S.sb.from('app_settings').select('value').eq('key', 'ai_price_cap').maybeSingle().then(x => x.data?.value, () => null)]);
  const g = (x, k) => x[k] ?? x.result?.[k]; let sum = 0, told = 0;
  for (const x of jobs) { const c = g(x, 'cost_usd') ?? psCost(g(x, 'model'), g(x, 'usage')); sum += nz(c); if (g(x, 'order_cost_usd') != null) told = nz(g(x, 'order_cost_usd')); else told += told ? nz(c) : 0; }
  if (PS.rfq !== rfq) return;   // another order was opened meanwhile
  PS.spent = Math.max(sum, told); PS.cap = nz(set?.usd) > 0 ? nz(set.usd) : null;
}
const psOver = () => PS.cap != null && PS.spent >= PS.cap;
const psOverText = () => L(`تكلفة RAFCO AI على الأوردر ده وصلت ${psUsd(PS.spent)}، والحد ${psUsd(PS.cap)}. كمّل بإيدك، أو المدير يرفع الحد.`, `RAFCO AI has cost ${psUsd(PS.spent)} on this order and the limit is ${psUsd(PS.cap)}. Go on by hand, or the CEO raises the limit.`);

// weights of this building itself, never numbers that came with the empty sheet
const psSteel = e => estSteel(e) && Object.entries(e.inputs || {}).some(([k, v]) => /^SUMMARY![CDE](2[2-9]|3[0-9]|4[0-9]|5[0-8])$/.test(k) && nz(v) > 0);
// where one building stands. s: ok, todo, run, warn
function psBuilding(e, locked) {
  const I = e.inputs || {}, g = a => I['SUMMARY!' + a], dims = ['B8', 'B9', 'B10'].every(a => nz(g(a)) > 0), P = e.proposal || {}, done = e.status === 'approved', R = I._rframe || {}, x = e.results || {};
  const open = (P.info || []).filter(i => i.trust !== 'sure' && !aiChanged(i, e)), wrong = open.filter(i => i.trust === 'wrong');
  const read = done || dims || P.info?.length ? { s: 'ok', t: P.info?.length ? L('اتقرا', 'Read') : L('مكتوب باليد', 'By hand') } : { s: 'todo', t: L('لسه', 'Not yet') };
  const review = done || P.agreed ? { s: 'ok', t: L('اتراجع', 'Reviewed') } : !dims ? { s: 'todo', t: L('المقاسات ناقصة', 'Sizes missing') } : wrong.length ? { s: 'warn', t: L(`${wrong.length} غلط`, `${wrong.length} wrong`) }
    : P.info?.length ? { s: 'todo', t: open.length ? L(`${open.length} محتاجة تأكيد`, `${open.length} to check`) : L('وافق عليها', 'Agree to it') } : { s: 'ok', t: L('مكتوب باليد', 'By hand') };
  const moved = R.fields && rfGeoCells(R.fields).some(([a, v]) => ['B8', 'B9', 'B10'].includes(a) && nz(g(a)) > 0 && Math.abs(nz(g(a)) - nz(v)) > 0.001);
  const waits = R.job && (!R.applied_at || new Date(R.at) > new Date(R.applied_at));
  const design = done ? { s: 'ok', t: L('خلص', 'Done') } : moved && (R.summary || R.job) ? { s: 'warn', t: L('المقاسات اتغيرت بعد التصميم', 'Sizes changed after the design') }
    : typeof rrStop === 'function' && rrStop(e) ? { s: 'warn', t: L('آخر تصميم وقف', 'The last design stopped') }
    : waits && typeof rrRun === 'function' && rrLive(rrRun(e)) ? { s: 'run', t: L('بيتصمم', 'Designing') }
    : waits ? (R.summary ? { s: 'todo', t: L('خلص، حط الأوزان', 'Done, apply the weights'), apply: true } : { s: 'run', t: L('بيتصمم', 'Designing') })
    : R.applied_at && psSteel(e) ? (R.summary?.ok === false ? { s: 'warn', t: L('فيه أعضاء مش آمنة', 'Some members fail') } : { s: 'ok', t: L('اتصمم', 'Designed') })
    : psSteel(e) ? { s: 'ok', t: L('أوزان من غير تصميم', 'Weights without a design') } : { s: 'todo', t: L('لسه', 'Not yet') };
  const price = done ? { s: 'ok', t: money(x.total) } : !psSteel(e) ? { s: 'todo', t: L('مستني الأوزان', 'Waits for the weights') } : x.total == null ? { s: 'warn', t: L('اختيار ناقص', 'A choice is missing') }
    : accMissing(I) ? { s: 'warn', t: L('الفلاشينج صفر', 'Flashing is zero') } : { s: 'ok', t: money(x.total) };
  return { e, open, dims, read, review, design, price, quote: { s: done ? 'ok' : 'todo', t: done ? L('معتمد', 'Approved') : L('لسه', 'Not yet') } };
}
const PS_STEPS = [['read', L('اقرا الملفات', 'Read the files')], ['review', L('راجع الفهم', 'Review')], ['design', L('صمّم', 'Design')], ['price', L('سعّر', 'Price')], ['quote', L('الكوتيشن', 'Quotation')]];
function psStates(rows) {
  const st = {}; for (const [k] of PS_STEPS) { const l = rows.map(x => x[k].s); st[k] = !l.length ? 'todo' : l.every(s => s === 'ok') ? 'ok' : l.includes('warn') ? 'warn' : l.includes('run') ? 'run' : 'todo'; }
  return { st, now: PS_STEPS.find(([k]) => st[k] !== 'ok')?.[0] || 'quote' };
}

// one page per building: what the price stands on. Everything is read from the same sheet the price comes from, nothing is counted again here
const PS_ITEMS = [[37, L('قطاعات مدرفلة ورودز', 'Rolled sections and rods'), 't'], [38, L('قطاعات مجمعة (Built-up)', 'Built-up'), 't'], [39, L('مسامير وأنكور', 'Bolts & anchors'), 't'], [40, L('درابزين', 'Handrails'), 't'], [41, L('سلالم / متنوعات', 'Ladders / misc'), 't'], [42, L('بيرلين وجيرت', 'Purlins & girts'), 't'], [43, L('جريتنج', 'Grating'), ''], [44, L('شيكر بليت', 'Chequered plates'), 't'], [45, L('تغطية السقف', 'Roof cladding'), 'm²'], [46, L('تغطية الحوائط', 'Wall cladding'), 'm²'], [47, L('ميتال ديك', 'Metal deck'), 'm²']];
function psBasisHtml(e, E) {
  const s = a => E.get('SUMMARY', a), p = a => E.get('PRICING', a), n = a => nz(p(a)), R = e.inputs?._rframe || {}, P = e.proposal || {}, x = E.results(), pct = v => fmt(nz(v) * 100, 1) + '%';
  const info = P.info || [], open = info.filter(i => i.trust !== 'sure' && !aiChanged(i, e));
  const src = R.applied_at ? `${L('من تصميم RAFCO-Frame بتاريخ', 'From the RAFCO-Frame design of')} <b class="ltr">${esc(String(R.applied_at).slice(0, 10))}</b>${R.summary?.ok === false ? ` <span class="neg">⚠ ${L('فيه أعضاء مش آمنة', 'some members fail')}</span>` : ''}`
    : !psSteel(e) ? L('لسه مفيش أوزان', 'No weights yet') : Object.keys(P.inputs || {}).some(k => /^SUMMARY!C(2[2-9]|3[0-2])$/.test(k)) ? L('تقدير من RAFCO AI، من غير تصميم', 'RAFCO AI estimate, without a design') : L('مكتوبة باليد، من غير تصميم', 'Typed by hand, without a design');
  const facts = [[L('العرض', 'Width'), s('B8'), 'm'], [L('الطول', 'Length'), s('B9'), 'm'], [L('الارتفاع', 'Eave height'), s('B10'), 'm'], [L('عدد الباكيات', 'Bays'), s('B12'), ''], [L('تغطية السقف', 'Roof'), s('B16'), ''], [L('تغطية الحوائط', 'Walls'), s('B17'), '']].filter(f => f[1] != null && f[1] !== '');
  const over = x.over ? `<div class="msg wait">✎ ${L('السعر النهائي متعدّل باليد. الأوتوماتيك كان', 'The final price was edited by hand. The automatic one was')} <b class="ltr">${money(x.auto.total)}</b></div>` : '';
  const lines = [['supply', 51, 't', L('توريد وتصنيع', 'Supply & fabrication')], ['roof', 52, 'm²', L('تغطية السقف', 'Roof cladding')], ['wall', 53, 'm²', L('تغطية الحوائط', 'Wall cladding')], ['erection', 54, 't', L('التركيب', 'Erection')], ['deck', 55, 'm²', L('ميتال ديك', 'Metal deck')]].filter(([k]) => nz(x[k].total));
  return `<section class="ps-b"><h3><b class="ltr">${esc(e.building)}</b> <span class="muted ltr">${fmt(x.tonnage, 2)} t · ${fmt(x.weight_m2, 1)} kg/m² · ${fmt(x.area, 0)} m²</span></h3>${over}
    ${open.length ? `<div class="msg wait">⚠ ${L('السعر مبني على معلومات لسه مش مؤكدة', 'The price stands on values not confirmed yet')}: <b><bdi>${esc(open.map(i => i.item).join('، '))}</bdi></b></div>` : ''}
    <h4>1. ${L('المقاسات والمواصفات', 'Sizes and specification')}</h4><div class="ps-f">${facts.map(f => `<span>${f[0]}: <b><bdi>${esc(typeof f[1] === 'number' ? String(Math.round(f[1] * 100) / 100) : f[1])}${f[2] ? ' ' + f[2] : ''}</bdi></b></span>`).join('')}</div>
    ${info.length ? aiInfoHtml(info, e, false) : `<div class="muted">${L('مكتوبة باليد في الشيت', 'Typed by hand in the sheet')}</div>`}
    <h4>2. ${L('الكميات وسعر الخامة', 'Quantities and material prices')}</h4><div class="muted">${L('الأوزان', 'Weights')}: ${src}</div>
    <div class="tbl-wrap"><table class="lines"><thead><tr><th>${L('البند', 'Item')}</th><th>${L('الكمية', 'Qty')}</th><th>${L('سعر الخامة للوحدة', 'Material price per unit')}</th></tr></thead><tbody>${PS_ITEMS.filter(i => n('C' + i[0]) > 0).map(([r, t, u]) => `<tr><td>${t}</td><td class="num">${fmt(n('C' + r), 2)} ${u}</td><td class="num">${money(p('B' + r))}</td></tr>`).join('')}</tbody></table></div>
    <h4>3. ${L('السعر', 'Price')}</h4><div class="tbl-wrap"><table class="lines"><tbody>${lines.map(([k, r, u, t]) => `<tr><td>${t}</td><td class="num">${n('E' + r) ? `${fmt(n('E' + r), 2)} ${u} × ${money(nz(x[k].total) / n('E' + r))}` : ''}</td><td class="num"><b>${money(x[k].total)}</b></td></tr>`).join('')}
      <tr><td><b>${L('الإجمالي من غير الضريبة', 'Total before VAT')}</b></td><td></td><td class="num"><b>${money(x.total)}</b></td></tr></tbody></table></div>
    <div class="ps-f"><span>${L('مصاريف عمومية', 'Overhead')}: <b class="ltr">${pct(p('Q22'))}</b></span><span>${L('ربح', 'Profit')}: <b class="ltr">${pct(p('Q23'))}</b></span>${x.profit_pct != null ? `<span>${L('الربح الفعلي على التكلفة', 'Effective profit on cost')}: <b class="ltr">${pct(x.profit_pct)}</b></span>` : ''}<span>${L('هالك', 'Scrap')}: <b class="ltr">${pct(p('B12'))}</b></span></div></section>`;
}
function psBasis(c) {
  const list = c.ests(), cur = c.cur(), one = list.includes(cur) ? cur : list[0];
  const md = modal({ wide: true, title: `🔎 ${L('اتسعّر على أساس إيه؟', 'What is the price based on?')} — ${c.r.pcode || ''}`, body: `${list.length > 1 ? `<div class="ps-pick">${list.map((e, i) => `<button type="button" class="btn sm ${e === one ? '' : 'ghost'}" data-bb="${i}">${esc(e.building)}</button>`).join('')}</div>` : ''}<div id="ps-basis"></div>` });
  const put = e => { const t = $('#ps-basis', md.el); try { t.innerHTML = psBasisHtml(e, c.calc(e)); } catch (x) { console.warn(x); t.innerHTML = `<div class="msg err">${esc(x.message || x)}</div>`; } };
  $$('[data-bb]', md.el).forEach(b => b.onclick = () => { $$('[data-bb]', md.el).forEach(y => y.classList.toggle('ghost', y !== b)); put(list[Number(b.dataset.bb)]); });
  put(one);
}

// c: { r, ests, cur, ed, ask, fix, open, show, approve, redraw, dirty }
function psDraw(B, c) {
  $('#ps', B)?.remove(); const host = document.createElement('div'); host.id = 'ps'; B.prepend(host);
  const paint = force => {
    if (!document.body.contains(host)) return;
    if (force !== true && host.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;   // never under the person's hands
    const rows = c.ests().map(e => psBuilding(e)), { st, now } = psStates(rows), pick = PS.pick && PS.pick.rfq === c.r.id ? PS.pick.k : now, cur = c.cur(), mine = rows.find(x => x.e === cur);
    const ico = { ok: '✔', warn: '!', run: '⏳' };
    const first = (pick === 'review' && rows.find(x => x.e.id === PS.b)) || (pick === 'design' && rows.find(x => x.design.apply)) || rows.find(x => x[pick].s !== 'ok') || mine || rows[0], on = first?.e.building, many = rows.length > 1, at = many && on ? ` <b class="ltr">${esc(on)}</b>` : '';
    const btn = (id, t, cls = '') => `<button class="btn ${cls}" data-ps="${id}">${t}</button>`, total = rows.reduce((a, x) => a + nz(x.e.results?.total), 0);
    const T = {
      read: () => [rows.length && st.read === 'ok' ? L('الملفات اتقرت والمباني جاهزة.', 'The files are read and the buildings are ready.') : L('RAFCO AI يقرا ملفات العميل مرة واحدة ويطلّع المباني ومقاساتها.', 'RAFCO AI reads the client files once and finds the buildings and their sizes.'),
        btn('ask', `✨ ${st.read === 'ok' ? L('اقراها من الأول', 'Read them again') : L('اقرا ملفات العميل', 'Read the client files')}`, st.read === 'ok' ? 'ghost' : 'green') + btn('hand', L('هكتب البيانات بإيدي', 'I type the data myself'), 'ghost')],
      review: () => [!first ? L('اقرا الملفات الأول.', 'Read the files first.') : st.review === 'ok' ? L('كل المباني متراجعة.', 'All the buildings are reviewed.') : first.open.length ? L(`معلومات محتاجة عينك (${first.open.length}) في`, `${first.open.length} values need your eye in`) + ` <b class="ltr">${esc(on)}</b>: <bdi>${esc(first.open.slice(0, 4).map(i => i.item).join('، '))}${first.open.length > 4 ? '…' : ''}</bdi>` : L('راجع المقاسات ووافق عليها.', 'Check the sizes and agree to them.'),
        first ? (first.review.s === 'todo' && first.dims ? btn('agree', `✔ ${L('المعلومات مظبوطة', 'The data is right')}${at}`, 'green') : '') : ''],
      design: () => [!first ? L('اقرا الملفات الأول.', 'Read the files first.') : st.design === 'ok' ? L('أوزان كل المباني موجودة في التسعير.', 'The weights of all the buildings are in the price.') : first.design.s === 'run' ? L('RAFCO-Frame بيصمّم على جهاز المكتب. تقدر تقفل الشاشة وترجع.', 'RAFCO-Frame is designing on the office PC. You may close this screen and come back.')
        : first.design.apply ? L('التصميم خلص. راجعه تحت وحط أوزانه في التسعير.', 'The design is done. Check it below and put its weights in the price.') : first.design.s === 'warn' ? esc(first.design.t) + '. ' + L('صمّم المبنى تاني.', 'Design the building again.') : L('RAFCO-Frame يصمّم المبنى ويطلّع الأوزان والرسومات. من غير AI.', 'RAFCO-Frame designs the building and gives the weights and drawings. No AI.'),
        first ? (first.design.apply ? btn('apply', `💰 ${L('حط الأوزان في التسعير', 'Put the weights in the price')}${at}`, 'green') : '') + (first.design.apply || first.design.s === 'run' ? '' : btn('design', `📐 ${L('صمّم', 'Design')}${at}`, st.design === 'ok' ? 'ghost' : 'green')) + btn('see', L('افتح التصميم', 'Open the design'), 'ghost') + (st.design === 'ok' ? '' : btn('weights', L('هكتب الأوزان بإيدي', 'I type the weights myself'), 'ghost')) : ''],
      price: () => [!first ? L('اقرا الملفات الأول.', 'Read the files first.') : st.price === 'ok' ? `${L('السعر من غير الضريبة', 'Price before VAT')}: <b class="ltr">${money(total)}</b>` : `${esc(first.price.t)}${at ? ` · ${at}` : ''}`,
        first ? btn('basis', `🔎 ${L('اتسعّر على أساس إيه؟', 'What is the price based on?')}`, st.price === 'ok' ? 'green' : 'ghost') + btn('pricing', `💰 ${L('افتح التسعير', 'Open pricing')}`, st.price === 'ok' ? 'ghost' : 'green') : ''],
      quote: () => [st.quote === 'ok' && rows.length ? L('الاستيميشن معتمد والكوتيشن جاهزة.', 'The estimation is approved and the quotation is ready.') : now === 'quote' ? L('كله جاهز. وافق، والكوتيشن تتكتب لوحدها كمسودة تراجعها.', 'All ready. Approve, and the quotation is written as a draft for you to review.') : L('كمّل الخطوات اللي قبلها الأول.', 'Finish the steps before it first.'),
        st.quote === 'ok' && rows.length ? btn('quotes', `📄 ${L('افتح الكوتيشن', 'Open the quotation')}`, 'green') : rows.length ? btn('approve', `✔ ${L('موافق، جهّز الكوتيشن', 'Approve, prepare the quotation')}`, now === 'quote' ? 'green' : 'ghost') + btn('basis', `🔎 ${L('اتسعّر على أساس إيه؟', 'What is the price based on?')}`, 'ghost') : '']
    };
    const [say, acts] = T[pick]();
    host.innerHTML = `<div class="ps-bar">${PS_STEPS.map(([k, t], i) => `<button type="button" class="ps-st ${st[k]} ${k === pick ? 'on' : ''}" data-pk="${k}" ${k === now ? 'aria-current="step"' : ''}><i>${ico[st[k]] || i + 1}</i><span>${t}</span></button>`).join('')}</div>
      <div class="ps-now"><div class="ps-say">${say}</div>${c.ed || rows.length ? `<div class="ps-act">${c.ed ? acts : btn('basis', `🔎 ${L('اتسعّر على أساس إيه؟', 'What is the price based on?')}`, 'ghost')}</div>` : ''}</div>
      <div id="ps-edit"></div>
      ${many ? `<div class="tbl-wrap"><table class="ps-tb"><thead><tr><th>${L('المبنى', 'Building')}</th>${PS_STEPS.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead><tbody>${rows.map((x, i) => `<tr data-pb="${i}" class="${x.e === cur ? 'on' : ''}"><td><b class="ltr">${esc(x.e.building)}</b></td>${PS_STEPS.map(([k]) => `<td><span class="ps-t ${x[k].s}">${esc(x[k].t)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
      <div class="ps-cost ${psOver() ? 'over' : ''}">✨ ${L('تكلفة RAFCO AI على الأوردر ده', 'RAFCO AI cost on this order')}: <b class="ltr">${psUsd(PS.rfq === c.r.id ? PS.spent : 0)}</b>${PS.cap != null ? ` ${L('من', 'of')} <b class="ltr">${psUsd(PS.cap)}</b>` : ''}${S.profile.role === 'admin' ? ` <span class="link" data-ps="cap">${PS.cap != null ? L('غيّر الحد', 'Change the limit') : L('حط حد أقصى', 'Set a limit')}</span>` : ''}${psOver() ? `<div>${psOverText()}</div>` : ''}</div>`;
    $$('[data-pk]', host).forEach(b => b.onclick = () => { PS.pick = { rfq: c.r.id, k: b.dataset.pk }; paint(true); });
    $$('[data-pb]', host).forEach(b => b.onclick = async () => { const e = rows[Number(b.dataset.pb)].e; PS.b = e.id; if (e !== c.cur()) await c.open(e); else paint(true); });
    const box = $('#ps-edit', host), can = c.ed && rows.some(x => x.e.status !== 'approved');
    if (can && (pick === 'read' || pick === 'review')) { box.innerHTML = pick === 'read' ? readHtml(rows) : reviewHtml(rows, first); wire(box); box.append(c.form()); }
    $$('[data-ps]', host).forEach(b => b.onclick = () => act(b.dataset.ps, first?.e, b).catch(fail));
  };
  // ---------- changing the data inside the first two steps ----------
  const val = (k, v) => k in PS.edit ? PS.edit[k].value : v ?? '', num = v => typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : v;
  const input = (k, a, v, name, off) => { const f = a ? c.field(a) : { kind: 't' }, x = String(num(val(k, v))), at = `data-pv="${esc(k)}" aria-label="${esc(name)}" ${off || !f ? 'disabled' : ''} class="${k in PS.edit ? 'ed' : ''}"`;
    return f?.options ? `<select ${at}><option value=""></option>${f.options.concat(x && !f.options.includes(x) ? [x] : []).map(o => `<option ${o === x ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input ${at} dir="auto" ${f?.kind === 'n' ? 'inputmode="decimal"' : ''} value="${esc(x)}">`; };
  const bar = same => `<div class="ps-keep" ${Object.keys(PS.edit).length ? '' : 'hidden'}><button type="button" class="btn green sm" data-ps="keep">💾 ${L('احفظ التعديل', 'Save the changes')}</button><button type="button" class="btn ghost sm" data-ps="drop">${L('الغي', 'Cancel')}</button>${same ? `<label class="chk"><input type="checkbox" id="ps-same" checked> ${L('ونفس التعديل في المباني اللي زيه', 'and the same in the buildings like it')}</label>` : ''}</div>`;
  const COLS = [['B8', L('العرض (م)', 'Width (m)')], ['B9', L('الطول (م)', 'Length (m)')], ['B10', L('الارتفاع (م)', 'Eave (m)')], ['B12', L('الباكيات', 'Bays')], ['B16', L('تغطية السقف', 'Roof')], ['B17', L('تغطية الحوائط', 'Walls')]];
  const readHtml = rows => `<div class="tbl-wrap"><table class="ps-tb ps-ed"><thead><tr><th>${L('المبنى', 'Building')}</th>${COLS.map(x => `<th>${x[1]}</th>`).join('')}</tr></thead><tbody>${rows.map(({ e }) => `<tr><td><b class="ltr">${esc(e.building)}</b></td>${COLS.map(([a, t]) => `<td data-t="${esc(t)}">${input(`${e.id}|${a}`, a, e.inputs?.['SUMMARY!' + a], `${t} ${e.building}`, e.status === 'approved')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${bar(false)}`;
  const reviewHtml = (rows, x) => {
    const e = x.e, info = e.proposal?.info || []; if (!info.length) return readHtml(rows.filter(y => y === x));
    return `${rows.length > 1 ? `<div class="ps-pick">${rows.map(y => `<button type="button" class="btn sm ${y === x ? '' : 'ghost'}" data-pe="${esc(y.e.id)}">${esc(y.e.building)}${y.review.s === 'ok' ? ' ✔' : ''}</button>`).join('')}</div>` : ''}
      <div class="tbl-wrap"><table class="ps-tb ps-ed"><thead><tr><th>${L('المعلومة', 'Item')}</th><th>${L('القيمة', 'Value')}</th><th>${L('الثقة', 'Trust')}</th><th>${L('جت منين', 'Where from')}</th></tr></thead><tbody>${info.map((y, i) => { const f = y.cell ? c.field(y.cell) : null, ch = aiChanged(y, e), ok = ch || y.trust === 'sure', t = AI_TRUST[y.trust] || AI_TRUST.check, k = `${e.id}#${i}`;
        return `<tr><td>${esc(y.item)}</td><td data-t="${L('القيمة', 'Value')}">${input(k, y.cell, f ? e.inputs?.[y.cell] : y.value, y.item, e.status === 'approved')}${f && y.value && (e.inputs?.[y.cell] ?? '') === '' ? `<div class="muted"><bdi>${esc(y.value)}</bdi></div>` : ''}</td><td><span class="pill ${ch ? 'gray' : t[1]}">${ch ? L('اتعدّلت باليد', 'changed by hand') : `${t[0]} ${t[2]()}`}</span>${ok || e.status === 'approved' || (!y.value && y.trust === 'missing') ? '' : ` <button type="button" class="btn ghost sm" data-pk-ok="${i}">✔ ${L('صح', 'Right')}</button>`}</td><td class="muted"><bdi>${esc(y.set ? `👤 ${y.set.by || ''}` : y.from || '')}</bdi></td></tr>`; }).join('')}</tbody></table></div>${bar(rows.length > 1)}`;
  };
  const wire = box => {
    $$('[data-pv]', box).forEach(i => i.oninput = () => { const k = i.dataset.pv, [id, rest] = k.split(/[|#]/); PS.edit[k] = { id, value: i.value, ...(k.includes('|') ? { cell: rest } : { i: Number(rest) }) }; i.classList.add('ed'); $$('.ps-keep', box).forEach(x => x.hidden = false); });
    $$('[data-pe]', box).forEach(b => b.onclick = async () => { PS.pick = { rfq: c.r.id, k: 'review' }; PS.b = c.ests().find(e => String(e.id) === b.dataset.pe)?.id; paint(true); });
    $$('[data-pk-ok]', box).forEach(b => b.onclick = () => { const id = $('[data-pv]', b.closest('tr')).dataset.pv.split('#')[0]; stay(id); keep([{ id, i: Number(b.dataset.pkOk), ok: true }]).catch(fail); });
  };
  // after saving, the same step and building stay in front of the person
  const stay = id => { const on = $('.ps-st.on', host)?.dataset.pk; if (on) PS.pick = { rfq: c.r.id, k: on }; if (on === 'review') PS.b = c.ests().find(e => String(e.id) === String(id))?.id ?? PS.b; };
  let busy = false;
  async function keep(more = []) {
    if (busy) return false; const list = Object.values(PS.edit).concat(more).map(x => ({ ...x, id: c.ests().find(e => String(e.id) === String(x.id))?.id })), same = !more.length && !!$('#ps-same', host)?.checked; if (!list.length) return true;
    stay(list[0].id); busy = true; const was = PS.edit; PS.edit = {};
    try { const ok = await c.save(list, same); if (!ok) { PS.edit = was; PS.draw?.(true); } return ok; } catch (e) { PS.edit = was; throw e; } finally { busy = false; }
  }
  const goTo = s => { const x = $(s, B); if (!x) return null; if (x.tagName === 'DETAILS') x.open = true; x.scrollIntoView({ behavior: 'smooth', block: 'start' }); return x; };
  // the design box looks for the engine first: wait for its button
  const wait = async (s, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = $(s, B); if (x) return x; if ($('#rf-retry', B)) return null; await new Promise(r => setTimeout(r, 200)); } return null; };
  async function act(k, e, b) {
    if (e && e !== c.cur() && !['ask', 'approve', 'quotes', 'cap', 'basis', 'keep', 'drop'].includes(k)) { if (!(await c.open(e))) return; }
    if (k === 'keep') return keep();
    if (k === 'drop') { PS.edit = {}; return paint(true); }
    if (Object.keys(PS.edit).length && !(await keep())) return;   // nothing typed is lost by going on
    PS.pick = null; if (k === 'agree') PS.b = null;
    if (k === 'ask') return psOver() ? toast(psOverText(), true) : c.ask();
    if (k === 'hand') { if (!c.ests().length) return c.add(); c.show('bld'); return goTo('.panels'); }
    if (k === 'weights') { c.show('bld'); return goTo('.erows') || goTo('.panels'); }
    if (k === 'agree') return c.agree();
    if (k === 'see') { c.show('bld'); return goTo('.bld-rf'); }
    if (k === 'design' || k === 'apply') {
      c.show('bld'); goTo('.bld-rf'); const x = await wait(k === 'design' ? '#rf-go' : '#rf-apply');
      if (x) { goTo(k === 'design' ? '#rf-run' : '#rf-out'); return x.click(); } return goTo('.bld-rf');   // no engine: its own box says what to do
    }
    if (k === 'pricing') { c.show('pricing'); return goTo('.est-wrap'); }
    if (k === 'basis') return psBasis(c);
    if (k === 'approve') return c.approve();
    if (k === 'quotes') return openRfq(c.r.id, 'quotes');
    if (k === 'cap') {
      const t = await prompt2(L('أقصى تكلفة لـ RAFCO AI على الأوردر الواحد، بالدولار (0 = من غير حد)', 'The most RAFCO AI may cost on one order, in USD (0 = no limit)'), PS.cap ?? 1); if (t == null) return;
      const v = Number(String(t).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.')); if (!(v >= 0)) return toast(L('اكتب رقم', 'Enter a number'), true);
      const { error } = await S.sb.from('app_settings').upsert({ key: 'ai_price_cap', value: { usd: v }, updated_at: new Date().toISOString() }); if (error) return fail(error);
      PS.cap = v || null; paint(); return toast(L('اتحفظ', 'Saved'));
    }
  }
  PS.draw = paint; paint();
  if (PS.rfq !== c.r.id || PS.stale) { PS.stale = false; if (PS.rfq !== c.r.id) { PS.rfq = c.r.id; PS.spent = 0; PS.pick = null; PS.edit = {}; PS.b = null; paint(true); } psLoadCost(c.r.id).then(paint).catch(e => console.warn(e)); }
  if (!B._psOn) { B._psOn = true; B.addEventListener('change', () => setTimeout(() => PS.draw?.(), 50)); }
}
// a design that ends, or weights that are applied, move the steps on
if (typeof rfResult === 'function') { const base = rfResult; rfResult = function (root, ctx, j) { const x = base(root, ctx, j); if (!ctx.design) setTimeout(() => PS.draw?.(), 50); return x; }; }
if (typeof rfPoll === 'function') { const base = rfPoll; rfPoll = function (root, ctx, id) { if (!ctx.design) setTimeout(() => PS.draw?.(), 50); return base(root, ctx, id); }; }
