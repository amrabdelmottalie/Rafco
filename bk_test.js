/* RAFCO ERP 2.18 — backup restore test (CEO, Settings).
   Pick a backup file (the nightly .json.gz from the Drive): the program opens it fully, checks every table and every row
   is readable, compares it with the live database, and says whether the copy is complete enough to restore from.
   Nothing is written — it is a test only. */
async function bkOpenFile(f) {
  const buf = await f.arrayBuffer(), u8 = new Uint8Array(buf);
  let text;
  if (u8[0] === 0x1f && u8[1] === 0x8b) { const ds = new DecompressionStream('gzip'); text = await new Response(new Blob([u8]).stream().pipeThrough(ds)).text(); }
  else text = new TextDecoder().decode(u8);
  return JSON.parse(text);
}
async function bkTest(f) {
  const t0 = Date.now(); const B = await bkOpenFile(f);
  if (!B || typeof B.tables !== 'object') throw new Error(L('الملف ده مش نسخة احتياطية من البرنامج', 'This file is not a backup of the program'));
  const names = Object.keys(B.tables), rows = [];
  for (const n of names) {
    const arr = B.tables[n]; const ok = Array.isArray(arr); const inFile = ok ? arr.length : 0;
    let live = null; try { const { count, error } = await S.sb.from(n).select('*', { count: 'exact', head: true }); if (!error) live = count; } catch (e) { /* */ }
    const declared = B.counts?.[n]; const ids = ok && arr.length && 'id' in arr[0] ? new Set(arr.map(r => r.id)).size : null;
    rows.push({ n, inFile, declared, live, ok: ok && (declared == null || declared === inFile) && (ids == null || ids === inFile), dupIds: ids != null && ids !== inFile });
  }
  return { B, rows, ms: Date.now() - t0 };
}
function bkReport(R, name) {
  const bad = R.rows.filter(r => !r.ok), total = R.rows.reduce((a, r) => a + r.inFile, 0), age = R.B.taken_at ? (Date.now() - new Date(R.B.taken_at)) / 36e5 : null;
  const less = R.rows.filter(r => r.live != null && r.inFile < r.live);
  modal({ wide: true, title: `🧪 ${L('اختبار النسخة', 'Backup test')} — ${name}`, body: `
    <div class="msg ${bad.length ? 'err' : 'ok'}">${bad.length ? `✖ ${L('النسخة فيها مشكلة في', 'The backup has a problem in')} ${bad.length} ${L('جدول — ما تعتمدش عليها', 'table(s) — do not rely on it')}`
      : `✔ ${L('النسخة سليمة وتنفع للاسترجاع', 'The backup is sound and can be restored')}: ${R.rows.length} ${L('جدول', 'tables')} · ${fmt(total)} ${L('صف', 'rows')}`}</div>
    <p>${L('اتعملت', 'Taken')}: <b class="num">${esc(String(R.B.taken_at || '—').replace('T', ' ').slice(0, 16))}</b>${age != null ? ` (${fmt(age, 0)} ${L('ساعة', 'hours')})` : ''} · ${L('الفحص خد', 'checked in')} ${fmt(R.ms / 1000, 1)} ${L('ث', 's')}
      ${age != null && age > 30 ? `<br><b class="neg">⚠ ${L('النسخة دي أقدم من يوم — اتأكد إن النسخ الليلي شغال', 'This backup is older than a day — check the nightly backup runs')}</b>` : ''}
      ${less.length ? `<br>${L('جداول اتضاف فيها شغل بعد النسخة (طبيعي)', 'Tables with work added after the backup (normal)')}: ${less.length}` : ''}</p>
    <div class="tbl-wrap" style="max-height:50vh"><table class="grid"><thead><tr><th>${L('الجدول', 'Table')}</th><th>${L('في الملف', 'In file')}</th><th>${L('المكتوب في الملف', 'Declared')}</th><th>${L('الحالي', 'Live')}</th><th></th></tr></thead><tbody>
      ${R.rows.sort((a, b) => (a.ok - b.ok) || a.n.localeCompare(b.n)).map(r => `<tr><td class="ltr">${esc(r.n)}</td><td class="num">${fmt(r.inFile)}</td><td class="num">${r.declared ?? ''}</td><td class="num">${r.live ?? '—'}</td><td>${r.ok ? '✔' : `<b class="neg">✖ ${r.dupIds ? L('أرقام مكررة', 'duplicate ids') : L('ناقص', 'incomplete')}</b>`}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted">${L('الاسترجاع الفعلي بيتعمل من المدير على السيرفر من نفس الملف ده. الاختبار ده ما بيكتبش حاجة.', 'An actual restore is done by the admin on the server from this same file. This test writes nothing.')}</p>` });
}
{ const base = pageSettings; pageSettings = async function () { await base(); if (!isCEO()) return;
    const card = $('#bk-now')?.closest('.card'); if (!card) return;
    card.insertAdjacentHTML('beforeend', `<div style="margin-top:8px"><label class="btn ghost">🧪 ${L('اختبر ملف نسخة', 'Test a backup file')}<input type="file" id="bk-test" accept=".gz,.json" hidden></label> <span id="bk-ts" class="muted"></span></div>`);
    $('#bk-test').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('#bk-ts').textContent = L('بيفحص…', 'Checking…');
      try { const R = await bkTest(f); $('#bk-ts').textContent = ''; bkReport(R, f.name); } catch (x) { $('#bk-ts').textContent = ''; fail(x); } }; }; }
