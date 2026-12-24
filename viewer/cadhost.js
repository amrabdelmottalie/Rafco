// RAFCO ERP — CAD viewer host inside viewer/cad.html: answers the app's messages (open / fit / find / zoom / measure / layers / layout / snapshot)
(function () {
  let v = null, hits = [];
  const reply = (id, data, err) => parent.postMessage({ rcad: 1, id, data, err: err ? String(err.message || err) : null }, '*');
  window.addEventListener('message', async ev => {
    if (ev.source !== parent) return; const m = ev.data || {}; if (!m.rcad) return;
    try {
      if (m.op === 'open') { v = await window.RCad.open(document.getElementById('s'), m.bytes, { name: m.name, onProgress: t => parent.postMessage({ rcad: 1, progress: t }, '*') }); return reply(m.id, { layouts: v.layouts(), layers: v.layers() }); }
      if (!v) throw new Error('not open');
      if (m.op === 'read') { const x = await window.RCadRead(v, { ...(m.opt || {}), onProgress: t => parent.postMessage({ rcad: 1, progress: t }, '*') }); return parent.postMessage({ rcad: 1, id: m.id, data: x, err: null }, '*', x.pics.map(p => p.bytes.buffer)); }
      if (m.op === 'fit') { v.fit(); return reply(m.id, true); }
      if (m.op === 'layout') { v.layout(m.name); return reply(m.id, { layers: v.layers() }); }
      if (m.op === 'find') { hits = m.q ? v.find(m.q) : []; return reply(m.id, hits.length); }
      if (m.op === 'zoom') { if (hits[m.i] !== undefined) v.zoomTo(hits[m.i]); return reply(m.id, true); }
      if (m.op === 'layers') return reply(m.id, v.layers());
      if (m.op === 'layer') { v.layer(m.name, m.on); return reply(m.id, true); }
      if (m.op === 'measure') { const on = v.measure(r => parent.postMessage({ rcad: 1, measure: r }, '*')); return reply(m.id, on); }
      if (m.op === 'snapshot') return reply(m.id, v.snapshot());
      if (m.op === 'dispose') { v.dispose(); v = null; return reply(m.id, true); }
    } catch (e) { reply(m.id, null, e); }
  });
  parent.postMessage({ rcad: 1, hello: 1 }, '*');
})();
