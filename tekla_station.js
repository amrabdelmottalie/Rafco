/* RAFCO ERP — the Tekla station in Detailing (TRIAL, not released). Loaded after design_geometry.js and before nav.js. Needs 20_tekla_station.sql and 62_tekla_questions.sql; 69_design_data_keep.sql gives the design data of an approved building.
   From a detailing job: the approved AutoCAD drawing and the final STAAD model go to the station, which reads them, models, and makes the drawings. A person confirms the
   reading, and the head of Detailing or the manager approves the model and the drawings. Nothing goes back to Design. The browser never talks to the station:
   both write to the queue on the server, and the server checks every step. What is offered comes from the abilities that the station publishes. */
'use strict';
const TK = { tick: 0, PART: 40000000 };
const TK_COLS = 'id,request_id,test,eng_job,pcode,building,request,supersedes,state,resume,stage,stage_done,stage_total,stage_text,reading_no,model_no,package_no,reading,model,package,reading_ok,model_ok,package_ok,error,attempts,station,claim_expires_at,created_by_name,created_at,started_at,finished_at,updated_at';
const TK_ST = { uploading: ['gray', L('الملفات ما اكتملتش', 'Upload not finished')], queued: ['ret', L('في الطابور', 'In the queue')], running: ['ret', L('المحطة شغالة عليه', 'The station is working')], waiting_answer: ['out', L('مستني إجابتك', 'Waiting for your answer')],
  reading_ready: ['out', L('راجع القراية', 'Review the reading')], model_ready: ['out', L('الموديل مستني التشيك', 'The model waits for the check')], drawings_ready: ['out', L('اللوحات مستنية التشيك', 'The drawings wait for the check')],
  done: ['in', L('خلص', 'Finished')], failed: ['out', L('وقف', 'Stopped')], cancelled: ['gray', L('اتلغى', 'Cancelled')] };
const TK_STAGE = { read: L('قراية الرسومات', 'Reading the drawings'), model: L('عمل الموديل', 'Modelling'), clash_check: L('فحص التعارض', 'Clash check'), compare: L('مقارنة الموديل المتعدل', 'Comparing the corrected model'), numbering: L('الترقيم', 'Numbering'),
  drawings: L('عمل اللوحات', 'Making the drawings'), lists: L('عمل الليستات', 'Making the lists'), nc: L('ملفات الـ NC', 'NC files'), upload: L('رفع الملفات', 'Uploading') };
const TK_NEXT = { read: L('قراية الرسومات', 'read the drawings'), model: L('عمل الموديل', 'make the model'), compare: L('مقارنة الموديل المتعدل', 'compare the corrected model'), drawings: L('عمل اللوحات', 'make the drawings') };
const TK_CODE = { unreadable: L('مش مقروء', 'Unreadable'), missing: L('ناقص', 'Missing'), conflict: L('متعارض', 'Conflict'), unsupported: L('المحطة ما بتعملوش', 'Not supported'), note: L('ملحوظة', 'Note') };
const TK_ROLE = { drawing_in: L('رسمة الأوتوكاد', 'AutoCAD drawing'), staad: L('موديل STAAD', 'STAAD model'), design_data: L('بيانات التصميم', 'Design data'), reading: L('القراية', 'Reading'), model: L('موديل Tekla', 'Tekla model'), corrected_model: L('الموديل المتعدل', 'Corrected model'), clash: L('التعارض', 'Clashes'), compare: L('المقارنة', 'Comparison'),
  drawing: L('لوحة', 'Drawing'), list: L('ليستة', 'List'), nc: 'NC', dxf: 'DXF' };
const TK_ACT = { send: L('بعت الطلب', 'sent the request'), confirm_reading: L('أكد القراية', 'confirmed the reading'), approve_model: L('اعتمد الموديل', 'approved the model'), corrected_model: L('رفع موديل متعدل', 'uploaded a corrected model'), approve_drawings: L('اعتمد اللوحات', 'approved the drawings'),
  return_drawings: L('رجّع اللوحات', 'returned the drawings'), retry: L('عاد المحاولة', 'tried again'), cancel: L('لغى الطلب', 'cancelled the request'), redo: L('طلب عمل الخطوة تاني بالإجابات', 'asked for the step again with the answers'), superseded: L('بعت طلب أحدث مكانه', 'replaced it with a newer request') };
/** what the server refuses, in words */
const TK_SAY = [[/does not read design data/, L('محطة Tekla الموجودة دلوقتي لسه ما بتقراش ملف بيانات التصميم.', 'The present Tekla station does not read design data yet.')], [/not the newest/, L('فيه نسخة أحدث من اللي على شاشتك. راجع الجديدة الأول.', 'There is a newer version than the one on your screen. Review it first.')], [/no answer yet/, L('لسه فيه نقط ما اتردش عليها.', 'Some points have no answer yet.')],
  [/no test job/, L('المحطة لسه ما خلصتش شغلانة تجربة للخطوة دي، فمش هتشتغل على مشروع حقيقي.', 'The station has not finished a test job for this step, so it does not work on a real project yet.')], [/switched off/, L('محطة Tekla مقفولة للمشاريع.', 'The Tekla station is switched off for projects.')],
  [/no station has signed in/, L('محطة Tekla لسه ما اتوصلتش بالبرنامج.', 'The Tekla station has never connected.')], [/does not (do|make|deliver|take)|do these drawings/, L('المحطة لسه ما بتعملش الخطوة دي.', 'The station does not do this step yet.')], [/choose the drawings/, L('اختار نوع اللوحات.', 'Choose the drawings.')],
  [/design data of the approved design/, L('ملف بيانات التصميم مش هو بتاع الديزاين المعتمد. افتح الصفحة من جديد.', 'The design data file is not the one of the approved design. Open the page again.')], [/approved design changed/, L('الديزاين المعتمد اتغير. افتح الصفحة من جديد.', 'The approved design changed. Open the page again.')], [/already has an open request|tk_jobs_one_open/, L('المبنى ده عليه طلب شغال. الغيه أو كمّله الأول.', 'This building has an open request. Finish or cancel it first.')],
  [/only the head of Detailing/, L('الاعتماد لرئيس الديتيلينج أو المدير بس.', 'Only the head of Detailing or the manager approves.')], [/already answered/, L('السؤال ده حد رد عليه قبلك.', 'Somebody has already answered this.')], [/not allowed|permission denied/, L('مالكش صلاحية للخطوة دي.', 'You are not allowed to do this.')],
  [/corrected model is the master/, L('الموديل المتعدل اللي اترفع هو الأصل، والمحطة مش هتعمله من الأول. عدّل النقطة دي فيه.', 'The uploaded corrected model is the master and is not made again. Change this point in it.')], [/every answer is in the work already/, L('كل الإجابات داخلة في الشغل خلاص.', 'Every answer is in the work already.')], [/rule for all projects is set by/, L('القاعدة لكل المشاريع لرئيس الديتيلينج أو المدير بس.', 'Only the head of Detailing or the manager makes a rule for all projects.')],
  [/is not complete/, L('الملف ما اترفعش كامل. جرّب تاني.', 'The file did not arrive complete. Try again.')], [/job has ended/, L('الشغلانة دي خلصت.', 'This job has ended.')]];
const tkWords = e => { const w = TK_SAY.find(([r]) => r.test(e?.message || '')); return w ? new Error(w[1]) : e; };
const tkRpc = async (n, a) => { const { data, error } = await S.sb.rpc(n, a); if (error) throw tkWords(error); return data; };
const TKF = () => S.sb.storage.from('tekla-files');
const tkMb = b => `<span class="ltr">${fmt(b / 1048576, b < 1048576 ? 2 : 1)} MB</span>`;

// ---------- files: anything over 40 MB is stored in parts, so the storage limit of the project does not matter
const tkName = n => { const x = String(n).split(/[\\/]/).pop(), d = x.lastIndexOf('.'), b = (d > 0 ? x.slice(0, d) : x).replace(/[^A-Za-z0-9._()+ -]+/g, '_').replace(/^[. ]+/, '') || 'file'; return b.slice(0, 120) + (d > 0 ? x.slice(d).replace(/[^A-Za-z0-9.]+/g, '') : ''); };
const tkSha = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
async function tkPut(job, blob, name, say) {
  const nm = tkName(name), dir = `${job}/in/${crypto.randomUUID()}/`, n = Math.max(1, Math.ceil(blob.size / TK.PART)), keys = [];
  if (!blob.size) throw new Error(`${nm}: ${L('الملف فاضي', 'the file is empty')}`);
  for (let i = 0; i < n; i++) { const k = dir + (n > 1 ? 'part' + String(i + 1).padStart(3, '0') : nm.replace(/[ ()+]/g, '_')); say?.(`${nm} ${n > 1 ? `${i + 1} / ${n}` : ''}`);
    const { error } = await TKF().upload(k, blob.slice(i * TK.PART, (i + 1) * TK.PART), { contentType: 'application/octet-stream' }); if (error) throw new Error(nm + ': ' + error.message); keys.push(k); }
  return { name: nm, keys, bytes: blob.size, sha256: await tkSha(blob) };
}
async function tkGet(f) {
  const parts = []; for (const k of f.keys) { const { data, error } = await TKF().download(k); if (error) throw error; parts.push(data); }
  const b = new Blob(parts); if (b.size !== Number(f.bytes) || await tkSha(b) !== f.sha256) throw new Error(L('الملف وصل ناقص أو متغير، فما اتفتحش. جرّب تاني.', 'The file arrived incomplete or changed, so it was not opened. Try again.')); return b;
}
async function tkSave(f) { const a = document.createElement('a'); a.href = URL.createObjectURL(await tkGet(f)); a.download = f.path.split('/').pop(); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
/** the station's page is shown without scripts and without access to the program */
async function tkView(f) { const t = await (await tkGet(f)).text(), m = modal({ wide: true, title: L('اللي المحطة قرته', 'What the station read'), body: '<iframe id="tk-frame" sandbox="" style="width:100%;height:70vh;border:1px solid var(--line);background:#fff"></iframe>' }); $('#tk-frame', m.el).srcdoc = t; }

// ---------- the steps from the approved design to the final package
const TK_STEPS = [L('اعتماد الديزاين', 'Design approved'), L('بدء الطلب', 'Request'), L('قراية الرسومات', 'Reading'), L('الموديل', 'Model'), L('تشيك الموديل', 'Model check'), L('اللوحات', 'Drawings'), L('تشيك اللوحات', 'Drawing check'), L('الباكدج النهائي', 'Final package')];
/** how many steps are behind the request; `end` is the last step that was asked for */
function tkAt(j) {
  const end = { reading: 3, model: 5 }[j.request?.deliver?.stop_after] || 8;
  if (j.state === 'done') return { at: end, end };
  if (j.state === 'uploading') return { at: 1, end };
  const at = { reading_ready: 2, model_ready: 4, drawings_ready: 6 }[j.state] ?? (['drawings', 'numbering', 'lists', 'nc'].includes(j.stage) && j.state === 'running' || j.model_ok ? 5 : j.resume === 'compare' || j.stage === 'compare' && j.state === 'running' ? 4 : j.reading_ok ? 3 : 2);
  return { at, end };
}
const tkSteps = (at, end = 8) => `<ol class="tk-steps">${TK_STEPS.map((t, i) => `<li class="${i < at ? 'ok' : i === at && i < end ? 'on' : ''}${i >= end ? ' off' : ''}"><i>${i < at ? '✓' : i + 1}</i>${t}</li>`).join('')}</ol>`;
const tkTile = (t, v) => `<div class="tk-kpi">${t}<b>${v}</b></div>`;
/** what the station made, by kind, for the newest package */
function tkPackage(j, fs) {
  if (!j.package || !['drawings_ready', 'done'].includes(j.state)) return '';
  const g = {}; for (const f of fs) { const p = f.path.split('/'); if (!(p.includes(j.package.id) && ['drawing', 'list', 'nc', 'dxf'].includes(f.role)) && !(['model', 'corrected_model'].includes(f.role) && f.path.startsWith(`MODEL/${j.model?.id}/`))) continue;
    const dir = ['model', 'corrected_model'].includes(f.role) ? '' : p.slice(p.indexOf(j.package.id) + 1, -1).join(' / '); (g[f.role + '|' + dir] = g[f.role + '|' + dir] || { role: f.role, dir, fs: [] }).fs.push(f); }
  const rows = Object.values(g); if (!rows.length) return '';
  return `<div class="tk-pack"><b>📦 ${j.state === 'done' ? L('الباكدج النهائي', 'The final package') : L('الباكدج، مستني التشيك', 'The package, waiting for the check')} <span class="ltr">${esc(j.package.id)}</span></b>
    <table class="tk-tab"><thead><tr><th>${L('المحتوى', 'Content')}</th><th>${L('الملفات', 'Files')}</th><th>${L('الحجم', 'Size')}</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${TK_ROLE[r.role]}</b>${r.dir ? ` <span class="muted ltr">${esc(r.dir)}</span>` : ''}</td><td class="num">${fmt(r.fs.length, 0)}</td><td>${tkMb(r.fs.reduce((a, f) => a + Number(f.bytes), 0))}</td><td><button class="btn ghost sm" data-tkg="${r.fs.map(f => f.id).join(',')}">⬇ ${L('تنزيل', 'Download')}</button></td></tr>`).join('')}</tbody></table>
    <button class="btn" data-tkg="${rows.flatMap(r => r.fs.map(f => f.id)).join(',')}">⬇ ${L('تنزيل الكل', 'Download all')}</button></div>`;
}

// ---------- the design package already uploaded on the project's design job: taken as it is, nothing to upload again
async function tkDesignFiles(job) {
  const { data: ds, error } = await S.sb.from('eng_jobs').select('id,rev,phase,status').eq('project_no', job.project_no).eq('stage', 'design').order('id', { ascending: false }); if (error) throw error;
  for (const d of (ds || []).filter(d => d.status !== 'cancelled' && (d.phase || 1) === (job.phase || 1))) {
    const all = await jobFiles(d.id), dxf = all.filter(f => /\.dxf$/i.test(f.name) || /dxf[^/]*\.zip$/i.test(f.name)), std = all.filter(f => /\.std$/i.test(f.name));
    const named = all.map(row => ({ row, name: tkBase(row.name) })), zip = named.filter(f => /design-data.*\.zip$/i.test(f.name)).slice(-1),
      four = TK_DATA.map(n => named.filter(f => f.name.toLowerCase() === n).slice(-1)[0]).filter(Boolean), dd = zip.length ? zip : four.length === TK_DATA.length ? four : [];      // the newest of each; design data, when the project has it
    const data = dd.length ? tkData(dd).files?.map(([x, n]) => [x.row, n]) || [] : [];
    if ((dxf.length || data.length) && std.length) return { dxf, std, data, rev: revS(d.rev), name: pname(job.project_no) };
  }
  return null;
}
const tkBase = n => String(n).split('/').pop();

// ---------- the request form
const tkSay = (sc, test) => { const s = sc.station, o = test ? sc.offer_test : sc.offer;      // why nothing can be sent
  if (!s) return L('محطة Tekla لسه ما اتوصلتش بالبرنامج، فمفيش حاجة تتبعت.', 'The Tekla station has never connected, so nothing can be sent.');
  if (!test && !sc.on) return L('محطة Tekla مقفولة للمشاريع لحد ما المدير يفتحها.', 'The Tekla station is switched off for projects until the manager opens it.');
  if (!test && !Object.keys(s.tested || {}).length) return L('المحطة لسه مش متصلة: لازم شغلانة تجربة تخلص الأول، وبعدها تتفتح للمشاريع.', 'Not connected yet: a test job must finish first, and then projects open.');
  return tkLevels(sc, test).length || tkLevels(sc, test, true).length ? '' : o.reading ? L('التجارب لسه ما غطتش الخطوات اللي المحطة بتعملها.', 'The tests do not cover the steps that the station offers yet.') : L('المحطة لسه ما بتعملش قراية الرسومات.', 'The station does not read drawings yet.'); };
/** data = the request carries the design data file: the station has to say that it reads it, and its tests count apart */
const tkLevels = (sc, test, data) => (data && !sc.reads_data ? [] : ['reading', 'model', 'package'].filter(l => ((data ? (test ? sc.offer_data_test : sc.offer_data) : test ? sc.offer_test : sc.offer) || {})[l] && (test || sc.station?.tested?.[(data ? 'data_' : '') + l])));
const TK_DATA = ['design-data.json', 'members.xlsx', 'connections.xlsx', 'secondary-members.xlsx'];
/** the chosen design data files under the names the station looks for, or the reason they are refused */
function tkData(fs) {
  if (fs.length === 1 && /\.zip$/i.test(fs[0].name)) return /design-data/i.test(fs[0].name) ? { files: [[fs[0], fs[0].name.replace(/design-data/i, 'design-data').replace(/zip$/i, 'zip')]] } : { why: L('ملف بيانات التصميم المضغوط لازم يكون في اسمه design-data', 'The design data zip must have design-data in its name') };
  const got = TK_DATA.map(n => fs.filter(f => f.name.toLowerCase() === n)), gone = TK_DATA.filter((n, i) => !got[i].length);
  if (gone.length) return { why: `${L('بيانات التصميم ناقصة', 'The design data lacks')}: ${gone.join(', ')}` };
  return fs.length === TK_DATA.length ? { files: got.map((g, i) => [g[0], TK_DATA[i]]) } : { why: L('اختار ملف design-data المضغوط لوحده، أو الأربع ملفات بس', 'Choose the design-data zip alone, or just the four files') };
}
const TK_LV = { reading: L('قراية ومراجعة بس', 'Read and review only'), model: L('لحد الموديل', 'Up to the model'), package: L('موديل ولوحات (الباكدج كامل)', 'Model and drawings (the full package)') };
const TK_CAP = { assembly: 'assembly_drawings', single_part: 'single_part_drawings', lists: 'lists', nc: 'nc_files', clash_check: 'clash_check' }, TK_THING = { assembly: L('لوحات الأسمبلي', 'Assembly drawings'), single_part: L('لوحات السنجل بارت', 'Single part drawings'), lists: L('البارت ليست والأسمبلي ليست', 'Part list and assembly list'), nc: L('ملفات NC', 'NC files'), clash_check: L('فحص التعارض', 'Clash check') };
const tkCap = (sc, n) => { const c = sc.station?.capabilities?.[n]; return typeof c === 'object' && c ? c.status : c; };
const TK_CAPT = { assisted: L('محتاج مراجعة', 'needs review'), 'offline-tested': L('للمراجعة بس', 'for review only'), simulated: L('محاكاة، مش حقيقي', 'simulated, not real') };
const tkTag = c => TK_CAPT[c] ? ` <span class="pill ${c === 'simulated' ? 'out' : 'warn'}">${TK_CAPT[c]}</span>` : '';

function tkForm(box, sc, ctx, jobs, refresh) {
  const test = !ctx.job, o = test ? sc.offer_test : sc.offer, src = ctx.sources || [], U = test ? null : ctx.up, why = tkSay(sc, test), lv = tkLevels(sc, test), lvD = tkLevels(sc, test, true), busy = b => jobs.find(j => j.building === b && !['done', 'cancelled', 'uploading'].includes(j.state));
  if (why) { box.innerHTML = `<div class="panel wide"><h4>${test ? L('شغلانة تجربة جديدة', 'New test job') : L('ابدأ موديل Tekla', 'Start the Tekla model')}</h4><div class="msg wait" id="tk-why">${why}</div></div>`; return; }
  const keepData = x => !!x?.design_data && !!lvD.length;      // the design data that RAFCO-Frame saved with this approved design goes along by itself
  const keep = !test && src.length && (lv.length || src.some(keepData)), opt = k => `<label class="chk" style="display:flex;gap:8px;align-items:center;margin:4px 0"><input style="width:auto;flex:none;margin:0" type="checkbox" data-tkd="${k}" ${o[k] ? 'checked' : 'disabled'}> ${TK_THING[k]}${o[k] ? tkTag(tkCap(sc, TK_CAP[k])) : ` <span class="muted">(${L('لسه مش متاح', 'not available yet')})</span>`}</label>`;
  const folded = !test && jobs.some(j => !['cancelled', 'uploading'].includes(j.state));      // there is a request: it comes first, the form stays folded
  box.innerHTML = `<details class="panel wide" id="tk-form" ${folded ? '' : 'open'}><summary style="cursor:pointer"><b>${test ? L('شغلانة تجربة جديدة', 'New test job') : folded ? L('ابدأ موديل لمبنى تاني، أو بأوتوكاد جديد', 'Start another building, or a new AutoCAD drawing') : L('ابدأ موديل Tekla', 'Start the Tekla model')}</b></summary>
    ${test ? `<div class="msg wait">${L('للتجربة بس، بعيد عن المشاريع. ارفع رسمة وموديل STAAD لمبنى تجريبي.', 'For tests only, apart from projects. Upload the drawing and the STAAD model of a trial building.')}</div>` : `<div class="field"><label><b>${L('هنلتزم بالديزاين 100% ولا في تعديل؟', 'Keep the design 100%, or change it?')}</b></label>
      <div class="tk-opts"><label class="tk-opt"><input type="radio" name="tk-src" value="keep" ${keep ? 'checked' : 'disabled'}><span><b>${L('هنلتزم 100% بالديزاين المعتمد', 'Keep the approved design 100%')}</b><span class="muted">${keep ? L('المحطة تاخد الأوتوكاد المعتمد وموديل STAAD النهائي لوحدها', 'The station takes the approved AutoCAD drawing and the final STAAD model') : L('مفيش مبنى ليه رسومات ديزاين معتمدة في المشروع ده', 'No building of this project has approved design drawings')}</span></span></label>
${U ? `      <label class="tk-opt"><input type="radio" name="tk-src" value="up" ${keep ? '' : 'checked'}><span><b>${L('من التصميم المرفوع على المشروع', 'From the design uploaded on the project')}</b><span class="muted">${L('المحطة تاخد ملفات الديزاين وموديل STAAD من غير ما ترفع حاجة', 'The station takes the design files and the STAAD model; nothing to upload')}</span></span></label>\n` : ''}      <label class="tk-opt"><input type="radio" name="tk-src" value="change" ${keep || U ? '' : 'checked'}><span><b>${lvD.length ? L('في تعديل، هرفع أوتوكاد جديد أو بيانات التصميم', 'There are changes: I upload a new AutoCAD drawing or the design data') : L('في تعديل، هرفع أوتوكاد جديد', 'There are changes: I upload a new AutoCAD drawing')}</b><span class="muted">${lvD.length ? L('اللي ترفعه هو اللي يتنفذ، ومفيش حاجة بترجع للتصميم', 'What you upload is what gets built; nothing goes back to Design') : L('الأوتوكاد الجديد هو اللي يتنفذ، ومفيش حاجة بترجع للتصميم', 'The new drawing is what gets built; nothing goes back to Design')}</span></span></label></div></div>`}
    <div class="form-grid"><div class="field" data-tkw="keep"><label>${L('المبنى', 'Building')}</label><select id="tk-b">${src.map((x, i) => `<option value="${i}">${esc(x.building)} — Rev ${esc(x.revision)}</option>`).join('')}</select><div class="muted" id="tk-ap"></div></div>
      ${U ? `<div class="field" data-tkw="up"><label>${L('اسم المبنى', 'Building name')}</label><input id="tk-ub" maxlength="100" value="${esc(U.name)}"></div>
      <div class="field" data-tkw="up"><label>${L('موديل STAAD', 'STAAD model')}</label><select id="tk-us">${U.std.length > 1 ? `<option value="">${L('اختار الموديل', 'Choose the model')}</option>` : ''}${U.std.map((x, i) => `<option value="${i}">${esc(tkBase(x.name))}</option>`).join('')}</select></div>
      <div class="field" data-tkw="up"><label>${U.data.length && lvD.length ? L('بيانات التصميم اللي المحطة هتقراها', 'Design data the station will read') : L('الرسومات اللي المحطة هتقراها', 'Drawings the station will read')}</label><ul class="flist">${(U.data.length && lvD.length ? U.data.map(d => d[0]) : U.dxf).map(x => `<li><span class="ltr">${esc(tkBase(x.name))}</span></li>`).join('')}</ul></div>` : ''}
      <div class="field" data-tkw="change"><label>${L('اسم المبنى', 'Building name')}</label><input id="tk-bn" maxlength="100" list="tk-bl"><datalist id="tk-bl">${[...new Set(src.map(x => x.building).concat(jobs.map(j => j.building)))].map(b => `<option value="${esc(b)}">`).join('')}</datalist></div>
      <div class="field" data-tkw="change"><label>${L('ريفيجن الرسمة', 'Drawing revision')}</label><input id="tk-rv" class="ltr" maxlength="20"></div>
      <div class="field" data-tkw="change"><label>${L('الأوتوكاد (DXF)', 'AutoCAD drawing (DXF)')}</label><input type="file" id="tk-dx" accept=".dxf" multiple></div>${lvD.length ? `
      <div class="field" data-tkw="change"><label>${L('بيانات التصميم (design-data)', 'Design data (design-data)')}</label><input type="file" id="tk-dd" accept=".zip,.json,.xlsx" multiple><div class="muted">${L('الملف المضغوط من برنامج التصميم، أو الأربع ملفات مع بعض. لو رفعته، المحطة تشتغل منه هو، والـ DXF مش مطلوب.', 'The zip of the design program, or its four files together. The station works from it when it is there, and a DXF is not needed.')}</div></div>` : ''}
      <div class="field" data-tkw="change"><label>${L('موديل STAAD النهائي (std)', 'Final STAAD model (.std)')}</label><input type="file" id="tk-sd" accept=".std"><div class="muted" id="tk-sdn"></div></div></div>
    <div class="form-grid"><div class="field"><label>${L('المطلوب', 'What to make')}</label><select id="tk-lv"></select></div>
      <div class="field" id="tk-things">${Object.keys(TK_THING).map(opt).join('')}</div></div>
    <div id="tk-in"></div><div id="tk-old"></div><button class="btn" id="tk-go">▶ ${test ? L('ابدأ التجربة', 'Start the test') : L('ابدأ موديل Tekla', 'Start the Tekla model')}</button> <span class="muted" id="tk-up" role="status"></span></details>`;
  const mode = () => (test ? 'change' : $('[name=tk-src]:checked', box).value), bld = () => (mode() === 'keep' ? src[Number($('#tk-b', box).value)]?.building : $(mode() === 'up' ? '#tk-ub' : '#tk-bn', box).value.trim());
  const dds = () => (mode() === 'change' ? [...($('#tk-dd', box)?.files || [])] : []);
  const upData = () => mode() === 'up' && !!U.data.length && !!lvD.length;      // the project's design data is read instead of its drawings
  let shown = ''; const levels = () => { const a = (mode() === 'keep' && keepData(src[Number($('#tk-b', box).value)])) || upData() || dds().length || (!lv.length && mode() === 'change') ? lvD : lv, k = a.join(), e = $('#tk-lv', box), was = e.value; if (k === shown) return; shown = k; e.innerHTML = a.map(l => `<option value="${l}">${TK_LV[l]}</option>`).join(''); e.value = a.includes(was) ? was : a.at(-1) || ''; };
  const paint = () => { levels(); const m = mode(), l = $('#tk-lv', box).value, x = m === 'keep' ? src[Number($('#tk-b', box).value)] : src.find(y => y.building === bld()), old = !test && busy(bld());
    $$('[data-tkw]', box).forEach(e => e.style.display = e.dataset.tkw === m ? '' : 'none'); $$('[data-tkd]', box).forEach(c => c.closest('label').style.display = l === 'package' || (l === 'model' && c.dataset.tkd === 'clash_check') ? 'flex' : 'none');
    $('#tk-ap', box).innerHTML = x ? `${L('اعتمدها', 'Approved by')} ${esc(x.approved_by || '')} · <span class="ltr" style="white-space:nowrap">${esc(dtL(x.approved_at))}</span>` : '';
    $('#tk-in', box).innerHTML = x && m === 'keep' ? `<table class="tk-tab"><thead><tr><th>${L('الملف الداخل', 'Input file')}</th><th>${L('ريفيجن', 'Revision')}</th><th></th></tr></thead><tbody>${[[L('رسومات الديزاين (DXF)', 'Design drawings (DXF)'), x.drawing], [L('موديل STAAD النهائي (.std)', 'Final STAAD model (.std)'), x.std_path], [L('بيانات التصميم (داخلي للتيكلا)', 'Design data (internal, for Tekla)'), x.design_data, x.design_data ? (keepData(x) ? '' : L('المحطة لسه ما بتقراهاش، هيتبعت من غيرها', 'The station does not read it yet; sent without it')) : L('RAFCO-Frame ما طلعهاش للتصميم ده', 'RAFCO-Frame did not make it for this design')]].map(([t, have, why]) => `<tr><td>${t}</td><td class="ltr">${esc(x.revision)}</td><td><span class="pill ${why ? 'gray' : have ? 'in' : 'out'}">${why || (have ? L('جاهز', 'Ready') : L('مش محفوظ', 'Not saved'))}</span></td></tr>`).join('')}</tbody></table>` : ''; $('#tk-sdn', box).textContent = x?.std_path && m === 'change' ? L('لو سبته فاضي هناخد موديل STAAD المعتمد للمبنى ده.', 'Leave it empty to use the approved STAAD model of this building.') : '';
    $('#tk-old', box).innerHTML = old ? `<div class="msg wait">${L('المبنى ده عليه طلب شغال', 'This building has an open request')} <b class="ltr">#${old.id}</b>. ${L('لو بدأت الجديد، القديم هيتلغي ويفضل محفوظ.', 'If you start the new one, the old one is cancelled and stays on record.')}</div>` : ''; };
  $$('input,select', box).forEach(e => e.addEventListener('change', paint)); paint();
  $('#tk-go', box).onclick = async () => { const b = $('#tk-go', box), up = t => { $('#tk-up', box).textContent = t ? `⏫ ${t}` : ''; }, m = mode(), l = $('#tk-lv', box).value, on = k => $(`[data-tkd="${k}"]`, box).checked && o[k], x = m === 'keep' ? src[Number($('#tk-b', box).value)] : src.find(y => y.building === bld());
    const dx = [...$('#tk-dx', box).files], dd = dds(), dt = dd.length ? tkData(dd) : null, sd = $('#tk-sd', box).files[0], old = !test && busy(bld());
    if (!bld()) return toast(L('اكتب اسم المبنى', 'Enter the building name'), true);
    const ustd = m === 'up' ? U.std[$('#tk-us', box).value === '' ? -1 : Number($('#tk-us', box).value)] : null;
    if (m === 'up' && !ustd) return toast(L('اختار موديل STAAD', 'Choose the STAAD model'), true);
    if (m === 'change') { if (!$('#tk-rv', box).value.trim()) return toast(L('اكتب ريفيجن الرسمة', 'Enter the drawing revision'), true); if (dt?.why) return toast(dt.why, true); if ((!dx.length && !dt) || dx.some(f => !/\.dxf$/i.test(f.name))) return toast(lvD.length ? L('اختار رسمة الأوتوكاد بصيغة DXF، أو ملف بيانات التصميم', 'Choose the AutoCAD drawing as DXF, or the design data') : L('اختار رسمة الأوتوكاد بصيغة DXF', 'Choose the AutoCAD drawing as DXF'), true); if (!dt && !lv.length) return toast(L('المحطة جاهزة لبيانات التصميم بس دلوقتي', 'The station is ready for design data only now'), true); if (!sd && !x?.std_path) return toast(L('اختار موديل STAAD النهائي', 'Choose the final STAAD model'), true); }
    if (new Set(dx.map(f => tkName(f.name).toLowerCase())).size !== dx.length) return toast(L('فيه رسمتين بنفس الاسم', 'Two drawings have the same name'), true);
    const deliver = { stop_after: l, drawings: l === 'package' ? ['assembly', 'single_part'].filter(on) : [], lists: l === 'package' && on('lists'), nc: l === 'package' && on('nc'), clash_check: l !== 'reading' && on('clash_check') };
    if (l === 'package' && !deliver.drawings.length) return toast(L('اختار نوع اللوحات', 'Choose the drawings'), true);
    if (old && !(await confirmBox(`${L('الطلب القديم للمبنى ده هيتلغي', 'The older request of this building is cancelled')} (#${old.id}). ${L('تكمّل؟', 'Continue?')}`))) return;
    b.disabled = true;
    try { let D = dx.map(f => [f, f.name]), T = sd && [sd, sd.name], K = dt?.files || [];
      if (m === 'keep') { up(L('تجهيز ملفات الديزاين', 'Collecting the design files')); if (!x.drawing) throw new Error(L('ملف الأوتوكاد المعتمد مش موجود في ملفات المشروع', 'The approved AutoCAD file is not in the project files'));
        const z = (await getBlob(fileRef({ drive_id: x.drawing }))).blob; D = (await unpackBytes('design.zip', new Uint8Array(await z.arrayBuffer()))).filter(f => /\.dxf$/i.test(f.name)).map(f => [new Blob([f.bytes]), f.name]); if (!D.length) throw new Error(L('مفيش DXF جوه ملف الديزاين المعتمد', 'There is no DXF in the approved design file'));
        if (keepData(x)) K = [[(await getBlob(x.design_data.path)).blob, tkData([{ name: tkBase(x.design_data.name) }]).files[0][1]]]; else if (!lv.length) throw new Error(L('المحطة جاهزة لبيانات التصميم بس دلوقتي', 'The station is ready for design data only now')); }
      if (m === 'up') { up(L('تجهيز ملفات الديزاين', 'Collecting the design files')); const seen = new Set(); D = [];
        if (upData()) { K = []; for (const [row, n] of U.data) K.push([(await getBlob(fileRef(row))).blob, n]); }
        else for (const row of U.dxf) { const got = (await getBlob(fileRef(row))).blob, list = /\.zip$/i.test(row.name) ? (await unpackBytes('design.zip', new Uint8Array(await got.arrayBuffer()))).filter(f => /\.dxf$/i.test(f.name)).map(f => [new Blob([f.bytes]), f.name]) : [[got, tkBase(row.name)]];
          for (const [b0, n] of list) { const k = tkName(n).toLowerCase(); if (!seen.has(k)) { seen.add(k); D.push([b0, n]); } } }
        if (!D.length && !K.length) throw new Error(L('مفيش DXF في ملفات الديزاين', 'There is no DXF in the design files'));
        T = [(await getBlob(fileRef(ustd))).blob, tkBase(ustd.name)]; }
      if (!T) { if (!x?.std_path) throw new Error(L('موديل STAAD النهائي مش محفوظ للمبنى ده', 'The final STAAD model of this building was not saved')); const { data, error } = await ST_FILES().download(x.std_path); if (error) throw error; T = [data, 'final.std']; }
      const id = await tkRpc('tk_new', { p: { request_id: crypto.randomUUID(), test, eng_job: ctx.job?.id ?? null, building: bld(), source: m === 'keep' ? 'design' : 'uploaded', draw_job: m === 'keep' ? x.draw_job : null, drawing_revision: m === 'up' ? U.rev : $('#tk-rv', box).value.trim(), staad_revision: m === 'up' ? U.rev : sd ? '' : x?.revision ?? '', supersedes: old?.id ?? null, deliver, ...(K.length ? { design_data: true } : {}) } });
      const files = []; for (const [f, n] of D) files.push({ role: 'drawing_in', ...await tkPut(id, f, n, up) }); for (const [f, n] of K) files.push({ role: 'design_data', ...await tkPut(id, f, n, up) }); files.push({ role: 'staad', ...await tkPut(id, T[0], T[1], up) });
      await tkRpc('tk_send', { p_job: id, p_files: files }); toast(L('الطلب اتبعت', 'The request was sent')); await refresh(true);
    } catch (e) { fail(tkWords(e)); } finally { if (b.isConnected) { b.disabled = false; up(''); } } };
}

// ---------- one request on the screen
const tkBar = j => (j.stage_total > 0 ? pbar(100 * (j.stage_done || 0) / j.stage_total) : '');
const tkOk = (t, o) => (o ? `<div>✔ ${t} <b class="ltr">${esc(o.id)}</b> — ${esc(o.by_name || '')} · <span class="ltr" style="white-space:nowrap">${esc(dtL(o.at))}</span></div>` : '');
function tkFiles(fs) { const g = {}; fs.forEach(f => { const d = f.path.split('/').slice(0, -1).join('/'); (g[d] = g[d] || []).push(f); });
  return Object.entries(g).map(([d, l]) => `<div><b class="ltr">${esc(d)}</b><ul class="flist">${l.map(f => `<li><span class="pill gray">${TK_ROLE[f.role]}</span> <span class="link ltr" data-tkf="${f.id}">${esc(f.path.split('/').pop())}</span> <span class="muted">${tkMb(f.bytes)} — ${esc(f.by_name || '')}</span></li>`).join('')}</ul></div>`).join(''); }
// what the station or a person wrote, with its own lines. Every line takes its own direction
const TK_TXT = 'white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;text-align:start';
const TK_SCOPE = { project: L('للمشروع ده بس', 'this project only'), all: L('قاعدة لكل المشاريع', 'a rule for all projects') };
/** one question or problem. all = this person may make the answer a rule for all projects */
function tkItem(i, may, all) {
  const long = i.body.includes('\n'), q = i.kind === 'question', pics = i.pictures || [];
  const ans = i.answered_at ? `<div>↳ <b style="${TK_TXT}">${esc([(i.options.find(o => o.id === i.answer_option) || {}).label, i.answer_text].filter(Boolean).join(' — '))}</b> <span class="muted">${esc(i.answered_by_name || '')} · <span class="ltr" style="white-space:nowrap">${esc(dtL(i.answered_at))}</span>${i.scope ? ` · ${TK_SCOPE[i.scope]}` : ''}</span></div>` : '';
  const opts = q ? [...i.options].sort((a, b) => (b.id === i.recommended) - (a.id === i.recommended)) : i.options;      // what the station suggests comes first
  const scope = q && i.rule_key ? (all ? `<div class="tk-scope" role="radiogroup" aria-label="${L('الإجابة دي لإيه؟', 'What is this answer for?')}">${['project', 'all'].map(k => `<label class="chip"><input type="radio" name="tk-sc-${i.id}" value="${k}" ${k === 'project' ? 'checked' : ''}> ${TK_SCOPE[k]}</label>`).join('')}</div>` : `<div class="muted">${L('إجابتك هتتحفظ للمشروع ده.', 'Your answer is kept for this project.')}</div>`) : '';
  const form = !ans && may && (i.blocks || q) ? `<div data-tki="${i.id}" class="tk-ans">${scope}${opts.map(o => `<button class="btn ${o.id === i.recommended ? 'green' : 'ghost'}${q ? '' : ' sm'}" data-tko="${esc(o.id)}">${esc(o.label)}${o.id === i.recommended ? ` <span class="tk-rec">${L('ترشيح المحطة', 'suggested')}</span>` : ''}</button>`).join('')}${i.free_text ? `<textarea data-tkt rows="${long ? 6 : 2}" maxlength="4000" placeholder="${i.kind === 'problem' ? L('هنعمل إيه في النقطة دي؟', 'What should be done here?') : i.options.length ? L('أو اكتب إجابة تانية', 'Or write another answer') : L('اكتب الإجابة', 'Write the answer')}"></textarea><button class="btn ghost sm" data-tks>${L('رد', 'Answer')}</button>` : ''}</div>` : '';
  return `<li class="${q && !ans ? 'tk-q' : ''}" style="margin:6px 0"><span class="pill ${i.blocks && !ans ? 'out' : 'gray'}">${q ? (ans ? L('سؤال', 'Question') : i.blocks ? L('سؤال موقف الشغل', 'Stops the work') : L('سؤال مش موقف الشغل', 'Does not stop the work')) : TK_CODE[i.code] || esc(i.code)}</span> ${i.sheet || i.place ? `<span class="muted ltr">${esc([i.sheet, i.place].filter(Boolean).join(' · '))}</span> ` : ''}${long ? `<div style="${TK_TXT};margin-top:4px">${esc(i.body)}</div>` : `<bdi style="overflow-wrap:anywhere">${esc(i.body)}</bdi>`}
    ${pics.length ? `<div class="tk-pics">${pics.map((p, n) => `<figure><button type="button" data-tkp="${i.id}|${n}" aria-label="${L('كبّر الصورة', 'Enlarge the picture')}"><img alt="${esc(p.caption || L('مكان السؤال في الموديل', 'The place in the model'))}"></button>${p.caption ? `<figcaption dir="auto">${esc(p.caption)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}${ans}${form}</li>`;
}
const TK_PIC = new Map();
async function tkPicUrl(p) { if (!TK_PIC.has(p.key)) TK_PIC.set(p.key, URL.createObjectURL(new Blob([await tkGet({ keys: [p.key], bytes: p.bytes, sha256: p.sha256 })], { type: /\.png$/i.test(p.key) ? 'image/png' : 'image/jpeg' }))); return TK_PIC.get(p.key); }
/** the pictures and the answers inside `root`; `after` runs once an answer is recorded */
function tkBind(root, items, after) {
  $$('[data-tkp]', root).forEach(b => { const [id, n] = b.dataset.tkp.split('|'), p = items.find(i => i.id === Number(id))?.pictures[n]; if (!p) return;
    tkPicUrl(p).then(u => { $('img', b).src = u; b.onclick = () => modal({ wide: true, title: p.caption || L('مكان السؤال', 'The place'), body: `<img alt="" src="${u}" style="max-width:100%;display:block;margin:auto">` }); }).catch(() => { b.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: L('الصورة ما اتفتحتش', 'The picture could not be opened') })); }); });
  $$('[data-tki]', root).forEach(w => { const t = $('[data-tkt]', w), all = $$('button', w), send = async (o, x) => { all.forEach(b => { b.disabled = true; });
      try { const sc = $('.tk-scope input:checked', w)?.value; await tkRpc('tk_answer', { p_item: Number(w.dataset.tki), p_option: o, p_text: x, ...(sc ? { p_scope: sc } : {}) }); await after(); } catch (e) { fail(tkWords(e)); } finally { all.forEach(b => { b.disabled = false; }); } };
    $$('[data-tko]', w).forEach(b => b.onclick = () => send(b.dataset.tko, t?.value.trim() || null));
    const s1 = $('[data-tks]', w); if (s1) s1.onclick = () => (t.value.trim() ? send(null, t.value.trim()) : toast(L('اكتب الإجابة', 'Write the answer'), true)); });
}
/** answers that differ from what the station went on with, and that are not in its work yet */
const tkUnused = items => items.filter(i => i.kind === 'question' && !i.blocks && i.answered_at && !i.seen_at && i.step && (i.answer_option !== i.recommended || i.answer_text));
function tkCard(j, sc, D) {
  const st = TK_ST[j.state], may = sc.works, dec = sc.decides, items = D.items.filter(i => i.job_id === j.id), open = items.filter(i => !i.answered_at && i.blocks), fs = D.files.filter(f => f.job_id === j.id), log = D.log.filter(l => l.job_id === j.id), rd = fs.filter(f => f.role === 'reading' && /\.html?$/i.test(f.path)).find(f => f.path.startsWith(`READING/${j.reading?.id}/`)), end = ['done', 'cancelled'].includes(j.state);
  const cor = (j.test ? sc.offer_test : sc.offer).corrected_model, C = j.model?.clashes, T = (j.package?.totals || j.model?.totals), b = (id, t, c = '') => `<button class="btn ${c}" data-tka="${id}">${t}</button>`, late = ['model_ready', 'drawings_ready'].includes(j.state) ? tkUnused(items) : [], go = [], wait = t => go.push(`<div class="msg wait" style="margin:0">${t}</div>`), head = L('مستنية رئيس الديتيلينج أو المدير.', 'Waiting for the head of Detailing or the manager.');
  if (may && !end) {
    if (j.state === 'reading_ready') { if (open.length) wait(`${L('رد على النقط المفتوحة الأول، وبعدها أكد القراية', 'Answer the open points first, then confirm the reading')} (${open.length})`); else go.push(b('confirm_reading', `✔ ${L('راجعت القراية، كمّل', 'I reviewed the reading, go on')}`, 'green')); }
    if (j.state === 'model_ready') { if (open.length) wait(`${L('رد على النقط المفتوحة الأول', 'Answer the open points first')} (${open.length})`); else if (dec) go.push(b('approve_model', `✔ ${j.request.deliver.stop_after === 'model' ? L('الموديل تمام، اعتمده', 'The model is right, approve it') : L('الموديل تمام، طلّع اللوحات', 'The model is right, make the drawings')}`, 'green')); else wait(head); }
    if (j.state === 'drawings_ready') { if (open.length) wait(`${L('رد على النقط المفتوحة الأول', 'Answer the open points first')} (${open.length})`); else if (dec) go.push(b('approve_drawings', `✔ ${L('اللوحات تمام، اعتمدها', 'The drawings are right, approve them')}`, 'green')); else wait(head); go.push(b('return_drawings', `↩ ${L('رجّع اللوحات بملاحظات', 'Return the drawings with comments')}`, 'ghost')); }
    if (late.length && !open.length) go.push(b('redo', `↻ ${L('اعمل الخطوة تاني بالإجابات', 'Make it again with the answers')}`));
    if (['model_ready', 'drawings_ready'].includes(j.state)) go.push(cor ? b('corrected_model', `⬆ ${L('ارفع الموديل المتعدل', 'Upload the corrected model')}`, 'ghost') : `<span class="muted">${L('رفع موديل متعدل لسه مش متاح في المحطة.', 'The station does not take a corrected model yet.')}</span>`);
    if (j.state === 'failed') go.push(b('retry', `↻ ${L('حاول تاني', 'Try again')}`)); go.push(b('cancel', `✕ ${L('إلغاء', 'Cancel')}`, 'ghost sm'));
  }
  return `<div class="panel wide" data-tkj="${j.id}" style="margin-top:12px"><h4>${esc(j.building || L('مبنى', 'Building'))} <span class="muted ltr">#${j.id}</span> <span class="pill ${st[0]}" data-tkst="${j.state}">${st[1]}</span></h4>
    ${j.state === 'cancelled' ? '' : tkSteps(tkAt(j).at, tkAt(j).end)}
    <div class="muted">${TK_LV[j.request.deliver?.stop_after] || ''} · ${j.request.source?.kind === 'design' ? L('الديزاين المعتمد 100%', 'The approved design, 100%') + (j.request.drawing?.source === 'design-data' ? ` + ${L('بيانات التصميم', 'design data')}` : '') : j.request.drawing?.source === 'design-data' ? L('بيانات التصميم مرفوعة', 'Uploaded design data') : L('أوتوكاد مرفوع', 'Uploaded AutoCAD')} <span class="ltr">Rev ${esc(j.request.drawing?.revision || '—')}</span> · ${L('بعته', 'Sent by')} ${esc(j.created_by_name || '')} · <span class="ltr" style="white-space:nowrap">${esc(dtL(j.created_at))}</span></div>
    ${j.state === 'running' ? `<div class="msg in">⏳ ${j.stage ? `<b>${TK_STAGE[j.stage] || esc(j.stage)}</b> ${j.stage_total ? `<span class="ltr">${j.stage_done || 0} / ${j.stage_total}</span> ` : ''}${tkBar(j)}${j.stage_text ? `<div class="muted">${esc(j.stage_text)}</div>` : ''}` : L('المحطة استلمت الشغلانة', 'The station took the job')}<div class="muted">${L('آخر خبر من المحطة', 'Last heard from the station')}: <span class="ltr" style="white-space:nowrap">${esc(dtL(j.updated_at))}</span></div></div>` : ''}
    ${j.state === 'queued' ? `<div class="msg wait">${j.request.drawing?.source === 'design-data' && !sc.reads_data ? `${L('المحطة الموجودة دلوقتي ما بتقراش بيانات التصميم، فالطلب هيستنى لحد ما تتحدث.', 'The present station does not read design data, so the request waits until it is updated.')} ` : ''}${log[0]?.what === 'station_silent' ? L('المحطة ما ردتش، والشغلانة رجعت للطابور.', 'The station stopped answering, and the job is back in the queue.') : `${L('مستنية المحطة تاخدها. الخطوة الجاية', 'Waiting for the station. Next step')}: ${TK_NEXT[j.resume]}.`}</div>` : ''}
    ${j.state === 'failed' ? `<div class="msg err"><b>${L('الشغل وقف', 'The work stopped')}</b><div class="ltr">${esc(j.error?.message || j.error?.code || '')}</div></div>` : ''}
    ${items.length ? `<div><b>${L('أسئلة ونقط من المحطة', 'Questions and points from the station')}</b><ul style="padding-inline-start:18px;margin:4px 0">${[...items].sort((a, c) => (!!a.answered_at - !!c.answered_at) || (c.blocks - a.blocks) || a.id - c.id).slice(0, 200).map(i => tkItem(i, may && !end, dec && !j.test)).join('')}</ul></div>` : ''}
    ${late.length ? `<div class="msg wait" data-tkl>${L('المحطة كملت بترشيحها، وبعدها الإجابة جت مختلفة. الإجابات دي لسه مش داخلة في الشغل اللي قدامك', 'The station went on with its suggestion, and the answer came out different. These answers are not in this work yet')}: <b>${late.length}</b></div>` : ''}
    ${T || j.model ? `<div class="tk-kpis">${T?.parts != null ? tkTile(L('القطع', 'Parts'), `<span class="num">${fmt(T.parts, 0)}</span>`) : ''}${T?.weight_kg != null ? tkTile(L('الوزن', 'Weight'), `<span class="num">${fmt(T.weight_kg / 1000, 2)} t</span>`) : ''}${T?.bolt_groups != null ? tkTile(L('مجموعات المسامير', 'Bolt groups'), `<span class="num">${fmt(T.bolt_groups, 0)}</span>`) : ''}${j.model ? `<div class="tk-kpi" data-tkc>${L('التعارض', 'Clashes')}: <b>${C?.checked === true ? fmt(C.count || 0, 0) : L('ما اتفحصش', 'not checked')}</b></div>` : ''}</div>` : ''}
    ${tkPackage(j, fs)}
    ${tkOk(L('القراية اتأكدت', 'Reading confirmed'), j.reading_ok)}${tkOk(L('الموديل اتعتمد', 'Model approved'), j.model_ok)}${tkOk(L('اللوحات اتعتمدت', 'Drawings approved'), j.package_ok)}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center">${rd ? `<button class="btn ghost" data-tkv="${rd.id}">🔎 ${L('افتح القراية', 'Open the reading')}</button>` : ''}${go.join('')}</div>
    ${fs.length ? `<details ${end ? 'open' : ''}><summary>${L('الملفات', 'Files')} (${fs.length})</summary>${tkFiles(fs)}</details>` : ''}
    <details><summary>${L('السجل', 'History')}</summary><ul>${log.filter(l => l.kind !== 'progress').slice(0, 60).map(l => `<li><span class="muted"><span class="ltr" style="white-space:nowrap">${esc(dtL(l.at))}</span></span> ${l.kind === 'action' ? `${esc(l.by_name || '')} ${TK_ACT[l.what] || esc(l.what)}${l.body.comment ? ': ' + esc(l.body.comment) : ''}${(l.body.items || []).map(x => `<div>• <b class="ltr">${esc(x.mark || '')}</b> ${esc(x.comment)}</div>`).join('')}` : l.what === 'claimed' ? L('المحطة استلمتها', 'taken by the station') : l.what === 'station_silent' ? L('المحطة ما ردتش 15 دقيقة', 'the station was silent for 15 minutes') : TK_ST[l.what]?.[1] || esc(l.what)}</li>`).join('')}</ul></details></div>`;
}
function tkReturn(j, done) {
  const row = () => `<div class="form-grid" data-tkr><div class="field"><label>${L('المارك أو رقم اللوحة', 'Mark or sheet')}</label><input class="ltr" data-m></div><div class="field"><label>${L('الملاحظة', 'Comment')}</label><input data-c></div></div>`;
  const m = modal({ wide: true, title: L('رجّع اللوحات بملاحظات', 'Return the drawings with comments'), body: `<div id="tk-rows">${row()}</div><button class="btn ghost sm" id="tk-more">+ ${L('ملاحظة تانية', 'Another comment')}</button>`, foot: `<button class="btn" id="tk-ret">↩ ${L('رجّعها للمحطة', 'Send back to the station')}</button>` });
  $('#tk-more', m.el).onclick = () => $('#tk-rows', m.el).insertAdjacentHTML('beforeend', row());
  if (typeof dnFill === 'function') dnFill(m.el, j, row);                    // the open notes of the Detailing page that name a mark or a sheet
  $('#tk-ret', m.el).onclick = async () => { const items = $$('[data-tkr]', m.el).map(r => ({ mark: $('[data-m]', r).value.trim(), comment: $('[data-c]', r).value.trim() })).filter(x => x.mark || x.comment); if (!items.length || items.some(x => !x.comment)) return toast(L('اكتب الملاحظة', 'Write the comment'), true); if (await done({ package: j.package.id, items })) m.close(); };
}
function tkCorrected(j, done) {
  const m = modal({ title: L('ارفع الموديل المتعدل', 'Upload the corrected model'), body: `<div class="msg wait">${L('فولدر الموديل كله من Tekla 2022 في ملف ZIP واحد. من بعدها نسختك هي الأصل، والمحطة مش هتعمل الموديل من الأول.', 'The whole model folder from Tekla 2022 in one ZIP. From then on your copy is the master, and the station does not model again.')}</div>
      <div class="field"><label>ZIP</label><input type="file" id="tk-z" accept=".zip"></div><div class="field"><label>${L('إيه اللي اتعدل؟', 'What was changed?')}</label><textarea id="tk-zc" rows="3"></textarea></div><span class="muted" id="tk-zu" role="status"></span>`, foot: `<button class="btn" id="tk-zo">⬆ ${L('ارفع وكمّل', 'Upload and go on')}</button>` });
  $('#tk-zo', m.el).onclick = async e => { const f = $('#tk-z', m.el).files[0], c = $('#tk-zc', m.el).value.trim(), b = e.currentTarget; if (!f || !/\.zip$/i.test(f.name)) return toast(L('اختار ملف ZIP', 'Choose a ZIP file'), true); if (!c) return toast(L('اكتب إيه اللي اتعدل', 'Write what was changed'), true);
    b.disabled = true; try { const x = await tkPut(j.id, f, f.name, t => { $('#tk-zu', m.el).textContent = '⏫ ' + t; }); if (await done({ file: x, comment: c })) m.close(); } catch (er) { fail(tkWords(er)); } finally { b.disabled = false; } };
}

// ---------- the page: a detailing job, or the test area
async function pageTekla(job, focus, host) {      // host: the panel inside the detailing page
  const my = ++TK.tick, live = () => my === TK.tick && $('#tk-page'), test = !job;
  if (host) host.innerHTML = '<div id="tk-page"></div><div id="tk-st"></div><div id="tk-new"></div><div id="tk-jobs"></div>';
  else { $('#page').innerHTML = `<div class="page-head" id="tk-page"><button class="btn ghost" id="tk-back">${L('رجوع للديتيلينج', 'Back to Detailing')}</button><h1>${test ? L('تجارب محطة Tekla', 'Tekla station tests') : `${L('موديل Tekla', 'Tekla model')} <span class="ltr">${esc(job.project_no)}</span>`}</h1></div>
    ${test ? '' : `<div class="muted">${esc(pname(job.project_no))} · <span class="ltr">Phase ${esc(job.phase || 1)} · Rev${esc(revS(job.rev))}</span> · ${esc(job.assignee_name || '')}</div>`}<div id="tk-st"></div><div id="tk-new"></div><div id="tk-jobs"></div>`;
  $('#tk-back').onclick = () => go('detail_work'); }
  let key = '', states = '', sources = null, design, formKey = '';
  const read = async () => {
    const sc = await tkRpc('tk_screen', { p_eng_job: job?.id ?? null }); if (sc.works && job && !sources) sources = await tkRpc('tk_sources', { p_eng_job: job.id });
    if (sc.works && job && design === undefined) design = await tkDesignFiles(job).catch(e => { console.warn('tekla design files', e); return null; });
    let q = S.sb.from('tk_jobs').select(TK_COLS).order('id', { ascending: false }).limit(40); q = test ? q.eq('test', true) : q.eq('eng_job', job.id); const { data: jobs, error } = await q; if (error) throw error;
    const ids = jobs.map(j => j.id), D = { items: [], files: [], log: [] };
    if (ids.length) [D.items, D.files, D.log] = await Promise.all([fetchAll(() => S.sb.from('tk_items').select('*').in('job_id', ids).order('id')), fetchAll(() => S.sb.from('tk_files').select('*').in('job_id', ids).order('created_at').order('path').order('id')), fetchAll(() => S.sb.from('tk_log').select('*').in('job_id', ids).neq('kind', 'progress').order('id', { ascending: false }))]);
    return { sc, jobs, D };
  };
  const paint = (x, force) => {
    const { sc, jobs, D } = x, s = sc.station, T = Object.keys(s?.tested || {});
    const busy = jobs.find(j => j.state === 'running'), asks = D.items.filter(i => i.kind === 'question' && !i.answered_at && !['done', 'cancelled', 'uploading'].includes(jobs.find(j => j.id === i.job_id)?.state)).length;
    $('#tk-st').innerHTML = `<div class="panel wide" style="margin:10px 0"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><b>🏗 ${L('محطة الديتيلنج (Tekla)', 'Detailing station (Tekla)')}</b>
      ${T.length ? `<span class="pill in">${L('متصلة', 'Connected')}</span>` : `<span class="pill gray" id="tk-off">${L('لسه مش متصلة', 'Not connected')}</span>`}
      ${s ? `${s.awake ? (busy ? `<span class="pill ret">${L('شغالة على طلب', 'Working on request')} <span class="ltr">#${busy.id}</span></span>` : '') : `<span class="pill out" id="tk-asleep">${L('مقفولة دلوقتي', 'Off now')}</span>`} <span class="muted">${esc(s.version || '')} · ${L('آخر خبر', 'last heard')}: <span class="ltr" style="white-space:nowrap">${esc(dtL(s.last_seen))}</span></span>` : `<span class="muted">${L('ما دخلتش على البرنامج ولا مرة.', 'It has never signed in.')}</span>`}</div>
      ${sc.works && typeof tqOpen === 'function' ? `<div><button class="btn ghost sm" id="tk-qs">❓ ${L('أسئلة المحطة', 'Questions of the station')}${asks ? ` <span class="pill out">${asks}</span>` : ''}</button></div>` : ''}
      ${s?.info?.waiting ? `<div class="muted">${esc(s.info.waiting)}</div>` : ''}
      ${s && !T.length ? `<div class="muted">${L('هتبقى متصلة بعد ما أول شغلانة تجربة تخلص بنجاح.', 'It counts as connected after the first test job succeeds.')}</div>` : ''}
      ${sc.admin ? `<div><label class="chk" style="display:flex;gap:8px;align-items:center;margin:4px 0"><input style="width:auto;flex:none;margin:0" type="checkbox" id="tk-on" ${sc.on ? 'checked' : ''}> ${L('افتح محطة Tekla لمشاريع الديتيلينج', 'Open the Tekla station for detailing projects')}</label></div>` : ''}</div>`;
    if (!test && !jobs.some(j => j.state !== 'uploading')) $('#tk-st').insertAdjacentHTML('beforeend', tkSteps(sources?.length || design ? 1 : 0));      // nothing sent yet: where the job stands
    if ($('#tk-qs')) $('#tk-qs').onclick = () => tqOpen(null, () => refresh(true).catch(fail));
    const c = $('#tk-on'); if (c) c.onchange = async () => { const { error } = await S.sb.from('app_settings').upsert({ key: 'tekla_station', value: c.checked, updated_at: new Date().toISOString() }); if (error) { c.checked = !c.checked; return fail(error); } refresh(true); };
    const fk = JSON.stringify([sc.offer, sc.offer_test, sc.reads_data, sc.offer_data, sc.offer_data_test, s?.tested, s?.capabilities, sc.on, sc.works, jobs.map(j => [j.id, j.state === 'done' || j.state === 'cancelled'])]), typing = [...($('#tk-new')?.querySelectorAll('input:not([type=checkbox]):not([type=radio])') || [])].some(i => i.value !== i.defaultValue);
    if (force || (fk !== formKey && !typing)) { formKey = fk; if (sc.works) tkForm($('#tk-new'), sc, { job, sources, up: design }, jobs, refresh); else $('#tk-new').innerHTML = `<div class="msg wait">${L('للعرض بس. البدء للديتيلر المستلم الشغلانة أو رئيس القسم.', 'View only. The assigned detailer or the head of the department starts it.')}</div>`; }
    const seen = new Set(), now = [], old = []; for (const j of jobs) { const k = test ? j.id : j.building; if (j.state === 'uploading') continue; if (seen.has(k) || (test && now.length >= 3)) old.push(j); else { seen.add(k); now.push(j); } }
    const B = $('#tk-jobs'); B.innerHTML = (now.length ? now.map(j => tkCard(j, sc, D)).join('') : `<div class="muted">${L('لسه مفيش طلبات.', 'No requests yet.')}</div>`) + (old.length ? `<details style="margin-top:12px"><summary>${L('طلبات أقدم', 'Older requests')} (${old.length})</summary>${old.map(j => tkCard(j, { ...sc, works: false }, D)).join('')}</details>` : '');
    if (focus) { $(`[data-tkj="${focus}"]`, B)?.scrollIntoView({ block: 'start' }); focus = null; }
    const file = id => D.files.find(f => f.id === id), run = (el, fn) => async () => { el.disabled = true; try { await fn(); } catch (e) { fail(tkWords(e)); } finally { el.disabled = false; } };
    $$('[data-tkg]', B).forEach(a => a.onclick = run(a, async () => { for (const id of a.dataset.tkg.split(',')) await tkSave(file(id)); }));
    $$('[data-tkf]', B).forEach(a => a.onclick = run(a, () => tkSave(file(a.dataset.tkf)))); $$('[data-tkv]', B).forEach(a => a.onclick = run(a, () => tkView(file(a.dataset.tkv))));
    tkBind(B, D.items, () => refresh(true));
    const act = async (j, a, p) => { try { await tkRpc('tk_act', { p_job: j.id, p_action: a, p }); await refresh(true); return true; } catch (e) { fail(e); await refresh(true); return false; } };
    $$('[data-tka]', B).forEach(b => { const j = jobs.find(q => q.id === Number(b.closest('[data-tkj]').dataset.tkj)), a = b.dataset.tka; b.onclick = async () => {
      if (a === 'return_drawings') return tkReturn(j, p => act(j, a, p)); if (a === 'corrected_model') return tkCorrected(j, p => act(j, a, p));
      const late = tkUnused(D.items.filter(i => i.job_id === j.id)).length ? L('\nخد بالك: فيه إجابات لسه مش داخلة في الشغل ده.', '\nNote: some answers are not in this work yet.') : '', ask = { redo: L('المحطة تعمل الخطوة تاني بإجاباتك؟ الموديل أو اللوحات اللي قدامك هيتعمل مكانها نسخة جديدة، والقديمة تفضل محفوظة.', 'Make the step again with your answers? A new version takes the place of this one, which stays on record.'), confirm_reading: L('أكدت إن اللي المحطة قرته مطابق للرسومات؟', 'Does the reading match the drawings?'), approve_model: L('تعتمد موديل Tekla ده؟', 'Approve this Tekla model?'), approve_drawings: L('تعتمد اللوحات والباكدج النهائي؟', 'Approve the drawings and the final package?'), cancel: L('تلغي الطلب ده؟ اللي اتعمل هيفضل محفوظ.', 'Cancel this request? What was made stays on record.') }[a];
      if (ask && !(await confirmBox(ask + (/^approve/.test(a) ? late : '')))) return; b.disabled = true; await act(j, a, { reading_id: j.reading?.id, model_id: j.model?.id, package: j.package?.id }); }; });
  };
  const refresh = async force => { const x = await read(); if (!live()) return; const k = JSON.stringify([x.sc, x.jobs, x.D]), st = JSON.stringify(x.jobs.map(j => [j.id, j.state])), typing = [...$$('#tk-jobs [data-tkt]')].some(i => i.value);
    if (force || (k !== key && (!typing || st !== states))) { key = k; states = st; const open = new Set($$('#tk-jobs [data-tkj]').flatMap(c => $$('details', c).map((d, i) => d.open && c.dataset.tkj + '|' + i))); paint(x, force); $$('#tk-jobs [data-tkj]').forEach(c => $$('details', c).forEach((d, i) => { if (open.has(c.dataset.tkj + '|' + i)) d.open = true; })); } };
  const loop = () => setTimeout(async () => { if (!live()) return; if (!document.hidden) await refresh().catch(e => console.warn('tekla', e)); loop(); }, 5000);
  try { await refresh(true); } catch (e) { if (live()) $('#tk-st').innerHTML = `<div class="msg err">${esc(tkWords(e).message)}</div>`; } if (live()) loop();
}
PAGES.tekla = { t: L('موديل Tekla', 'Tekla model'), ico: '🏗', g: 'eng', sub: 'detail_work', permAs: 'detail_work', r: async () => { const { job, focus } = S._tk || {}; if (!job) return S._tk?.test ? pageTekla(null, focus) : go('detail_work');
  const { data, error } = await S.sb.from('eng_jobs').select('*').eq('id', job).maybeSingle(); if (error) return fail(error); if (!data) { toast(L('الشغلانة دي مش موجودة', 'This job no longer exists'), true); return go('detail_work'); } return pageTekla(data, focus); } };
/** a request of a project opens inside the job's detailing page; the test area has its own page */
const tkGo = o => { S._tk = o; if (o.job && PAGES.detail_job) { S._dn = o.job; S._tkFocus = o.focus; return go('detail_job'); } go('tekla'); };
NOTICE_GO.tekla = n => { S.sb.from('tk_jobs').select('id,eng_job,test').eq('id', Number(n.ref)).maybeSingle().then(({ data }) => data && tkGo({ job: data.eng_job, test: data.test, focus: data.id })); return 'detail_work'; }; NOTICE_MOD.tekla = 'eng';
/** the buttons stay away until the manager opens the station; the manager sees them at once, to test */
async function tkFlag() { try { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'tekla_station').maybeSingle(); return data?.value === true || data?.value === 'true'; } catch (e) { return false; } }
{ const base = openJob; openJob = async function (j, stage) { await base(j, stage); if (stage !== 'detailing' || !j?.id || j.part === 'erec') return; const { bg, foot } = lastModal(); if (!foot || $('#oj-tk', foot) || !(isAdm() || await tkFlag()) || !foot.isConnected || $('#oj-tk', foot)) return;
    foot.insertAdjacentHTML('afterbegin', `<button class="btn" id="oj-tk">🏗 ${L('موديل Tekla', 'Tekla model')}</button>`); $('#oj-tk', foot).onclick = () => { bg.remove(); tkGo({ job: j.id }); }; }; }
{ const base = pageEngWork; pageEngWork = async function (stage, tab) { await base(stage, tab); if (stage !== 'detailing' || !(isAdm() || (isHead('detailing') && await tkFlag())) || $('#tk-area')) return;
    $('#page .page-head')?.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="tk-area">🧪 ${L('تجارب محطة Tekla', 'Tekla station tests')}</button>`); const b = $('#tk-area'); if (b) b.onclick = () => tkGo({ test: true }); }; }
