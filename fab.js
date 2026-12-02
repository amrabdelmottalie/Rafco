/* RAFCO ERP — Fabrication — fab work, machines
   One place for this module (collected from the old layered files in the 2026-12 cleanup).
   Later blocks that start with "const base = X" add to the version just above them. */
'use strict';

// ── from ops.js ──
async function pageFabWork() {
  $('#page').innerHTML = `<div class="page-head"><h1>${L('التصنيع', 'Fabrication')}</h1></div><div id="fw"></div>`;
  await pickProject($('#fw'), async () => { const its = await fetchAll(() => S.sb.from('fab_items').select('project_no').eq('approved', true).in('kind', ['assembly', 'part']));
    return [...new Set(its.map(i => i.project_no))].map(c => ({ code: c, name: pname(c) })); }, fabProject, S._pick);
}

// ── from r6.js ──
async function pageFabMachines() {
  const ms = await fetchAll(() => S.sb.from('machines').select('*').eq('active', true).eq('kind', 'machine').order('code')).catch(() => []);
  $('#page').innerHTML = `<div class="page-head"><h1>🏭 ${L('الماكينات', 'Machines')}</h1></div><p class="muted">${L('عرض وبلاغ أعطال بس — التصليح من الصيانة، وبعد ما يقولوا "اتصلحت" بتأكد هنا.', 'View and report only — maintenance repairs; after they mark it fixed you confirm here.')}</p><div id="fm-g"></div>`;
  grid($('#fm-g'), { rows: ms, footer: false, onRow: x => fabMachine(x.id), cols: [{ key: 'code', label: L('الكود', 'Code'), f: x => `<b class="ltr">${esc(x.code || '')}</b>` }, { key: 'name', label: L('الماكينة', 'Machine') }, { key: 'location', label: L('المكان', 'Location') },
    { key: 'status', label: L('الحالة', 'Status'), f: x => `<span class="pill ${MC_ST[x.status]?.[1] || 'gray'}">${esc(MC_ST[x.status]?.[0] || x.status)}</span>${x.fix_pending ? ` <span class="pill warn">🔧 ${L('اتصلحت — أكّد', 'Fixed — confirm')}</span>` : ''}` }] });
}
async function fabMachine(id) {
  const { mc, evs } = await mcData(id), u = mcUptime(mc, evs), open = ['partial', 'down', 'stopped'].includes(mc.status), fab = isProd();
  const m = modal({ wide: true, title: `🏭 ${mc.code} — ${mc.name}`, body: `<div><span class="pill ${MC_ST[mc.status]?.[1] || 'gray'}">${esc(MC_ST[mc.status]?.[0] || mc.status)}</span>${mc.fix_pending ? ` <span class="pill warn">🔧 ${L('الصيانة بتقول اتصلحت — مستنية تأكيدك', 'Maintenance says it is fixed — waiting for your confirmation')}</span>` : ''}</div>${mcStats(u)}${mcTimeline(u)}${mcEvents(evs)}`,
    foot: fab ? `${!open ? `<button class="btn red" id="fm-rep">⚠ ${L('بلاغ عطل', 'Report a breakdown')}</button>` : ''}${mc.fix_pending ? `<button class="btn red" id="fm-no">✖ ${L('لسه فيها عطل', 'Still faulty')}</button><button class="btn green" id="fm-ok">✔ ${L('أكّد التصليح', 'Confirm the fix')}</button>` : ''}` : '' });
  addChat('machine', id, `🏭 ${mc.code} — ${mc.name}`, null, ['maintenance', 'dept:maintenance', 'fabrication']);
  if ($('#fm-rep', m.el)) $('#fm-rep', m.el).onclick = () => { const f = modal({ title: `⚠ ${L('بلاغ عطل', 'Breakdown report')} — ${mc.code}`, body: `<div class="form-grid"><div class="field"><label>${L('الحالة', 'Status')}</label><select id="br-s"><option value="partial">${L('شغالة جزئياً', 'Partly working')}</option><option value="stopped">${L('واقفة', 'Stopped')}</option></select></div>
      <div class="field span2"><label>${L('وصف العطل *', 'Description *')}</label><textarea id="br-d" rows="3"></textarea></div></div>`, foot: `<button class="btn red" id="br-ok">⚠ ${L('بلّغ الصيانة', 'Report to maintenance')}</button>` });
    $('#br-ok', f.el).onclick = async () => { const st = $('#br-s', f.el).value, ds = $('#br-d', f.el).value.trim(); if (!ds) return toast(L('اكتب وصف العطل', 'Describe the fault'), true);
      await S.sb.from('machine_events').insert({ machine_id: id, kind: 'report', status: st, descr: ds, by_name: myName() });
      await S.sb.from('machines').update({ status: st === 'stopped' ? 'down' : 'partial', down_since: new Date().toISOString(), fix_pending: false }).eq('id', id);
      await S.sb.from('machine_logs').insert({ machine_id: id, kind: 'breakdown', comment: ds, status_after: st === 'stopped' ? 'down' : 'partial', by_name: myName() });
      await S.sb.from('custody_items').update({ condition: 'needs_repair' }).eq('machine_id', id);
      await notify(['maintenance', 'dept:maintenance'], `⚠ ${mc.code} ${mc.name}: ${st === 'stopped' ? L('واقفة', 'stopped') : L('شغالة جزئياً', 'partly working')} — ${ds}`, { kind: 'mnt_bd', ref: id });
      f.close(); m.close(); toast(L('اتبلغت الصيانة ✔', 'Maintenance notified ✔')); refreshInbox(); fabMachine(id); }; };
  if ($('#fm-ok', m.el)) $('#fm-ok', m.el).onclick = async () => {
    await S.sb.from('machine_events').insert({ machine_id: id, kind: 'confirmed', by_name: myName() });
    await S.sb.from('machines').update({ status: 'working', fix_pending: false, down_since: null }).eq('id', id); await S.sb.from('custody_items').update({ condition: 'good' }).eq('machine_id', id);
    await notify(['maintenance', 'dept:maintenance'], `✔ ${mc.code} ${mc.name}: ${L('التصنيع أكد التصليح', 'fabrication confirmed the fix')}`, { kind: 'mnt_bd', ref: id }); m.close(); refreshInbox(); fabMachine(id); };
  if ($('#fm-no', m.el)) $('#fm-no', m.el).onclick = async () => { const n = await prompt2(L('إيه اللي لسه فيها؟', 'What is still wrong?'), ''); if (!n) return;
    const last = evs.filter(e => e.kind === 'report').pop();
    await S.sb.from('machine_events').insert({ machine_id: id, kind: 'reopen', status: last?.status || 'stopped', descr: n, by_name: myName() }); await S.sb.from('machines').update({ fix_pending: false }).eq('id', id);
    await notify(['maintenance', 'dept:maintenance'], `✖ ${mc.code} ${mc.name}: ${L('لسه فيها عطل', 'still faulty')} — ${n}`, { kind: 'mnt_bd', ref: id }); m.close(); refreshInbox(); fabMachine(id); };
}
