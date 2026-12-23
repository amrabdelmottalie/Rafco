/* RAFCO ERP — Chat, notices, alerts — chat threads, mentions, notice routing, module alerts, expiry scan
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from flow.js ──
function startInbox() {
  S.sb.from('app_settings').select('key,value').in('key', ['test_mode', 'drive_on']).then(({ data }) => { const g = k => (data || []).find(x => x.key === k);
    S.testMode = g('test_mode') ? g('test_mode').value !== false : true; S.driveOn = !!(g('drive_on') && g('drive_on').value === true); }); refreshInbox(true); clearInterval(inboxTimer); inboxTimer = setInterval(() => refreshInbox(false), 60000); }

// ── from r4a.js ──
// 2.24: a department head also gets what is sent to his department's role (QC manager → 'qa', factory manager → 'fabrication', …)
const HEAD_ROLE = { qa: 'qa', fabrication: 'fabrication', store: 'storekeeper', accounts: 'accountant', procurement: 'procurement', installation: 'installation', hr: 'hr', fleet: 'fleet', design: 'engineering', detailing: 'engineering', estimation: 'engineering', sales: 'sales' };
const myTargets = () => { const p = ME(); return ['all', p.role, p.dept ? 'dept:' + p.dept : null, p.role === 'dept_head' && p.dept ? HEAD_ROLE[p.dept] : null, 'user:' + (S.user?.id || ''), p.role === 'admin' ? 'ceo' : null].filter(Boolean); };
const NOTICE_MOD = { qa: 'qa', mnt: 'mnt', fleet: 'fleet', hr_abs: 'hr', hr: 'hr', custody: 'store', payroll: 'hr', dues: 'inst', proc: 'proc', acc: 'acc', store: 'store', inst: 'inst', fab: 'fab', pm: 'pm', ceo: 'pm' };

// ── from r5.js ──
Object.assign(NOTICE_MOD, { fab_ship: 'fab', store_ship: 'store', inst_ship: 'inst' });
const maHash = t => { let h = 0; for (const c of String(t)) h = (h * 31 + c.charCodeAt(0)) | 0; return h.toString(36); };
const maHidden = () => { try { return new Set(JSON.parse(localStorage.getItem('ma_hide_' + (S.user?.id || '')) || '[]')); } catch (e) { return new Set(); } };
const maSave = s => { try { localStorage.setItem('ma_hide_' + (S.user?.id || ''), JSON.stringify([...s].slice(-300))); } catch (e) { /* */ } };
async function modAlerts() {
  const g = PAGES[S.page]?.g, page = $('#page'); if (!g || !page) return; $$('.malerts', page).forEach(x => x.remove());
  const tok = S._maTok = {};   // 2.16: two quick calls showed every banner twice — only the latest call draws
  const q = async fn => { try { return await fn(); } catch (e) { return []; } }, out = [];
  const st = { fab: isProd() ? ['requested'] : [], store: isStore() ? ['prod_ok'] : [], fleet: isFleet() ? ['store_ok', 'fleet'] : [] }[g] || [];
  if (st.length) { const trs = await q(() => fetchAll(() => S.sb.from('transport_requests').select('id,tr_no,project_no,status,item_ids,weight_kg,destination,needed_date,vehicle_plan,vtype').in('status', st).order('id')));
    const verb = { fab: L('مدير المشروع عايز يشحن — مطلوب موافقتك', 'the PM wants to ship — your approval is needed'), store: L('الإنتاج وافق — راجع التحميلة وحدد العربيات', 'production approved — review the load and choose the vehicles'), fleet: L('مطلوب عربيات وسواقين', 'vehicles and drivers needed') }[g];
    trs.forEach(t => out.push({ txt: `🚚 <b class="ltr">${esc(t.tr_no || '')}</b> — ${esc(t.project_no)} ${esc(pname(t.project_no))} — ${fmt((t.item_ids || []).length)} ${L('قطعة', 'pcs')} / ${fmt(nz(t.weight_kg) / 1000, 2)} t → ${esc(t.destination || '')}${g === 'fleet' && vplanTxt(t) ? ' — ' + esc(vplanTxt(t)) : ''} <span class="muted">${verb}</span>`, btn: L('افتح', 'Open'), fn: () => openTrip(t.id) })); }
  if ((g === 'hr' && (can.hr() || isCEO())) || (g === 'fleet' && isFleet())) { const ex = (await q(() => collectExpiries())).filter(x => (g === 'hr' ? x.area === 'hr' : x.area === 'fleet') && x.days <= 30);
    if (ex.length) out.push({ txt: `🪪 <b>${ex.length}</b> ${L('وثيقة منتهية أو بتنتهي خلال 30 يوم', 'documents expired or expiring within 30 days')} — ${ex.slice(0, 3).map(x => esc(`${x.who}: ${x.doc}`)).join('، ')}${ex.length > 3 ? '…' : ''}`, btn: L('التفاصيل', 'Details'), fn: () => go(g === 'hr' ? 'hr_alerts' : 'fleet_alerts'), cls: 'warn' }); }
  for (const h of MOD_ALERT_HOOKS) { try { await h(g, out, q); } catch (e) { console.warn(e); } }
  if (tok !== S._maTok || !out.length || !$('#page') || PAGES[S.page]?.g !== g) return;
  $$('.malerts', page).forEach(x => x.remove());
  // 2.24: every banner can be closed (✕). A notice is marked done; a computed alert is hidden for this person until it changes.
  const hid = maHidden(), keyOf = a => a.nid ? 'n' + a.nid : 'a' + maHash(a.txt);
  const show = out.filter(a => a.nid || !hid.has(keyOf(a)));
  if (!show.length) return;
  page.insertAdjacentHTML('afterbegin', `<div class="malerts">${show.map((a, i) => `<div class="malert ${a.cls || ''}"><div>${a.txt}</div><div class="ma-btns">${a.btn ? `<button class="btn sm ${a.cls ? 'ghost' : 'green'}" data-ma="${i}">${a.btn}</button>` : ''}<button class="ma-x" data-mx="${i}" title="${L('اقفل التنبيه', 'Close this alert')}">✕</button></div></div>`).join('')}</div>`);
  $$('[data-ma]', page).forEach(b => b.onclick = () => show[Number(b.dataset.ma)].fn());
  $$('[data-mx]', page).forEach(b => b.onclick = async () => { const a = show[Number(b.dataset.mx)]; b.closest('.malert')?.remove();
    if (a.nid) { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', a.nid); refreshInbox(); }
    else { hid.add(keyOf(a)); maSave(hid); } });
}
async function runExpiryScan() {
  const st = await expStages(), list = await collectExpiries(); if (!list.length) return;
  const stage = d => d < 0 ? 'expired' : [...st].sort((a, b) => a - b).find(s => d <= s);
  const keyed = list.map(x => ({ ...x, stg: stage(x.days) })).filter(x => x.stg != null).map(x => ({ ...x, key: `${x.type}:${x.id}:${x.field}:${x.date}:${x.stg}` }));
  const have = new Set(); for (let i = 0; i < keyed.length; i += 150) (await fetchAll(() => S.sb.from('expiry_alerts_sent').select('key').in('key', keyed.slice(i, i + 150).map(x => x.key))).catch(() => [])).forEach(r => have.add(r.key));
  const fresh = keyed.filter(x => !have.has(x.key)); if (!fresh.length) return;
  const { error } = await S.sb.from('expiry_alerts_sent').insert(fresh.map(x => ({ key: x.key }))); if (error) return;      // another user sent them already
  for (const x of fresh) await notify(x.area === 'fleet' ? ['fleet', 'ceo'] : ['hr', 'ceo'], `🪪 ${x.who}: ${x.doc} ${x.days < 0 ? L('منتهية من', 'expired on') : L('بتنتهي', 'expires')} ${x.date}${x.days >= 0 ? ` (${x.days} ${L('يوم', 'days')})` : ''}`, { kind: x.area === 'fleet' ? 'fleet_exp' : 'hr', ref: x.page });
  refreshInbox();
}
Object.assign(NOTICE_MOD, { fleet_exp: 'fleet' });

// ── from r5b.js ──
Object.assign(NOTICE_MOD, { inst_site: 'inst', inst_att: 'inst' });

// ── from r6.js ──
const hrRole = () => (typeof can.hr === 'function' ? can.hr() : hasRole('hr'));
const CHAT = { t: null, ctx: null, timer: null, last: 0, files: {} };
async function addChat(type, id, title, pno, to) {
  const bg = lastModal().bg, h = bg && $('.modal-h', bg); if (!h || $('.chat-btn', h)) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost sm chat-btn';
  b.innerHTML = `💬<span class="cb-l"> ${L('محادثة', 'Chat')}</span><span class="cb-n"></span>`;
  h.insertBefore(b, $('.x', h)); b.onclick = () => openChat({ type, id, title, pno, to });
  try { const { data: t } = await S.sb.from('chat_threads').select('id').eq('ref_type', type).eq('ref_id', String(id)).maybeSingle();
    if (t) { const n = (await chatUnread([t.id]))[t.id]; if (n) $('.cb-n', b).textContent = n; } } catch (e) { /* no chat yet */ }
}
function chatInline(el, type, id, title, pno, to) {
  if (!el || $('.chat-inline', el)) return;
  el.insertAdjacentHTML('afterbegin', `<div class="chat-inline"><button class="btn ghost sm">💬 ${esc(title)}</button></div>`);
  $('.chat-inline button', el).onclick = () => openChat({ type, id, title, pno, to });
}
Object.assign(NOTICE_MOD, { missing: 'pm', missing_i: 'inst', chat: 'pm', receipt: 'acc', site_unpaid: 'inst', site_late: 'hr', ld_hr: 'hr', mnt_fix: 'fab', mnt_bd: 'mnt' });

// ── from r8.js ──
Object.assign(NOTICE_MOD, { rfq_s: 'sales', rfq_e: 'eng', rfq_c: 'sales' });

// ── from r9.js ──
Object.assign(NOTICE_MOD, { matreq_s: 'store', matreq_f: 'fab', remnant: 'store', sitereq: 'inst' });

// ── from r11.js ──
NOTICE_MOD.po = 'proc';

// ── from r12.js ──
NOTICE_MOD.po_sub = 'pm';
Object.assign(NOTICE_MOD, { subcon: 'proc', subcon_pay: 'proc' });

// ── from r13.js ──
const ROLE_MOD = { hr: 'hr', accountant: 'acc', procurement: 'proc', storekeeper: 'store', installation: 'inst', fabrication: 'fab', pm: 'pm', sales: 'sales', engineering: 'eng', fleet: 'fleet', maintenance: 'mnt', qa: 'qa' };
const DEPT_MOD = { design: 'eng', detailing: 'eng', qa: 'qa', fleet: 'fleet', maintenance: 'mnt', procurement: 'proc', store: 'store', installation: 'inst', fabrication: 'fab', accounts: 'acc', hr: 'hr', sales: 'sales', pm: 'pm' };
const NOTICE_KIND_FIRST = { cc_new: 'acc', cust: 'cust', cc_sum: 'pc', cc_alloc: 'pc', cc_budget: 'pc' };
function noticeMod(n) {
  const t = String(n.target || '');
  if (NOTICE_KIND_FIRST[n.kind]) return NOTICE_KIND_FIRST[n.kind];   // 2.16: these always open their own module
  if (t.startsWith('dept:') && DEPT_MOD[t.slice(5)]) return DEPT_MOD[t.slice(5)];
  if (ROLE_MOD[t]) return ROLE_MOD[t];
  return NOTICE_MOD[n.kind] || 'pm';
}
const NOTICE_OPEN = {
  sitereq: async n => { const { data } = await S.sb.from('site_requests').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) { await go(SR_PAGE()); return openSiteReq(data); } },
  subcon: async n => { if (!n.ref) return go('subcon'); const { data } = await S.sb.from('subcon_requests').select('*').eq('id', Number(n.ref)).maybeSingle(); if (data) { if (PAGES.subcon && (can.proc?.() || isCEO())) await go('subcon'); return openSubcon(data); } },
  variation: async n => openProject(n.project_no, 'var'),
  chat_m: async n => chatJump(n.ref),
};
const isProcU = () => isCEO() || hasR(['procurement']) || (typeof isHead === 'function' && isHead('procurement'));
const SR_PAGE = () => { const r = ME().role; return hasR(['storekeeper']) ? 'store_sitereq' : hasR(['procurement']) ? 'proc_sitereq' : hasR(['installation']) ? 'inst_sitereq' : hasR(['pm']) ? 'pm_sitereq' : (PAGES[S.page]?.g === 'inst' ? 'inst_sitereq' : 'pm_sitereq'); };
async function chatPeople() { if (!S._cppl || Date.now() - (S._cpplAt || 0) > 300000) { const { data } = await S.sb.rpc('chat_people'); S._cppl = (data || []).filter(p => p.id !== S.user?.id); S._cpplAt = Date.now(); } return S._cppl; }
const CHAT_OPENERS = {
  po: id => openPo(Number(id)), subcon: async id => { const { data } = await S.sb.from('subcon_requests').select('*').eq('id', Number(id)).maybeSingle(); if (data) openSubcon(data); },
  sitereq: async id => { const { data } = await S.sb.from('site_requests').select('*').eq('id', Number(id)).maybeSingle(); if (data) openSiteReq(data); },
  missing: id => typeof openMissing === 'function' && openMissing(Number(id)), dues: id => typeof openDues === 'function' && openDues(Number(id)), machine: id => typeof machinePage === 'function' && machinePage(Number(id)) };
async function chatJump(ref) {
  const [type, id, tid] = String(ref || '').split('|'); const { data: t } = tid ? await S.sb.from('chat_threads').select('*').eq('id', Number(tid)).maybeSingle() : { data: null };
  try { if (CHAT_OPENERS[type]) await CHAT_OPENERS[type](id); else if (t?.project_no && S.projects.some(p => p.project_no === t.project_no)) await openProject(t.project_no); } catch (e) { console.warn(e); }
  openChat({ type, id, title: t?.title || '', pno: t?.project_no || null });
}
const POPQ = { shown: new Set(), busy: false };
async function mentionPopups() {
  if (!S.user?.id || POPQ.busy || $('.mpop-bg')) return;
  const { data } = await S.sb.from('notices').select('*').eq('target', 'user:' + S.user.id).eq('kind', 'chat_m').eq('done', false).order('id').limit(20);
  const ns = (data || []).filter(n => !POPQ.shown.has(n.id)); if (!ns.length) return;
  POPQ.busy = true; const n = ns[0]; POPQ.shown.add(n.id);
  const [type, id, tid, mid] = String(n.ref || '').split('|');
  const [{ data: t }, { data: msg }] = await Promise.all([S.sb.from('chat_threads').select('*').eq('id', Number(tid)).maybeSingle(), S.sb.from('chat_messages').select('*').eq('id', Number(mid)).maybeSingle()]);
  const bg = document.createElement('div'); bg.className = 'mpop-bg'; document.body.appendChild(bg);
  bg.innerHTML = `<div class="mpop"><div class="mp-h">💬 ${L('رسالة ليك', 'A message for you')} — <b>${esc(msg?.by_name || n.created_by_name || '')}</b><span class="muted"> · ${esc(dtShort(n.created_at))}</span>${ns.length > 1 ? `<span class="pill out">+${ns.length - 1}</span>` : ''}</div>
    <div class="mp-ctx">🔗 ${esc(t?.title || type)}${t?.project_no ? ` — <b class="ltr">${esc(t.project_no)}</b> ${esc(pname(t.project_no))}` : ''}</div>
    <div class="mp-b">${esc(msg?.body || n.msg)}${(msg?.files || []).length ? `<div>${msg.files.map(f => `📎 ${esc(f.name)}`).join(' ')}</div>` : ''}</div>
    <div class="mp-f"><button class="btn ghost" id="mp-ok">✔ ${L('تمام، اتقرت', 'OK, read')}</button><button class="btn green" id="mp-go">↗ ${L('افتح الموضوع ورد', 'Open & reply')}</button></div></div>`;
  const done = async () => { await S.sb.from('notices').update({ done: true, done_by_name: myName(), done_at: new Date().toISOString(), shown: true }).eq('id', n.id); bg.remove(); POPQ.busy = false; refreshInbox(); setTimeout(mentionPopups, 300); };
  $('#mp-ok', bg).onclick = done; $('#mp-go', bg).onclick = async () => { await done(); chatJump(n.ref); };
  try { navigator.vibrate?.(200); } catch (e) { /* */ }
}
{ const base = startInbox; startInbox = function () { base(); clearInterval(S._mpT); S._mpT = setInterval(() => mentionPopups().catch(() => {}), 15000); setTimeout(() => mentionPopups().catch(() => {}), 2500);
    try { S._mpCh?.unsubscribe(); S._mpCh = S.sb.channel('mpop-' + S.user.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices', filter: `target=eq.user:${S.user.id}` }, () => setTimeout(() => mentionPopups().catch(() => {}), 400)).subscribe(); } catch (e) { console.warn(e); } }; }
Object.assign(NOTICE_MOD, { variation: 'pm' });
{ const base = startInbox; startInbox = function () { base(); clearInterval(S._mlT);
    const bg = async () => { if (S.page === 'mail' || document.hidden) return; try { const { data } = await S.sb.from('mail_fstate').select('folder').eq('user_id', S.user.id).limit(1); if (!(data || []).length) return; await mailCall('sync', { folder: 'INBOX' }); mlBadge(); } catch (e) { /* not linked / offline */ } };
    S._mlT = setInterval(bg, 90000); setTimeout(bg, 8000); }; }
