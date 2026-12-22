/* RAFCO ERP 2.38 — "استيراد من السيلزمان / Import from Salesman" (N118): rafco.quote.v1 packages (RAFCO_Quote_Kit_v1, SPEC.md).
   One <job no>.rafco.zip = one quotation revision. The package is kept on its quotation row (quote_docs.data._sq), so no new table:
     _sq.pkg   the values as they are now (edited by the estimator)      _sq.orig  the values as they came (never changed)
     _sq.files what was uploaded to the Drive                            _sq.points  open points ticked   _sq.gen  last Word / PDF made
   The Word file is made by the kit's own render.js (quote_kit.js = that file + its libraries, unchanged). */
'use strict';

const SQ_SCHEMA = 'rafco.quote.v1';
// the Word templates: read from the company Drive (RAFCO_Quote_Kit_v1), or the private bucket "project-files" if the Drive fails; checked by their fingerprint and kept on the device
const SQ_TPL = { RAFCO_Quote_Supply_v1: { path: '_templates/RAFCO_Quote_Supply_v1.docx', drive: '1N4iprS2GAQPHxyIunZ5ZnYKShqkAAOIU', sha: '54bd16011a95b0a28a65a9661d9c414d8a71653007c30c54ab36a8899fc209a4' } };
const SQ_DIR = { inquiry: ['rfq', ''], images: ['quotation', 'images - '], estimate: ['estimation', ''], reference: ['quotation', 'reference - '] };
const SQ_MAX = 150 * 1048576;
const sqCanEdit = () => ['engineering', 'admin'].includes(estRole());
const sqCanCreate = () => can.admin() || estHead();
const sqClone = o => JSON.parse(JSON.stringify(o));
const sqGet = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const sqSet = (o, p, v) => { const ks = p.split('.'), l = ks.pop(); ks.reduce((a, k) => a[k], o)[l] = v; };
const sqHash = async x => { const u = typeof x === 'string' ? new TextEncoder().encode(x) : x;
  if (crypto.subtle) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map(b => b.toString(16).padStart(2, '0')).join('');
  let a = 5381, b = 52711; for (const c of u) { a = (a * 33 ^ c) >>> 0; b = (b * 31 + c) >>> 0; } return `n${a.toString(16)}${b.toString(16)}${u.length}`; };
const sqNum = v => typeof v === 'number' && isFinite(v);
const sqR2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------- package: read + check ----------------------------------------------------------------
async function sqRead(file) {
  if (file.size > SQ_MAX) throw new Error(L('الملف أكبر من 150 ميجا', 'The file is bigger than 150 MB'));
  await loadScript('quote_kit.js');
  let ents; try { ents = window.RafcoQuoteKit.unzip(new Uint8Array(await file.arrayBuffer())); } catch (e) { throw new Error(L('الملف ده مش ملف مضغوط سليم — اختار ملف ‎.rafco.zip اللي طلعه السيلزمان', 'This is not a valid zip — choose the .rafco.zip made by the Salesman')); }
  const pj = ents.filter(e => /(^|\/)project\.json$/.test(e.name)).sort((a, b) => a.name.length - b.name.length)[0];
  if (!pj) throw new Error(L('الملف مفيهوش project.json — ده مش ملف من السيلزمان', 'No project.json inside — this is not a Salesman package'));
  const root = pj.name.slice(0, -'project.json'.length), files = {};
  ents.forEach(e => { if (e.name.startsWith(root)) { const n = e.name.slice(root.length); if (/^(inquiry|images|estimate|reference)\/.+/.test(n) && !/(^|\/)(\.|__MACOSX|Thumbs\.db)/.test(n)) files[n] = e.data; } });
  const text = new TextDecoder().decode(pj.data).replace(/^\uFEFF/, '');
  let pkg; try { pkg = JSON.parse(text); } catch (e) { throw new Error(L('ملف project.json مكتوب غلط ومش بيتقري', 'project.json is not valid JSON') + ' — ' + e.message); }
  return { pkg, files, hash: await sqHash(text), errors: sqCheck(pkg, files) };
}
function sqCheck(p, files) {
  const E = [], bad = (f, ar) => E.push([f, ar]);
  if (!p || typeof p !== 'object' || Array.isArray(p)) return [['project.json', 'مفيهوش بيانات']];
  if (p.schema !== SQ_SCHEMA) return [['schema', `لازم يكون "${SQ_SCHEMA}" — اللي في الملف: "${p.schema ?? 'فاضي'}"`]];
  const str = (f, ar) => { const v = sqGet(p, f); if (typeof v !== 'string' || !v.trim()) bad(f, ar + ' ناقص'); };
  const list = (f, ar, min = 1) => { const v = sqGet(p, f); if (!Array.isArray(v)) return bad(f, ar + ' ناقص'); if (v.length < min) bad(f, ar + ' فاضي'); if (v.some(x => typeof x !== 'string' || !x.trim())) bad(f, ar + ' فيه سطر فاضي'); };
  const num = (f, ar) => { if (!sqNum(sqGet(p, f))) bad(f, ar + ' لازم يكون رقم'); };
  if (!Object.prototype.hasOwnProperty.call(SQ_TPL, p.template)) bad('template', `القالب "${p.template ?? 'فاضي'}" مش موجود في البرنامج`);
  if (!/^\d{2}\.\d{3}\.\d{4}$/.test(sqGet(p, 'job.no') || '')) bad('job.no', 'رقم الجوب لازم يكون بالشكل NN.NNN.MMYY');
  if (!/^\d{2}$/.test(sqGet(p, 'job.rev') ?? '')) bad('job.rev', 'رقم الريفيجن لازم يكون زي "00" أو "01"');
  { const d = sqGet(p, 'job.date'), t = /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T00:00:00Z') : null; if (!t || isNaN(t) || t.toISOString().slice(0, 10) !== d) bad('job.date', 'التاريخ لازم يكون YYYY-MM-DD'); }
  str('job.project_name', 'اسم المشروع');
  str('client.name', 'اسم العميل'); str('client.attn', 'اسم المسؤول عند العميل (Attn)'); str('client.greeting', 'التحية (Dear …)'); str('client.location', 'موقع المشروع');
  for (const k of ['supply', 'erection']) if (typeof sqGet(p, 'scope.' + k) !== 'boolean') bad('scope.' + k, 'نطاق الشغل لازم يكون true أو false');
  if (!['included', 'excluded', 'separate_item'].includes(sqGet(p, 'scope.transport'))) bad('scope.transport', 'النقل لازم يكون included أو excluded أو separate_item');
  str('letter.intro', 'نص الخطاب');
  if (!Array.isArray(p.title) || typeof p.title[0] !== 'string' || !p.title[0].trim()) bad('title', 'عنوان العرض ناقص');
  if (!Array.isArray(p.images)) bad('images', 'الصور ناقصة'); else {
    if (!p.images.some(i => i?.key === 'image_main')) bad('images', 'صورة صفحة 3 (image_main) ناقصة');
    p.images.forEach((i, k) => { const at = `images[${k}]`; if (!i || typeof i.file !== 'string' || !/\.(png|jpe?g)$/i.test(i.file)) bad(at + '.file', 'الصورة لازم تكون PNG أو JPG');
      else if (!files[i.file]) bad(at + '.file', `الصورة ${i.file} مش موجودة في الملف المضغوط`); if (!sqNum(i?.width_cm) || i.width_cm <= 0) bad(at + '.width_cm', 'عرض الصورة لازم يكون رقم'); if (typeof i?.caption !== 'string') bad(at + '.caption', 'وصف الصورة ناقص'); }); }
  if (!Array.isArray(p.specs) || !p.specs.length) bad('specs', 'جدول المواصفات ناقص'); else p.specs.forEach((s, k) => ['component', 'spec', 'strength'].forEach(f => { if (typeof s?.[f] !== 'string' || !s[f].trim()) bad(`specs[${k}].${f}`, 'خانة فاضية في جدول المواصفات'); }));
  list('sections.finish', 'التشطيب'); str('sections.supplied_intro', 'مقدمة التوريد'); list('sections.supplied', 'بنود التوريد'); str('sections.supply_period', 'مدة التوريد'); list('sections.supply_conditions', 'شروط التوريد');
  list('sections.design', 'التصميم'); str('sections.delivery_title', 'عنوان التسليم'); list('sections.delivery', 'التسليم'); list('sections.project_time', 'مدة المشروع'); str('sections.price_basis', 'أساس السعر');
  list('sections.price_notes', 'ملاحظات السعر'); list('sections.payment', 'شروط الدفع'); str('sections.validity_days', 'مدة صلاحية العرض');
  const W = p.weights; if (!W || !Array.isArray(W.items) || !W.items.length) bad('weights.items', 'جدول الأوزان ناقص'); else W.items.forEach((x, k) => { if (!String(x?.mark ?? '').trim()) bad(`weights.items[${k}].mark`, 'الـ Mark ناقص'); ['kg_per_unit', 'length', 'qty', 'kg'].forEach(f => { if (!sqNum(x?.[f])) bad(`weights.items[${k}].${f}`, 'لازم يكون رقم'); }); });
  num('weights.connections.pct', 'نسبة الوصلات'); num('weights.connections.kg', 'وزن الوصلات'); if (!Array.isArray(sqGet(p, 'weights.connections.applied_to'))) bad('weights.connections.applied_to', 'القطع اللي عليها نسبة الوصلات ناقصة');
  num('weights.anchors.qty', 'عدد الأنكورات'); num('weights.anchors.dia_mm', 'قطر الأنكورات'); num('weights.anchors.kg', 'وزن الأنكورات'); num('weights.steel_total_kg', 'إجمالي وزن الحديد'); num('weights.priced_total_kg', 'إجمالي الوزن المسعّر');
  const wb = sqGet(p, 'estimate.workbook'); if (typeof wb !== 'string' || !wb.trim()) bad('estimate.workbook', 'شيت التسعير ناقص'); else if (!files[wb]) bad('estimate.workbook', `شيت التسعير ${wb} مش موجود في الملف المضغوط`);
  for (const [k, ar] of SQ_OUT) num('estimate.outputs.' + k, ar); num('estimate.rates.overhead_pct', 'نسبة الأوفرهيد'); num('estimate.rates.profit_pct', 'نسبة الربح');
  if (!Array.isArray(p.price_items) || !p.price_items.length) bad('price_items', 'جدول الأسعار فاضي'); else p.price_items.forEach((x, k) => { if (typeof x?.description !== 'string' || !x.description.trim()) bad(`price_items[${k}].description`, 'وصف البند ناقص'); if (typeof x?.unit !== 'string' || !x.unit.trim()) bad(`price_items[${k}].unit`, 'وحدة البند ناقصة');
    if (!sqNum(x?.qty)) bad(`price_items[${k}].qty`, 'الكمية لازم تكون رقم'); if (!sqNum(x?.unit_price)) bad(`price_items[${k}].unit_price`, 'سعر الوحدة لازم يكون رقم'); });
  num('vat_pct', 'نسبة الضريبة');
  if (!Array.isArray(p.open_points) || p.open_points.some(x => typeof x !== 'string')) bad('open_points', 'النقط المفتوحة ناقصة (لو مفيش، تبقى قايمة فاضية)');
  return E;
}
const SQ_OUT = [['material', 'الخامات'], ['fabrication', 'التصنيع'], ['painting', 'الدهان'], ['cost', 'إجمالي التكلفة'], ['supply_total', 'إجمالي التوريد'], ['price_per_ton', 'سعر الطن'], ['erection_total', 'إجمالي التركيب']];

// ---------------------------------------------------------------- the quotation row ----------------------------------------------------------------
// the usual quotation fields are filled too, so the other screens (contract payments, previews, lists) read it like any quotation
function sqRow(Q) {
  const p = Q.pkg, t = window.RafcoQuoteKit.viewModel(p)._totals;
  return { total: t.subtotal, data: { _sq: Q, ref: p.job.no, rev: p.job.rev, date: dotDate(p.job.date), client: p.client.name, attn: p.client.attn, project_title: p.job.project_name, location: p.client.location,
    scope_title: p.title[0], scope_subtitle: p.title[1] || '', finish_main: p.sections.finish.join(' '), supply_period: p.sections.project_time.join(' '), validity: p.sections.validity_days,
    buildings: [], mezz: [], ladders: [], fascia: [], fascia_remarks: '', notes: p.sections.price_notes, payment: p.sections.payment,
    items: p.price_items.map(i => ({ desc: i.description, unit: i.unit, qty: i.qty, unit_price: i.unit_price, amount: sqR2(i.qty * i.unit_price) })) } };
}
const sqMain = p => sqClone({ weights: p.weights, estimate: p.estimate, price_items: p.price_items });

async function sqUpload(r, doc, files, say) {   // sends what is not on the Drive yet; every finished file is recorded at once, so an interrupted import continues
  const Q = doc.data._sq, rev = 'Rev' + Q.pkg.job.rev;
  const todo = Q.files.filter(f => !f.path); let n = 0;
  for (const f of todo) {
    const u = files[f.name]; if (!u) continue; n++;
    say && say(`${L('بيرفع', 'Uploading')} ${n} / ${todo.length}: ${f.name}`);
    const [dir, rest] = [f.name.split('/')[0], f.name.split('/').slice(1).join(' - ')], [folder, pre] = SQ_DIR[dir];
    f.path = await putFile(r.pcode, folder, `${rev} - ${pre}${rest}`, new Blob([u], { type: mimeOf(rest, '') || 'application/octet-stream' }));
    const { error } = await S.sb.from('quote_docs').update({ data: doc.data }).eq('id', doc.id); if (error) throw error;
  }
}

function sqImport() {
  if (!sqCanEdit()) return toast(L('الاستيراد للاستيميشن بس', 'Import is for Estimation only'), true);
  let P = null, target = null, busy = false;
  const m = modal({ wide: true, title: '📦 ' + L('استيراد من السيلزمان', 'Import from Salesman'), foot: `<button class="btn green" id="sq-go" disabled>${L('استيراد', 'Import')}</button>`,
    body: `<p>${L('اختار ملف <b class="ltr">&lt;رقم الجوب&gt;.rafco.zip</b> اللي السيلزمان طلعه. لو فيه أي غلط، مش هيدخل منه حاجة.', 'Choose the <b class="ltr">&lt;job no&gt;.rafco.zip</b> made by the Salesman. If anything is wrong, nothing is imported.')}</p><input type="file" id="sq-f" accept=".zip"><div id="sq-st" style="margin-top:12px"></div>` });
  const st = h => { $('#sq-st', m.el).innerHTML = h; }, go = $('#sq-go', m.el);
  $('#sq-f', m.el).onchange = async e => {
    const f = e.target.files[0]; P = null; go.disabled = true; if (!f) return st(''); st(`<div class="loading">${L('بيقرا الملف…', 'Reading the file…')}</div>`);
    try {
      const x = await sqRead(f); if ($('#sq-f', m.el).files[0] !== f) return;
      if (x.errors.length) return st(`<div class="msg err" id="sq-err"><b>✖ ${L('الملف اترفض وما دخلش منه أي حاجة — صلّح الآتي مع السيلزمان:', 'The file was refused and nothing was imported — fix this with the Salesman:')}</b><ul>${x.errors.map(([k, ar]) => `<li>${esc(ar)} <span class="ltr muted">(${esc(k)})</span></li>`).join('')}</ul></div>`);
      const J = x.pkg.job, rev = Number(J.rev);
      const { data: ex, error } = await S.sb.from('rfqs').select('id,pcode,project_name,status').eq('job_no', J.no).maybeSingle(); if (error) throw error;
      let resume = null;
      if (ex) { const { data: d, error: e2 } = await S.sb.from('quote_docs').select('*').eq('rfq_id', ex.id).eq('rev', rev).maybeSingle(); if (e2) throw e2;
        if (d) { if (d.data?._sq?.hash === x.hash && d.data._sq.files.some(q => !q.path)) resume = d;
          else return st(`<div class="msg err" id="sq-err">✖ ${L(`الجوب ${J.no} Rev${J.rev} متسجل قبل كده على ${ex.pcode} — مش هنكتب فوقه. لو فيه تعديل، خلي السيلزمان يطلعه بريفيجن جديدة.`, `Job ${J.no} Rev${J.rev} is already on ${ex.pcode} and is never overwritten. For a change, ask the Salesman for a new revision.`)}</div>`); }
      } else if (!sqCanCreate()) return st(`<div class="msg err" id="sq-err">✖ ${L('الجوب ده جديد، وفتح طلب تسعير جديد لرئيس الاستيميشن أو المدير بس', 'This is a new job; only the Estimation head or the CEO can open it')}</div>`);
      if (!ex) await sqClients();
      const T = window.RafcoQuoteKit.viewModel(x.pkg)._totals, cn = x.pkg.client.name.trim().toLowerCase(), same = (S.clients || []).find(c => c.name.trim().toLowerCase() === cn);
      P = x; target = { ex, resume };
      st(`<table class="res" style="width:100%"><tbody>
        <tr><td>${L('رقم الجوب', 'Job no.')}</td><td class="ltr"><b>${esc(J.no)}</b> — Rev${esc(J.rev)}</td></tr><tr><td>${L('المشروع', 'Project')}</td><td>${esc(J.project_name)}</td></tr>
        <tr><td>${L('الموقع', 'Location')}</td><td>${esc(x.pkg.client.location)}</td></tr><tr><td>${L('قبل الضريبة / شامل الضريبة', 'Before / with VAT')}</td><td class="ltr"><b>${n2(T.subtotal)}</b> / <b>${n2(T.grand)}</b></td></tr>
        <tr><td>${L('الملفات', 'Files')}</td><td>${Object.keys(x.files).length}</td></tr>
        ${ex ? '' : `<tr><td>${L('العميل', 'Client')}</td><td><select id="sq-cl"><option value="new">+ ${L('عميل جديد', 'New client')}: ${esc(x.pkg.client.name)}</option>${clientOptions(same?.id).replace('<option value=""></option>', '')}</select></td></tr>`}</tbody></table>
        <div class="msg in">${resume ? L(`الريفيجن دي دخلت قبل كده على ${ex.pcode} بس رفع ملفاتها ما كملش — هنكمّل الباقي.`, `This revision is already on ${ex.pcode}; its upload did not finish — continuing.`) : ex ? L(`هيدخل ريفيجن جديدة Rev${J.rev} على ${ex.pcode} — ${ex.project_name || ''}. الريفيجنات القديمة زي ما هي.`, `Will be added as Rev${J.rev} on ${ex.pcode} — ${ex.project_name || ''}. Older revisions stay as they are.`) : L('جوب جديد — هيتفتح طلب تسعير جديد برقم من البرنامج.', 'New job — a new order is opened with an ERP number.')}</div>`);
      if (!ex && !same) $('#sq-cl', m.el).value = 'new';
      go.disabled = false;
    } catch (er) { st(`<div class="msg err" id="sq-err">✖ ${esc(errText(er))}</div>`); }
  };
  go.onclick = async () => {
    if (busy || !P) return; busy = true; go.disabled = true; $('#sq-f', m.el).disabled = true;
    const p = P.pkg, J = p.job; let r = target.ex, doc = target.resume, newR = null, newC = null; const say = t => st(`<div class="loading">${esc(t)}</div>`);
    try {
      if (!doc) {
        say(L('بيسجّل البيانات…', 'Saving…'));
        const Q = { v: 1, hash: P.hash, pkg: sqClone(p), orig: sqMain(p), points: {}, gen: null, files: Object.keys(P.files).map(name => ({ name, size: P.files[name].length, path: null })), by: myName(), at: new Date().toISOString() };
        Q.pkg.price_items.forEach((x, i) => { x._o = i; });
        const row = sqRow(Q);
        try {
          if (!r) {
            let cid = P.client;
            if (cid === 'new') { const { data, error } = await S.sb.from('clients').insert({ name: p.client.name.trim(), contact_person: p.client.attn }).select().single(); if (error) throw error; newC = data; cid = data.id; }
            const { data, error } = await S.sb.from('rfqs').insert({ job_no: J.no, series: J.series || J.no.slice(0, 2), client_id: Number(cid) || cid, project_name: J.project_name, location: p.client.location, received_date: J.date,
              scope: p.scope.erection ? 'Steel Structure' : 'Supply Only', source: 'Salesman (RAFCO AI)', notes: J.drive_folder ? 'Drive: ' + J.drive_folder : null, status: 'estimating' }).select().single(); if (error) throw error;
            r = newR = data;
          }
          const { data, error } = await S.sb.from('quote_docs').insert({ rfq_id: r.id, rev: Number(J.rev), status: 'draft', updated_at: new Date().toISOString(), ...row }).select().single(); if (error) throw error; doc = data;
        } catch (er) {   // nothing half-imported: take back what this import just opened
          if (newR) await S.sb.from('rfqs').delete().eq('id', newR.id).then(() => {}, () => {}); if (newC) await S.sb.from('clients').delete().eq('id', newC.id).then(() => {}, () => {}); throw er; }
        if (newC) reloadClients().catch(() => {});
        await logEvent(r, 'note', `📦 ${L('استيراد من السيلزمان', 'Imported from Salesman')} ${J.no} Rev${J.rev} — ${myName()}`);
      }
      S._sqMem = { id: doc.id, files: P.files };
      let left = null; try { await sqUpload(r, doc, P.files, say); } catch (er) { left = er; }
      m.close(); refreshInbox(); S.page = 'estim';
      S._sqShow = doc.id; await openRfq(r.id, 'est');
      if (left) fail(new Error(L('البيانات دخلت، بس رفع الملفات ما كملش — استورد نفس الملف تاني وهيكمّل الباقي', 'The data is in, but the upload did not finish — import the same file again to continue') + ' (' + errText(left) + ')'));
      else toast(L(`✔ دخل على ${r.pcode} — Rev${J.rev}`, `✔ Imported on ${r.pcode} — Rev${J.rev}`));
    } catch (er) { st(`<div class="msg err" id="sq-err">✖ ${L('ما دخلش حاجة', 'Nothing was imported')}: ${esc(errText(er))}</div>`); busy = false; $('#sq-f', m.el).disabled = false; }
  };
  // the client is read when the button is pressed (the preview is replaced by the progress line)
  go.addEventListener('click', () => { if (P) P.client = $('#sq-cl', m.el)?.value || null; }, true);
}
async function sqClients() { if (!(S.clients || []).length) await reloadClients(); }

// ---------------------------------------------------------------- Word + PDF ----------------------------------------------------------------
async function sqTemplate(name) {
  const T = SQ_TPL[name]; if (!T) throw new Error(L('قالب الكوتيشن مش موجود في البرنامج: ', 'Unknown template: ') + name);
  const key = 'sqt:' + T.sha; let u = await assetGet(key);
  if (!u) { let blob = null, why = '';
    try { blob = (await driveBlob(T.drive)).blob; } catch (e) { why = errText(e); }
    if (!blob) { const { data, error } = await PF().download(T.path); if (error) throw new Error(L('قالب الوورد ما فتحش من الدرايف', 'The Word template did not open from the Drive') + ' (' + why + ')'); blob = data; }
    u = new Uint8Array(await blob.arrayBuffer()); if (crypto.subtle && (await sqHash(u)) !== T.sha) throw new Error(L('قالب الوورد على الدرايف مش هو القالب المعتمد', 'The Word template on the Drive is not the approved one')); await assetPut(key, u); }
  return u;
}
const sqSig = Q => sqHash(JSON.stringify(Q.pkg));
const sqName = p => `RAFCO_Quotation_${p.job.no}_${p.job.project_name.replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().replace(/\s+/g, '_')}_Rev${p.job.rev}`;
async function sqRender(doc) {
  const Q = doc.data._sq, files = { 'project.json': new TextEncoder().encode(JSON.stringify(Q.pkg)) };
  for (const i of Q.pkg.images) { const mem = S._sqMem?.id === doc.id && S._sqMem.files[i.file]; if (mem) { files[i.file] = mem; continue; }
    const f = Q.files.find(x => x.name === i.file); if (!f?.path) throw new Error(L(`الصورة ${i.file} لسه ما اترفعتش — استورد نفس الملف تاني`, `Picture ${i.file} is not uploaded yet — import the same file again`));
    files[i.file] = new Uint8Array(await (await getBlob(f.path)).blob.arrayBuffer()); }
  return window.RafcoQuoteKit.render(files, await sqTemplate(Q.pkg.template)).docx;
}

// ---------------------------------------------------------------- the screen ----------------------------------------------------------------
async function sqScreen(B, r, docs, doc) {
  await loadScript('quote_kit.js');
  let Q = doc.data._sq, dirty = false, busy = false, gone = false;
  const ed = sqCanEdit() && !doc.released_at, num = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 4 });
  const orig = p => { const m2 = /^price_items\.(\d+)\.(.+)$/.exec(p); if (!m2) return sqGet(Q.orig, p); const o = Q.pkg.price_items[m2[1]]?._o; return o == null ? undefined : sqGet(Q.orig.price_items[o], m2[2]); };
  const isNew = p => /^price_items\./.test(p) && Q.pkg.price_items[p.split('.')[1]]?._o == null;
  const mark = (p, pct) => { if (isNew(p)) return ''; const o = orig(p), v = sqGet(Q.pkg, p); if (o === v) return '';
    return `<div class="sq-ed"><span class="pill warn">${L('معدّل', 'edited')}</span> <span class="ltr" title="${L('القيمة الأصلية', 'Original value')}">${esc(typeof o === 'number' ? num(pct ? sqR2(o * 1e4) / 100 : o) + (pct ? '%' : '') : o)}</span>${ed ? ` <span class="link" data-back="${p}" title="${L('رجّع الأصل', 'Back to the original')}">↺</span>` : ''}</div>`; };
  const inp = (p, o = {}) => { const v = sqGet(Q.pkg, p); return `${o.area ? `<textarea data-p="${p}" rows="3" class="ltr" ${ed ? '' : 'disabled'}>${esc(v ?? '')}</textarea>` : `<input data-p="${p}" data-k="${o.pct ? 'pct' : o.text ? 't' : 'n'}" class="${o.text ? 'ltr' : 'num'}" value="${esc(o.pct ? sqR2(v * 1e4) / 100 : v ?? '')}" ${ed ? '' : 'disabled'}>`}${mark(p, o.pct)}`; };
  const pts = () => Q.pkg.open_points || [], left = () => pts().filter((_, i) => !Q.points[i]).length;
  function draw() {
    const V = window.RafcoQuoteKit.viewModel(Q.pkg), T = V._totals, W = Q.pkg.weights, O = Q.pkg.estimate.outputs, R = Q.pkg.estimate.rates;
    const calc = sqR2(O.cost * (1 + R.overhead_pct) * (1 + R.profit_pct)), gone0 = Q.orig.price_items.filter((_, i) => !Q.pkg.price_items.some(x => x._o === i)).length;
    B.innerHTML = `<div class="sq" id="sq">
      <div class="est-top"><b>📦 ${L('من السيلزمان', 'From the Salesman')}</b> <b class="ltr">${esc(Q.pkg.job.no)}</b>
        ${docs.filter(d => d.data?._sq).slice().sort((a, b) => a.rev - b.rev).map(d => `<button class="btn ${d.id === doc.id ? '' : 'ghost'} sm ltr" data-rev="${d.id}">Rev${revS(d.rev)}${d.released_at ? ' ✔' : ''}</button>`).join('')}<div class="grow"></div>
        ${ed ? `<button class="btn" id="sq-save">${L('حفظ', 'Save')}</button><button class="btn" id="sq-gen">📄 ${L('اعمل الكوتيشن', 'Make the quotation')}</button><button class="btn green" id="sq-rel">✔ ${L('اعتماد وإصدار', 'Approve and release')}</button>` : ''}
        ${doc.released_at && sqCanEdit() ? `<button class="btn ghost" id="sq-next">+ ${L('ريفيجن جديدة من دي', 'New revision from this one')}</button>` : ''}
        ${doc.docx_path ? '<button class="btn ghost sm" id="sq-w">⬇ Word</button>' : ''}${doc.pdf_path ? `<button class="btn ghost sm" id="sq-p">⬇ PDF</button><button class="btn ghost sm" id="sq-v">👁 ${L('افتح الـ PDF', 'Open the PDF')}</button>` : ''}
        <span class="muted" id="sq-dirty">${dirty ? '● ' + L('تعديلات غير محفوظة', 'Unsaved changes') : ''}</span></div>
      <div id="sq-msg"></div>
      ${doc.released_at ? `<div class="msg ok">✔ ${L('العرض ده صدر', 'Released')} ${esc(String(doc.released_at).slice(0, 10))} — ${L('للاطلاع بس', 'view only')}</div>` : ''}
      ${Q.files.some(f => !f.path) ? `<div class="msg err">⚠ ${L('فيه ملفات لسه ما اترفعتش على الدرايف — استورد نفس الملف تاني وهيكمّل الباقي', 'Some files are not on the Drive yet — import the same file again to continue')}</div>` : ''}
      <div class="kpis"><div class="kpi"><div class="v">${num(W.priced_total_kg / 1000)} t</div><div class="l">${L('الوزن المسعّر', 'Priced weight')}</div></div><div class="kpi"><div class="v">${n2(O.price_per_ton)}</div><div class="l">${L('سعر الطن', 'Price per ton')}</div></div>
        <div class="kpi"><div class="v" id="sq-k1">${n2(T.subtotal)}</div><div class="l">${L('قبل الضريبة', 'Before VAT')}</div></div><div class="kpi"><div class="v" id="sq-k2">${n2(T.grand)}</div><div class="l">${L('شامل الضريبة', 'With VAT')}</div></div></div>
      ${pts().length ? `<div class="card" id="sq-pts"><h3 class="sec" style="margin-top:0">☑ ${L('نقط مفتوحة — لازم تتعلّم كلها قبل الإصدار', 'Open points — tick all before release')} (${pts().length - left()} / ${pts().length})</h3>
        ${pts().map((t, i) => `<label class="sq-pt"><input type="checkbox" data-pt="${i}" ${Q.points[i] ? 'checked' : ''} ${ed ? '' : 'disabled'}> <span class="ltr">${esc(t)}</span>${Q.points[i] ? ` <span class="muted">— ${esc(Q.points[i].by)} ${esc(String(Q.points[i].at).slice(0, 10))}</span>` : ''}</label>`).join('')}</div>` : ''}
      <div class="card"><h3 class="sec" style="margin-top:0">⚖ ${L('الأوزان', 'Quantity take-off')}</h3><div class="tbl-wrap"><table class="lines"><thead><tr><th>Mark</th><th>${L('القطعة', 'Member')}</th><th>${L('القطاع', 'Section')}</th><th>kg / unit</th><th>${L('الوحدة', 'Unit')}</th><th>${L('الطول', 'Length')}</th><th>${L('العدد', 'Qty')}</th><th>kg</th></tr></thead><tbody>
        ${W.items.map((x, i) => { const p = `weights.items.${i}.`; return `<tr><td class="ltr"><b>${esc(x.mark)}</b></td><td>${inp(p + 'member', { text: 1 })}</td><td>${inp(p + 'section', { text: 1 })}</td><td>${inp(p + 'kg_per_unit')}</td><td class="ltr">${esc(x.unit || '')}</td><td>${inp(p + 'length')}</td><td>${inp(p + 'qty')}</td><td>${inp(p + 'kg')}</td></tr>`; }).join('')}</tbody></table></div>
        <div class="form-grid" style="margin-top:10px"><div class="field"><label>${L('نسبة الوصلات %', 'Connections %')} <span class="ltr muted">(${esc(W.connections.applied_to.join(', '))})</span></label>${inp('weights.connections.pct', { pct: 1 })}</div><div class="field"><label>${L('وزن الوصلات kg', 'Connections kg')}</label>${inp('weights.connections.kg')}</div>
          <div class="field"><label>${L('عدد الأنكورات', 'Anchors qty')} <span class="ltr muted">${esc(W.anchors.base_type || '')}</span></label>${inp('weights.anchors.qty')}</div><div class="field"><label>${L('قطر الأنكورات mm', 'Anchor dia mm')}</label>${inp('weights.anchors.dia_mm')}</div><div class="field"><label>${L('وزن الأنكورات kg', 'Anchors kg')}</label>${inp('weights.anchors.kg')}</div>
          <div class="field"><label>${L('إجمالي الحديد kg', 'Steel total kg')}</label>${inp('weights.steel_total_kg')}</div><div class="field"><label>${L('الإجمالي المسعّر kg', 'Priced total kg')}</label>${inp('weights.priced_total_kg')}</div></div></div>
      <div class="card"><h3 class="sec" style="margin-top:0">💰 ${L('التسعير', 'Pricing')}</h3><div class="form-grid">${SQ_OUT.map(([k, ar]) => `<div class="field"><label>${L(ar, k.replace(/_/g, ' '))}</label>${inp('estimate.outputs.' + k)}</div>`).join('')}
          <div class="field"><label>${L('الأوفرهيد %', 'Overhead %')}</label>${inp('estimate.rates.overhead_pct', { pct: 1 })}</div><div class="field"><label>${L('الربح %', 'Profit %')}</label>${inp('estimate.rates.profit_pct', { pct: 1 })}</div></div>
        <div class="muted" style="margin-top:8px">${L('للمراجعة: التكلفة × الأوفرهيد × الربح', 'Check: cost × overhead × profit')} = <b class="num" id="sq-calc">${n2(calc)}</b> — ${L('جدول الأسعار مش بيتغير لوحده لما تعدّل هنا، عدّله تحت.', 'The price table does not change by itself; edit it below.')}</div></div>
      <div class="card" dir="ltr"><h3 class="sec" style="margin-top:0">Price table — ${esc(Q.pkg.sections.price_basis)}</h3><table class="lines" id="sq-prices"><thead><tr><th>#</th><th>Description</th><th style="width:80px">Unit</th><th style="width:100px">Qty</th><th style="width:150px">Unit price</th><th style="width:130px">Total (SAR)</th><th></th></tr></thead><tbody>
        ${Q.pkg.price_items.map((x, i) => { const p = `price_items.${i}.`; return `<tr><td>${i + 1}${x._o == null ? ` <span class="pill in">${L('جديد', 'new')}</span>` : ''}</td><td>${inp(p + 'description', { area: 1 })}</td><td>${inp(p + 'unit', { text: 1 })}</td><td>${inp(p + 'qty')}</td><td>${inp(p + 'unit_price')}</td><td class="num"><b>${esc(V.price_items[i].total)}</b></td><td>${ed && Q.pkg.price_items.length > 1 ? `<span class="del-line" data-rm="${i}">✕</span>` : ''}</td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td></td><td colspan="4">TOTAL (SAR)</td><td class="num" id="sq-t">${V.subtotal}</td><td></td></tr><tr><td></td><td colspan="4">VAT ${V.vat_pct}% (SAR)</td><td class="num" id="sq-vat">${V.vat}</td><td></td></tr><tr><td></td><td colspan="4"><b>Total with VAT (SAR)</b></td><td class="num"><b id="sq-g">${V.grand_total}</b></td><td></td></tr></tfoot></table>
        <div class="muted ltr" id="sq-words" style="margin:6px 0">${esc(V.in_words)}</div>${gone0 ? `<div class="muted">${L(`اتشال ${gone0} بند من الأصل`, `${gone0} original item(s) removed`)}</div>` : ''}${ed ? `<button class="btn ghost sm" id="sq-add">+ ${L('بند', 'Item')}</button>` : ''}</div>
      <div class="card"><h3 class="sec" style="margin-top:0">📁 ${L('الملفات', 'Files')}</h3>${Q.files.map((f, i) => `<div>${f.path ? `<span class="link ltr" data-file="${i}">${esc(f.name)}</span>` : `<span class="ltr">${esc(f.name)}</span> <span class="pill ret">${L('ما اترفعش', 'not uploaded')}</span>`} <span class="muted num">${fmt(f.size / 1048576, 2)} MB</span></div>`).join('')}</div>
      <div id="sq-view"></div></div>`;
    wire();
  }
  const touch = () => { dirty = true; const a = document.activeElement?.dataset?.p, y = document.scrollingElement?.scrollTop; draw(); if (a) $(`[data-p="${a}"]`, B)?.focus(); if (y != null) document.scrollingElement.scrollTop = y; };
  // sums that are only additions follow the edited weights; the workbook's own results (supply total, price per ton) stay as typed
  function follow(p) {
    const W = Q.pkg.weights, O = Q.pkg.estimate.outputs, it = /^weights\.items\.(\d+)\.(kg_per_unit|length|qty|kg)$/.exec(p);
    if (it && it[2] !== 'kg') { const x = W.items[it[1]]; x.kg = sqR2(x.kg_per_unit * x.length * x.qty); }
    if (it || p === 'weights.connections.pct') W.connections.kg = sqR2(W.connections.pct * W.items.filter(x => W.connections.applied_to.includes(x.mark)).reduce((a, x) => a + x.kg, 0));
    if (it || /^weights\.connections\./.test(p)) W.steel_total_kg = sqR2(W.items.reduce((a, x) => a + x.kg, 0) + W.connections.kg);
    if (it || /^weights\.(connections\.|anchors\.kg|steel_total)/.test(p)) W.priced_total_kg = sqR2(W.steel_total_kg + W.anchors.kg);
    if (/^estimate\.outputs\.(material|fabrication|painting)$/.test(p)) O.cost = sqR2(O.material + O.fabrication + O.painting);
  }
  function wire() {
    const on = (id, f) => { const x = $('#' + id, B); if (x) x.onclick = f; };
    $$('[data-p]', B).forEach(el => el.onchange = () => { const p = el.dataset.p; let v = el.value;
      if (el.dataset.k === 'n' || el.dataset.k === 'pct') { v = Number(String(v).replace(/[,\s%]/g, '')); if (el.value.trim() === '' || !isFinite(v) || v < 0) { toast(L('اكتب رقم صحيح', 'Enter a valid number'), true); return touchBack(el, p); } if (el.dataset.k === 'pct') v = Math.round(v * 1e6) / 1e8; }
      else if (!v.trim()) { toast(L('الخانة دي ما ينفعش تبقى فاضية', 'This field cannot be empty'), true); return touchBack(el, p); }
      if (v === sqGet(Q.pkg, p)) return; sqSet(Q.pkg, p, v); follow(p); setTimeout(touch, 0); });
    $$('[data-back]', B).forEach(el => el.onclick = () => { const p = el.dataset.back; sqSet(Q.pkg, p, orig(p)); touch(); });
    $$('[data-rm]', B).forEach(el => el.onclick = () => { Q.pkg.price_items.splice(Number(el.dataset.rm), 1); touch(); });
    $$('[data-pt]', B).forEach(el => el.onchange = () => { if (el.checked) Q.points[el.dataset.pt] = { by: myName(), at: new Date().toISOString() }; else delete Q.points[el.dataset.pt]; touch(); });
    $$('[data-file]', B).forEach(el => el.onclick = () => downloadPath(Q.files[el.dataset.file].path, Q.files[el.dataset.file].name.split('/').pop()));
    $$('[data-rev]', B).forEach(el => el.onclick = async () => { if (busy || (dirty && !(await confirmBox(L('في تعديلات مش محفوظة. تكمل؟', 'There are unsaved changes. Continue?'))))) return; const d = docs.find(x => String(x.id) === el.dataset.rev); const { data } = await S.sb.from('quote_docs').select('*').eq('id', d.id).single(); sqScreen(B, r, docs, data || d); });
    on('sq-add', () => { Q.pkg.price_items.push({ description: L('بند جديد', 'New item'), unit: 'No.', qty: 1, unit_price: 0, _o: null }); touch(); });
    on('sq-save', () => run(async () => { if (await save()) toast(L('اتحفظ ✔', 'Saved ✔')); }));
    on('sq-gen', () => run(gen)); on('sq-rel', () => run(release)); on('sq-next', () => run(() => sqNext(r, docs, doc)));
    on('sq-w', () => downloadPath(doc.docx_path)); on('sq-p', () => downloadPath(doc.pdf_path)); on('sq-v', view);
  }
  const touchBack = (el, p) => { const v = sqGet(Q.pkg, p); el.value = el.dataset.k === 'pct' ? sqR2(v * 1e4) / 100 : v; };
  const view = () => { const v = $('#sq-view', B); v.style.cssText = 'max-height:85vh;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:4px;margin-top:10px'; v.scrollIntoView?.({ block: 'start' }); return docPreview(v, doc.pdf_path, { maxPages: 30 }); };
  const say = t => { const e = $('#sq-msg', B); if (e) e.innerHTML = t ? `<div class="loading">${esc(t)}</div>` : ''; };
  async function run(f) {   // one action at a time: every button is locked while it runs
    if (busy) return; busy = true; $$('.est-top button', B).forEach(b => { b.disabled = true; }); $$('[data-p],[data-pt]', B).forEach(b => { b.disabled = true; });
    try { await f(); } catch (e) { fail(e); } finally { busy = false; if (!gone && B.isConnected && $('#sq', B)) draw(); }
  }
  async function save(extra = {}) {
    if (!extra._own && !(await editGuard('quote_docs', doc.id, doc.updated_at))) return false; delete extra._own;
    const row = { ...sqRow(Q), updated_at: new Date().toISOString(), ...extra };
    const { data, error } = await S.sb.from('quote_docs').update(row).eq('id', doc.id).is('released_at', null).select('id'); if (error) throw error;
    if (!(data || []).length) throw new Error(L('العرض ده اتصدر قبل كده — اعمل ريفيجن جديدة', 'Already released — make a new revision'));
    Object.assign(doc, row); Q = doc.data._sq; dirty = false; const i = docs.findIndex(d => d.id === doc.id); if (i >= 0) docs[i] = doc; return true;
  }
  async function gen() {
    if (!(await save())) return;
    say(L('بيعمل ملف الوورد من قالب رافكو…', 'Making the Word file from the RAFCO template…'));
    const sig = await sqSig(Q), base = sqName(Q.pkg), bytes = await sqRender(doc);
    let pdf = null, pdfErr = null;
    if (window.desktop?.docxToPdf) { say(L('بيحوّل لـ PDF بالوورد…', 'Converting to PDF with Word…'));
      try { const x = await window.desktop.docxToPdf(bytes, base + '.pdf'); if (x?.error) throw new Error(x.error); pdf = x.pdf; } catch (e) { pdfErr = String(e.message || e); } }
    say(L('بيحفظ على الدرايف…', 'Saving to the Drive…'));
    const docx_path = await putFile(r.pcode, 'quotation', base + '.docx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const pdf_path = pdf ? await putFile(r.pcode, 'quotation', base + '.pdf', new Blob([pdf], { type: 'application/pdf' })) : null;
    Q.gen = { sig, pdf: !!pdf_path, at: new Date().toISOString(), by: myName() };
    await save({ docx_path, pdf_path, pdf_error: pdfErr, _own: true });
    if (pdf_path) { toast(L('✔ الكوتيشن اتعمل — راجع الـ PDF وبعدين اعتماد وإصدار', '✔ Quotation made — check the PDF, then approve and release')); setTimeout(view, 50); }
    else if (pdfErr) fail(new Error(pdfErrAr(pdfErr))); else toast(L('✔ ملف الوورد اتعمل. الـ PDF بيتعمل من برنامج الكمبيوتر (وورد)', '✔ Word file made. The PDF is made by the desktop program (Word)'));
  }
  async function release() {
    if (left()) { $('#sq-pts', B)?.scrollIntoView?.(); throw new Error(L(`لسه ${left()} نقطة مفتوحة ما اتعلّمتش`, `${left()} open point(s) not ticked`)); }
    if (!Q.gen || !doc.docx_path || Q.gen.sig !== await sqSig(Q)) throw new Error(L('اعمل الكوتيشن الأول (الأرقام اتغيرت أو لسه ما اتعملش)، وراجعه، وبعدين اعتمد', 'Make the quotation first (not made yet, or the numbers changed), check it, then approve'));
    if (!(await confirmBox(doc.pdf_path ? L(`راجعت الـ PDF؟ العرض Rev${Q.pkg.job.rev} هيصدر ومش هيتعدل بعد كده.`, `Checked the PDF? Rev${Q.pkg.job.rev} will be released and cannot be edited after.`) : L('الـ PDF لسه ما اتعملش، يعني ما راجعتهوش. لو أصدرت دلوقتي جهاز المكتب هيعمله بعد الإصدار. تكمل؟', 'There is no PDF yet, so it was not checked. If you release now the office PC makes it afterwards. Continue?')))) return;
    if (!(await save())) return;
    const ceo = S.profile?.role === 'admin', now = new Date().toISOString();
    // once only, on the server: the row is changed only while released_at is still empty
    const { data: rel, error } = await S.sb.from('quote_docs').update({ released_at: now, approved_at: ceo ? now : null, approved_by_name: ceo ? myName() : null }).eq('id', doc.id).is('released_at', null).select('id'); if (error) throw error;
    if (!(rel || []).length) return toast(L('العرض ده اتصدر قبل كده ✔', 'This quotation was already released ✔')); doc.released_at = now;
    await S.sb.from('quote_docs').update({ status: 'superseded' }).eq('rfq_id', r.id).lt('rev', doc.rev).in('status', ['draft', 'sent']);
    const { data: cur } = await S.sb.from('rfqs').select('status').eq('id', r.id).maybeSingle();
    if (!['won', 'contract_review'].includes(cur?.status)) { const { error: e3 } = await S.sb.from('rfqs').update({ status: ceo ? 'quote_ready' : 'quote_review' }).eq('id', r.id); if (e3) throw e3; }
    const rv = Q.pkg.job.rev; await logEvent(r, 'note', `Quotation Rev${rv} released${ceo ? ' (approved by the CEO)' : ' — waiting for the CEO approval'}`);
    if (ceo) await notify(r.created_by ? ['user:' + r.created_by] : ['sales'], `📄 ${r.pcode}: عرض السعر Rev${rv} جاهز — ابعته للعميل`, { project_no: r.pcode, kind: 'rfq_s', ref: r.id });
    else await notify('ceo', `📄 ${r.pcode}: عرض سعر Rev${rv} صدر من الاستيميشن — مستني اعتمادك`, { project_no: r.pcode, kind: 'rfq_c', ref: r.id });
    refreshInbox(); toast(ceo ? L('✔ صدر واتبعت للسيلز', '✔ Released to Sales') : L('✔ صدر — مستني اعتماد المدير قبل السيلز', '✔ Released — waiting for the CEO before Sales')); gone = true; openRfq(r.id, 'quotes');
  }
  draw();
}
// a new revision made here (no new package): a copy of the last one with the next number and today's date
async function sqNext(r, docs, from) {
  const { data: ds, error: e0 } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false }); if (e0) throw e0;
  if (ds[0] && !ds[0].released_at && ds[0].data?._sq) { toast(L(`فيه ريفيجن Rev${revS(ds[0].rev)} لسه ما صدرتش — كمّل عليها`, `Rev${revS(ds[0].rev)} is not released yet — continue on it`)); S._sqShow = ds[0].id; return openRfq(r.id, 'est'); }
  const n = ds[0].rev + 1; if (!(await confirmBox(L(`نعمل Rev${revS(n)} بنفس بيانات Rev${revS(from.rev)}؟`, `Make Rev${revS(n)} with the data of Rev${revS(from.rev)}?`)))) return;
  await loadScript('quote_kit.js'); const Q = sqClone(from.data._sq); Q.pkg.job.rev = revS(n); Q.pkg.job.date = today(); Q.orig = sqMain(Q.pkg); Q.pkg.price_items.forEach((x, i) => { x._o = i; }); Q.points = {}; Q.gen = null; Q.hash = null; Q.by = myName(); Q.at = new Date().toISOString();
  const { data, error } = await S.sb.from('quote_docs').insert({ rfq_id: r.id, rev: n, status: 'draft', updated_at: new Date().toISOString(), ...sqRow(Q) }).select().single(); if (error) throw error;
  await logEvent(r, 'note', `Quotation Rev${revS(n)} ${L('اتفتحت من', 'opened from')} Rev${revS(from.rev)} — ${myName()}`); S._sqShow = data.id; openRfq(r.id, 'est');
}

// ---------------------------------------------------------------- where it shows ----------------------------------------------------------------
{ const base = pageEstimList; pageEstimList = async function (...a) { await base(...a); if (!sqCanEdit() || $('#sq-imp')) return;
    const h = $('#page .page-head'); if (!h) return; const b = document.createElement('button'); b.className = 'btn'; b.id = 'sq-imp'; b.textContent = '📦 ' + L('استيراد من السيلزمان', 'Import from Salesman'); b.onclick = sqImport; h.appendChild(b); }; }
// the Estimation tab of an order that came from the Salesman
{ const base = renderEstimation; renderEstimation = async function (B, r, blds) {
    const docs = await fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false })), sq = docs.filter(d => d.data?._sq);
    if (!sq.length || S._sqSheet === r.id) { S._sqSheet = null; return base(B, r, blds); }
    const want = sq.find(d => d.id === S._sqShow) || sq[0]; S._sqShow = null; await sqScreen(B, r, docs, want);
    const { count } = await S.sb.from('estimations').select('id', { count: 'exact', head: true }).eq('rfq_id', r.id);
    if (count) { B.insertAdjacentHTML('beforeend', `<div class="muted" style="margin-top:10px">${L('فيه كمان شيت استيميشن عادي على الطلب ده', 'This order also has a normal estimate sheet')} — <span class="link" id="sq-sheet">${L('افتحه', 'open it')}</span></div>`); $('#sq-sheet', B).onclick = () => { S._sqSheet = r.id; openRfq(r.id, 'est'); }; } }; }
// Quotation tab: clicking a Salesman quotation opens this screen, not the PEB editor
{ const base = editQuote; editQuote = async function (r, blds, ests, doc, prev, rev) {
    const d = doc || prev; if (!d?.data?._sq) return base(r, blds, ests, doc, prev, rev);
    try { if (!doc) return await sqNext(r, null, prev);
      const docs = await fetchAll(() => S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).order('rev', { ascending: false })); await sqScreen($('#w-body'), r, docs, docs.find(x => x.id === doc.id) || doc); } catch (e) { fail(e); } }; }
{ const base = quotePreviewHtml; quotePreviewHtml = function (D) { const h = base(D); return D?._sq ? h.replace(/<h3>10\) Building description<\/h3><div class="qp-b"><\/div>/, '') : h; }; }
document.head.insertAdjacentHTML('beforeend', '<style>.sq .sq-ed{font-size:11px;margin-top:2px;white-space:nowrap}.sq .sq-ed .ltr{text-decoration:line-through;color:var(--muted)}.sq .sq-pt{display:flex;gap:8px;align-items:flex-start;padding:5px 0;cursor:pointer}.sq .sq-pt input{margin-top:4px}.sq .kpis{margin:10px 0}.sq .card{margin-bottom:12px}</style>');
