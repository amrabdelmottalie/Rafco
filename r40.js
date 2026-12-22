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
    $('#ro-btns', el).innerHTML = `${d.pdf_path ? `<button class="btn green" id="ro-pv">👁 ${L('افتح الـ PDF', 'Open the PDF')}</button><button class="btn ghost" id="ro-p">⬇ PDF</button>` : ''}
      ${d.docx_path ? `<button class="btn ghost" id="ro-w">⬇ Word</button>` : ''}
      ${!d.pdf_path && d.docx_path ? `<button class="btn" id="ro-mk">📄 ${L('اعمل PDF', 'Make PDF')}</button>` : ''}`;
    $('#ro-msg', el).innerHTML = !d.pdf_path && d.pdf_error ? `<div class="pill ret" style="white-space:normal;display:block;padding:8px">PDF ${L('ما اتعملش', 'not made')} — ${esc(pdfErrAr(d.pdf_error))}</div>` : '';
    $('#ro-p', el)?.addEventListener('click', () => downloadPath(d.pdf_path));
    $('#ro-w', el)?.addEventListener('click', () => downloadPath(d.docx_path));
    $('#ro-pv', el)?.addEventListener('click', async () => {
      try { $('#ro-view', el).innerHTML = `<div class="loading">${L('جاري فتح الـ PDF…', 'Opening the PDF…')}</div>`;
        const { blob } = await getBlob(d.pdf_path); const u = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        $('#ro-view', el).innerHTML = `<iframe src="${u}" style="width:100%;height:70vh;border:1px solid var(--line,#ddd);border-radius:8px"></iframe>`;
      } catch (e) { $('#ro-view', el).innerHTML = ''; fail(e); } });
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
