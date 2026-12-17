// ======================================================================
//  r27.js — round 27 (2.30)
//  N43  the quotation carries the business card of the ORDER'S SALESMAN (each user uploads his own card once)
//  N44  detailing job: the project's quality documents with their status, client / PM comments, always shown
//  N45  detailing job: a wrong / duplicate upload can be deleted — by the detailer while working, by the reviewer
//       while reviewing (one file, or all files of a tab); the reviewer can also upload a corrected list.
//       Deleting a Tekla list re-reads the list that is left, so the fabrication items always match one file.
// ======================================================================

// ---------- N45: re-read the Tekla list of a kind from the file(s) still attached to the job ----------
async function jobListReimport(j, fileKind, remaining) {
  const kk = { assembly_list: ['assembly'], part_list: ['part'], bolt_list: ['bolt'] }[fileKind]; if (!kk) return;
  const left = (remaining || []).filter(f => f.kind === fileKind);
  if (!left.length) { await S.sb.from('fab_items').delete().eq('job_id', j.id).in('kind', kk).eq('approved', false); return; }
  const f = left[left.length - 1]; await needXlsx();
  const blob = await fileBlob(f); let rows = fileKind === 'bolt_list' ? await parseBoltList(blob) : await parseTekla(blob, fileKind);
  if (fileKind === 'assembly_list') { const t = rows._total; rows = rows.filter(r => r.kind !== 'bolt'); rows._total = t; }
  await importItems(j, fileKind, rows);
}
const jobCanDelete = j => ((j.assignee === S.user.id || isAdm()) && ['in_progress', 'returned'].includes(j.status)) || (isHead(j.stage) && j.status === 'review');
async function jobReopen(j) { const { data } = await S.sb.from('eng_jobs').select('*').eq('id', j.id).single(); lastModal().bg?.remove(); if (data) openJob(data, data.stage); }
{ const base = jobReview; jobReview = async function (el, j, fs) {
    await base(el, j, fs);
    if (!jobCanDelete(j)) return;
    const B = $('#jr-b', el); if (!B) return;
    const LISTS = ['assembly_list', 'part_list', 'bolt_list'], head = isHead(j.stage) && j.status === 'review';
    const del = async (files, what) => {
      if (!(await confirmBox(`${L('مسح', 'Delete')} ${what}?`))) return;
      try { for (const f of files) { const { error } = await S.sb.from('project_files').delete().eq('id', f.id); if (error) throw error; }
        const left = fs.filter(f => !files.some(x => x.id === f.id));
        for (const k of new Set(files.map(f => f.kind))) if (LISTS.includes(k)) await jobListReimport(j, k, left);
        await logEvent({ pcode: j.project_no }, 'note', `${L(STAGES[j.stage].ar, STAGES[j.stage].en)} P${j.phase || 1} Rev${revS(j.rev)}: ${L('اتمسح', 'deleted')} ${what} (${myName()})`);
        toast(L('اتمسح ✔', 'Deleted ✔')); jobReopen(j); } catch (e) { fail(e); } };
    const decorate = () => {
      const k = $('[data-jr].active', el)?.dataset.jr; if (!k || k === '__all' || B.dataset.dec === k) return; B.dataset.dec = k;
      const rows = fs.filter(f => f.kind === k); if (!rows.length) return;
      if (LISTS.includes(k)) {
        $$('[data-o]', B).forEach(a => { const f = rows[Number(a.dataset.o)]; if (!f || a.nextElementSibling?.classList.contains('jr-x')) return;
          a.insertAdjacentHTML('afterend', ` <span class="jr-x link neg" title="${L('امسح الملف ده', 'Delete this file')}">✕</span>`); a.nextElementSibling.onclick = () => del([f], f.name); });
        if (head && !$('.jr-up', B)) { B.insertAdjacentHTML('afterbegin', `<div class="jr-up" style="margin:4px 0"><label class="btn ghost sm">⬆ ${L('ارفع ملف بداله (بعد التعديل)', 'Upload a corrected file')}<input type="file" accept=".xlsx,.xls,.csv" hidden></label></div>`);
          $('.jr-up input', B).onchange = async e => { const file = e.target.files[0]; if (!file) return;
            try { await needXlsx(); let rows2 = k === 'bolt_list' ? await parseBoltList(file) : await parseTekla(file, k); if (k === 'assembly_list') { const t = rows2._total; rows2 = rows2.filter(r => r.kind !== 'bolt'); rows2._total = t; }
              for (const f of rows) await S.sb.from('project_files').delete().eq('id', f.id);
              await attachFiles(j.project_no, j.stage, [file], { job_id: j.id, kind: k }); await importItems(j, k, rows2);
              await logEvent({ pcode: j.project_no }, 'note', `${L('المراجع رفع ملف بداله', 'The reviewer replaced the file')}: ${file.name} (${myName()})`); toast(L('اترفع ✔', 'Uploaded ✔')); jobReopen(j); } catch (er) { fail(er); } }; }
      }
      if (!$('.jr-delall', B)) { B.insertAdjacentHTML('afterbegin', `<div class="jr-delall" style="margin:4px 0"><span class="link neg">🗑 ${L('امسح كل ملفات التاب ده', 'Delete all files of this tab')} (${rows.length})</span></div>`);
        $('.jr-delall span', B).onclick = () => del(rows, `${rows.length} ${L('ملف', 'files')}`); }
    };
    new MutationObserver(() => { B.dataset.dec = ''; decorate(); }).observe(B, { childList: true });
    decorate();
  }; }

// ---------- N44: quality documents on every detailing job ----------
{ const base = openJob; openJob = async function (j, stage, ...a) {
    const r = await base(j, stage, ...a);
    if (stage !== 'detailing' || !j?.project_no) return r;
    const { body } = lastModal(); if (!body) return r;
    try { const docs = (await fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', j.project_no).order('kind').order('rev', { ascending: false }))).filter(d => d.status !== 'not_needed');
      const st = d => d.status === 'pm_ok' ? [L('وافق مدير المشروع — للإرسال', 'PM OK — to be sent'), 'ret'] : ['A', 'B'].includes(d.status) ? [`✅ ${L('معتمد', 'Approved')} — Code ${d.status}`, 'in'] : d.status === 'sent' ? [L('اتقدّم — مستني الاعتماد', 'Submitted — waiting approval'), 'ret'] : d.status === 'C' ? [L('رجع Code C بملاحظات', 'Returned Code C with comments'), 'out'] : (QA_ST[d.status] || [d.status, 'gray']);
      $('.qa-bar', body)?.remove();
      const html = `<div class="card qa-docs"><b>🧪 ${L('مستندات الجودة للمشروع', 'Project quality documents')}</b>
        ${docs.length ? `<div class="tbl-wrap" style="max-height:220px"><table class="grid"><thead><tr><th>${L('المستند', 'Document')}</th><th>Rev</th><th>${L('الحالة', 'Status')}</th><th>${L('ملاحظات العميل', 'Client comments')}</th><th>${L('ملاحظات مدير المشروع / الجودة', 'PM / QA notes')}</th></tr></thead><tbody>
          ${docs.map(d => `<tr data-qad="${d.id}" style="cursor:pointer"><td>${esc(qaLabel(d.kind))}${d.title ? ` <span class="muted">— ${esc(d.title)}</span>` : ''}</td><td class="ltr">Rev${revS(d.rev)}</td><td><span class="pill ${st(d)[1]}">${esc(st(d)[0])}</span></td>
            <td style="max-width:260px">${esc(d.client_comments || '')}</td><td style="max-width:260px">${esc(d.notes || '')}</td></tr>`).join('')}</tbody></table></div>`
          : `<div class="muted">${L('لسه الجودة ما رفعتش مستندات للمشروع ده', 'QA has not uploaded documents for this project yet')}</div>`}</div>`;
      const anchor = $('.job-timer', body); if (anchor) anchor.insertAdjacentHTML('afterend', html); else body.insertAdjacentHTML('afterbegin', html);
    } catch (e) { console.warn('qa docs', e); }
    return r; }; }

// ---------- N43: the salesman's business card ----------
const CARD_CACHE = {};
async function cardOf(uid) { if (!uid) return null; if (uid in CARD_CACHE) return CARD_CACHE[uid];
  const { data } = await S.sb.from('user_signs').select('card').eq('user_id', uid).maybeSingle(); return (CARD_CACHE[uid] = data?.card || null); }
async function cardPick() {
  const f = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files[0] || null); i.click(); }); if (!f) return null;
  if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) throw new Error(L('الكارت لازم يبقى صورة (JPG أو PNG) — مش PDF', 'The card must be an image (JPG or PNG), not a PDF'));
  const src = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error(L('مقدرتش أقرا الملف', 'Could not read the file'))); r.readAsDataURL(f); });
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(/heic|heif/i.test(f.type + f.name) ? L('صور الآيفون HEIC مش مدعومة — صدّرها JPG وارفعها', 'iPhone HEIC photos are not supported — export it as JPG') : L('الملف ده مش صورة البرنامج يقدر يفتحها — جرّب JPG أو PNG', 'This file is not an image the program can open — try JPG or PNG'))); i.src = src; });
  const w = Math.min(1600, im.naturalWidth), h = Math.round(im.naturalHeight * w / im.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); return c.toDataURL('image/jpeg', 0.9);
}
{ const base = quoteFilesBox; quoteFilesBox = async function (el, r, ...a) {
    await base(el, r, ...a);
    if (!(isCEO() || can.sales())) return;
    const owner = r.created_by, mine = await cardOf(S.user.id), oc = owner && owner !== S.user.id ? await cardOf(owner) : mine;
    const box = el.querySelector('.q-files') || el; if (!box || $('.q-card', box)) return;
    box.insertAdjacentHTML('beforeend', `<div class="q-card" style="margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      ${mine ? `<img src="${mine}" alt="" style="height:44px;border:1px solid #d0d5dd;border-radius:6px">` : ''}
      <button class="btn ghost sm" id="qc-card">🪪 ${mine ? L('غيّر الكارت بتاعي', 'Change my card') : L('ارفع الكارت بتاعي', 'Upload my card')}</button>
      <span class="muted" style="font-size:12px">${L('الكوتيشن بتطلع بكارت سيلز الأوردر', 'Quotations carry the card of the order\'s salesman')}${owner ? `: ${oc ? '✔' : L('لسه ما رفعش كارت — بيطلع الكارت الحالي', 'no card yet — the current card is used')}` : ''}</span></div>`);
    $('#qc-card', box).onclick = async () => { try { const card = await cardPick(); if (!card) return;
        const { error } = await S.sb.from('user_signs').upsert({ user_id: S.user.id, card, full_name: myName(), updated_at: new Date().toISOString() }); if (error) throw error;
        CARD_CACHE[S.user.id] = card; toast(L('اتحفظ الكارت ✔ — هيطلع في الكوتيشنات الجاية', 'Card saved ✔ — it goes on the next quotations')); el.innerHTML = ''; quoteFilesBox(el, r, ...a); } catch (e) { fail(e); } };
  }; }
// put the card into the quotation Word (replaces the card picture after "Sincerely")
{ const base = qt3dInject; qt3dInject = async function (z, D) {
    await base(z, D);
    try { const ref = String(D.ref || '').trim(); if (!ref) return;
      const { data: rf } = await S.sb.from('rfqs').select('created_by').or(`pcode.eq.${ref},job_no.eq.${ref}`).limit(1).maybeSingle();
      const card = await cardOf(rf?.created_by); if (!card) return;
      let x = z.file('word/document.xml').asText(); const at = Math.max(x.lastIndexOf('Sincerely'), x.lastIndexOf('Best Regards')); if (at < 0) return;
      const d0 = x.indexOf('<w:drawing>', at), d1 = x.indexOf('</w:drawing>', d0); if (d0 < 0 || d1 < 0) return;
      let dr = x.slice(d0, d1); const ext = dr.match(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/); if (!ext) return;
      const im = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = card; }); if (!im) return;
      const cx = +ext[1], cy = Math.round(cx * im.naturalHeight / im.naturalWidth);
      const raw = atob(card.split(',')[1]), u8 = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      z.file('word/media/sales_card.jpeg', u8);
      let rels = z.file('word/_rels/document.xml.rels').asText(); rels = rels.replace('</Relationships>', '<Relationship Id="rIdSalesCard" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/sales_card.jpeg"/></Relationships>');
      z.file('word/_rels/document.xml.rels', rels);
      dr = dr.replace(/r:embed="[^"]+"/, 'r:embed="rIdSalesCard"').replace(/(<wp:extent cx="\d+" cy=")\d+("\/>)/, `$1${cy}$2`).replace(/(<a:ext cx="\d+" cy=")\d+("\/>)/, `$1${cy}$2`);
      x = x.slice(0, d0) + dr + x.slice(d1); z.file('word/document.xml', x);
      const ct = z.file('[Content_Types].xml').asText(); if (!/Extension="jpe?g"/i.test(ct)) z.file('[Content_Types].xml', ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="jpeg" ContentType="image/jpeg"/>'));
    } catch (e) { console.warn('sales card', e); } }; }
