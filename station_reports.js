/* RAFCO ERP — errors that need a change in the program of the drawing station (CAD) or the STAAD station go to its developer by themselves.
   The database writes them down (60_station_reports.sql): a run that ended in an error, and a note on a sheet that the drawing program cannot carry out (sent from design_sheet_review.js). Here: the list of this building, what became of each, and a button to report anything else.
   "Sent" means copied to the developers' folder; a fix comes with a new version of the station, which is installed only on a yes. Loaded after design_sheet_review.js. */
'use strict';
const RPT_ST = { cad: L('محطة الرسم (CAD)', 'Drawing station (CAD)'), staad: L('محطة STAAD', 'STAAD station') };
/** a note that needs a change of the drawing program. Never stops the work it came from */
async function rptNote(id, why, rule) { const { error } = await S.sb.rpc('station_report_note', { p_note: Number(id), p_why: why || null, p_rule: rule || null }); if (error) { console.warn('station report', error); return false; } return true; }
async function rptDraw(box, job, model) {
  const m = (await S.sb.from('design_models').select('id,building').eq('id', model).limit(1)).data?.[0]; if (!m) return;
  const { data, error } = await S.sb.from('station_reports').select('id,station,source,body,times,state,problem,sent_at,created_at,facts->version').eq('pcode', job.project_no).eq('building', m.building).order('id', { ascending: false }).limit(30);
  if (!box.isConnected) return; if (error) { console.warn('station reports', error); box.innerHTML = ''; return; }
  const open = $('details', box)?.open, may = stEditable(job) || (await stApproval()).me, P = { new: ['ret', L('هيتبعت خلال دقايق', 'Goes out within minutes')], sent: ['in', L('اتبعت للمطور', 'Sent to the developer')], failed: ['out', L('ما اتبعتش', 'Not sent')] }; if (!box.isConnected) return;
  box.innerHTML = `<details class="panel wide" ${open ? 'open' : ''}><summary><b>📮 ${L('بلاغات للمطور: أخطاء محطة الرسم ومحطة STAAD', 'Reports to the developer: errors of the drawing and STAAD stations')} (${data.length})</b></summary>
    <div class="muted" style="margin:6px 0">${L('أي تشغيل يقف بخطأ، وأي ملاحظة محتاجة تعديل في برنامج الرسم، بيتبعتوا لوحدهم. الإصلاح بييجي في نسخة جديدة للمحطة، وما بتتركبش غير بموافقة المهندس عمرو.', 'A run that stops with an error, and a note that needs a change in the drawing program, go by themselves. The fix comes with a new version of the station, installed only when Eng. Amro agrees.')}</div>
    ${data.map(r => `<div data-rpt="${r.id}" style="padding:8px 0;border-bottom:1px solid #e6eaf1"><span class="pill ${P[r.state][0]}">${P[r.state][1]}</span> <b class="ltr">R${r.id}</b> ${RPT_ST[r.station]}${r.times > 1 ? ` · ${L('اتكرر', 'seen')} ${r.times}×` : ''}<div dir="auto" style="white-space:pre-line">${esc(r.body.slice(0, 400))}</div><div class="muted">${esc(dtL(r.sent_at || r.created_at))}${r.version ? ` · <span class="ltr">${esc(r.version)}</span>` : ''}${r.state !== 'sent' && r.problem ? ` · <span dir="auto">${esc(r.problem)}</span>` : ''}</div></div>`).join('') || `<div class="muted">${L('مفيش بلاغات على المبنى ده.', 'No reports on this building.')}</div>`}
    ${may ? `<div class="ef" style="margin-top:10px"><label for="rpt-words">${L('فيه غلطة تانية؟ اكتبها للمطور', 'Another mistake? Write it to the developer')}</label><textarea id="rpt-words" rows="3" maxlength="2000" style="width:100%;box-sizing:border-box"></textarea></div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><select id="rpt-st" aria-label="${L('المحطة', 'Station')}"><option value="cad">${RPT_ST.cad}</option><option value="staad">${RPT_ST.staad}</option></select><button class="btn" id="rpt-go">${L('بلّغ المطور', 'Tell the developer')}</button></div>` : ''}</details>`;
  const go = $('#rpt-go', box); if (go) go.onclick = async () => {
    const t = $('#rpt-words', box), w = t.value.trim(); if (!w) return t.focus();
    try { const { error: e } = await S.sb.rpc('station_report_person', { p_model: model, p_station: $('#rpt-st', box).value, p_words: w }); if (e) throw e; toast(L('اتسجل البلاغ، وهيتبعت خلال دقايق', 'Recorded; it goes out within minutes')); t.value = ''; await rptDraw(box, job, model); } catch (e) { fail(e); }
  };
}
{ const base = pageStaadDesign; pageStaadDesign = async function (job, ...a) {
  const r = await base(job, ...a), after = $('#sv-b') || $('#sd-b'), model = Number($('[data-sdm].on')?.dataset.sdm); if (!after || !model) return r;
  $('#rpt-box')?.remove(); const box = document.createElement('div'); box.id = 'rpt-box'; box.style.marginTop = '12px'; after.after(box); rptDraw(box, job, model).catch(e => console.warn('station reports', e)); return r;
}; }
