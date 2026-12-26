/* RAFCO ERP — the 3D web page of an approved building. The drawing program on the PC builds it, publishes it on Netlify and returns the link.
   Only the CEO sees the box and orders it, only from the approved drawing set, and the database writes the order (SQL 53).
   Anyone who has the link can open the page. Loaded after design_drawings.js; no other file is changed: ddPanel is wrapped here. */
'use strict';
const P3_ERR = { not_approved: L('برنامج الرسم ما قبلش التصميم لأنه مش معتمد.', 'The drawing program refused the design: it is not approved.'), no_netlify_key: L('مفتاح Netlify مش متسجل على جهاز الرسم.', 'The Netlify key is not set on the drawing PC.'),
  publish_limit: L('خلص عدد مرات الرفع في الخطة المجانية (16 في 31 يوم). جرّب بعدين.', 'The free plan has no uploads left (16 in 31 days). Try later.'), publish_failed: L('الرفع على Netlify ما نجحش. جرّب تاني.', 'The upload to Netlify failed. Try again.'),
  invalid_options: L('نسخة برنامج الرسم على الجهاز لسه ما بتعملش صفحة 3D.', 'The drawing program on the PC cannot make the 3D page yet.'), lost: L('جهاز الرسم وقف أكتر من مرة أثناء الشغل.', 'The drawing PC stopped during this job more than once.') };
const P3_SAY = [[/no approved design/, L('المبنى ده مالوش رسومات تصميم معتمدة.', 'This building has no approved design drawings.')], [/cannot make the 3D page/, P3_ERR.invalid_options],
  [/calculated again after/, L('الوصلات اتحسبت تاني بعد الاعتماد. ارسم واعتمد الرسومات تاني الأول.', 'The connections were calculated again after the approval. Draw and approve the drawings again first.')],
  [/still waiting/, L('فيه طلب أقدم لنفس المبنى لسه مستني. الغيه أو استنى.', 'An earlier order of this building is still waiting. Cancel it or wait.')], [/not allowed/, L('الزرار ده للمدير بس.', 'This button is for the CEO only.')]];
const p3Say = e => { const w = P3_SAY.find(([r]) => r.test(e?.message || '')); return w ? new Error(w[1]) : e; };

async function p3Box(dd, row) {
  let el = dd.parentElement.querySelector('#p3-box'); const my = (dd._p3n = (dd._p3n || 0) + 1), live = () => my === dd._p3n && dd.isConnected;
  const gone = () => { el?.remove(); };
  const { data: s, error } = await S.sb.rpc('draw_page_state', { p_st_job: row.id }); if (!live()) return;
  if (error) { console.warn('3D page', error); return gone(); }                 // SQL 53 not run yet: no box
  if (!s.approved && !s.link && !s.job) return gone();
  el = dd.parentElement.querySelector('#p3-box'); if (!el) { el = document.createElement('div'); el.id = 'p3-box'; el.className = 'panel wide'; el.style.marginTop = '12px'; dd.after(el); }
  const job = s.job, open = job && ['queued', 'running'].includes(job.status), url = /^https:\/\/[^\s"<>]+$/.test(s.link?.url || '') ? s.link.url : null;
  const can = s.approved && s.ready && !open;
  el.innerHTML = `<h4>🌐 ${L('صفحة المبنى 3D', '3D page of the building')}</h4>
    <div class="muted">${L('صفحة تفاعلية على Netlify. أي حد معاه اللينك يقدر يفتحها.', 'An interactive page on Netlify. Anyone who has the link can open it.')} ${L('اترفع', 'Uploaded')} <bdi dir="ltr">${Number(s.uploads) || 0} / 16</bdi> ${L('آخر 31 يوم', 'in the last 31 days')}</div>
    ${url ? `<div class="msg ok" id="p3-link"><a class="link ltr" href="${esc(url)}" target="_blank" rel="noopener" style="word-break:break-all">${esc(url)}</a> <button class="btn ghost sm" id="p3-copy">${L('انسخ اللينك', 'Copy the link')}</button>${s.link.stale ? `<div>⚠ ${L('الصفحة دي من تصميم أقدم من الحالي.', 'This page shows an earlier design than the present one.')}</div>` : ''}</div>` : ''}
    ${open ? `<div class="msg wait">⏳ ${job.status === 'running' ? L('الصفحة بتتعمل…', 'The page is being made…') : pdFresh(s.pc_seen) ? L('في الطابور.', 'Waiting in the queue.') : L('جهاز الرسم مقفول أو مش متصل. الطلب محفوظ.', 'The drawing PC is off or not connected. The order is kept.')}</div>` : ''}
    ${job?.status === 'error' ? `<div class="msg err">${esc(P3_ERR[job.error_code] || job.error || job.error_code || '')}</div>` : ''}
    ${s.approved && !s.ready ? `<div class="msg wait" id="p3-wait">${L('مستني تركيب نسخة برنامج الرسم اللي بتعمل الصفحة على الجهاز.', 'Waiting for the drawing program version that makes the page to be installed on the PC.')}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      ${can ? `<button class="btn ${url ? 'ghost sm' : ''}" id="p3-go">🌐 ${url ? L('حدّث الصفحة', 'Update the page') : L('اعمل صفحة 3D', 'Make the 3D page')}</button>` : ''}
      ${open ? `<button class="btn ghost sm" id="p3-x">✕ ${L('إلغاء', 'Cancel')}</button>` : ''}</div>`;
  const again = () => p3Box(dd, row).catch(e => console.warn('3D page', e));
  const act = (id, fn) => { const b = $(id, el); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { fail(p3Say(e)); } again(); }; };
  const rpc = async (n, a) => { const { error: e } = await S.sb.rpc(n, a); if (e) throw e; };
  act('#p3-go', async () => { if (!confirm(L('هتتعمل صفحة 3D للمبنى وتترفع على Netlify. أي حد معاه اللينك يقدر يفتحها. تكمّل؟', 'A 3D page of the building will be published on Netlify. Anyone who has the link can open it. Continue?'))) return; await rpc('draw_order_page', { p_st_job: row.id }); });
  act('#p3-x', async () => rpc('draw_cancel_page', { p_id: job.id }));
  const c = $('#p3-copy', el); if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(url); toast(L('اتنسخ', 'Copied')); } catch (e) { fail(e); } };
  if (open) setTimeout(() => { if (live()) again(); }, 5000);
}

{ const base = ddPanel; ddPanel = async function (stBox, root, ctx, j) {
  await base(stBox, root, ctx, j);
  const dd = stBox.parentElement?.querySelector('#dd-box'); if (ME().role !== 'admin' || !dd) return stBox.parentElement?.querySelector('#p3-box')?.remove();
  const row = await stLast(ctx); if (!row || !dd.isConnected) return dd.parentElement?.querySelector('#p3-box')?.remove();
  const draw = () => p3Box(dd, row).catch(e => console.warn('3D page', e));
  dd._p3Eyes?.disconnect(); let t; dd._p3Eyes = new MutationObserver(() => { clearTimeout(t); t = setTimeout(draw, 800); }); dd._p3Eyes.observe(dd, { childList: true });   // the approval happens inside the drawings box
  await draw();
}; }
