/* The page a client opens from a company documents link (company_docs.js makes it). No sign-in and no ERP code here.
   The key is after the # of the address, so it never reaches a web server's log; the edge function company-link checks it on every click. */
'use strict';
(() => {
  const $ = id => document.getElementById(id), key = location.hash.slice(1), local = location.hostname === '127.0.0.1';
  const url = (local ? location.origin : 'https://wvrybnzbhczcopgwcjkh.supabase.co') + '/functions/v1/company-link';
  const GONE = 'This link is not available. Please ask RAFCO for a new one. / اللينك ده مش متاح. اطلب لينك جديد من رافكو.', RETRY = 'Something went wrong. Please try again. / حصلت مشكلة، جرّب تاني.';
  const ask = async d => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: key, d }) }); if (r.status === 404) throw new Error(GONE); if (!r.ok) throw new Error(RETRY); return r.json(); };
  const fail = e => { $('m').textContent = e.message === GONE ? GONE : RETRY; if (e.message === GONE) $('d').replaceChildren(); };
  const size = n => n ? (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB') : '';
  addEventListener('hashchange', () => location.reload());
  if (!/^[0-9a-f]{64}$/.test(key)) return fail(new Error(GONE));
  ask().then(k => {
    $('t').textContent = k.title; $('m').textContent = 'Available until / متاح لحد ' + String(k.until).slice(0, 10);
    for (const d of k.docs) { const b = document.createElement('button'), n = document.createElement('span'), s = document.createElement('span'); n.textContent = d.title; n.dir = 'auto'; s.textContent = [size(d.size), 'Open / افتح'].filter(Boolean).join(' · '); b.append(n, s);
      b.onclick = async () => { b.disabled = true; const w = window.open('about:blank', '_blank');   // opened now, or a phone blocks it as a pop-up
        try { const u = (await ask(d.id)).url; if (w) { w.opener = null; w.location.replace(u); } else location.href = u; } catch (e) { if (w) w.close(); fail(e); } finally { b.disabled = false; } };
      $('d').append(b); }
  }).catch(fail);
})();
