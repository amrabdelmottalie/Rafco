// ======================================================================
//  2.31.0 — N54 / N54b: every invoice request row opens its document
//   · issued → the tax invoice (view + PDF + "📤 للعميل"); accounts also get "✎ فتح القيد" (the full entry)
//   · proforma → the PI PDF · rejected → the reason · requested → accounts: issue it; others: still with accounts
//   used by: Accounts → طلبات الفواتير, the project's طلبات الفواتير tab (PM / sales)
// ======================================================================
const irAccRole = () => ['admin', 'accountant'].includes(S.profile?.role);
async function irOpen(r) {
  if (!r) return;
  if (r.status === 'requested') return irAccRole() && typeof openInvReq === 'function' ? openInvReq(r) : toast(L('الطلب لسه عند الحسابات — الفاتورة ما اتصدرتش', 'Still with accounts — not issued yet'));
  if (r.status === 'rejected') return toast(L('مرفوض', 'Rejected') + (r.reject_reason ? ': ' + r.reject_reason : ''), true);
  if (r.status === 'proforma') {
    const { data: p } = await S.sb.from('proformas').select('*').eq('ir_id', r.id).order('id', { ascending: false }).limit(1).maybeSingle();
    return p ? printProforma(p) : toast(L('الـ Proforma مش متاحة', 'The proforma is not available'), true); }
  if (r.move_id) return invoiceView(r.move_id);
  toast(L('الفاتورة مش متاحة', 'The invoice is not available'), true);
}
// the tax invoice rendered to a PDF file (desktop 1.6.0+), for e-mailing
async function invoicePdfFile(mv) {
  if (!window.desktop?.pdfBytes) return null;
  let html = '', nm = `${mv.name}.pdf`, o = {}; const op = printDoc; printDoc = async (inner, name, opt) => { html = inner; nm = name || nm; o = opt || {}; };
  try { await printTaxInvoice(mv); } finally { printDoc = op; }
  nm = String(nm).replace(/[\\/:*?"<>|]+/g, '-');
  const u8 = await printPages(html, nm, { ...o, bytes: true });
  return u8 && u8.length ? new File([u8], nm, { type: 'application/pdf' }) : null;
}
{ const base = invoiceView; invoiceView = async function (moveId) {
    await base(moveId); const { foot } = lastModal(); if (!foot || !$('#iv-pdf', foot)) return;
    const { data: j } = await S.sb.rpc('invoice_view', { p_move: moveId }); const mv = j?.move; if (!mv) return;
    foot.insertAdjacentHTML('afterbegin', `${irAccRole() ? `<button class="btn ghost" id="iv-edit">✎ ${L('فتح القيد', 'Open the entry')}</button>` : ''}<button class="btn" id="iv-send">📤 ${L('للعميل', 'To the client')}</button>`);
    $('#iv-edit', foot)?.addEventListener('click', async () => { const { data } = await S.sb.from('acc_moves').select('*').eq('id', moveId).single(); if (data) { $$('.modal-bg').pop()?.remove(); editMove(data); } });
    $('#iv-send', foot).addEventListener('click', async ev => {
      const b = ev.currentTarget; b.disabled = true;
      try {
        const f = await invoicePdfFile(mv);
        if (!f) return toast(L('إرسال الفاتورة بالإيميل محتاج برنامج الديسكتوب — نزّل الـ PDF وابعته', 'E-mailing needs the desktop app — download the PDF and send it'), true);
        const pno = mv.project_no || '', pn = typeof pname === 'function' ? pname(pno) : '';
        composeToClient({ pno, dept: 'accounts', subject: `RAFCO — Tax Invoice ${mv.name}${pno ? ' — ' + pno : ''}${pn ? ' — ' + pn : ''}`,
          html: `Dear Sir,<br><br>Please find attached our tax invoice <b>${esc(mv.name)}</b> dated ${esc(mv.move_date || '')} for project ${esc(pno)}${pn ? ' — ' + esc(pn) : ''}, total <b>${money(mv.amount_total)} SAR</b> (VAT included).<br><br>Kindly arrange the payment at your earliest convenience.<br><br>Best regards,`,
          files: [f], words: `${pno} ${pn} ${mv.name}`, preferReply: true, title: `📤 ${mv.name}` });
      } catch (e) { fail(e); } finally { b.disabled = false; } });
  }; }
