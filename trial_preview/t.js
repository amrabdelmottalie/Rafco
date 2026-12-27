const $=(s,r)=>(r||document).querySelector(s),$$=(s,r)=>[...(r||document).querySelectorAll(s)],L=(a,b)=>b,esc=s=>String(s??"").replace(/[&<>"]/g,c=>"&#"+c.charCodeAt(0)+";"),RF_URL=()=>"http://127.0.0.1:8765",rfDef=k=>({key:k,ar:k,en:k}),rfOpeningsKeep=()=>{};
function modal(o){const el=document.createElement("div");el.innerHTML=o.body;document.body.append(el);return{el,close(){el.remove()}}}
const RF_BKEYS = ['span', 'length', 'bays', 'eave', 'slope', 'roof_type', 'low_side', 'start', 'base', 'ewc', 'int_cols', 'braced_bays', 'purlin_sp', 'girt_sp', 'block', 'block_h', 'roof', 'wall'];
function rfPlain(f) {
  const o = { ...f }, s = k => String(o[k] ?? '').trim();
  if (s('roof_type')) o.roof_type = /mono|single|shed|lean|one[\s-]*slope/i.test(s('roof_type')) ? 'Mono' : /gable|double|dual|duo|pitch|two[\s-]*slope/i.test(s('roof_type')) ? 'Gable' : o.roof_type;
  if (s('low_side')) o.low_side = /^(r|s2)/i.test(s('low_side')) ? 'Right' : /^(l|s1)/i.test(s('low_side')) ? 'Left' : o.low_side;
  for (const k of ['span', 'length', 'eave']) { const m = s(k).match(/^([\d.]+)\s*(m|mm|meters?|metres?|م)\.?$/i); if (m) o[k] = String(/^mm$/i.test(m[2]) ? Number(m[1]) / 1000 : Number(m[1])); }
  { const v = s('slope'), n = v.match(/^([\d.]+)\s*%$/), r = v.match(/^([\d.]+)\s*(?:in|\/|:)\s*([\d.]+)$/i), d = v.match(/^([\d.]+)\s*(?:°|deg)/i), run = n ? 100 / n[1] : r ? r[2] / r[1] : d ? 1 / Math.tan(d[1] * Math.PI / 180) : 0; if (run > 0 && isFinite(run)) o.slope = '1:' + Math.round(run * 1000) / 1000; }
  if (s('bays')) o.bays = s('bays').replace(/(\d)\s*[x×*@]\s*(\d)/gi, '$1@$2').replace(/\s*(m|م)\b/gi, '').split(/\s*[,+;]\s*/).filter(Boolean).join(', ');
  return o;
}
const RF_PV_OWN = ['job', 'name', 'client', 'location'], RF_PV_LOADS = ['DL', 'COLL', 'LR', 'LR_purlin', 'V', 'exposure', 'enclosure', 'seismic', 'Ss', 'S1', 'site', 'R', 'Ie', 'Cd', 'drift', 'defl_roof', 'defl_wind', 'member_type', 'hr_grade', 'bu_grade', 'fdn', 'fdn_qa', 'fdn_depth', 'fdn_fc', 'fdn_fy', 'fdn_cover', 'fdn_types', 'fdn_ties'];
let RF_PV_MARK = Math.floor(Math.random() * 900);
/** The page draws NOTHING of a building whose block wall reaches the eave (it wants half a metre under it), and leaves its last drawing on the screen, which is its own sample.
 * A wall of full height is an ordinary building here, so the picture gets the highest wall it can draw. What is written in the program stays, and a line says so */
function rfPvFit(b, i, notes) {
  if (!/^y/i.test(String(b.block ?? '').trim())) return; b.block = 'Yes'; const h = Number(b.block_h), e = Number(b.eave), top = Number((e - 0.51).toFixed(3));
  if (h > 0 && top > 0 && h >= e - 0.5) { b.block_h = String(top); notes.push({ k: 'block_h', b: i, sent: String(h), shown: String(top) }); }
}
/** why the page would refuse to draw it: the same checks as its own, so that the reason stands on the screen in place of another building */
function rfPvWhy(sent) {
  const out = [], n = v => parseFloat(v), slope = v => { const m = String(v).match(/^([\d.]+)\s*[:/]\s*([\d.]+)$/), x = m ? m[1] / m[2] : n(v); return x < 1 ? x : 1 / x; };
  [sent.fields, ...(sent.buildings || []).map(b => ({ ...sent.fields, ...b }))].forEach((f, i) => { const bad = (k, w) => out.push({ k, b: i, sent: String(f[k] ?? ''), why: w }), has = k => String(f[k] ?? '').trim() !== '';
    for (const k of ['span', 'length', 'eave']) if (!(n(f[k]) > 0)) bad(k, L('لازم رقم أكبر من صفر', 'must be a number above zero'));
    if (has('slope') && !(slope(f.slope) > 0 && slope(f.slope) < 1)) bad('slope', L('لازم زي 1:20', 'must be like 1:20'));
    if (has('bays') && !(/^\d+$/.test(String(f.bays).trim()) ? Number(f.bays) > 0 : rfBays(f.bays).length && rfBays(f.bays).every(x => x > 0))) bad('bays', L('مش مكتوبة صح', 'not written correctly'));
    for (const k of ['purlin_sp', 'girt_sp']) if (has(k) && !(n(f[k]) >= 0.5)) bad(k, L('لازم 0.5 م أو أكتر', 'must be 0.5 m or more'));
    if (f.block === 'Yes' && has('block_h') && !(n(f.block_h) > 0 && n(f.block_h) < n(f.eave) - 0.5)) bad('block_h', L('لازم أقل من الإيف بنص متر', 'must be half a metre under the eave'));
    if (/^y/i.test(String(f.crane ?? ''))) for (const k of ['cr_cap', 'cr_level', 'cr_eout']) if (has(k) && !isFinite(n(f[k]))) bad(k, L('لازم رقم', 'must be a number')); });
  return out;
}
/** ours -> the message. The mark is a millionth of a metre on the height of the block wall: the page compares that box, and nothing is drawn differently */
function rfPvMsg(m, raw) {
  const all = (m.fields ? [m.fields, ...(m.buildings || [])] : m.buildings?.length ? m.buildings : [{}]).map(rfPlain), f = all[0], notes = [];
  all.forEach((b, i) => rfPvFit(b, i, notes));
  if (!raw) { for (const k of RF_PV_OWN) if (String(f[k] ?? '').trim() === '') f[k] = ' '; for (const k of RF_PV_LOADS) if (String(f[k] ?? '').trim() === '' && String(rfDef(k)?.default ?? '') !== '') f[k] = String(rfDef(k).default); }      // an empty box would keep the value of the last building
  RF_PV_MARK = RF_PV_MARK % 999 + 1; const h = Number(f.block_h), mark = Number(((String(f.block_h ?? '').trim() !== '' && isFinite(h) ? h : 3) + RF_PV_MARK * 1e-6).toFixed(6));
  return { mark, notes, msg: { ...m, fields: { ...f, block_h: String(mark) }, buildings: all.slice(1) } };
}
const rfPvSame = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** what changed in the page between two of its answers. rows = the side buildings as the program has them */
function rfPvDiff(last, d, rows) {
  const ch = (a, b) => Object.fromEntries(Object.entries(b || {}).filter(([k, v]) => v != null && rfTxt(v) !== rfTxt(a?.[k]))), out = { type: d.type }, f = ch(last.fields, d.fields), A = last.buildings || [], B = d.buildings || [];
  if (Object.keys(f).length) out.fields = f;
  if (Array.isArray(d.buildings) && !rfPvSame(A, B)) out.buildings = B.map((b, i) => (B.length >= A.length && A[i] && rows[i] ? { ...rows[i], ...ch(A[i], b) } : b));
  for (const k of ['openings', 'free']) if (d[k] && !rfPvSame(last[k], d[k])) out[k] = d[k];
  return Object.keys(out).length > 1 ? out : null;
}
/** which of the values that were sent does the page not show? Compared with its own answer, so a value can never stay behind without a word */
const RF_PV_SHOWN = [...RF_BKEYS.filter(k => !['start', 'block_h', 'roof', 'wall'].includes(k)), ...RF_PV_LOADS, 'wall_bracing', 'int_col_top'];
function rfPvMissed(sent, d) {
  const num = v => (/^-?[\d.]+$/.test(v) ? Number(v) : null), txt = v => String(v ?? '').trim(), slope = v => { const m = v.match(/^([\d.]+)\s*:\s*([\d.]+)$/); return m ? m[1] / m[2] : Number(v); };
  const same = (k, a, b) => (k === 'slope' ? Math.abs(slope(a) - slope(b)) < 1e-4 : k === 'roof_type' ? /^mono/i.test(a) === /^mono/i.test(b) : k === 'bays' && num(a) == null && num(b) == null ? String(rfBays(a)) === String(rfBays(b)) : num(a) != null && num(b) != null ? Math.abs(num(a) - num(b)) < 0.006 : a.toLowerCase().replace(/\s+/g, '') === b.toLowerCase().replace(/\s+/g, ''));
  const one = (s, e, main) => RF_PV_SHOWN.filter(k => (main || RF_BKEYS.includes(k)) && txt(s[k]) !== '' && e && e[k] !== undefined && !(k === 'low_side' && !/^mono/i.test(txt(s.roof_type))) && !same(k, txt(s[k]), txt(e[k]))).map(k => ({ k, sent: txt(s[k]), shown: txt(e[k]) }));
  return [sent.fields, ...(sent.buildings || [])].flatMap((s, i) => { const e = i ? d.buildings?.[i - 1] : d.fields; return e ? one(s, e, !i).map(x => ({ ...x, b: i })) : [{ k: 'building', sent: String(i + 1), shown: '', b: i }]; })
    .concat((sent.openings || []).length === (d.openings || []).length || !Array.isArray(d.openings) ? [] : [{ k: 'openings', sent: String((sent.openings || []).length), shown: String(d.openings.length), b: 0 }]);
}
/** the line above the preview, and the cover over it: the page starts on a sample, and a sample must never stand where the building should be */
function rfPvState(m, cur, d) {
  const el = $('#rf-pv-state', m.el), cover = $('#rf-pv-cover', m.el); if (!el) return; const sent = cur.msg, lr = x => `<bdi dir="ltr">${esc(x)}</bdi>`;
  const name = x => { const f = rfDef(x.k); return `${esc(f ? L(f.ar, f.en) : { building: L('مبنى', 'Building'), openings: L('عدد الفتحات', 'Openings') }[x.k] || x.k)}${x.b ? ` (${L('مبنى', 'building')} ${x.b + 1})` : ''}`; };
  const why = rfPvWhy(sent); if (!d || why.length) {      // with such a value it may answer all the same, and what it draws is not the building
    el.className = 'msg err'; if (cover) cover.textContent = L('المبنى ما اترسمش. السبب مكتوب فوق.', 'The building was not drawn. The reason is written above.');
    el.innerHTML = why.length ? `<b>${L('المعاينة ما قدرتش ترسم المبنى. صلّح دي', 'The preview could not draw the building. Correct this')}:</b> ${why.map(x => `${name(x)} ${lr(x.sent || '—')}: ${esc(x.why)}`).join(L('، ', ', '))}`
      : `<b>${L('المعاينة ما ردتش على البرنامج', 'The preview did not answer the program')}.</b> ${L('اتأكد إن محرك RAFCO-Frame شغال على الجهاز، واقفلها وافتحها تاني.', 'Check that the RAFCO-Frame engine runs on this PC, then close it and open it again.')}`; return; }
  cover?.remove(); const miss = rfPvMissed(sent, d), f = d.fields || {}, notes = cur.notes.map(x => `${name(x)}: ${L('المكتوب', 'written')} ${lr(x.sent)}، ${L('والمعاينة بترسمه', 'and the preview draws')} ${lr(x.shown)} ${L('لأنها مش بترسم بلوك واصل للإيف. المكتوب عندك ما اتغيرش', 'because it draws no block wall up to the eave. What you wrote is unchanged')}`);
  [sent.fields, ...(sent.buildings || [])].forEach((s, i) => { const e = i ? d.buildings?.[i - 1] : d.fields, cut = ['roof', 'wall'].filter(k => String(s[k] ?? '').trim() && e?.[k] != null && String(s[k]).trim() !== String(e[k]).trim()); if (cut.length === 2 && cut.every(k => /^(none|no)$/i.test(String(s[k]).trim()))) notes.push(`${L('مكتوب من غير كسوة، والمعاينة دايمًا بترسم كسوة', 'Written without cladding, and the preview always draws it')}${i ? ` (${L('مبنى', 'building')} ${i + 1})` : ''}`); else for (const k of cut) notes.push(`${name({ k, b: i })}: ${L('المكتوب', 'written')} ${lr(s[k])}، ${L('والمعاينة بترسم', 'and the preview draws')} ${lr(e[k])}`);
    const y = rfBays(s.bays), sum = y.reduce((a, b) => a + b, 0); if (!/^\d+$/.test(String(s.bays ?? '').trim()) && sum > 0 && Math.abs(sum - Number(s.length)) > 0.006) miss.push({ k: 'length', b: i, sent: String(s.length), shown: `${Number(sum.toFixed(3))} (${L('مجموع البواكي', 'sum of the bays')})` }); });
  el.className = miss.length ? 'msg err' : 'msg ok';
  el.innerHTML = (miss.length ? `<b>${L('المعاينة ما أخدتش القيم دي زي ما هي مكتوبة', 'The preview did not take these values as they are written')}:</b> ${miss.map(x => `${name(x)}: ${lr(x.sent)} ${L('والمعاينة بتعرض', 'but it shows')} ${lr(x.shown || '—')}`).join(L('، ', ', '))}`
    : `✔ ${L('المعاينة بتعرض المكتوب في البرنامج', 'The preview shows what is written in the program')}: ${lr(`${f.span} × ${f.length} × ${f.eave} m`)} · ${L('البواكي', 'bays')} ${lr(f.bays)} · ${L('الميل', 'slope')} ${lr(f.slope)} · ${/^mono/i.test(f.roof_type) ? L('ميل واحد', 'single slope') : L('جمالون', 'gable')}`)
    + notes.map(x => `<div class="muted">${x}.</div>`).join('');
}
/** The page is 1 MB and the engine writes it in one go: on some PCs the end of it is cut off (seen on the office PC, 27 Dec 2026, in more than half of the downloads), and the end is the part
 * that listens to us. So the program downloads it itself, tries again at once when it stalls, and keeps the whole page for this version of the engine */
const RF_PV_PAGE = { key: '', html: '', job: null };
const rfPvDb = (mode, fn) => new Promise((res, rej) => { const q = indexedDB.open('rafco-preview', 1); q.onupgradeneeded = () => q.result.createObjectStore('page'); q.onerror = () => rej(q.error);
  q.onsuccess = () => { const db = q.result, tx = db.transaction('page', mode), r = fn(tx.objectStore('page')); tx.oncomplete = () => { db.close(); res(r.result); }; tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); }; }; });
async function rfPvGet(url) {      // one download: given up when nothing more has come for a second
  const c = new AbortController(); let t; const wait = ms => { clearTimeout(t); t = setTimeout(() => c.abort(), ms); };
  try { wait(4000); const r = await fetch(url, { cache: 'no-store', signal: c.signal }); if (!r.ok || !r.body) return ''; const want = Number(r.headers.get('content-length')) || 0, rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { wait(1000); const x = await rd.read(); if (x.done) break; parts.push(x.value); got += x.value.length; }
    const html = await new Blob(parts).text(); return (!want || got >= want) && html.includes('rafco-frame-preview') && html.includes('</script>') ? html : '';
  } catch (e) { return ''; } finally { clearTimeout(t); }
}
function rfPvPage() {
  const url = RF_URL(); if (RF_PV_PAGE.job?.url === url) return RF_PV_PAGE.job.p;
  const p = (async () => {
    const h = await fetch(url + '/health', { cache: 'no-store' }).then(r => r.json()).catch(() => null), key = h?.version ? `${url}|${h.version}` : ''; if (key && RF_PV_PAGE.key === key) return RF_PV_PAGE.html;
    let html = ''; const kept = key ? await rfPvDb('readonly', s => s.get('last')).catch(() => null) : null; if (kept?.key === key && kept?.html) html = kept.html;
    for (let i = 0; i < 12 && !html; i++) html = (await Promise.all([0, 1, 2, 3].map(() => rfPvGet(url + '/preview3d')))).find(Boolean) || '';
    if (html && key) { RF_PV_PAGE.key = key; RF_PV_PAGE.html = html; if (kept?.key !== key) rfPvDb('readwrite', s => s.put({ key, html }, 'last')).catch(() => {}); }
    return html;
  })().finally(() => { RF_PV_PAGE.job = null; });
  RF_PV_PAGE.job = { url, p }; return p;
}
/** the page works out the engine's address from its own, and here it has none */
const rfPvText = html => { const u = JSON.stringify(RF_URL()).replace(/</g, '\\u003c'); return html.replace(/const ENG = \(location\.protocol[^\n]*/, () => `const ENG = ${u};`).replace(/location\.origin \+ '\/jobs\/'/g, () => "ENG + '/jobs/'"); };
function rfPreviewOpen(buildings, openings, on, raw) {
  // inside the app: the desktop shell sends window.open to the outside browser, where the form data cannot reach the page
  const src = raw || { type: 'rafco-frame-preview', fields: buildings[0] || {}, buildings: buildings.slice(1), ...(openings ? { openings } : {}) }, root = $('.rf'), plain = !['free', 'mezz'].includes(root?.dataset.mode);
  const cur = rfPvMsg(src, raw), old = new Set(); let last = null, rows = src.buildings || [], at = Date.now(), heard = 0;
  const m = modal({ wide: true, title: `🧊 ${L('معاينة 3D — RAFCO-Frame', '3D preview — RAFCO-Frame')}`, body: `<div class="msg in" id="rf-pv-state" role="status" style="margin-bottom:6px">${L('بنبعت أرقام المبنى للمعاينة…', 'Sending the building to the preview…')}</div><div class="rf-pv-w">${plain ? `<div id="rf-pv-cover">${L('بنحمّل المعاينة…', 'Loading the preview…')}</div>` : ''}<iframe id="rf-pv" class="rf-pv" ${plain ? '' : `src="${esc(RF_URL())}/preview3d"`} allow="clipboard-write *; fullscreen *"${plain ? ' sandbox="allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox"' : ''}></iframe></div>
    <div class="muted" style="margin-top:4px">${L('لو الشاشة فاضية: اتأكد إن المحرك شغال. وتقدر تاخد صورة من المعاينة (Win+Shift+S) وتلصقها في الكوتيشن.', 'If it stays empty, check that the engine is running. You can take a screenshot of the preview (Win+Shift+S) and paste it into the quotation.')}</div>` });
  m.el.classList.add('rf-pv-modal');
  const f = $('#rf-pv', m.el), send = () => { try { f.contentWindow.postMessage(cur.msg, '*'); } catch (e) { /* */ } };
  let host = false, tries = 0, late = 0; const silent = () => { clearTimeout(late); late = setTimeout(() => { if (!last && f.isConnected && plain) rfPvState(m, cur, null); }, 7000); };
  f.addEventListener('load', () => { if (!f.getAttribute('src')) return; if (host) { host = false; f.contentWindow.postMessage({ type: 'rf-preview-page', html: rfPvText(host_html) }, '*'); return; }
    [0, 600, 1500, 3000].forEach(t => setTimeout(() => { if (!last) send(); }, t)); silent(); });      // once it has answered, sending again would undo what is being changed there
  let host_html = ''; const direct = () => { if (!f.isConnected || heard) return; if (tries++ >= 12) return plain && rfPvState(m, cur, null); if (plain || tries > 1) f.src = `${RF_URL()}/preview3d`; setTimeout(direct, 4000); };      // the engine cuts the end of the page off: ask again
  if (!plain) { $('#rf-pv-state', m.el)?.remove(); direct(); }
  else rfPvPage().then(html => { if (!f.isConnected) return; if (!html) return direct(); host_html = html; host = true; f.src = 'rf_preview.html'; });
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-7, geo = d => ['span', 'length', 'eave'].every(k => cur.msg.fields[k] == null || Math.abs(Number(d.fields?.[k]) - Number(cur.msg.fields[k])) < 0.006);
  const ours = d => (d.fields?.block_h == null ? geo(d) : near(d.fields.block_h, cur.mark));
  const take = d => { if (d.buildings) rows = d.buildings; if (d.openings) rfOpeningsKeep(d); on?.fields?.(d); };
  const answer = d => {
    if (!last) {
      if (!ours(d)) return heard < 6 ? send() : 0;      // its sample: it can read now, so no waiting for the rest of the page
      last = d; if (plain) rfPvState(m, cur, d); if (Date.now() - at < 3500) return; last = { ...cur.msg, fields: { ...cur.msg.fields, ...(d.fields?.roof != null ? { roof: d.fields.roof, wall: d.fields.wall } : {}) }, openings: cur.msg.openings || [] };      // it could not read our values at first: somebody put them right there
    }
    const x = rfPvDiff(last, d, rows); last = d; if (x) { $('#rf-pv-state', m.el)?.remove(); take(x); }      // changed there: the line spoke of the opening
  };
  // N13: what is changed inside the preview comes back to the form (engine sends rafco-frame-fields / -job / -close)
  let origin = ''; try { origin = new URL(RF_URL()).origin; } catch (e) { /* */ }
  const lis = ev => { if (ev.source !== f.contentWindow || (origin && ev.origin !== (plain ? 'null' : origin))) return; const d = ev.data || {}; if (!heard++) at = Date.now();
    if (d.type === 'rafco-frame-fields') answer(d);
    else if (d.type === 'rafco-frame-job' && d.id) { if (!last || (root?._ctx?.design && Date.now() - at < 6000)) old.add(d.id); if (!old.has(d.id)) on?.job?.(d); }      // on opening it shows its last design again: that is not a design of this building
    else if (d.type === 'rafco-frame-close') m.close(); };
  window.addEventListener('message', lis);
  const obs = new MutationObserver(() => { if (!document.body.contains(f)) { window.removeEventListener('message', lis); obs.disconnect(); } }); obs.observe(document.body, { childList: true, subtree: true });
}
function rfBays(t) {
  const out = []; for (const part of String(t || '').split(/[+,]/)) { const p = part.trim(); if (!p) continue;
    const m = p.match(/^(\d+)\s*@\s*([\d.]+)$/); if (m) { for (let i = 0; i < +m[1]; i++) out.push(+m[2]); } else if (isFinite(+p) && +p > 0) out.push(+p); else return []; }
  return out;
}

const Q={DL:"0.15",COLL:"0.3",LR:"0.6",V:"46.1",exposure:"C",enclosure:"Enclosed",name:"TRIAL",job:"T1",rev:"00"};
const A={...Q,building:"B01",span:"15",length:"115.8",bays:"7.85, 13@7.7, 7.85",eave:"7",roof_type:"Single slope",slope:"1:20",ewc:"5, 10",braced_bays:"2, 8, 14",roof:"none",wall:"none"};
const B={...Q,building:"B02",span:"29.8",length:"85",bays:"7.85, 9@7.7, 7.85",eave:"7",roof_type:"Gable",slope:"1:20",int_cols:"14.9",ewc:"5, 9.9, 19.9, 24.8",braced_bays:"1, 6, 11",roof:"none",wall:"none",block:"Yes",block_h:"7"};
const C={a:A,b:B,c:{...B,slope:"5%",low_side:"S2",roof_type:"mono-pitch"},d:{...B,bays:"7.7, -3"},e:{...B,length:"84.35"}};
const k=new URLSearchParams(location.search).get("c")||"a",t0=Date.now(),log=document.createElement("pre");log.id="log";log.style="margin:0;height:90px;overflow:auto";document.body.append(log);const say=x=>log.textContent+=(Date.now()-t0)+" "+x+"\n";
addEventListener("securitypolicyviolation",e=>say("CSP "+e.violatedDirective+" "+e.blockedURI));addEventListener("error",e=>say("ERR "+e.message));
rfPvPage().then(h=>say("PAGE "+h.length));rfPreviewOpen([C[k]],[],{fields:d=>say("BACK "+JSON.stringify(d).slice(0,400))});
let was="";setInterval(()=>{const x=($("#rf-pv-state")?.textContent||"-")+" | cover="+!!$("#rf-pv-cover");if(x!==was)say("STATE "+(was=x))},100);
