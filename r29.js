// ======================================================================
//  r29.js — round 27 (2.30)
//  N51  "Receive" of a shipment at a SITE: only the Installation Manager, or the engineer / supervisor on that
//       project's site team — for delivery notes from the factory and for supplier POs delivered to site
//  N52  "Shipments on the road": a click on the truck's line opens the live map of THAT truck (Nibras GPS, refreshed);
//       a rented truck without a device shows status only: left the factory at … · expected arrival … · the driver's phone
// ======================================================================

// ---------- N51 ----------
siteCan = async function (pno) { if (isHead('installation')) return true; return (await myTeamProjects()).includes(pno); };
{ const base = pageInstWork; pageInstWork = async function (...a) {
    await base(...a);
    const btns = $$('[data-rc]'); if (!btns.length) return;
    const dns = (await fetchAll(() => S.sb.from('delivery_notes').select('id,project_no').eq('status', 'issued').eq('approval', 'approved').order('id')).catch(() => [])).filter(Boolean);
    const mine = new Set(isHead('installation') ? dns.map(d => d.project_no) : await myTeamProjects());
    btns.forEach(b => { const d = dns[Number(b.dataset.rc)]; if (d && !mine.has(d.project_no)) b.replaceWith(Object.assign(document.createElement('span'), { className: 'muted', textContent: L('الاستلام لمهندس / مشرف الموقع أو مدير التركيبات', 'Received by the site engineer / supervisor or the installation manager') })); });
  }; }
{ const base = openPo; openPo = async function (id, ...a) {
    await base(id, ...a);
    try { const { data: p } = await S.sb.from('v_pos').select('id,project_no,deliver_to,status,delivery_status,received_at').eq('id', id).maybeSingle(); if (!p || p.deliver_to !== 'site') return;
      const ok = await siteCan(p.project_no);
      if (!ok) { ['#pw-rec', '#pw-rec2', '#pw-rec3'].forEach(s => $(s)?.remove()); return; }
      // the installation manager / site engineer may receive it from "Incoming to site" even when his role is not "installation"
      if (S.page === 'inst_incoming' && !$('#pw-rec') && !$('#pw-rec2') && ['approved', 'sent'].includes(p.status) && p.delivery_status !== 'received') {
        const head = $('#page .page-head'); if (!head) return;
        head.insertAdjacentHTML('beforeend', `<button class="btn green" id="pw-rec2">${L('استلام في الموقع', 'Receive at site')}</button>`);
        const lines = await fetchAll(() => S.sb.from('v_po_lines').select('*').eq('po_id', id).order('sort')); $('#pw-rec2').onclick = () => receivePo(p, lines); }
    } catch (e) { console.warn(e); } }; }
{ const base = receivePo; receivePo = async function (p, ...a) {
    if (p?.deliver_to === 'site' && p.project_no && !(await siteCan(p.project_no))) return toast(L('الاستلام في الموقع لمهندس / مشرف المشروع أو مدير التركيبات بس', 'Site receipt is for the project\'s site engineer / supervisor or the installation manager only'), true);
    return base(p, ...a); }; }

// ---------- N52 ----------
const tripStart = t => t.left_at || t.departed_at || t.issued_at || t.loaded_at || null;
{ const base = roadHtml; roadHtml = function (list) {
    let html = base(list); if (!html) return html;
    let i = 0;
    html = html.replace(/<div class="road" data-trip="(\d+)">/g, (m0, id) => { const r = list[i++] || {}; return `<div class="road" data-trip="${id}" data-veh="${r.v?.gps_imei ? r.v.id : ''}" data-ri="${i - 1}">`; });
    // rented / no device: status only — left the factory at …, expected arrival from the distance, the driver's phone
    i = 0;
    html = html.replace(/<div class="road-f">([\s\S]*?)<\/div><\/div>/g, (m0, foot) => { const r = list[i++]; if (!r || (r.v && r.v.gps_imei)) return m0;
      const st = tripStart(r.t), km = r.from && r.dest ? geoDist(r.from, r.dest) * 1.25 / 1000 : null, eta = st && km ? new Date(new Date(st).getTime() + km / 70 * 3600000) : null;
      const ph = r.lg?.driver_phone || r.t?.driver_phone || '';
      return `<div class="road-f"><span class="muted">${r.lg?.rented || !r.v ? L('عربية إيجار — من غير تتبع', 'Rented truck — no tracking') : L('من غير جهاز GPS', 'No GPS device')}</span>
        ${st ? ` · 🏭 ${L('طلعت من المصنع', 'Left the factory')} <b class="ltr">${gpsHM(new Date(st))}</b>` : ''}${eta ? ` · ⏱ ${L('الوصول المتوقع', 'Expected arrival')} <b class="ltr">${gpsHM(eta)}</b> <span class="muted">(${fmt(km, 0)} km)</span>` : ''}
        ${ph ? ` · 📞 <span class="ltr">${esc(ph)}</span>` : ''}</div></div>`; });
    return html; }; }
// the live map of one truck (refreshed every 30 s while open)
async function tripMap(vehId, tripId) {
  const m = modal({ wide: true, title: `🛰 ${L('تتبع العربية على الهوا', 'Live truck tracking')}`, body: `<div id="tm-st" class="muted"></div><div id="tm-map" style="height:60vh;border-radius:10px"></div>`,
    foot: `<button class="btn ghost" id="tm-trip">🚚 ${L('تفاصيل الشحنة', 'Shipment details')}</button><button class="btn ghost" id="tm-all">🗺 ${L('كل العربيات', 'All vehicles')}</button>` });
  $('#tm-trip', m.el).onclick = () => { m.close(); typeof openTrip === 'function' && openTrip(tripId); };
  $('#tm-all', m.el).onclick = () => { m.close(); go('fleet_gps'); };
  try { await needLeaflet(); } catch (e) { $('#tm-map', m.el).innerHTML = `<div class="msg warn">${L('الخريطة مش متاحة', 'Map unavailable')}</div>`; return; }
  const map = window.L.map($('#tm-map', m.el)); window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(map);
  let layer = null, fitted = false;
  const draw = async () => {
    if (!document.body.contains(m.el)) return clearInterval(iv);
    try { await gpsLive(true); } catch (e) { /* the last known position is still shown */ }
    const [list, { data: v }] = await Promise.all([roadTrips().catch(() => []), S.sb.from('vehicles').select('*').eq('id', vehId).maybeSingle()]);
    const r = list.find(x => x.t.id === tripId && String(x.v?.id) === String(vehId)) || {}; if (layer) layer.remove(); layer = window.L.layerGroup().addTo(map); const pts = [];
    if (r.from) { window.L.circleMarker([r.from.lat, r.from.lng], { radius: 10, color: '#1e3a8a', weight: 3, fillColor: '#fff', fillOpacity: 1 }).addTo(layer).bindTooltip('🏭 ' + L('المصنع', 'Factory')); pts.push([r.from.lat, r.from.lng]); }
    if (r.dest) { window.L.marker([r.dest.lat, r.dest.lng]).addTo(layer).bindTooltip('📍 ' + L('الموقع', 'Site')); pts.push([r.dest.lat, r.dest.lng]); }
    if (r.from && r.dest) window.L.polyline([[r.from.lat, r.from.lng], [r.dest.lat, r.dest.lng]], { color: '#94a3b8', dashArray: '6 6', weight: 2 }).addTo(layer);
    if (v?.gps_lat != null) { const col = Number(v.gps_speed || 0) > 5 ? '#16a34a' : '#f59e0b';
      window.L.circleMarker([Number(v.gps_lat), Number(v.gps_lng)], { radius: 11, color: '#fff', weight: 3, fillColor: col, fillOpacity: 1 }).addTo(layer).bindTooltip(`🚚 <b>${esc((v.code || '') + ' ' + (v.plate || ''))}</b><br>${fmt(v.gps_speed || 0, 0)} km/h`, { permanent: true, direction: 'top' }); pts.push([Number(v.gps_lat), Number(v.gps_lng)]); }
    if (pts.length && !fitted) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 }); fitted = true; } else if (!pts.length) map.setView([26.4, 50.1], 8);
    setTimeout(() => map.invalidateSize(), 50);
    $('#tm-st', m.el).innerHTML = `${esc((v?.code || '') + ' ' + (v?.plate || ''))} — ${v?.gps_at ? L('آخر إشارة', 'last signal') + ' ' + esc(agoTxt(v.gps_at)) : L('مفيش إشارة لسه', 'no signal yet')}${r.eta && !r.arrived ? ` · ⏱ ${L('الوصول المتوقع', 'ETA')} <b class="ltr">${gpsHM(r.eta)}</b> · ${L('فاضل حوالي', 'about')} <b class="ltr">${fmt(r.remKm, 0)} km</b>` : r.arrived ? ` · <b class="pos">📍 ${L('وصلت الموقع', 'Reached the site')}</b>` : ''}`;
  };
  const iv = setInterval(draw, 30000); draw();
}
// a click on the truck's line → its live map (the rest of the card keeps opening the shipment)
document.addEventListener('click', e => { const line = e.target.closest?.('.road .road-line'); if (!line) return; const road = line.closest('.road'), veh = road?.dataset.veh;
  if (!veh) return; e.stopPropagation(); e.preventDefault(); tripMap(veh, Number(road.dataset.trip)); }, true);
{ const st = document.createElement('style'); st.textContent = `.road[data-veh]:not([data-veh=""]) .road-line{cursor:pointer}.road[data-veh]:not([data-veh=""]) .road-line:hover .rl{outline:2px solid #93c5fd;border-radius:6px}`; document.head.appendChild(st); }
