/* Quality papers (submittals) on an order that is still in Sales, before the contract.
   Sales asks from the order, or Quality starts one itself; the ready files are offered with the quotation; when the order becomes a project they move to it.
   Everything goes through the server functions qa_pre_* (SQL 34): Quality gets no prices, client name or contacts. */
'use strict';
const QP_ST = { required: [L('مطلوب من الجودة', 'Asked from Quality'), 'gray'], in_progress: [L('الجودة شغالة عليه', 'Quality is working on it'), 'ret'], ready: [L('جاهز، عند المبيعات', 'Ready, with Sales'), 'in'], sent: [L('اتبعت للعميل', 'Sent to client'), 'ret'] };
const qpSt = s => QP_ST[s] || QA_ST[s] || [s, 'gray'], qpPill = s => `<span class="pill ${qpSt(s)[1]}">${esc(qpSt(s)[0])}</span>`;
const qpRpc = async (n, a) => { const { data, error } = await S.sb.rpc(n, a); if (error) throw error; return data; };
const qpStep = (id, act, p = {}) => qpRpc('qa_pre_step', { p_id: id, p_act: act, p });
const qpLive = docs => Object.values(qaLast(docs.filter(d => d.status !== 'not_needed')));
const qpMissing = e => ['42883', 'PGRST202'].includes(e?.code);   // the server part is not there yet
// the hours of this work are recorded by the hours recorder when it is there: overhead, tied to the order, never to a project
const qpHours = { start: (o, d) => { try { if (typeof whStart === 'function') return whStart({ order_id: o.id, project_no: o.pcode, stage: 'qa', kind: 'precontract', ref: 'qa_docs:' + d.id }); } catch (e) { console.warn(e); } },
  stop: d => { try { if (typeof whStop === 'function') return whStop('qa_docs:' + d.id); } catch (e) { console.warn(e); } } };

// ---------- Quality: "before the contract" tab beside the projects ----------
{ const base = pageQaProjects; pageQaProjects = async function () {
    let os = null; try { os = await qpRpc('qa_pre_list', {}); } catch (e) { if (!qpMissing(e) && e?.code !== '42501') console.warn(e); }
    if (!os) { S._qpTab = null; return base(); }
    const n = os.reduce((a, o) => a + qpLive(o.docs).filter(d => ['required', 'in_progress'].includes(d.status)).length, 0);
    const tabs = on => `<div class="tabs" id="qp-tabs"><a data-qpt="p" class="${on === 'p' ? 'active' : ''}">🧪 ${L('المشاريع', 'Projects')}</a><a data-qpt="o" class="${on === 'o' ? 'active' : ''}">🤝 ${L('قبل العقد', 'Before the contract')}${n ? ` <span class="pill out">${n}</span>` : ''}</a></div>`;
    const bind = () => $$('#qp-tabs [data-qpt]').forEach(a => a.onclick = () => { S._qpTab = a.dataset.qpt; pageQaProjects(); });
    if (S._qpTab !== 'o') { await base(); $('#page').insertAdjacentHTML('afterbegin', tabs('p')); return bind(); }
    $('#page').innerHTML = `${tabs('o')}<div class="page-head"><h1>🤝 ${L('مستندات الجودة قبل العقد', 'Quality papers before the contract')}</h1></div>
      <p class="muted">${L('الأوردرات اللي لسه في المبيعات. افتح الأوردر وجهّز السبميتال، والمبيعات تبعته مع العرض. لما الأوردر يبقى مشروع، المستندات بتروح معاه.', 'Orders still in Sales. Open an order and prepare the submittal; Sales sends it with the quotation. When the order becomes a project, its papers go with it.')}</p>
      <div class="bulk"><label class="chk"><input type="checkbox" id="qp-all" ${S._qpAll ? 'checked' : ''}> ${L('كل الأوردرات المفتوحة', 'All open orders')}</label></div><div id="qp-o"></div>`; bind();
    const draw = () => { const rows = os.filter(o => S._qpAll || qpLive(o.docs).length), need = o => qpLive(o.docs).filter(d => ['required', 'in_progress'].includes(d.status)).map(d => d.need_by).filter(Boolean).sort()[0] || '';
      if (!rows.length) { $('#qp-o').innerHTML = `<div class="empty">${L('مفيش مستندات مطلوبة قبل العقد. علّم على "كل الأوردرات المفتوحة" عشان تبدأ واحد.', 'No papers are asked for before the contract. Tick "All open orders" to start one.')}</div>`; return; }
      grid($('#qp-o'), { rows, footer: false, onRow: o => qpOrder(o.id, pageQaProjects), cols: [{ key: 'pcode', label: L('الأوردر', 'Order'), f: o => `<b class="ltr">${esc(o.pcode)}</b>` }, { key: 'project_name', label: L('المشروع', 'Project') }, { key: 'location', label: L('الموقع', 'Location') },
        { key: 'docs', label: L('المستندات', 'Papers'), v: o => qpLive(o.docs).length, f: o => qpLive(o.docs).map(d => `<div>${esc(qaLabel(d.kind))} <span class="ltr">Rev${revS(d.rev)}</span> ${qpPill(d.status)}</div>`).join('') || '—' },
        { key: 'need', label: L('مطلوب قبل', 'Needed by'), v: need, f: o => need(o) ? `<span class="num ${need(o) < today() ? 'neg' : ''}">${esc(need(o))}</span>` : '—' }] }); };
    $('#qp-all').onchange = e => { S._qpAll = e.target.checked; draw(); }; draw(); }; }

// ---------- one order's papers: the same table for Quality and for Sales ----------
const qpTable = o => `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('المستند', 'Paper')}</th><th>Rev</th><th>${L('الحالة', 'Status')}</th><th>${L('مطلوب قبل', 'Needed by')}</th><th>${L('طلبه', 'Asked by')}</th><th>${L('أعدّه', 'Prepared by')}</th><th></th></tr></thead><tbody>
  ${qpLive(o.docs).map(d => `<tr data-qpd="${d.id}" style="cursor:pointer"><td><b>${esc(qaLabel(d.kind))}</b>${d.title ? ' — ' + esc(d.title) : ''}</td><td class="ltr">${revS(d.rev)}</td><td>${qpPill(d.status)}</td><td class="num">${esc(d.need_by || '')}</td><td>${esc(d.asked_by_name || '')}</td><td>${esc(d.prepared_by_name || '')}</td><td class="link">${L('فتح', 'Open')}</td></tr>`).join('')}</tbody></table></div>`;
const qpWire = (el, o, after) => $$('[data-qpd]', el).forEach(tr => tr.onclick = () => qpDoc(o, o.docs.find(d => d.id === Number(tr.dataset.qpd)), after));
async function qpOrder(id, after = () => {}) {
  let o; try { o = await qpRpc('qa_pre_get', { p_rfq: id }); } catch (e) { return fail(e); }
  const again = () => { m.close(); after(); qpOrder(id, after); }, can1 = o.open && (o.can_quality || o.can_sales);
  const m = modal({ wide: true, title: `🤝 ${o.pcode} — ${o.project_name || ''}`, body: `<p class="muted">${esc(o.location || '')} · ${esc(RFQ_ST[o.status] || o.status)}</p>${qpLive(o.docs).length ? qpTable(o) : `<div class="empty">${L('لسه مفيش مستندات على الأوردر ده', 'No papers on this order yet')}</div>`}`,
    foot: can1 ? `<button class="btn green" id="qp-new">+ ${o.can_sales && !o.can_quality ? L('اطلب مستند من الجودة', 'Ask Quality for a paper') : L('ابدأ مستند', 'Start a paper')}</button>` : '' });
  qpWire(m.el, o, again); const b = $('#qp-new', m.el); if (b) b.onclick = () => qpAsk(o, again);
}
async function qpAsk(o, after) {
  await loadQaTypes(); const have = new Set(qpLive(o.docs).map(d => d.kind)), ks = Object.keys(QA_KINDS).filter(k => !have.has(k));
  const fs = o.can_sales ? await fetchAll(() => S.sb.from('project_files').select('id,name').eq('pcode', o.pcode).eq('folder', 'rfq').order('id')).catch(() => []) : [];
  if (!ks.length) return toast(L('كل المستندات مطلوبة على الأوردر ده', 'Every paper is already asked for on this order'), true);
  const m = modal({ title: `🤝 ${o.pcode} — ${L('مستندات قبل العقد', 'Papers before the contract')}`, body: `<div class="chks col">${ks.map(k => `<label class="chk"><input type="checkbox" data-qpk="${esc(k)}"> ${esc(qaLabel(k))}</label>`).join('')}</div>
      <div class="form-grid" style="margin-top:8px"><div class="field"><label>${L('مطلوب قبل', 'Needed by')}</label><input type="date" id="qpa-d" min="${today()}"></div>
      <div class="field span2"><label>${L('المطلوب بالظبط', 'What exactly is needed')}</label><textarea id="qpa-n" rows="3" placeholder="${L('المواصفة أو المواد أو أي طلب من العميل. من غير أسعار.', 'Specification, materials or anything the client asked for. No prices.')}"></textarea></div></div>
      ${fs.length ? `<h4>📎 ${L('ملفات من الأوردر تشوفها الجودة', 'Files of the order for Quality')}</h4><div class="chks col">${fs.map(f => `<label class="chk"><input type="checkbox" data-qpf="${f.id}"> <span class="ltr">${esc(f.name)}</span></label>`).join('')}</div><p class="muted">${L('علّم على اللي محتاجينه بس، ومن غير ملفات فيها أسعار.', 'Tick only what they need, and no files with prices.')}</p>` : ''}`,
    foot: `<button class="btn green" id="qpa-ok">${o.can_sales && !o.can_quality ? L('ابعت للجودة', 'Send to Quality') : L('ابدأ', 'Start')}</button>` });
  $('#qpa-ok', m.el).onclick = async e => { const kinds = $$('[data-qpk]:checked', m.el).map(x => x.dataset.qpk); if (!kinds.length) return toast(L('اختار مستند واحد على الأقل', 'Choose at least one paper'), true);
    e.target.disabled = true; try { await qpRpc('qa_pre_ask', { p_rfq: o.id, p_kinds: kinds, p_need: $('#qpa-d', m.el).value || null, p_note: $('#qpa-n', m.el).value.trim() || null, p_files: $$('[data-qpf]:checked', m.el).map(x => Number(x.dataset.qpf)) }); m.close(); refreshInbox(); after(); }
    catch (er) { e.target.disabled = false; fail(er); } };
}

// ---------- one paper ----------
function qpDoc(o, d, after) {
  const q = o.can_quality && o.open, s = o.can_sales && o.open, work = q && ['required', 'in_progress'].includes(d.status), docF = d.files.filter(f => f.kind === 'qa'), appr = d.files.filter(f => f.kind === 'qa_approval');
  const old = o.docs.filter(x => x.kind === d.kind && x.id !== d.id && x.status !== 'not_needed'), btn = (id, c, t) => `<button class="btn ${c}" id="${id}">${t}</button>`;
  const m = modal({ wide: true, title: `🤝 ${qaLabel(d.kind)} — ${o.pcode} — Rev${revS(d.rev)}`, body: `<p>${qpPill(d.status)} ${d.prepared_by_name ? '— ' + esc(d.prepared_by_name) : ''} ${d.need_by ? `— ${L('مطلوب قبل', 'needed by')} <span class="num">${esc(d.need_by)}</span>` : ''}</p>
      ${d.ask_note ? `<div class="msg wait" style="white-space:pre-line">${esc(d.ask_note)}</div>` : ''}${d.asked.length ? `<h3 class="sec">${L('ملفات من المبيعات', 'Files from Sales')}${d.asked.length > 1 ? ` <button class="btn green sm" id="qpa-all">${allLabel(zipList(d.asked).length)}</button>` : ''}</h3>${filesHtml(d.asked, 'qpa')}` : ''}
      <div class="form-grid"><div class="field span2"><label>${L('العنوان', 'Title')}</label><input id="qpd-t" value="${esc(d.title || '')}" ${work ? '' : 'disabled'}></div></div>
      ${d.kind === 'finishing' ? `<h3 class="sec">${L('نظام التشطيب', 'Finishing system')}</h3><div id="qpd-fin">${finishingForm(d.finishing)}</div>` : ''}
      <h3 class="sec">${L('ملفات المستند', "The paper's files")}</h3>${filesHtml(docF, 'qpf')}${work ? '<input type="file" id="qpd-up" multiple>' : ''}
      ${appr.length ? `<h3 class="sec">✅ ${L('رد العميل', "Client's reply")}</h3>${filesHtml(appr, 'qpc')}` : ''}${d.client_comments ? `<div class="msg wait">${L('كومنتات العميل', 'Client comments')}: ${esc(d.client_comments)}</div>` : ''}
      ${old.length ? `<p class="muted">${L('ريفيجنات قبل كده', 'Earlier revisions')}: ${old.map(x => `Rev${revS(x.rev)} ${esc(qpSt(x.status)[0])}`).join(' · ')}</p>` : ''}
      <div class="field"><label>${L('ملاحظات الجودة', "Quality's notes")}</label><textarea id="qpd-n" rows="2" ${work ? '' : 'disabled'}>${esc(d.notes || '')}</textarea></div>`,
    foot: `${work ? btn('qpd-save', 'ghost', d.status === 'required' ? '▶ ' + L('ابدأ الشغل', 'Start work') : L('حفظ', 'Save')) + btn('qpd-ready', 'green', '✔ ' + L('جاهز، سلّمه للمبيعات', 'Ready, give it to Sales')) : ''}
      ${s && d.status === 'ready' ? btn('qpd-sent', 'green', '✔ ' + L('اتبعت للعميل', 'Sent to the client')) + btn('qpd-back', 'ghost', '↩ ' + L('رجّعه للجودة', 'Back to Quality')) : ''}
      ${q && d.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'}" data-qpcode="${c}">Code ${c}</button>`).join('') : ''}
      ${(q || s) && ['required', 'in_progress', 'ready'].includes(d.status) ? btn('qpd-no', 'ghost', '✖ ' + L('مش مطلوب', 'Not needed')) : ''}` });
  const el = m.el, fin = $('#qpd-fin', el); wireFiles(el, d.asked, 'qpa'); wireAll($('#qpa-all', el), () => d.asked, () => `${o.pcode}_client.zip`); wireFiles(el, docF, 'qpf'); wireFiles(el, appr, 'qpc');
  if (fin && !work) $$('input,select,button', fin).forEach(x => { x.disabled = true; });
  if (fin && work) { fin.addEventListener('input', () => { $('#fn-tot', el).textContent = fmt(finishingRead(el).total_dft, 0); });
    fin.addEventListener('click', e => { const x = e.target.closest('[data-fx]'), add = e.target.closest('#fn-add'); if (!x && !add) return; const f = finishingRead(el); if (add) f.coats.push({ coat: '', product: '', dft: '' }); else f.coats.splice(Number(x.dataset.fx), 1); fin.innerHTML = finishingForm(f); }); }
  const on = (sel, f) => { const b = $(sel, el); if (b) b.onclick = async () => { b.disabled = true; try { if (await f() !== false) { m.close(); refreshInbox(); after(); return; } } catch (e) { fail(e); } b.disabled = false; }; };
  const put = async act => { const up = $('#qpd-up', el), p = { title: $('#qpd-t', el).value, notes: $('#qpd-n', el).value }; if (fin) p.finishing = finishingRead(el);
    if (up?.files.length) { await attachFiles(o.pcode, 'qa', [...up.files], { kind: 'qa', job_id: d.id }); up.value = ''; } await qpStep(d.id, act, p); };
  on('#qpd-save', async () => { await put(d.status === 'required' ? 'start' : 'save'); await qpHours.start(o, d); });   // a second start of the same person changes nothing
  on('#qpd-ready', async () => { if (!docF.length && !$('#qpd-up', el).files.length && d.kind !== 'finishing') { toast(L('ارفع ملف المستند', 'Attach the document file'), true); return false; } await put('ready'); await qpHours.stop(d); });
  on('#qpd-sent', () => qpStep(d.id, 'sent'));
  on('#qpd-back', async () => { const t = await prompt2(L('إيه اللي محتاج يتعدل؟', 'What needs to change?')); if (!t || !String(t).trim()) return false; await qpStep(d.id, 'back', { note: t }); });
  on('#qpd-no', async () => { if (!(await confirmBox(L('المستند ده بقى مش مطلوب؟', 'This paper is no longer needed?')))) return false; await qpStep(d.id, 'cancel'); await qpHours.stop(d); });
  $$('[data-qpcode]', el).forEach(b => b.onclick = () => { const c = b.dataset.qpcode, cm = modal({ title: `Code ${c} — ${qaLabel(d.kind)} Rev${revS(d.rev)}`, body: `<div class="field"><label>📎 ${L('الاعتماد / رد العميل (ملف أو صورة)', 'Approval / client reply (file or photo)')} ${c === 'C' ? '' : '*'}</label><input type="file" id="qpc-f" multiple></div><div class="field"><label>${L('كومنتات العميل', 'Client comments')} ${c === 'A' ? '' : '*'}</label><textarea id="qpc-n" rows="3"></textarea></div>`, foot: `<button class="btn ${c === 'C' ? 'red' : 'green'}" id="qpc-ok">Code ${c}</button>` });
    $('#qpc-ok', cm.el).onclick = async e => { const files = [...$('#qpc-f', cm.el).files], note = $('#qpc-n', cm.el).value.trim(); if (c !== 'C' && !files.length) return toast(L('ارفق الاعتماد', 'Attach the approval'), true); if (c !== 'A' && !note) return toast(L('اكتب كومنتات العميل', 'Enter the client comments'), true);
      e.target.disabled = true; try { if (files.length) await attachFiles(o.pcode, 'qa', files, { kind: 'qa_approval', job_id: d.id }); await qpStep(d.id, 'code', { code: c, note }); cm.close(); m.close(); refreshInbox(); after(); } catch (er) { e.target.disabled = false; fail(er); } }; });
}

// ---------- Sales: the card on the order, and the files offered with the quotation ----------
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab); const at = $('#rfq-q') || $('.flowbar'); if (!at || $('#qp-card')) return;
    let o; try { o = await qpRpc('qa_pre_get', { p_rfq: id }); } catch { return; }
    if (!at.isConnected || $('#qp-card') || !o || (!qpLive(o.docs).length && !(o.open && o.can_sales))) return;
    const n = qpLive(o.docs), again = () => openRfq(id, tab);
    at.insertAdjacentHTML('afterend', `<details id="qp-card" class="ct-det" ${n.length ? 'open' : ''}><summary>🧪 ${L('مستندات الجودة مع العرض (سبميتالز)', 'Quality papers with the quotation (submittals)')} <span class="muted">(${n.length})</span></summary><div>${n.length ? qpTable(o) : `<p class="muted">${L('لو العميل عايز سبميتال مع التسعيرة، اطلبه من الجودة من هنا.', 'If the client wants a submittal with the quotation, ask Quality for it here.')}</p>`}
      ${o.open && o.can_sales ? `<button class="btn ghost sm" id="qp-ask">+ ${L('اطلب مستند من الجودة', 'Ask Quality for a paper')}</button>` : ''}</div></details>`);
    qpWire($('#qp-card'), o, again); const b = $('#qp-ask'); if (b) b.onclick = () => qpAsk(o, again); }; }
// called by "Send to client" of the quotation: the ready papers' files, ticked
async function qpChoices(rfqId) { try { const o = await qpRpc('qa_pre_get', { p_rfq: rfqId }); return qpLive(o.docs).filter(d => ['ready', 'sent', 'A', 'B'].includes(d.status)).flatMap(d => d.files.filter(f => f.kind === 'qa').map(f => ({ name: f.name, path: fileRef(f), size: f.size, on: d.status === 'ready', qp: d.status === 'ready' ? d.id : null }))); } catch { return []; } }
async function qpSent(choices) { for (const id of new Set((choices || []).filter(f => f.qp && f.picked).map(f => f.qp))) try { await qpStep(id, 'sent'); } catch (e) { fail(e); } }

// ---------- papers that are still before the contract open in their own window; notices and the inbox lead there ----------
{ const base = qaDocModal; qaDocModal = async function (d, after = () => {}, view) { if (!d?.pre || !d.rfq_id) return base(d, after, view); return qpOrder(d.rfq_id, after); }; }
NOTICE_OPEN.qa_pre = async n => { const id = Number(n.ref); let o; try { o = await qpRpc('qa_pre_get', { p_rfq: id }); } catch (e) { return fail(e); }
  if (o.can_sales && !o.can_quality) return openRfq(id); if (PAGES.qa_projects) { S._qpTab = 'o'; await go('qa_projects'); } return qpOrder(id); };
{ const base = inboxCounts; inboxCounts = async function () { const out = await base(); let pre; try { pre = await fetchAll(() => S.sb.from('qa_docs').select('id,rfq_id,project_no,kind,rev,status,need_by').eq('pre', true)); } catch { return out; }
    if (!pre.length) return out; const ids = new Set(pre.map(d => d.id)); out.items = out.items.filter(i => !(i[3] === 'qadoc' && ids.has(i[4])));
    if (hasR(['qa', 'admin'])) { let open = null; try { open = new Set((await qpRpc('qa_pre_list', {})).map(o => o.id)); } catch { /* */ }
      if (open) pre.filter(d => open.has(d.rfq_id) && ['required', 'in_progress', 'sent'].includes(d.status)).forEach(d => out.items.push(['qa', d.project_no, `🤝 ${qaLabel(d.kind)} Rev${d.rev}: ${d.status === 'sent' ? L('قبل العقد، سجّل كود العميل لما يرد', 'before the contract, record the client code when they reply') : L('مطلوب قبل العقد', 'needed before the contract') + (d.need_by ? ' — ' + d.need_by : '')}`, 'qapre', d.rfq_id])); }
    for (const k of Object.keys(MODULES).concat(['admin'])) out[k] = out.items.filter(i => i[0] === k).length; return out; }; }
{ const base = openByCode; openByCode = async function (it) { if (it[3] === 'qapre') return NOTICE_OPEN.qa_pre({ ref: it[4] }); return base(it); }; }

// ---------- a won order: what was made before the contract is shown even before the PM starts the quality stage ----------
{ const base = qaPanel; qaPanel = async function (el, pno) { await base(el, pno); if (!el.isConnected || $('#qa-panel-pre', el)) return;
    const { data: p } = await S.sb.from('projects').select('qa_started_at').eq('project_no', pno).maybeSingle(); if (p?.qa_started_at) return;
    const docs = await fetchAll(() => S.sb.from('qa_docs').select('*').eq('project_no', pno)).catch(() => []), l = qpLive(docs.filter(d => d.rfq_id && !d.pre)); if (!l.length) return;
    el.insertAdjacentHTML('beforeend', `<div class="card" id="qa-panel-pre"><b>🤝 ${L('اتجهّز قبل العقد', 'Made before the contract')}</b>${l.map(d => `<div data-qpw="${d.id}" style="cursor:pointer;margin-top:6px"><span class="link">${esc(qaLabel(d.kind))}</span> <span class="ltr">Rev${revS(d.rev)}</span> <span class="pill ${(QA_ST[d.status] || [])[1] || 'gray'}">${esc((QA_ST[d.status] || [d.status])[0])}</span></div>`).join('')}</div>`);
    $$('[data-qpw]', el).forEach(x => x.onclick = () => qaDocModal(l.find(d => d.id === Number(x.dataset.qpw)), () => qaPanel(el, pno), true)); }; }
