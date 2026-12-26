// ======================================================================
//  r28.js — round 27 (2.30), N47: PROGRESS INVOICE (مستخلص) before the invoice request
//  Project → "طلب فاتورة / مستخلص" → tab "📑 المستخلصات": the PM issues a مستخلص in RAFCO's format
//  (A4 landscape on the letterhead, like "Payment_Progress_Saudi_Emar_Rabij_NO.01"), sends it to the client like a
//  quotation (e-mail from the program, or "already sent" by WhatsApp / by hand / verbally, or not now), records the
//  client's approval (verbal or signed paper), then makes the invoice request to Accounts from it.
//  Everything is filled automatically (quotation items, payment schedule, payments received, the number) and every
//  value stays editable by hand; a value typed by hand is shown in yellow.
// ======================================================================
const PC_ST = { draft: [L('مسودة', 'Draft'), 'gray'], sent: [L('اتبعت للعميل', 'Sent to client'), 'ret'], approved: [L('العميل وافق', 'Client approved'), 'in'], invoiced: [L('اتعمل طلب فاتورة', 'Invoice requested'), 'in'] };
const PC_EV = { contract: 'Advance Payment', design_ab: 'After Design Approval', shop_ab: 'After Shop Drawings Approval', supply: 'After Supply', erection: 'After Erection', handover: 'After Handover', other: 'Payment' };
const pcN = v => { const n = Number(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const pcM = v => pcN(v).toLocaleString('en-US', { maximumFractionDigits: 2 });

// ---------- the automatic values ----------
async function pcAuto(code) {
  const [{ data: p }, ps, irs, cols, rf] = await Promise.all([S.sb.from('v_projects').select('*').eq('project_no', code).maybeSingle(),
    fetchAll(() => S.sb.from('pay_schedule').select('*').eq('project_no', code).order('seq')).catch(() => []),
    fetchAll(() => S.sb.from('invoice_requests').select('id,milestone,amount,move_id,status').eq('project_no', code)).catch(() => []),
    fetchAll(() => S.sb.from('collections').select('move_id,collected_amount,status').eq('project_no', code)).catch(() => []),
    S.sb.from('rfqs').select('id,client_id,project_name').eq('pcode', code).maybeSingle().then(r => r.data).catch(() => null)]);
  let items = [];
  if (rf) { const { data: q } = await S.sb.from('quote_docs').select('data,rev').eq('rfq_id', rf.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
    items = (q?.data?.items || []).filter(i => pcN(i.amount) || pcN(i.unit_price)).map(i => ({ desc: String(i.desc || '').replace(/\s*\n\s*/g, ' ').trim(), unit: i.unit || 'L.S', qty: pcN(i.qty) || 1, price: pcN(i.unit_price) || pcN(i.amount), total: pcN(i.amount) || pcN(i.qty) * pcN(i.unit_price) })); }
  if (!items.length && pcN(p?.contract_value)) items = [{ desc: 'Contract works', unit: 'L.S', qty: 1, price: noVat(p.contract_value), total: noVat(p.contract_value) }];
  const paidOf = s => { const ir = irs.find(r => r.id === s.ir_id && r.status !== 'rejected'); const c = ir && cols.find(x => x.move_id === ir.move_id && x.status === 'collected'); return c ? pcN(c.collected_amount) : 0; };
  const ms = ps.length ? ps.map(s => ({ label: s.description?.trim() || `${PC_EV[s.event] || PC_EV.other} ${fmt(s.pct || 0)}%`, pct: pcN(s.pct), paid: paidOf(s), done: s.event === 'contract' || s.status !== 'waiting' }))
    : [{ label: 'Advance Payment 100%', pct: 100, paid: 0, done: false }];
  const q = ms.map(m => items.map(() => m.done ? 1 : 0));
  const client = (S.clients || []).find(c => c.id === (rf?.client_id || p?.client_id)) || {};
  return { company: client.name || p?.client_name || '', project_no: code, project_name: rf?.project_name || p?.name || '', title: 'Steel Structure', status: 'Ongoing', date: dotDate(today()), items, ms, q, client_email: client.email || '' };
}
// totals of a claim (per milestone and the "Total Work Done" column)
function pcCalc(D) {
  const per = D.ms.map((m, k) => { const tot = D.items.reduce((a, it, i) => a + pcN(D.q[k]?.[i]) * pcN(m.pct) / 100 * pcN(it.total), 0), vat = tot * 0.15, paid = pcN(m.paid);
    return { tot, vat, paid, due: tot + vat - paid }; });
  const row = i => D.ms.reduce((a, m, k) => a + pcN(D.q[k]?.[i]) * pcN(m.pct) / 100 * pcN(D.items[i].total), 0);
  const G = { tot: per.reduce((a, x) => a + x.tot, 0), vat: per.reduce((a, x) => a + x.vat, 0), paid: per.reduce((a, x) => a + x.paid, 0) }; G.due = G.tot + G.vat - G.paid;
  return { per, row, G, po: D.items.reduce((a, it) => a + pcN(it.total), 0) };
}

// ---------- the Word file (A4 landscape, letterhead in the header) ----------
async function pcDocx(D, no) {
  await loadScript('pizzip.min.js');
  const img = async src => new Uint8Array(await (await fetch(src)).arrayBuffer());
  const [head, foot] = await Promise.all([img('lh_head.jpg'), img('lh_foot.jpg')]);
  const C = pcCalc(D), X = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const W = 15838 - 2 * 400;   // text width (twips) on A4 landscape with 0.7 cm margins
  const nM = D.ms.length, wNo = 380, wDis = 2900, wG = 1100, wPO = [620, 450, 1000, 1050], rest = W - wNo - wDis - wG - wPO.reduce((a, b) => a + b, 0), wm = Math.max(1600, Math.floor(rest / Math.max(1, nM)));
  const wMs = [Math.round(wm * .17), Math.round(wm * .17), Math.round(wm * .32), wm - 2 * Math.round(wm * .17) - Math.round(wm * .32)];
  const grid = [wNo, wDis, ...wPO, ...D.ms.flatMap(() => wMs), wG];
  const cell = (t, w, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>
    <w:p><w:pPr><w:jc w:val="${o.al || 'center'}"/><w:spacing w:before="50" w:after="50"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${o.b ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${o.sz || 17}"/><w:szCs w:val="${o.sz || 17}"/></w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r></w:p></w:tc>`;
  const sum = a => a.reduce((x, y) => x + y, 0), tr = cells => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
  const L8 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const rows = [];
  rows.push(tr(cell('', wNo + wDis, { span: 2 }) + cell('', sum(wPO), { span: 4 }) + D.ms.map((m, k) => cell(L8[k], sum(wMs), { span: 4, b: true })).join('') + cell(L8[nM], wG, { b: true })));
  rows.push(tr(cell('No.', wNo, { b: true, fill: 'E7EEF7' }) + cell('Dis', wDis, { b: true, fill: 'E7EEF7' }) + cell('PO', sum(wPO), { span: 4, b: true, fill: 'E7EEF7' })
    + D.ms.map(m => cell(m.label, sum(wMs), { span: 4, b: true, fill: 'E7EEF7' })).join('') + cell('Total Work Done 100%', wG, { b: true, fill: 'E7EEF7' })));
  rows.push(tr(cell('', wNo) + cell('', wDis) + ['QTY', 'unit', 'Price', 'Total'].map((h, i) => cell(h, wPO[i], { b: true })).join('') + D.ms.map(() => ['QTY', '%', 'Price', 'Total'].map((h, i) => cell(h, wMs[i], { b: true })).join('')).join('') + cell('Total', wG, { b: true })));
  D.items.forEach((it, i) => rows.push(tr(cell(String(i + 1), wNo) + cell(it.desc, wDis, { al: 'left', sz: 15, b: true }) + cell(pcM(it.qty), wPO[0]) + cell(it.unit, wPO[1]) + cell(pcM(it.price), wPO[2]) + cell(pcM(it.total), wPO[3])
    + D.ms.map((m, k) => { const qq = pcN(D.q[k]?.[i]); return cell(pcM(qq), wMs[0]) + cell(fmt(m.pct) + '%', wMs[1]) + cell(pcM(it.total), wMs[2]) + cell(pcM(qq * pcN(m.pct) / 100 * pcN(it.total)), wMs[3], { b: true }); }).join('') + cell(pcM(C.row(i)), wG, { b: true }))));
  const foot2 = (lab, poV, f, gV, o = {}) => tr(cell(lab, wNo + wDis, { span: 2, b: true, fill: o.fill }) + cell(poV, sum(wPO), { span: 4, b: true, fill: o.fill }) + C.per.map(x => cell(f(x), sum(wMs), { span: 4, b: true, fill: o.fill })).join('') + cell(gV, wG, { b: true, fill: o.fill }));
  rows.push(foot2('Total', pcM(C.po), x => pcM(x.tot), pcM(C.G.tot)));
  rows.push(foot2('Paid', '', x => pcM(x.paid), pcM(C.G.paid)));
  rows.push(foot2('VAT 15%', pcM(C.po * 0.15), x => pcM(x.vat), pcM(C.G.vat)));
  rows.push(foot2('Total With VAT', pcM(C.po * 1.15), x => pcM(x.due), pcM(C.G.due), { fill: 'FDECEC' }));
  const tbl = (cols, trs) => `<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="${sum(cols)}" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr>
    <w:tblGrid>${cols.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${trs.join('')}</w:tbl>`;
  const hw = [1800, 3600, 6438, 3200];
  const head2 = tbl(hw, [tr(cell('Company Name', hw[0], { b: true, fill: 'E7EEF7' }) + cell(D.company, hw[1], { b: true }) + cell(`Payment Progress NO (${no}) - ${D.title}`, hw[2], { b: true, sz: 22 }) + cell('Date: ' + D.date, hw[3], { b: true })),
    tr(cell('Project No', hw[0], { b: true, fill: 'E7EEF7' }) + cell(D.project_no + (D.project_name ? ' ' + D.project_name : ''), hw[1], { b: true }) + cell('', hw[2]) + cell('Status : ' + D.status, hw[3], { b: true }))]);
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const pict = (rid, cx, cy, id) => `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="lh${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="lh${id}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const emu = W * 635, hcy = Math.round(emu * 289 / 1634), fcy = Math.round(emu * 164 / 1664);
  const z = new PizZip();
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`);
  z.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`);
  z.file('word/_rels/header1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdI" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/lh_head.jpg"/></Relationships>`);
  z.file('word/_rels/footer1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdI" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/lh_foot.jpg"/></Relationships>`);
  z.file('word/media/lh_head.jpg', head); z.file('word/media/lh_foot.jpg', foot);
  z.file('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${pict('rIdI', emu, hcy, 1)}</w:hdr>`);
  z.file('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>${pict('rIdI', emu, fcy, 2)}</w:ftr>`);
  const topTw = Math.round(hcy / 635) + 420, botTw = Math.round(fcy / 635) + 360;
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${head2}<w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>${tbl(grid, rows)}
    <w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="${topTw}" w:right="400" w:bottom="${botTw}" w:left="400" w:header="200" w:footer="150" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return z.generate({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
const pcName = (c, D) => `Payment_Progress_${String(D.company || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Client'}_${D.project_no}_NO.${String(c.no).padStart(2, '0')}`;
function pcSave(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

// ---------- the editor ----------
async function pcEdit(code, claim, after) {
  const auto = await pcAuto(code);
  let D = claim?.data && claim.data.items ? JSON.parse(JSON.stringify(claim.data)) : JSON.parse(JSON.stringify(auto));
  let no = claim?.no; if (!no) { const { data } = await S.sb.from('progress_claims').select('no').eq('project_no', code).order('no', { ascending: false }).limit(1); no = (data?.[0]?.no || 0) + 1; }
  const ro = claim && claim.status !== 'draft' && !isCEO(), pm = can.pm() && !ro;
  const man = D._man = D._man || {};   // keys edited by hand
  const mk = (key, v, cls = 'num', w = 70) => `<input data-k="${key}" class="${cls}${man[key] ? ' pc-man' : ''}" value="${esc(v ?? '')}" style="width:${w}px" ${pm ? '' : 'disabled'}>`;
  const m = modal({ wide: true, title: `📑 ${L('مستخلص', 'Progress invoice')} NO (${no}) — ${code}`, body: `<div id="pc-b"></div>`,
    foot: `${pm ? `<button class="btn ghost" id="pc-auto" title="${L('يرجّع كل الأرقام للأوتوماتيك', 'Back to the automatic values')}">↺ ${L('الأرقام الأوتوماتيك', 'Automatic values')}</button><button class="btn" id="pc-save">💾 ${L('حفظ', 'Save')}</button>` : ''}
      <button class="btn ghost" id="pc-w">⬇ Word</button>${window.desktop?.docxToPdf ? `<button class="btn ghost" id="pc-p">⬇ PDF</button>` : ''}` });
  const draw = () => { const C = pcCalc(D);
    $('#pc-b', m.el).innerHTML = `<div class="form-grid" style="grid-template-columns:repeat(5,1fr)">
        <div class="field"><label>Company Name</label>${mk('company', D.company, 'ltr', 180)}</div><div class="field"><label>Project No.</label>${mk('project_no', D.project_no, 'ltr', 110)}</div>
        <div class="field"><label>Payment Progress NO</label><input id="pc-no" class="num" value="${no}" style="width:60px" ${pm ? '' : 'disabled'}> — ${mk('title', D.title, 'ltr', 140)}</div>
        <div class="field"><label>Date</label>${mk('date', D.date, 'ltr', 100)}</div><div class="field"><label>Status</label>${mk('status', D.status, 'ltr', 100)}</div></div>
      <div class="tbl-wrap" style="max-height:52vh"><table class="grid pc-t ltr"><thead>
        <tr><th rowspan="2">No.</th><th rowspan="2">Dis</th><th colspan="4">PO</th>${D.ms.map((x, k) => `<th colspan="4">${mk('ms.' + k + '.label', x.label, 'ltr', 170)} ${pm ? `<span class="link neg" data-mx="${k}">✕</span>` : ''}</th>`).join('')}<th rowspan="2">Total Work Done</th></tr>
        <tr><th>QTY</th><th>unit</th><th>Price</th><th>Total</th>${D.ms.map((x, k) => `<th>QTY</th><th>% ${mk('ms.' + k + '.pct', x.pct, 'num', 46)}</th><th>Price</th><th>Total</th>`).join('')}</tr></thead><tbody>
        ${D.items.map((it, i) => `<tr><td>${i + 1}${pm ? ` <span class="link neg" data-ix="${i}">✕</span>` : ''}</td><td>${mk('it.' + i + '.desc', it.desc, 'ltr', 280)}</td><td>${mk('it.' + i + '.qty', it.qty, 'num', 44)}</td><td>${mk('it.' + i + '.unit', it.unit, 'ltr', 40)}</td>
          <td>${mk('it.' + i + '.price', it.price, 'num', 90)}</td><td>${mk('it.' + i + '.total', it.total, 'num', 100)}</td>
          ${D.ms.map((x, k) => { const qq = pcN(D.q[k]?.[i]); return `<td>${mk('q.' + k + '.' + i, qq, 'num', 44)}</td><td class="num">${fmt(x.pct)}%</td><td class="num">${pcM(it.total)}</td><td class="num"><b>${pcM(qq * pcN(x.pct) / 100 * pcN(it.total))}</b></td>`; }).join('')}
          <td class="num"><b>${pcM(C.row(i))}</b></td></tr>`).join('')}</tbody><tfoot>
        <tr><td colspan="2"><b>Total</b></td><td colspan="4" class="num"><b>${pcM(C.po)}</b></td>${C.per.map(x => `<td colspan="4" class="num"><b>${pcM(x.tot)}</b></td>`).join('')}<td class="num"><b>${pcM(C.G.tot)}</b></td></tr>
        <tr><td colspan="2"><b>Paid</b></td><td colspan="4"></td>${D.ms.map((x, k) => `<td colspan="4" class="num">${mk('ms.' + k + '.paid', x.paid, 'num', 110)}</td>`).join('')}<td class="num"><b>${pcM(C.G.paid)}</b></td></tr>
        <tr><td colspan="2"><b>VAT 15%</b></td><td colspan="4" class="num">${pcM(C.po * .15)}</td>${C.per.map(x => `<td colspan="4" class="num">${pcM(x.vat)}</td>`).join('')}<td class="num">${pcM(C.G.vat)}</td></tr>
        <tr style="background:#fdecec"><td colspan="2"><b>Total With VAT</b></td><td colspan="4" class="num"><b>${pcM(C.po * 1.15)}</b></td>${C.per.map(x => `<td colspan="4" class="num"><b>${pcM(x.due)}</b></td>`).join('')}<td class="num"><b>${pcM(C.G.due)}</b></td></tr></tfoot></table></div>
      ${pm ? `<div style="display:flex;gap:8px;margin-top:6px"><button class="btn ghost sm" id="pc-ai">+ ${L('بند', 'Item')}</button><button class="btn ghost sm" id="pc-am">+ ${L('دفعة', 'Milestone')}</button>
        <span class="muted" style="font-size:12px">${L('كل الأرقام بتتملي أوتوماتيك من الكوتيشن وجدول الدفعات والتحصيل، وتقدر تعدّل أي رقم — اللي اتعدل بإيدك بيبقى أصفر.', 'All values come from the quotation, the payment schedule and the collections; any value can be edited — hand-edited ones are yellow.')}</span></div>` : ''}`;
    $$('[data-k]', m.el).forEach(inp => inp.onchange = () => { const k = inp.dataset.k, v = inp.value.trim(), num = inp.classList.contains('num') ? pcN(v) : v; man[k] = true;
      const p = k.split('.'); if (p[0] === 'it') { D.items[+p[1]][p[2]] = num; if (p[2] === 'qty' || p[2] === 'price') { if (!man['it.' + p[1] + '.total']) D.items[+p[1]].total = pcN(D.items[+p[1]].qty) * pcN(D.items[+p[1]].price); } }
      else if (p[0] === 'ms') D.ms[+p[1]][p[2]] = num; else if (p[0] === 'q') { D.q[+p[1]] = D.q[+p[1]] || []; D.q[+p[1]][+p[2]] = num; } else D[k] = num; draw(); });
    $$('[data-ix]', m.el).forEach(x => x.onclick = () => { const i = +x.dataset.ix; D.items.splice(i, 1); D.q = D.q.map(r => r.filter((_, j) => j !== i)); draw(); });
    $$('[data-mx]', m.el).forEach(x => x.onclick = () => { const k = +x.dataset.mx; D.ms.splice(k, 1); D.q.splice(k, 1); draw(); });
    $('#pc-ai', m.el)?.addEventListener('click', () => { D.items.push({ desc: '', unit: 'L.S', qty: 1, price: 0, total: 0 }); D.q.forEach(r => r.push(0)); draw(); });
    $('#pc-am', m.el)?.addEventListener('click', () => { D.ms.push({ label: 'Payment', pct: 0, paid: 0 }); D.q.push(D.items.map(() => 0)); draw(); });
    const nIn = $('#pc-no', m.el); if (nIn) nIn.onchange = () => { no = Math.max(1, Math.round(pcN(nIn.value)) || 1); };
  };
  draw();
  const save = async () => { const row = { project_no: code, no, data: D, updated_at: new Date().toISOString() };
    if (claim?.id) { const { error } = await S.sb.from('progress_claims').update(row).eq('id', claim.id); if (error) throw error; }
    else { const { data, error } = await S.sb.from('progress_claims').insert({ ...row, status: 'draft', created_by_name: myName() }).select().single(); if (error) throw error; claim = data; }
    return claim; };
  $('#pc-auto', m.el)?.addEventListener('click', async () => { if (!(await confirmBox(L('ترجّع كل الأرقام للأوتوماتيك؟ التعديلات اليدوية هتتمسح.', 'Reset all values to automatic? Hand edits are lost.')))) return; D = JSON.parse(JSON.stringify(auto)); D._man = {}; Object.keys(man).forEach(k => delete man[k]); draw(); });
  $('#pc-save', m.el)?.addEventListener('click', async () => { try { await save(); toast(L('اتحفظ ✔', 'Saved ✔')); m.close(); after(); } catch (e) { fail(e); } });
  $('#pc-w', m.el).onclick = async () => { try { if (pm) await save(); pcSave(await pcDocx(D, no), pcName({ no }, D) + '.docx'); } catch (e) { fail(e); } };
  $('#pc-p', m.el)?.addEventListener('click', async () => { try { if (pm) await save(); const b = await pcDocx(D, no); const r = await window.desktop.docxToPdf(new Uint8Array(await b.arrayBuffer()), pcName({ no }, D) + '.pdf'); if (r?.error) throw new Error(r.error);
      pcSave(new Blob([r.pdf], { type: 'application/pdf' }), pcName({ no }, D) + '.pdf'); } catch (e) { fail(e); } });
}
// the file of a claim (PDF on the desktop app, else Word) — saved on the project
async function pcFile(c) {
  const b = await pcDocx(c.data, c.no), base = pcName(c, c.data);
  if (window.desktop?.docxToPdf) { const r = await window.desktop.docxToPdf(new Uint8Array(await b.arrayBuffer()), base + '.pdf'); if (!r?.error) return new File([r.pdf], base + '.pdf', { type: 'application/pdf' }); }
  return new File([b], base + '.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// ---------- the list + send / approval / invoice request ----------
async function claimsTab(el, code) {
  const cs = await fetchAll(() => S.sb.from('progress_claims').select('*').eq('project_no', code).order('no')).catch(() => []);
  const pm = can.pm(), redraw = () => claimsTab(el, code);
  el.innerHTML = `<div class="card">${pm ? `<button class="btn green" id="pc-new">+ ${L('إصدار مستخلص', 'Issue a progress invoice')}</button>` : ''}
      <span class="muted" style="font-size:12px">${L('المستخلص بيتبعت للعميل الأول وياخد موافقته (شفهي أو ورقي)، وبعدها بيتعمل منه طلب الفاتورة للحسابات.', 'The progress invoice goes to the client first for approval (verbal or signed), then the invoice request to Accounts is made from it.')}</span></div>
    ${cs.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>NO</th><th>${L('التاريخ', 'Date')}</th><th>${L('الإجمالي المنفّذ', 'Work done')}</th><th>${L('المستحق بالضريبة', 'Due incl. VAT')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead><tbody>
      ${cs.map((c, i) => { const C = pcCalc(c.data); return `<tr><td class="num"><b>${c.no}</b></td><td class="num">${esc(c.data.date || String(c.created_at).slice(0, 10))}</td><td class="num">${money(C.G.tot)}</td><td class="num"><b>${money(C.G.due)}</b></td>
        <td><span class="pill ${PC_ST[c.status][1]}">${esc(PC_ST[c.status][0])}</span>${c.sent_how ? ` <span class="muted">(${esc(c.sent_how)})</span>` : ''}${c.approval_kind ? ` <span class="muted">— ${esc(c.approval_kind)}${c.approval_note ? ': ' + esc(c.approval_note) : ''}</span>` : ''}</td>
        <td style="white-space:nowrap"><button class="btn ghost sm" data-pe="${i}">${c.status === 'draft' && pm ? '✎ ' + L('فتح / تعديل', 'Open / edit') : '👁 ' + L('فتح', 'Open')}</button>
          ${pm && ['draft', 'sent'].includes(c.status) ? `<button class="btn ghost sm" data-ps="${i}">📤 ${L('للعميل', 'To client')}</button>` : ''}
          ${pm && ['draft', 'sent'].includes(c.status) ? `<button class="btn green sm" data-pa="${i}">✔ ${L('العميل وافق', 'Client approved')}</button>` : ''}
          ${pm && c.status === 'approved' ? `<button class="btn green sm" data-pi="${i}">🧾 ${L('طلب فاتورة منه', 'Invoice request from it')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
      : `<div class="empty">${L('لسه مفيش مستخلصات', 'No progress invoices yet')}</div>`}`;
  $('#pc-new', el)?.addEventListener('click', () => pcEdit(code, null, redraw));
  $$('[data-pe]', el).forEach(b => b.onclick = () => pcEdit(code, cs[+b.dataset.pe], redraw));
  // to the client: from the program by e-mail, or "already sent" (WhatsApp / by hand / verbally), or not now
  $$('[data-ps]', el).forEach(b => b.onclick = () => { const c = cs[+b.dataset.ps];
    const m = modal({ title: `📤 ${L('المستخلص للعميل', 'Progress invoice to the client')} — NO (${c.no})`, body: `<p>${L('تبعته إزاي؟', 'How do you send it?')}</p>`,
      foot: `<button class="btn green" id="ps-mail">📧 ${L('ابعته بالإيميل من البرنامج', 'E-mail it from the program')}</button><button class="btn ghost" id="ps-done">✔ ${L('اتبعت خلاص (واتساب / باليد / شفهي)', 'Already sent (WhatsApp / by hand / verbally)')}</button><button class="btn ghost" id="ps-no">${L('مش دلوقتي', 'Not now')}</button>` });
    const mark = async how => { const { error } = await S.sb.from('progress_claims').update({ status: 'sent', sent_at: new Date().toISOString(), sent_how: how }).eq('id', c.id); if (error) throw error;
      await logEvent({ pcode: code }, 'note', `${L('مستخلص', 'Progress invoice')} NO (${c.no}) ${L('اتبعت للعميل', 'sent to the client')} — ${how} (${myName()})`); };
    $('#ps-no', m.el).onclick = () => m.close();
    $('#ps-done', m.el).onclick = async () => { const how = await prompt2(L('اتبعت إزاي؟ (واتساب، باليد، شفهي…)', 'How was it sent? (WhatsApp, by hand, verbally…)'), L('واتساب', 'WhatsApp')); if (how === null) return;
      try { await mark(how || L('برة البرنامج', 'outside the program')); m.close(); redraw(); } catch (e) { fail(e); } };
    $('#ps-mail', m.el).onclick = async () => { m.close(); try { const f = await pcFile(c); await attachFiles(code, 'accounts', [f], { job_id: c.id, kind: 'claim' }).catch(() => {});
        composeToClient({ pno: code, dept: 'accounts', subject: `RAFCO — Payment Progress NO (${c.no}) — ${code}${c.data.project_name ? ' — ' + c.data.project_name : ''}`,
          html: `Dear Sir,<br><br>Please find attached our <b>Payment Progress NO (${c.no})</b> for project <b>${esc(code)}${c.data.project_name ? ' — ' + esc(c.data.project_name) : ''}</b> for your review and approval.<br><br>Best regards,`,
          files: [f], words: `${code} ${c.data.project_name || ''}`, extra: [c.data.client_email], preferReply: true, title: `📤 Payment Progress NO (${c.no}) — ${code}`,
          onSent: async () => { await mark(L('بالإيميل', 'by e-mail')); redraw(); } }); } catch (e) { fail(e); } };
  });
  // the client's approval: verbal or signed paper (with the scan)
  $$('[data-pa]', el).forEach(b => b.onclick = () => { const c = cs[+b.dataset.pa];
    const m = modal({ title: `✔ ${L('موافقة العميل', 'Client approval')} — NO (${c.no})`, body: `<div class="field"><label>${L('نوع الموافقة', 'Approval')}</label><select id="pa-k"><option value="verbal">${L('شفهي', 'Verbal')}</option><option value="paper">${L('ورقي (موقّع)', 'Signed paper')}</option></select></div>
        <div class="field"><label>📎 ${L('صورة / ملف الموافقة', 'Approval scan / file')}</label><input type="file" id="pa-f" multiple></div><div class="field"><label>${L('ملاحظة', 'Note')}</label><input id="pa-n"></div>`,
      foot: `<button class="btn green" id="pa-ok">✔ ${L('سجّل الموافقة', 'Record the approval')}</button>` });
    $('#pa-ok', m.el).onclick = async () => { const k = $('#pa-k', m.el).value, fs = [...$('#pa-f', m.el).files];
      if (k === 'paper' && !fs.length) return toast(L('ارفق الورقة الموقّعة', 'Attach the signed paper'), true);
      try { if (fs.length) await attachFiles(code, 'accounts', fs, { job_id: c.id, kind: 'claim_approval' });
        const { error } = await S.sb.from('progress_claims').update({ status: 'approved', approved_at: new Date().toISOString(), approval_kind: k === 'paper' ? L('ورقي', 'paper') : L('شفهي', 'verbal'), approval_note: $('#pa-n', m.el).value.trim() || null, ...(c.sent_at ? {} : { sent_at: new Date().toISOString() }) }).eq('id', c.id); if (error) throw error;
        await logEvent({ pcode: code }, 'note', `${L('مستخلص', 'Progress invoice')} NO (${c.no}) — ${L('العميل وافق', 'client approved')} (${k}) — ${myName()}`); m.close(); redraw(); } catch (e) { fail(e); } };
  });
  // the invoice request to Accounts, made from the approved claim (amount = work done − already requested; editable)
  $$('[data-pi]', el).forEach(b => b.onclick = async () => { const c = cs[+b.dataset.pi], C = pcCalc(c.data);
    const irs = (await fetchAll(() => S.sb.from('invoice_requests').select('amount,status').eq('project_no', code)).catch(() => [])).filter(r => r.status !== 'rejected');
    const sugg = Math.max(0, Math.round((C.G.tot - irs.reduce((a, r) => a + pcN(r.amount), 0)) * 100) / 100);
    const m = modal({ title: `🧾 ${L('طلب فاتورة من المستخلص', 'Invoice request from the progress invoice')} NO (${c.no})`, body: `<div class="form-grid">
        <div class="field"><label>${L('المرحلة', 'Milestone')}</label><select id="pi-m">${Object.entries(MILESTONES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="field"><label>${L('القيمة قبل الضريبة', 'Amount before VAT')}</label><input type="number" step="0.01" id="pi-a" value="${sugg}"></div>
        <div class="field span2"><label>${L('الأعمال اللي اتعملت', 'Work completed')}</label><textarea id="pi-d" rows="2">Payment Progress NO (${c.no}) — ${L('إجمالي المنفّذ', 'total work done')} ${pcM(C.G.tot)} SAR</textarea></div></div>
        <p class="muted">${L('القيمة = إجمالي الشغل المنفّذ ناقص اللي اتطلب فواتير بيه قبل كده — تقدر تعدّلها.', 'Amount = total work done minus what was already requested — editable.')}</p>`,
      foot: `<button class="btn green" id="pi-ok">📤 ${L('إرسال للحسابات', 'Send to accounts')}</button>` });
    $('#pi-ok', m.el).onclick = async () => { const amt = Number($('#pi-a', m.el).value); if (!(amt > 0)) return toast(L('اكتب القيمة', 'Enter the amount'), true);
      try { const { data: p } = await S.sb.from('v_projects').select('contract_value').eq('project_no', code).maybeSingle(); const cv = noVat(p?.contract_value);
        const { data: r, error } = await S.sb.from('invoice_requests').insert({ status: 'requested', project_no: code, milestone: $('#pi-m', m.el).value, pct: cv ? Math.round(amt / cv * 10000) / 100 : null, amount: amt, description: $('#pi-d', m.el).value.trim() || null, requested_by_name: ME().full_name || null }).select().single(); if (error) throw error;
        try { const f = await pcFile(c); await attachFiles(code, 'accounts', [f], { job_id: r.id, kind: 'inv_request' }); } catch (e) { console.warn(e); }
        try { const ds = await fetchAll(() => S.sb.from('pay_schedule').select('id,event,status').eq('project_no', code).eq('status', 'due').order('seq')).catch(() => []);
          const hit = ds.find(x => (PAY_MS[x.event] || 'other') === r.milestone) || (ds.length === 1 ? ds[0] : null); if (hit) await S.sb.from('pay_schedule').update({ status: 'requested', ir_id: r.id }).eq('id', hit.id); } catch (e) { console.warn(e); }
        await S.sb.from('progress_claims').update({ status: 'invoiced', ir_id: r.id }).eq('id', c.id);
        await logEvent({ pcode: code }, 'note', `${L('طلب فاتورة من المستخلص', 'Invoice request from progress invoice')} NO (${c.no}): ${money(amt)} → ${L('الحسابات', 'accounts')}`);
        S._dueAt = 0; m.close(); toast(L('اتبعت للحسابات ✔', 'Sent to accounts ✔')); refreshInbox(); redraw(); } catch (e) { fail(e); } };
  });
}
// two tabs in the project's "طلب فاتورة / مستخلص": invoice requests | progress invoices
{ const base = invoiceReqTab; invoiceReqTab = async function (el, code) {
    if (el?.id === 'pc-in') return base(el, code);   // the request list redraws itself inside the tab
    el.innerHTML = `<div class="tabs pc-tabs"><a data-pt="ir" class="active">🧾 ${L('طلبات الفواتير', 'Invoice requests')}</a><a data-pt="pc">📑 ${L('المستخلصات', 'Progress invoices')}</a></div><div id="pc-in"></div>`;
    const IN = $('#pc-in', el), sw = async k => { $$('[data-pt]', el).forEach(a => a.classList.toggle('active', a.dataset.pt === k)); if (k === 'pc') return claimsTab(IN, code); return base(IN, code); };
    $$('[data-pt]', el).forEach(a => a.onclick = () => sw(a.dataset.pt));
    return sw(S._pcTab === 'pc' ? 'pc' : 'ir'); }; }
{ const st = document.createElement('style'); st.textContent = `.pc-t input{border:1px solid #d0d5dd;border-radius:4px;padding:2px 4px;font-size:12px}.pc-t input.pc-man{background:#fff5b8}.pc-t th,.pc-t td{white-space:nowrap;font-size:12px}`; document.head.appendChild(st); }
