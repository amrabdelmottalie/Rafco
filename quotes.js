/* RAFCO ERP — Quotations — quote fields, BOQ, preview, PDF, send to client, RFQ events
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from sales.js ──
const clientOptions = (sel) => '<option value=""></option>' + (S.clients || []).filter(c => c.active !== false || String(c.id) === String(sel)).map(c => `<option value="${c.id}" ${String(c.id) === String(sel) ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

// ── from quote.js ──
const QB_FIELDS = [
  ['§', '1) Building Parameters'], ['name', 'Building'], ['frame_type', 'Frame Type'], ['width', 'Width (mm)'], ['width_module', 'Width Module (mm)'],
  ['frames_types', 'No. of diff. type of Rigid Frames'], ['length', 'Length (mm)'], ['bay_spacing', 'Bay Spacing (mm)'], ['eave_height', 'Eave Height (mm)'],
  ['roof_slope', 'Roof Slope'], ['min_thk', 'Minimum thickness', 0, 1], ['remarks_params', 'Remarks', 1], ['remarks2', 'Remarks (2)', 1],
  ['§', '2) Building Loads'], ['dead_load', 'Dead Load (kN/m2)'], ['collateral', 'Collateral Load (kN/m2)'], ['live_load', 'Roof Live Load (kN/m2)'],
  ['seismic', 'Seismic Base Shear'], ['wind', 'Wind Speed (m/sec)'], ['other_loads', 'Other Loads'], ['loads_remarks', 'Remarks', 1, 1],
  ['§', '3) Side walls & End walls'], ['few_len', 'FEW Length'], ['few_h', 'FEW Height'], ['few_desc', 'FEW Description'],
  ['bew_len', 'BEW Length'], ['bew_h', 'BEW Height'], ['bew_desc', 'BEW Description'], ['rsw_len', 'RSW Length'], ['rsw_h', 'RSW Height'], ['rsw_desc', 'RSW Description'],
  ['lsw_len', 'LSW Length'], ['lsw_h', 'LSW Height'], ['lsw_desc', 'LSW Description'],
  ['§', '4) Panel and Insulation'], ['roof_panel', 'Roof Type'], ['roof_thk', 'Roof Thk (mm)'], ['roof_ral', 'Roof RAL'], ['roof_ins', 'Roof Insulation'], ['roof_ins_thk', 'Roof Ins. Thk (mm)'],
  ['wall_panel', 'Wall Type'], ['wall_thk', 'Wall Thk (mm)'], ['wall_ral', 'Wall RAL'], ['wall_ins', 'Wall Insulation'], ['wall_ins_thk', 'Wall Ins. Thk (mm)'], ['panel_remarks', 'Remarks', 1]
];
const QT_SUB = {
  mezz: { t: 'Mezzanine', cols: [['dead', 'Dead Load kN/m2'], ['live', 'Live Load kN/m2'], ['area', 'Area m2'], ['height', 'Height (mm)'], ['loc', 'Location'], ['notes', 'Notes', 1]] },
  ladders: { t: 'Ladder', cols: [['type', 'Type'], ['qty', 'Qty'], ['height', 'Height (mm)'], ['remark', 'Remark', 1]] },
  fascia: { t: 'Fascia', cols: [['gl', 'Location / GL'], ['height', 'Height (mm)'], ['length', 'Length (mm)'], ['type', 'Panel Type'], ['thk', 'Thk (mm)'], ['ins', 'Insulation'], ['ins_thk', 'Ins. Thk'], ['eave', 'Eave'], ['cant', 'Cantilever']] }
};

// ── from r7.js ──
async function quotePdfBackfill() {
  return; // 2.15.1: off — on the desktop it opened a Save-as window for every old quotation at start-up (the CEO asked to remove it)
  if (!window.desktop?.docxToPdf || S._qpdf || !['admin', 'engineering', 'sales'].includes(estRole())) return; S._qpdf = true;
  const ds = await fetchAll(() => S.sb.from('quote_docs').select('id,rfq_id,rev,docx_path').not('released_at', 'is', null).is('pdf_path', null).not('docx_path', 'is', null).limit(10)).catch(() => []);
  for (const q of ds) {
    try { const { data: r } = await S.sb.from('rfqs').select('pcode').eq('id', q.rfq_id).single(); const { blob, name } = await getBlob(q.docx_path);
      const pdfName = String(name || 'quotation').replace(/\.docx$/i, '') + '.pdf';
      const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), pdfName); if (res?.error) continue;
      const path = await putFile(r.pcode, 'quotation', pdfName, new Blob([res.pdf], { type: 'application/pdf' }));
      await S.sb.from('quote_docs').update({ pdf_path: path }).eq('id', q.id);
    } catch (e) { console.warn('pdf backfill', e); }
  }
}

// ── from r8.js ──
const rfqOwner = r => r.created_by ? ['user:' + r.created_by] : ['sales'];
async function lastEv(r, kinds) {
  const ev = await fetchAll(() => S.sb.from('rfq_events').select('kind,note,created_at,by_name').eq('pcode', r.pcode).in('kind', kinds).order('id', { ascending: false }).limit(1)).catch(() => []);
  return ev[0] || null;
}
const evLine = e => e ? ` <b>${esc(e.note || '')}</b> <span class="muted">(${esc(e.by_name || '')} — ${esc(String(e.created_at).slice(0, 10))})</span>` : '';
async function r8Banner(r) {
  const fromEng = S.page === 'estim';
  if (r.status === 'est_rejected') { const e = await lastEv(r, ['est:reject', 'ceo:agree']);
    return `<div class="msg err">✖ ${e?.kind === 'ceo:agree' ? L('المدير موافق على رفض الاستيميشن', 'The CEO agrees with the rejection') : L('الاستيميشن رفض الأوردر', 'Estimation rejected the order')}:${evLine(e)}
      ${fromEng ? '' : `<div class="muted" style="margin-top:4px">${L('عدّل الأوردر وابعته تاني، أو اشتكي للمدير، أو الغيه.', 'Revise and resend, complain to the CEO, or cancel.')}</div>`}</div>`; }
  if (r.status === 'complaint') { const e = await lastEv(r, ['sales:complaint']); return `<div class="msg wait">📣 ${L('شكوى السيلز عند المدير', 'Sales complaint with the CEO')}:${evLine(e)}</div>`; }
  if (r.status === 'quote_review') { const e = await lastEv(r, ['client:revise']);
    return `<div class="msg wait">⏳ ${L('عرض السعر عند المدير للاعتماد — بعد الاعتماد بيروح للسيلز', 'The quotation is with the CEO for approval — then it goes to Sales')}${e ? `<div style="margin-top:4px">↩ ${L('كومنتات العميل اللي اتعمل عليها الريفيجن', 'Client comments behind this revision')}:${evLine(e)}</div>` : ''}</div>`; }
  if (fromEng && ['new', 'estimating'].includes(r.status)) { const e = await lastEv(r, ['ceo:back', 'ceo:return', 'sales:edit', 'client:revise']);
    if (e?.kind === 'ceo:back' && r.status === 'new') return `<div class="msg wait">↩ ${L('المدير رجّع الأوردر للتسعير', 'The CEO sent the order back for pricing')}:${evLine(e)}</div>`;
    if (e?.kind === 'ceo:return') return `<div class="msg wait">↩ ${L('المدير رجّع العرض بملاحظات — عدّل وأصدر تاني', 'The CEO returned the quotation with notes — revise and release again')}:${evLine(e)}</div>`;
    if (e?.kind === 'sales:edit' && r.status === 'new') return `<div class="msg in">✎ ${L('السيلز عدّل الأوردر', 'Sales edited the order')}:${evLine(e)}</div>`; }
  return '';
}
async function payPct(pno) {
  const [ev, pr] = await Promise.all([payEvents(pno), stageProgress(pno).catch(() => ({}))]);
  const cap = v => Math.min(99, nz(v));
  return { contract: ev.contract ? 100 : 0, design_ab: ev.design_ab ? 100 : cap(pr.design), shop_ab: ev.shop_ab ? 100 : cap(pr.detailing),
    supply: nz(pr.fabrication) >= 99.9 ? 100 : cap(pr.fabrication), erection: nz(pr.installation) >= 99.9 ? 100 : cap(pr.installation),
    handover: ev.handover ? 100 : cap(pr.installation), other: 0 };
}

// ── from r12.js ──
async function boqText(file) {   // Excel / CSV → text the AI can read (all sheets)
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return null; await needXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map(n => `### ${n}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false })).join('\n\n');
}
async function boqRead(row, file) {
  toast(L('RAFCO AI بيقرا الـ BOQ…', 'RAFCO AI is reading the BOQ…'));
  try { const t = await boqText(file); const it = t ? { blob: new Blob([t], { type: 'text/plain' }), name: file.name.replace(/\.\w+$/, '.txt') } : { blob: file, name: file.name };
    const j = await aiRead('boq', [it], `${row.pcode} ${row.project_name || ''}`);
    const items = (j?.items || []).map((x, i) => ({ ...x, i: i + 1, rate: null }));
    const { error } = await S.sb.from('rfqs').update({ boq: { file: file.name, read_at: new Date().toISOString(), currency: j?.currency || 'SAR', notes: j?.notes || null, items } }).eq('id', row.id); if (error) throw error;
    toast(`✔ BOQ: ${items.length} ${L('بند اتقرا', 'items read')}`); await logEvent(row, 'note', `BOQ ${file.name}: ${items.length} ${L('بند', 'items')} (RAFCO AI)`);
  } catch (e) { toast(L('ماقدرش يقرا الـ BOQ', 'Could not read the BOQ') + ': ' + (e.message || e), true); }
}
function quotePreviewHtml(D) {
  const e = v => esc(v ?? ''), t = (D.items || []).reduce((a, i) => a + nz(i.amount), 0), br = v => e(v).replace(/\n/g, '<br>');
  const kv = rows => `<table class="qt"><tbody>${rows.map(([k, v]) => `<tr><td class="lbl" style="width:200px">${e(k)}</td><td>${br(v)}</td></tr>`).join('')}</tbody></table>`;
  return `<div class="qprev" dir="ltr"><h2 class="doc-t">QUOTATION</h2>
    ${kv([['Ref', `RAFCO_Quotation_${D.ref} — Rev${D.rev}`], ['Date', D.date], ['Client', D.client], ['Attn', D.attn], ['Project', D.project_title], ['Location', D.location], ['Scope', `${D.scope_title} ${D.scope_subtitle || ''}`],
      ['Finishing — cold formed', D.finish_cold], ['Finishing — main members', D.finish_main], ['Fabrication & supply time', D.supply_period], ['Erection time', D.erection_period], ['Validity', D.validity]])}
    <h3>10) Building description</h3><div class="qp-b">${(D.buildings || []).map(b => `<div><b>${e(b.name)}</b>${b.img3d ? `<div class="qp-3d"><img src="${e(b.img3d)}" alt=""></div>` : ''}${kv(QB_FIELDS.filter(([k]) => k !== '§' && k !== 'name' && String(b[k] ?? '').trim()).map(([k, l]) => [l, b[k]]))}</div>`).join('')}</div>
    ${Object.entries(QT_SUB).filter(([k]) => (D[k] || []).length).map(([k, s]) => `<h3>${s.t}</h3><table class="qt"><thead><tr><th>#</th>${s.cols.map(c => `<th>${e(c[1])}</th>`).join('')}</tr></thead><tbody>${D[k].map((x, i) => `<tr><td>${i + 1}</td>${s.cols.map(c => `<td>${e(x[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('')}
    <h3>11) Prices</h3><table class="qt"><thead><tr><th>#</th><th>Description</th><th>Unit</th><th>Qty</th><th>Price / Unit</th><th>Total Price (SAR)</th></tr></thead><tbody>
      ${(D.items || []).map((it, i) => `<tr><td class="c">${i + 1}</td><td>${br(it.desc)}</td><td class="c">${e(it.unit)}</td><td class="r">${e(it.qty)}</td><td class="r">${nz(it.unit_price) ? n2(it.unit_price) : ''}</td><td class="r">${n2(it.amount)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5" class="r">TOTAL (SAR)</td><td class="r">${n2(t)}</td></tr><tr><td colspan="5" class="r">VAT 15% (SAR)</td><td class="r">${n2(hal(hal(t) * 0.15))}</td></tr><tr class="tot"><td colspan="5" class="r">Total with VAT 15% (SAR)</td><td class="r"><b>${n2(hal(hal(t) + hal(hal(t) * 0.15)))}</b></td></tr></tfoot></table>
    <p><i>Only / ${e(numWords(hal(hal(t) + hal(hal(t) * 0.15))))} SAR</i></p>
    <h3>Notes</h3><ol>${(D.notes || []).map(x => `<li>${e(x)}</li>`).join('')}</ol><h3>Payment terms</h3><ol>${(D.payment || []).map(x => `<li>${e(x)}</li>`).join('')}</ol></div>`;
}
function quotePreview(D, r, extra = '') { modal({ wide: true, title: `👁 RAFCO_Quotation_${D.ref || r?.pcode || ''} — Rev${D.rev}`, body: quotePreviewHtml(D) + extra, foot: '' }); }

// ── from r14.js ──
async function ensureQuotePdf(r) {
  const { data: d } = await S.sb.from('quote_docs').select('id,rev,docx_path,pdf_path').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d || d.pdf_path || !d.docx_path) return d;
  if (!window.desktop?.docxToPdf) return d;
  const st = toast(L('جاري تحويل الكوتيشن لـ PDF…', 'Making the quotation PDF…'));
  try {
    const { blob, name } = await getBlob(d.docx_path);
    const pdfName = String(name || `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}`).replace(/^[a-z0-9]+_(?=RAFCO)/, '').replace(/\.docx$/i, '') + '.pdf';
    const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), pdfName);
    if (res?.error) throw new Error(res.error);
    const path = await putFile(r.pcode, 'quotation', pdfName, new Blob([res.pdf], { type: 'application/pdf' }));
    await S.sb.from('quote_docs').update({ pdf_path: path }).eq('id', d.id);
    return { ...d, pdf_path: path };
  } catch (e) {
    toast(L('الـ PDF ما اتعملش: ', 'PDF not made: ') + pdfErrAr(e.message || e), true); return d;
  }
}
async function quoteFilesBox(el, r) {
  const { data: d } = await S.sb.from('quote_docs').select('id,rev,docx_path,pdf_path,pdf_error,released_at,edited_by_name,edited_at').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d || !(isCEO() || can.sales() || estRole() === 'engineering')) return;
  el.innerHTML = `<div class="card q-files"><b>📄 ${L('الكوتيشن', 'Quotation')} Rev${revS(d.rev)}</b>
    ${d.docx_path ? `<button class="btn ghost sm" id="qf-w">⬇ Word</button>${drvA(d.docx_path)}` : ''}${d.pdf_path ? `<button class="btn ghost sm" id="qf-p">⬇ PDF</button>${drvA(d.pdf_path)}` : `<span class="pill ret" title="${esc(d.pdf_error || '')}">PDF ${d.pdf_error ? L('ما اتعملش — ' , 'failed — ') + esc(String(d.pdf_error).slice(0, 60)) : L('بيتعمل على جهاز المكتب…', 'being made on the office PC…')}</span>`}
    ${d.docx_path && window.desktop?.docxToPdf ? `<label class="btn green sm">✎ ${L('ارفع الوورد بعد التعديل → PDF جديد', 'Upload the edited Word → new PDF')}<input type="file" id="qf-up" accept=".docx" hidden></label>` : ''}
    ${d.edited_by_name ? `<span class="muted">${L('آخر تعديل', 'last edited')}: ${esc(d.edited_by_name)} <span class="num">${esc(dtShort(d.edited_at))}</span></span>` : ''}
    <div class="muted" style="font-size:12px">${L('عايز تعدل التنسيق أو تضيف الكارت بتاعك؟ نزّل الوورد، عدّل وسيڤ، وارفعه هنا — البرنامج بيعمل PDF جديد ويحفظ الاتنين على الكوتيشن.', 'Want to change the format or add your card? Download the Word, edit and save, then upload it here — a new PDF is made and both are kept on the quotation.')}</div></div>`;
  $('#qf-w', el)?.addEventListener('click', () => downloadPath(d.docx_path)); $('#qf-p', el)?.addEventListener('click', () => downloadPath(d.pdf_path));
  $('#qf-up', el)?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
    const base = `RAFCO_Quotation_${r.pcode}_${String(r.project_name || '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().replace(/\s+/g, '_')}_Rev${revS(d.rev)}`;
    const st = toast(L('جاري رفع الوورد وعمل الـ PDF…', 'Uploading the Word and making the PDF…'));
    try { const res = await window.desktop.docxToPdf(new Uint8Array(await f.arrayBuffer()), base + '.pdf'); if (res?.error) throw new Error('Word: ' + res.error);
      const dx = await putFile(r.pcode, 'quotation', base + '.docx', f); const px = await putFile(r.pcode, 'quotation', base + '.pdf', new Blob([res.pdf], { type: 'application/pdf' }));
      const { error } = await S.sb.from('quote_docs').update({ docx_path: dx, pdf_path: px, edited_by_name: myName(), edited_at: new Date().toISOString() }).eq('id', d.id); if (error) throw error;
      await logEvent(r, 'note', `${L('الكوتيشن اتعدلت من السيلز (Word + PDF جديد)', 'Quotation edited by Sales (new Word + PDF)')} Rev${revS(d.rev)} — ${myName()}`);
      toast(L('اتحفظ الوورد والـ PDF الجديد ✔', 'New Word and PDF saved ✔')); quoteFilesBox(el, r); } catch (er) { fail(er); } });
}
async function sendToClient(r) {
  const d0 = await ensureQuotePdf(r); const { data: d } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  // 2.22: no PDF yet (the quotation was released from the web / phone) — the office computer makes it within a minute; or send the Word now
  if (!d?.pdf_path && d?.docx_path) {
    const go = await confirmBox(L('الـ PDF بتاع الكوتيشن لسه بيتعمل على جهاز المكتب (بياخد دقيقة تقريبًا بعد الإصدار).\n\nتبعت ملف الـ Word للعميل دلوقتي بدل الـ PDF؟\n(لو لأ، استنى دقيقة ودوس Send to client تاني)', 'The quotation PDF is still being made on the office computer (about a minute after release).\n\nSend the Word file to the client now instead?'));
    if (!go) return; d.pdf_path = null; d._useDocx = true; }
  if (!d?.pdf_path && !d?._useDocx) return toast(L('مفيش ملف للكوتيشن لسه', 'No quotation file yet'), true);
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const { blob } = await getBlob(d._useDocx ? d.docx_path : d.pdf_path); const pdf = d._useDocx ? new File([blob], `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}.docx`, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }) : new File([blob], `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}.pdf`, { type: 'application/pdf' });
  const html = `Dear ${esc(client.contact_person || 'Sir')},<br><br>Please find attached our quotation <b>RAFCO_Quotation_${esc(r.pcode)} Rev${revS(d.rev)}</b> for <b>${esc(r.project_name || '')}</b>.<br>We remain at your disposal for any clarification.<br><br>Best regards,`;
  composeToClient({ pno: r.pcode, dept: 'commercial', subject: `RAFCO Quotation ${r.pcode} Rev${revS(d.rev)} — ${r.project_name || ''}`, html, files: [pdf], words: `${r.pcode} ${r.project_name || ''}`, extra: [client.email], preferReply: true,
    title: `📤 Send to client — ${r.pcode} — Rev${revS(d.rev)}`,
    onSent: async () => { await S.sb.from('quote_docs').update({ status: 'sent' }).eq('id', d.id); await logEvent(r, 'note', `Quotation Rev${revS(d.rev)} ${L('اتبعتت للعميل بالإيميل', 'e-mailed to the client')}`); } });
}
