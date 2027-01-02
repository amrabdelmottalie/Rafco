/* RAFCO ERP 2.37.3
   N113: clicking a released quotation in the order's Quotation tab opens it — view the PDF, download PDF / Word, or make the PDF.
   N114: Word → PDF errors from the office PC are shown in Arabic with what to do (no raw PowerShell text).
   N112: the Permissions screen no longer saves a person with no allowed page (that hid the whole program from him). */
'use strict';

function pdfErrAr(m) {
  const s = String(m || '').replace(/^Word:\s*/, '').replace(/^تحويل PDF:\s*/, '');
  if (!s) return '';
  if (/null-valued|Documents\.Open|cannot call a method/i.test(s)) return L('الوورد على الجهاز ده مقدرش يفتح الملف — افتح برنامج الوورد مرة، واقفل أي رسالة ظاهرة فيه (تفعيل / تسجيل دخول / استرجاع ملفات)، وبعدين دوس "اعمل PDF" تاني', 'Word on this PC could not open the file — open Word once, close any message in it, then press "Make PDF" again');
  if (/timeout|timed out|ETIMEDOUT/i.test(s)) return L('الوورد خد وقت طويل ومردش — اقفل الوورد لو مفتوح وجرّب تاني', 'Word took too long — close Word and try again');
  if (/مش متثبت|not installed/i.test(s)) return L('برنامج مايكروسوفت وورد مش متثبت على الجهاز ده — اعمل الـ PDF من جهاز عليه وورد', 'Microsoft Word is not installed on this PC — make the PDF on a PC with Word');
  if (/[\u0600-\u06FF]/.test(s)) return s;
  return L('تحويل الوورد لـ PDF فشل على الجهاز ده — جرّب تاني أو من جهاز تاني', 'Word → PDF failed on this PC — try again or on another PC');
}

// make the PDF of one released quotation revision from its Word file (desktop + Microsoft Word)
async function quoteMakePdf(d, r) {
  if (!d?.docx_path) throw new Error(L('مفيش ملف وورد للعرض ده', 'No Word file for this quotation'));
  if (!window.desktop?.docxToPdf) throw new Error(L('عمل الـ PDF بيشتغل من برنامج الكمبيوتر بس (مش من الموبايل أو المتصفح)', 'Making the PDF works from the desktop program only'));
  const { blob, name } = await getBlob(d.docx_path);
  const pdfName = String(name || `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}`).replace(/^[a-z0-9]+_(?=RAFCO)/, '').replace(/\.docx$/i, '') + '.pdf';
  const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), pdfName);
  if (res?.error) { await S.sb.from('quote_docs').update({ pdf_error: String(res.error).slice(0, 500) }).eq('id', d.id); throw new Error(pdfErrAr(res.error)); }
  const path = await putFile(r.pcode, 'quotation', pdfName, new Blob([res.pdf], { type: 'application/pdf' }));
  const { error } = await S.sb.from('quote_docs').update({ pdf_path: path, pdf_error: null }).eq('id', d.id); if (error) throw error;
  return path;
}

async function openReleasedQuote(d, r) {
  const title = `RAFCO_Quotation_${r.pcode} — Rev${revS(d.rev)}`;
  const m = modal({ wide: true, title: '📄 ' + title, foot: '', body: `
    <div class="muted">${L('تاريخ الإصدار', 'Released')}: <span class="num">${esc(String(d.released_at || '').slice(0, 10))}</span>
      ${d.total != null ? ` — ${L('قبل الضريبة', 'Before VAT')}: <b class="num">${esc(fmt ? fmt(d.total) : d.total)}</b>` : ''} — ${esc(Q_ST[d.status] || d.status || '')}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0" id="ro-btns"></div>
    <div id="ro-msg"></div><div id="ro-view"></div>` });
  const el = m.el;
  const draw = () => {
    $('#ro-btns', el).innerHTML = `${d.pdf_path ? `<button class="btn green" id="ro-pv">👁 ${L('افتح الـ PDF', 'Open the PDF')}</button><button class="btn ghost" id="ro-p">⬇ PDF</button>${drvA(d.pdf_path)}` : ''}
      ${d.docx_path ? `<button class="btn ghost" id="ro-w">⬇ Word</button>${drvA(d.docx_path)}` : ''}
      ${!d.pdf_path && d.docx_path ? `<button class="btn" id="ro-mk">📄 ${L('اعمل PDF', 'Make PDF')}</button>` : ''}`;
    $('#ro-msg', el).innerHTML = !d.pdf_path && d.pdf_error ? `<div class="pill ret" style="white-space:normal;display:block;padding:8px">PDF ${L('ما اتعملش', 'not made')} — ${esc(pdfErrAr(d.pdf_error))}</div>` : '';
    $('#ro-p', el)?.addEventListener('click', () => downloadPath(d.pdf_path));
    $('#ro-w', el)?.addEventListener('click', () => downloadPath(d.docx_path));
    $('#ro-pv', el)?.addEventListener('click', async () => {
      // N116: pages drawn inside the screen (pdf.js) — a PDF in an iframe failed and made the desktop fall back to the old version
      const v = $('#ro-view', el); v.style.cssText = 'max-height:70vh;overflow:auto;border:1px solid var(--line,#ddd);border-radius:8px;padding:4px';
      await docPreview(v, d.pdf_path, { maxPages: 30 }); });
    $('#ro-mk', el)?.addEventListener('click', async e => {
      e.target.disabled = true; $('#ro-msg', el).innerHTML = `<div class="loading">${L('جاري عمل الـ PDF بالوورد…', 'Making the PDF with Word…')}</div>`;
      try { d.pdf_path = await quoteMakePdf(d, r); d.pdf_error = null; toast(L('اتعمل الـ PDF واتحفظ على العرض ✔', 'PDF made and saved ✔')); }
      catch (er) { d.pdf_error = er.message; toast(er.message, true); }
      draw(); });
  };
  draw();
}

// N114: the quotation card on the order shows the Word→PDF problem in Arabic, with a button to try again
{ const base = quoteFilesBox; quoteFilesBox = async function (el, r) {
  await base(el, r);
  const pill = $('.q-files .pill.ret', el); if (!pill) return;
  const raw = pill.getAttribute('title') || '';
  if (raw) pill.textContent = 'PDF ' + L('ما اتعملش — ', 'not made — ') + pdfErrAr(raw);
  pill.style.whiteSpace = 'normal';
  if (window.desktop?.docxToPdf && !$('#qf-mk', el)) {
    const b = document.createElement('button'); b.className = 'btn sm'; b.id = 'qf-mk'; b.textContent = '📄 ' + L('اعمل PDF', 'Make PDF');
    pill.after(b);
    b.onclick = async () => { b.disabled = true;
      try { const { data: d } = await S.sb.from('quote_docs').select('id,rev,docx_path').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
        await quoteMakePdf(d, r); toast(L('اتعمل الـ PDF واتحفظ على العرض ✔', 'PDF made and saved ✔')); }
      catch (e) { toast(e.message, true); }
      quoteFilesBox(el, r); };
  }
}; }

/* N115: RAFCO-Frame through the Office Engine.
   The design tab used to look only for an engine on the PC in front of the user (http://127.0.0.1:8765).
   Now, when that is not running, it uses the Office Engine (the office PC that signs in as the RAFCO-Frame account and
   takes requests from the rf_jobs queue): same form, same results; the request waits in the queue, the office PC designs it
   and uploads the drawings / calc note to the project folder (estimation). Done at the network level, so every part of the
   design tab (old and new form, rates, buildings) works unchanged. 3D preview / edit / nesting screens still need the local engine. */
let RF_MODE = 'local', RF_OFF = null, RF_OFF_AT = 0, RF_CTX = null;
async function rfOffice(force) {
  if (!force && RF_OFF && Date.now() - RF_OFF_AT < 60000) return RF_OFF;
  try { const { data, error } = await S.sb.from('rf_engines').select('name,last_seen,version,busy,info').order('last_seen', { ascending: false }).limit(5); if (error) throw error;
    RF_OFF = (data || []).find(x => rfMins(x.last_seen) < 3) || null;
    // the engine does not report in while it designs: a request it took lately means it is at work, not off
    if (!RF_OFF) { const run = (await rfRunning()).filter(j => rfNews(j) < RF_QUIET), e = run.length && (data || []).find(x => run.some(j => !j.engine || j.engine === x.name)); if (e) RF_OFF = { ...e, busy: true }; }
  } catch (e) { RF_OFF = null; }
  RF_OFF_AT = Date.now(); return RF_OFF;
}
const RF_QUIET = 30;   // minutes without news from a running request before the screen says so (from 1.0.11.7 every design also looks for a lighter one, 2 to 17 minutes more)
const rfMins = t => (Date.now() - new Date(t || 0).getTime()) / 60000;
const rfNews = j => rfMins(Math.max(new Date(j.started_at || 0), new Date(j.updated_at || 0)));
let RF_RUN = [], RF_RUN_AT = 0;
async function rfRunning() {   // the requests the office engine is on now (empty when this user may not see them)
  if (Date.now() - RF_RUN_AT < 15000) return RF_RUN;
  RF_RUN_AT = Date.now();
  try { const { data, error } = await S.sb.from('rf_jobs').select('id,pcode,engine,started_at,updated_at').eq('status', 'running').order('id', { ascending: false }).limit(5); RF_RUN = error ? [] : data || []; } catch (e) { RF_RUN = []; }
  return RF_RUN;
}
const rfQuietMsg = m => '⚠ ' + L(`مفيش أخبار من جهاز المكتب من ${m} دقيقة. لو المبنى مش كبير، اتأكد إن الجهاز شغال والنت واصل عليه`, `No news from the office PC for ${m} minutes. Unless the building is large, check that the PC is on and online`);
// what the person who waits should read: before the design starts, and while it runs
async function rfWaitMsg(d) {
  if (d.status === 'running') { const m = Math.floor(rfNews(d)); return m >= RF_QUIET && m < 1e6 ? rfQuietMsg(m) : ''; }
  const run = (await rfRunning()).find(j => j.id !== d.id), o = await rfOffice(), m = run ? Math.floor(rfNews(run)) : 0;
  if (run && m >= RF_QUIET) return L(`في الطابور ورا طلب ${run.pcode || run.id}`, `Queued behind ${run.pcode || run.id}`) + '\n' + rfQuietMsg(m);
  if (run) return L(`في الطابور: جهاز المكتب بيصمّم طلب ${run.pcode || run.id} دلوقتي، وطلبك بعده`, `Queued: the office PC is designing ${run.pcode || run.id} now, yours comes after it`);
  if (!o) return '⚠ ' + L('محرك المكتب مش متصل دلوقتي — الطلب هيتعمل أول ما جهاز المكتب يشتغل', 'The office engine is offline — the request runs when the office PC is back');
  if (o.busy) return L('في الطابور — مستني محرك المكتب', 'Queued — waiting for the office engine') + ` (${o.name}, ${L('بيصمّم طلب تاني دلوقتي', 'busy with another request')})`;
  return rfMins(d.created_at) >= 3 && rfMins(d.created_at) < 1e6 ? '⚠ ' + L(`جهاز المكتب (${o.name}) متصل بس لسه ما بدأش الطلب. لو طوّل، شغّل محرك المكتب من جديد`, `The office PC (${o.name}) is online but has not started this request. If it takes longer, restart the office engine`)
    : L('في الطابور — مستني محرك المكتب', 'Queued — waiting for the office engine') + ` (${o.name})`;
}
{ const nativeFetch = window.fetch.bind(window);
  const J = (s, o) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  const health = o => J(200, { ok: true, version: o.version, busy: o.busy, office: o.name });
  window.fetch = async function (input, init) {
    let base = ''; try { base = RF_URL(); } catch (e) { return nativeFetch(input, init); }
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (!base || !url.startsWith(base + '/')) return nativeFetch(input, init);
    const p = url.slice(base.length).split('?')[0], off = p.match(/^\/jobs\/off:(\d+)(?:\/files\/(.+))?$/);
    if (p === '/jobs' && RF_FV && rf75Old(RF_FV) && /y_from|y_to|stair_/.test(String(init?.body || ''))) { let b = {}; try { b = JSON.parse(init.body); } catch (e) { /* the engine says so itself */ } if (rf75HasFree(b.fields, b.options?.buildings)) return J(409, { error: rf75OldText(RF_FV) }); }
    if (!off && (RF_MODE !== 'office' || p === '/health')) {
      try { const r = await nativeFetch(input, init); if (p === '/health') RF_MODE = 'local'; return r; }
      catch (e) { if (p !== '/health') throw e; const o = await rfOffice(true); if (!o) { RF_MODE = 'local'; throw e; } RF_MODE = 'office'; return health(o); }
    }
    try {
      if (off && off[2]) {   // a file of an office design → from the project folder it was uploaded to
        const { data } = await S.sb.from('rf_jobs').select('result').eq('id', Number(off[1])).maybeSingle();
        const nm = decodeURIComponent(off[2]), f = (data?.result?.files || []).find(x => x.name === nm);
        if (!f?.path) return J(404, { error: L('الملف مش موجود', 'File not found') + ': ' + nm });
        const { blob } = await getBlob(f.path); return new Response(blob, { status: 200, headers: { 'content-type': blob.type || 'application/octet-stream' } });
      }
      if (off) {
        const { data, error } = await S.sb.from('rf_jobs').select('*').eq('id', Number(off[1])).maybeSingle(); if (error) throw error;
        if (!data) return J(404, { error: L('طلب التصميم مش موجود', 'Design request not found') });
        const st = data.status === 'cancelled' ? 'error' : data.status, log = [...(data.log || [])];
        // any office PC may take a request, also one that has not updated itself yet: its answer is not the building that was asked for
        if (st === 'done' && rf75Old(data.result?.version) && rf75HasFree(data.fields, data.options?.buildings)) return J(200, { id: 'off:' + data.id, status: 'error', refused: true, log, result: null, error: rf75OldText(data.result?.version), fields: data.fields });
        if (st === 'queued' || st === 'running') { const m = await rfWaitMsg(data); if (m) log.push(...m.split('\n')); }
        return J(200, { id: 'off:' + data.id, status: st, log, result: data.result, error: data.error || (data.status === 'cancelled' ? L('اتلغى', 'Cancelled') : null), fields: data.fields });
      }
      if (p === '/fields') { const o = await rfOffice(); return J(200, (o && o.info && o.info.fields) || []); }
      if (p === '/preview') return J(200, { ok: true });   // the check runs on the office PC with the design itself
      if (p === '/jobs' && String(init?.method || 'GET').toUpperCase() === 'POST') {
        const body = JSON.parse(init.body || '{}'), c = RF_CTX, est = (c && c.est && c.est()) || {};
        if (!c?.r?.pcode) return J(400, { error: L('المشروع ملوش كود (P....) لسه', 'The project has no code (P....) yet') });
        const { data, error } = await S.sb.from('rf_jobs').insert({ pcode: c.r.pcode, rfq_id: String(c.r.id), est_id: est.id != null ? String(est.id) : null, building: est.building || '',
          fields: body.fields || {}, options: body.options || {}, status: 'queued', log: [], created_by_name: myName() }).select('id').single();
        if (error) return J(403, { error: error.message });
        return J(200, { id: 'off:' + data.id, status: 'queued' });
      }
      if (/^\/jobs\/[0-9a-f]{32}/.test(p)) return J(404, { error: L('التصميم ده اتعمل على محرك جهاز تاني', 'This design was made on another PC\'s engine') });
      return J(503, { error: L('الجزء ده محتاج محرك RAFCO-Frame على نفس الجهاز (المعاينة 3D / التعديل / النستنج)', 'This part needs the RAFCO-Frame Engine on this PC (3D preview / edit / nesting)') });
    } catch (e) { return J(500, { error: e.message || String(e) }); }
  };
}
{ const base = rfTab; rfTab = async function (el, ctx) {
  RF_CTX = ctx; await base(el, ctx);
  const box = $('#rf-eng', el); if (!box) return;
  if (RF_MODE === 'office' && RF_OFF) {
    const pill = $('.pill.in', box);
    if (pill) pill.textContent = `● ${L('محرك المكتب شغال', 'Office engine running')} (${RF_OFF.name}) v${RF_OFF.version}`;
    if (!$('#rf-offnote', box)) box.insertAdjacentHTML('beforeend', `<div class="muted" id="rf-offnote" style="font-size:12px;margin-top:4px">${L('جهازك مفيهوش محرك — التصميم هيتبعت لجهاز المكتب ويرجع هنا لوحده، والرسومات والكالكوليشن نوت بتتحفظ في فولدر المشروع. المعاينة 3D والتعديل والنستنج محتاجين المحرك على نفس الجهاز.', 'No engine on this PC — the design is sent to the office PC and comes back here; drawings and the calc note are saved to the project folder. 3D preview, edit and nesting need the engine on this PC.')}</div>`);
  } else if (box.classList.contains('ai-box') && !$('#rf-offnote', box)) {
    box.insertAdjacentHTML('beforeend', `<div class="muted" id="rf-offnote" style="font-size:12px;margin-top:6px">${L('ومحرك المكتب كمان مش متصل دلوقتي (جهاز المكتب مقفول أو المحرك واقف) — أول ما يشتغل اضغط "حاول تاني" والتصميم هيتبعت له.', 'The office engine is offline too (office PC off or engine stopped) — once it is back press "Retry" and the design is sent to it.')}</div>`);
  }
}; }

// ======================================================================
//  A design sent to the office PC is found again from its own row. Its number used to live only in the unsaved estimate:
//  the page closed before "Save" and the building forgot a design that had finished. Shown only, nothing is written here.
// ======================================================================
{ const base = rfResult; rfResult = function (root, ctx, j) { root._rfDone = j.fields || null; return base(root, ctx, j); }; }
async function rfFindJob(ctx) {
  const e = ctx.est(); if (ctx.design || !e?.id || !ctx.r?.pcode) return;
  const { data, error } = await S.sb.from('rf_jobs').select('id,fields,created_at').eq('est_id', String(e.id)).eq('pcode', ctx.r.pcode).in('status', ['queued', 'running', 'done']).order('id', { ascending: false }).limit(1);
  const row = !error && (data || [])[0]; if (!row || ctx.est() !== e) return;
  const R = e.inputs?._rframe || {}, id = 'off:' + row.id; if (R.job === id || (R.job && R.at && new Date(R.at) >= new Date(row.created_at))) return;
  const { rates: _r, ...fields } = row.fields || {}, { summary: _s, ...keep } = R;
  e.inputs = { ...(e.inputs || {}), _rframe: { ...keep, fields: R.fields || fields, job: id, at: row.created_at } };
}
{ const base = rfTab; rfTab = async function (el, ctx) {
    await rfFindJob(ctx).catch(e => console.warn(e)); await base(el, ctx);
    const job = ctx.est()?.inputs?._rframe?.job, out = $('#rf-out', el);   // no engine and no office PC at this moment: a finished design still shows
    if (!ctx.design && out && !out.innerHTML && /^off:/.test(job || '') && !$('#rf-form', el)?.innerHTML) { try { const j = await rfGet('/jobs/' + job); if (j.status === 'done' && document.body.contains(out)) rfResult(el, ctx, j); } catch (e) { /* as before */ } }
  }; }
// the same values were designed already and the result is on the screen: ask before a new run that takes the office PC again
document.addEventListener('click', async e => {
  const b = e.target.closest?.('#rf-go'), root = b?.closest('.rf'); if (!b || b.disabled || b._again || b._agreed || !root) return;
  const F = root._rfDone || root.parentElement?._rfDone, form = $('#rf-form', root), out = $('#rf-out', root); if (!F || !form || !out?.innerHTML || RF_CTX?.design) return;
  const now = rfFields(form), eq = (x, y) => String(x ?? '').trim() === String(y ?? '').trim() || (String(x ?? '').trim() !== '' && String(y ?? '').trim() !== '' && Number(x) === Number(y));
  if (!Object.keys(now).every(k => F[k] == null || eq(F[k], now[k]))) return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (!(await confirmBox(L('التصميم ده موجود ومحفوظ بنفس القيم، ونتيجته تحت. تعيده من الأول؟', 'This design exists already with the same values, and its result is below. Design it again?')))) return;
  b._again = true; try { b.click(); } finally { b._again = false; }
}, true);
