// RAFCO ERP — round 12 (v2.11.0): Nibras GPS link — live map, odometer & oil change, shipments on the road (from → to, speed, ETA)
'use strict';

// ---------------- talking to the fleet-gps edge function ----------------
const GPS = { at: 0, data: null, err: null, busy: null };
async function gpsCall(a, body) {
  const cfg = await window.desktop.getConfig(); const { data } = await S.sb.auth.getSession();
  const r = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, '')}/functions/v1/fleet-gps?a=${a}`, { method: 'POST', body: JSON.stringify(body || {}),
    headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || ''), apikey: cfg.supabaseKey } });
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  return j;
}
// latest positions (cached 40 s — the function also saves them on the vehicles)
async function gpsLive(force) {
  if (!force && GPS.data && Date.now() - GPS.at < 40000) return GPS.data;
  if (GPS.busy) return GPS.busy;
  GPS.busy = (async () => {
    try { const j = await gpsCall('live'); if (j.error) { GPS.err = j.error; return null; } GPS.data = j; GPS.at = Date.now(); GPS.err = null; return j; }
    catch (e) { GPS.err = e.message; return null; } finally { GPS.busy = null; }
  })();
  return GPS.busy;
}
const gpsKeyMissing = () => GPS.err === 'NIBRAS_API_KEY_MISSING';
async function factoryLoc() {
  try { const { data } = await S.sb.from('app_settings').select('value').eq('key', 'factory_loc').maybeSingle(); const v = data?.value || {}; return v.lat != null && v.lng != null ? { lat: Number(v.lat), lng: Number(v.lng), name: v.name || 'RAFCO' } : null; }
  catch (e) { return null; }
}
const GST = { moving: [L('ماشية', 'Moving'), 'in'], stopped: [L('واقفة', 'Stopped'), 'gray'], idle: [L('واقفة والموتور شغال', 'Idle'), 'ret'] };
const gstPill = v => { const s = v.gps_status || v.status; const k = s === 'moving' ? 'moving' : (v.gps_ign || v.ignition) === 'on' ? 'idle' : 'stopped'; return `<span class="pill ${GST[k][1]}">${GST[k][0]}</span>`; };
const agoMin = t => t ? Math.round((Date.now() - new Date(t).getTime()) / 60000) : null;
const agoTxt = t => { const m = agoMin(t); if (m == null) return '—'; if (m < 1) return L('دلوقتي', 'now'); if (m < 60) return `${L('من', '')} ${m} ${L('دقيقة', 'min ago')}`; const h = Math.floor(m / 60); return h < 48 ? `${L('من', '')} ${h} ${L('ساعة', 'h ago')}` : String(t).slice(0, 10); };
const gpsHM = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function oilInfo(v) {
  const iv = Number(v.oil_interval_km || 5000), odo = v.odometer_km != null ? Number(v.odometer_km) : null;
  if (v.oil_last_km == null) return { next: null, left: null, html: `<span class="muted">${L('سجّل آخر تغيير', 'record last change')}</span>` };
  const next = Number(v.oil_last_km) + iv, left = odo == null ? null : next - odo;
  const cls = left == null ? 'gray' : left <= 0 ? 'out' : left <= 500 ? 'ret' : 'in';
  return { next, left, html: `<span class="pill ${cls}">${left == null ? fmt(next) + ' km' : left <= 0 ? L('متأخر', 'overdue') + ' ' + fmt(-left) + ' km' : L('فاضل', 'in') + ' ' + fmt(left) + ' km'}</span>` };
}

// ---------------- shipments on the road: from → to, speed, ETA ----------------
// short Google Maps links (maps.app.goo.gl/…) carry no coordinates: the server follows the link once, the project keeps the result
async function siteFromLink(url, pno) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  S._llCache = S._llCache || {}; if (url in S._llCache) return S._llCache[url];
  let ll = null; try { const r = await gpsCall('resolve', { url, project_no: pno }); if (r?.ok) ll = { lat: Number(r.lat), lng: Number(r.lng) }; } catch (e) { console.warn('resolve', e); }
  S._llCache[url] = ll; return ll;
}
async function roadTrips(filter = {}) {
  let q = S.sb.from('transport_requests').select('*').eq('status', 'departed');
  if (filter.project_no) q = q.eq('project_no', filter.project_no);
  const trs = (await q.order('id')).data || [];
  if (!trs.length) return [];
  await gpsLive();
  const ids = trs.map(t => t.id), pnos = [...new Set(trs.map(t => t.project_no))];
  const [tvs, prj, fac] = await Promise.all([
    S.sb.from('trip_vehicles').select('id,tr_id,seq,vehicle_id,rented,plate,vtype,driver_name').in('tr_id', ids).then(r => r.data || [], () => []),
    S.sb.from('projects').select('project_no,name,site_lat,site_lng,site_map').in('project_no', pnos).then(r => r.data || [], () => []), factoryLoc()]);
  const vids = [...new Set([...tvs.map(x => x.vehicle_id), ...trs.map(t => t.vehicle_id)].filter(Boolean))];
  const vs = vids.length ? ((await S.sb.from('vehicles').select('id,code,plate,gps_imei,gps_lat,gps_lng,gps_speed,gps_status,gps_ign,gps_at').in('id', vids)).data || []) : [];
  const out = [];
  for (const t of trs) {
    const P = prj.find(p => p.project_no === t.project_no) || {};
    let dest = P.site_lat != null ? { lat: Number(P.site_lat), lng: Number(P.site_lng) } : (typeof mapsLL === 'function' ? (mapsLL(P.site_map) || mapsLL(t.location_url)) : null);
    if (!dest) dest = await siteFromLink(P.site_map || t.location_url, t.project_no);
    const legs = tvs.filter(x => x.tr_id === t.id); if (!legs.length) legs.push({ vehicle_id: t.vehicle_id, rented: !!t.rent, plate: t.rent_vehicle || '' });
    for (const lg of legs) {
      const v = vs.find(x => x.id === lg.vehicle_id);
      const pos = v && v.gps_lat != null ? { lat: Number(v.gps_lat), lng: Number(v.gps_lng) } : null;
      let from = t.gps_from_lat != null ? { lat: Number(t.gps_from_lat), lng: Number(t.gps_from_lng) } : fac;
      if (!from && pos) { from = pos; S.sb.from('transport_requests').update({ gps_from_lat: pos.lat, gps_from_lng: pos.lng }).eq('id', t.id).then(() => {}, () => {}); t.gps_from_lat = pos.lat; t.gps_from_lng = pos.lng; }
      const r = { t, lg, v, P, dest, from, pos };
      if (pos && dest) {
        const total = from ? geoDist(from, dest) : null, rem = geoDist(pos, dest);
        r.remKm = rem * 1.25 / 1000;                 // road ≈ 1.25 × straight line
        r.pct = total ? Math.max(0, Math.min(1, 1 - rem / Math.max(total, 1))) : null;
        const sp = Number(v.gps_speed || 0), useSp = sp > 15 ? sp : 70;
        r.speed = sp; r.etaH = r.remKm / useSp; r.eta = new Date(Date.now() + r.etaH * 3600000);
        r.arrived = rem < 1500;
        if (r.arrived && !t.gps_arrived_at) { t.gps_arrived_at = new Date().toISOString();
          S.sb.from('transport_requests').update({ gps_arrived_at: t.gps_arrived_at }).eq('id', t.id).then(() => {}, () => {});
          notify(['pm', 'installation', 'fleet'], `📍 ${t.tr_no || ''} ${t.project_no}: ${L('العربية وصلت الموقع (GPS)', 'the truck reached the site (GPS)')} — ${v.code || v.plate}`, { project_no: t.project_no, kind: 'fleet', ref: t.id }); }
      }
      out.push(r);
    }
  }
  return out;
}
function roadHtml(list) {
  if (!list.length) return '';
  return `<div class="roads">${list.map(r => { const { t, lg, v, P } = r; const pct = r.pct != null ? Math.round(r.pct * 100) : (r.arrived ? 100 : 0);
    const name = v ? (v.code ? v.code + ' — ' : '') + (v.plate || '') : (lg.plate || L('عربية إيجار', 'rented vehicle'));
    let foot;
    if (!v || !v.gps_imei) foot = `<span class="muted">${lg.rented || !v ? L('عربية إيجار — مفيش GPS', 'Rented vehicle — no GPS') : L('العربية دي مش مربوطة بجهاز GPS', 'This vehicle has no GPS device linked')}</span>`;
    else if (!r.pos) foot = `<span class="muted">${L('مفيش إشارة GPS لسه', 'No GPS signal yet')}</span>`;
    else if (!r.dest) foot = `<span class="neg">${L('حدد لينك موقع المشروع (Google Maps) عشان نحسب الوصول', 'Set the project site location (Google Maps link) to compute the arrival')}</span>`;
    else if (r.arrived) foot = `<b class="pos">📍 ${L('وصلت الموقع', 'Reached the site')}</b>`;
    else foot = `${gstPill(v)} <b class="ltr">${fmt(r.speed || 0, 0)} km/h</b> · ${L('فاضل حوالي', 'about')} <b class="ltr">${fmt(r.remKm, 0)} km</b>`;
    const stale = v?.gps_at && agoMin(v.gps_at) > 15 ? ` <span class="pill ret">${L('آخر إشارة', 'last signal')} ${agoTxt(v.gps_at)}</span>` : '';
    return `<div class="road" data-trip="${t.id}"><div class="road-h"><b class="ltr">🚚 ${esc(t.tr_no || '')}</b> <span>${esc(t.project_no)} ${esc(P.name || (typeof pname === 'function' ? pname(t.project_no) : ''))}</span><span class="muted">· ${esc(name)}${lg.driver_name ? ' · ' + esc(lg.driver_name) : ''}</span>
        <div class="grow"></div>${r.eta && !r.arrived ? `<span class="road-eta">⏱ ${L('الوصول المتوقع', 'ETA')} <b class="ltr">${gpsHM(r.eta)}</b> <span class="muted">(${r.etaH < 1 ? Math.max(1, Math.round(r.etaH * 60)) + ' ' + L('دقيقة', 'min') : fmt(r.etaH, 1) + ' ' + L('ساعة', 'h')})</span></span>` : ''}</div>
      <div class="road-line"><span class="rp">🏭 ${L('المصنع', 'Factory')}</span><div class="rl"><div class="rl-fill" style="width:${pct}%"></div><span class="rl-truck ${r.speed > 5 ? 'go' : ''}" style="inset-inline-start:${pct}%">🚚</span></div><span class="rp">📍 ${L('الموقع', 'Site')}</span></div>
      <div class="road-f">${foot}${stale}</div></div>`; }).join('')}</div>`;
}
async function roadInto(el, filter) {
  if (!el) return;
  try { const list = await roadTrips(filter); el.innerHTML = list.length ? `<h3 class="sec">🛰 ${L('شحنات على الطريق دلوقتي', 'Shipments on the road now')}</h3>${roadHtml(list)}` : '';
    $$('[data-trip]', el).forEach(d => d.onclick = () => typeof openTrip === 'function' && openTrip(Number(d.dataset.trip))); } catch (e) { console.warn(e); }
}
// on the dashboards of Project Management, Installation and Fleet
MOD_ALERT_HOOKS.push(async (g, out) => {
  if (!['pm', 'inst', 'fleet'].includes(g) || ['fleet_gps', 'fleet_trips', 'inst_trips'].includes(S.page)) return;   // those pages show the cards themselves
  const list = await roadTrips(); if (!list.length) return;
  out.push({ txt: `<div class="road-alert">🛰 <b>${list.length}</b> ${L('شحنة على الطريق', 'shipment(s) on the road')}${roadHtml(list)}</div>`, btn: L('الشحنات', 'Shipments'), fn: () => go(g === 'inst' ? 'inst_trips' : g === 'fleet' ? 'fleet_gps' : 'pmprojects') });
});
{ const base = transportTab; transportTab = async function (el, pno) { await base(el, pno); const box = document.createElement('div'); el.prepend(box); roadInto(box, { project_no: pno }); }; }
{ const base = pageTrips; pageTrips = async function (scope) { await base(scope); const h = $('#page .page-head'); if (h) { const box = document.createElement('div'); h.after(box); roadInto(box); } }; }

// ---------------- oil change due — fleet dashboard ----------------
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'fleet' || !(typeof isFleet === 'function' ? isFleet() : fleetCan())) return;
  const vs = await q(() => fetchAll(() => S.sb.from('vehicles').select('id,code,plate,odometer_km,oil_interval_km,oil_last_km,active,gps_imei')));
  const due = vs.filter(v => v.active !== false).map(v => ({ v, o: oilInfo(v) })).filter(x => x.o.left != null && x.o.left <= 500);
  if (due.length) out.push({ cls: 'warn', txt: `🛢 <b>${due.length}</b> ${L('عربية محتاجة تغيير زيت', 'vehicle(s) due for an oil change')} — ${due.slice(0, 4).map(x => `${esc(x.v.code || x.v.plate)} (${x.o.left <= 0 ? L('متأخر', 'overdue') + ' ' + fmt(-x.o.left) : L('فاضل', 'in') + ' ' + fmt(x.o.left)} km)`).join('، ')}`, btn: L('التتبع', 'Tracking'), fn: () => go('fleet_gps') });
  const noBase = vs.filter(v => v.active !== false && v.gps_imei && v.oil_last_km == null);
  if (noBase.length) out.push({ cls: 'warn', txt: `🛢 ${noBase.length} ${L('عربية عليها GPS ومحتاجة تسجيل آخر تغيير زيت عشان التنبيه يشتغل', 'GPS vehicle(s) need the last oil change recorded so the alert can work')}`, btn: L('سجّل', 'Record'), fn: () => go('fleet_gps') });
});

// ---------------- Fleet › live tracking page ----------------
async function needLeaflet() {
  if (!document.querySelector('link[data-lz="leaflet.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'leaflet.css'; l.dataset.lz = 'leaflet.css'; document.head.appendChild(l); }
  await loadScript('leaflet.js');
}
async function pageFleetGps() {
  const P = $('#page'); const ed = fleetCan();
  P.innerHTML = `<div class="page-head"><h1>🛰 ${L('التتبع المباشر (نبراس)', 'Live tracking (Nibras)')}</h1><div class="grow"></div>
      <span class="muted" id="gp-at"></span><button class="btn ghost" id="gp-ref">⟳ ${L('تحديث', 'Refresh')}</button>${ed ? `<button class="btn ghost" id="gp-fac">🏭 ${L('موقع المصنع', 'Factory location')}</button>` : ''}</div>
    <div id="gp-msg"></div><div id="gp-road"></div><div id="gp-map" class="gp-map"></div><div id="gp-g"></div><div id="gp-un"></div>`;
  let map = null, layer = null, track = null;
  try { await needLeaflet(); } catch (e) { $('#gp-map').innerHTML = `<div class="msg warn">${L('الخريطة مش متاحة', 'Map unavailable')}</div>`; }
  async function draw(force) {
    $('#gp-at').textContent = L('جاري التحديث…', 'Updating…');
    const j = await gpsLive(force);
    if (!j) {
      $('#gp-at').textContent = '';
      $('#gp-msg').innerHTML = gpsKeyMissing() ? `<div class="msg warn">🔑 ${L('لسه مفتاح نبراس مش متضاف. ضيفه في Supabase › Edge Functions › Secrets باسم', 'The Nibras key is not added yet. Add it in Supabase › Edge Functions › Secrets as')} <b class="ltr">NIBRAS_API_KEY</b></div>`
        : `<div class="msg warn">⚠ ${L('مش قادر أوصل لنبراس:', 'Cannot reach Nibras:')} <span class="ltr">${esc(GPS.err || '')}</span></div>`;
      return;
    }
    $('#gp-msg').innerHTML = '';
    const [vs, fac] = await Promise.all([fetchAll(() => S.sb.from('vehicles').select('*').order('code')), factoryLoc()]);
    const act = vs.filter(v => v.active !== false);
    $('#gp-at').textContent = L('آخر تحديث', 'Updated') + ' ' + gpsHM(new Date());
    // map
    if (window.L && $('#gp-map')) {
      if (!map) { map = window.L.map('gp-map', { zoomControl: true }); window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Tiles © Esri' }).addTo(map); }
      if (layer) layer.remove(); layer = window.L.layerGroup().addTo(map); const pts = [];
      for (const d of j.devices) { if (d.lat == null) continue; const v = vs.find(x => x.id === d.vehicle_id); const col = d.status === 'moving' ? '#16a34a' : d.ignition === 'on' ? '#f59e0b' : '#64748b';
        window.L.circleMarker([d.lat, d.lng], { radius: 9, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(layer)
          .bindTooltip(`<b>${esc(v ? (v.code || '') + ' ' + (v.plate || '') : d.name || d.plate || d.imei)}</b><br>${fmt(d.speed || 0, 0)} km/h · ${esc(d.heading || '')}`, { direction: 'top' }); pts.push([d.lat, d.lng]); }
      if (fac) { window.L.circleMarker([fac.lat, fac.lng], { radius: 11, color: '#1e3a8a', weight: 3, fillColor: '#fff', fillOpacity: 1 }).addTo(layer).bindTooltip('🏭 ' + esc(fac.name)); pts.push([fac.lat, fac.lng]); }
      if (pts.length && !map._fitted) { map.fitBounds(pts, { padding: [30, 30], maxZoom: 12 }); map._fitted = true; } else if (!pts.length) map.setView([26.4, 50.1], 8);
      setTimeout(() => map.invalidateSize(), 50);
    }
    // vehicles with a device
    const rows = act.filter(v => v.gps_imei).map(v => ({ ...v, _d: j.devices.find(d => String(d.imei) === String(v.gps_imei)) }));
    grid($('#gp-g'), { rows, footer: true, cols: [
      { key: 'code', label: L('العربية', 'Vehicle'), f: v => `<b class="ltr">${esc(v.code || '')}</b> <span class="ltr">${esc(v.plate || '')}</span>` },
      { key: 'gps_status', label: L('الحالة', 'Status'), f: v => gstPill(v) },
      { key: 'gps_speed', label: L('السرعة', 'Speed'), f: v => `<span class="ltr">${fmt(v.gps_speed || 0, 0)} km/h</span>` },
      { key: 'odometer_km', label: L('العداد', 'Odometer'), f: v => v.odometer_km != null ? `<span class="ltr">${fmt(v.odometer_km)} km</span>` : '' },
      { key: 'oil', label: L('تغيير الزيت', 'Oil change'), f: v => oilInfo(v).html + ` <span class="muted">/ ${fmt(v.oil_interval_km || 5000)} km</span>` },
      { key: 'gps_at', label: L('آخر إشارة', 'Last signal'), f: v => esc(agoTxt(v.gps_at)) },
      { key: 'act', label: '', f: v => `<button class="btn ghost sm" data-oil="${v.id}">🛢 ${L('الزيت', 'Oil')}</button> <button class="btn ghost sm" data-trk="${v.id}">🗺 ${L('مشوار النهارده', "Today's route")}</button>` }] });
    // devices not linked to a vehicle yet
    const un = j.devices.filter(d => !d.vehicle_id), free = act.filter(v => !v.gps_imei);
    $('#gp-un').innerHTML = un.length ? `<h3 class="sec">🔗 ${L('أجهزة GPS مش مربوطة بعربية', 'GPS devices not linked to a vehicle')} (${un.length})</h3><table class="grid"><thead><tr><th>${L('اسم الجهاز', 'Device')}</th><th>${L('اللوحة عند نبراس', 'Plate at Nibras')}</th><th>IMEI</th><th>${L('اربطه بـ', 'Link to')}</th></tr></thead><tbody>
      ${un.map(d => `<tr><td>${esc(d.name || '')}</td><td class="ltr">${esc(d.plate || '')}</td><td class="ltr">${esc(d.imei)}</td><td>${ed ? `<select data-link="${esc(d.imei)}"><option value="">—</option>${free.map(v => `<option value="${v.id}">${esc((v.code || '') + ' ' + (v.plate || ''))}</option>`).join('')}</select> <button class="btn ghost sm" data-newv="${esc(d.imei)}">➕ ${L('عربية جديدة', 'New vehicle')}</button>` : ''}</td></tr>`).join('')}</tbody></table>
      ${ed && un.length > 1 ? `<button class="btn green sm" id="gp-addall" style="margin-top:8px">➕ ${L('ضيف كل الأجهزة دي كعربيات جديدة', 'Add all these devices as new vehicles')} (${un.length})</button>` : ''}` : '';
    // a Nibras device → a new vehicle (plate and name taken from Nibras; the fleet manager completes the rest later)
    const newVeh = d => { const nm = String(d.name || ''); const m = nm.match(/^\s*(\d{1,4})\s*-?\s*([A-Za-z]{1,3})/) || String(d.plate || '').match(/^(\d{1,4})([A-Za-z]{1,3})/);
      const plate = m ? `${m[1]} ${m[2].toUpperCase()}` : (d.plate || nm || d.imei); const desc = (nm.match(/\(([^)]+)\)/) || [])[1] || null;
      return { plate, code: nm.slice(0, 40) || plate, make_model: desc, gps_imei: String(d.imei), active: true, status: 'available', oil_interval_km: 5000 }; };
    $$('[data-newv]').forEach(b => b.onclick = async () => { const d = un.find(x => String(x.imei) === b.dataset.newv); const { error } = await S.sb.from('vehicles').insert(newVeh(d)); if (error) return fail(error); toast(L('اتضافت', 'Added')); GPS.at = 0; draw(true); });
    if ($('#gp-addall')) $('#gp-addall').onclick = async () => { if (!(await confirmBox(`${L('إضافة', 'Add')} ${un.length} ${L('عربية جديدة من أجهزة نبراس؟', 'new vehicles from the Nibras devices?')}`))) return;
      const { error } = await S.sb.from('vehicles').insert(un.map(newVeh)); if (error) return fail(error); toast(`✔ ${un.length}`); GPS.at = 0; draw(true); };
    $$('[data-link]').forEach(s => s.onchange = async () => { if (!s.value) return; const { error } = await S.sb.from('vehicles').update({ gps_imei: s.dataset.link }).eq('id', Number(s.value)); if (error) return fail(error); toast(L('اتربط', 'Linked')); GPS.at = 0; draw(true); });
    $$('[data-oil]').forEach(b => b.onclick = e => { e.stopPropagation(); oilModal(vs.find(v => v.id === Number(b.dataset.oil)), () => draw()); });
    $$('[data-trk]').forEach(b => b.onclick = async e => { e.stopPropagation(); const v = vs.find(x => x.id === Number(b.dataset.trk)); if (!v || !map) return;
      const d0 = new Date(); d0.setHours(0, 0, 0, 0); const u = x => x.toISOString().slice(0, 19).replace('T', ' ');
      toast(L('جاري تحميل المسار…', 'Loading route…'));
      const h = await gpsCall('history', { imei: v.gps_imei, from: u(d0), to: u(new Date()) }); if (h.error) return toast(h.error, true);
      const pts = (h.points || []).filter(p => p.latitude != null).map(p => [p.latitude, p.longitude]);
      if (track) track.remove(); if (!pts.length) return toast(L('مفيش حركة النهارده', 'No movement today'));
      track = window.L.polyline(pts, { color: '#2563eb', weight: 4 }).addTo(map); map.fitBounds(track.getBounds(), { padding: [30, 30] });
      let km = 0; for (let i = 1; i < pts.length; i++) km += geoDist({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }) / 1000;
      toast(`${v.code || v.plate}: ${fmt(km, 1)} km ${L('النهارده', 'today')}`); });
    roadInto($('#gp-road'));
  }
  $('#gp-ref').onclick = () => draw(true);
  if ($('#gp-fac')) $('#gp-fac').onclick = async () => {
    const fac = await factoryLoc();
    const m = modal({ title: '🏭 ' + L('موقع المصنع (بداية كل شحنة)', 'Factory location (start of every shipment)'), body: `<div class="form-grid"><div class="field span2"><label>${L('الصق لينك Google Maps أو الإحداثيات (lat, lng)', 'Paste a Google Maps link or coordinates (lat, lng)')}</label><input id="fc-ll" class="ltr" value="${fac ? fac.lat + ', ' + fac.lng : ''}"></div></div>`,
      foot: `<button class="btn green" id="fc-ok">${L('حفظ', 'Save')}</button>` });
    $('#fc-ok', m.el).onclick = async () => { const s = $('#fc-ll', m.el).value.trim(); let ll = typeof mapsLL === 'function' ? mapsLL(s) : null;
      if (!ll) { const n = s.split(/[,\s]+/).map(Number).filter(x => isFinite(x) && x); if (n.length === 2) ll = { lat: n[0], lng: n[1] }; }
      if (!ll) return toast(L('اللينك أو الإحداثيات مش واضحة', 'Link or coordinates not recognised'), true);
      const r = await gpsCall('factory', { lat: ll.lat, lng: ll.lng, name: 'RAFCO Factory' }); if (r.error) return toast(r.error, true); m.close(); toast(L('اتحفظ', 'Saved')); draw(); };
  };
  await draw();
  const tm = setInterval(() => { if (S.page !== 'fleet_gps' || !document.body.contains($('#gp-map'))) return clearInterval(tm); draw(true); }, 60000);
}
function oilModal(v, after) {
  if (!v) return; const ed = fleetCan(); const o = oilInfo(v);
  const m = modal({ title: `🛢 ${L('تغيير الزيت', 'Oil change')} — ${v.code || ''} ${v.plate || ''}`, body: `<div class="form-grid">
      <div class="field"><label>${L('تغيير الزيت كل (كم)', 'Change oil every (km)')}</label><input id="oi-iv" type="number" class="ltr" value="${v.oil_interval_km || 5000}" ${ed ? '' : 'disabled'}></div>
      <div class="field"><label>${L('العداد دلوقتي (من GPS)', 'Odometer now (GPS)')}</label><input class="ltr" value="${v.odometer_km != null ? fmt(v.odometer_km) + ' km' : '—'}" disabled></div>
      <div class="field"><label>${L('العداد عند آخر تغيير', 'Odometer at last change')}</label><input id="oi-km" type="number" class="ltr" value="${v.oil_last_km ?? ''}" ${ed ? '' : 'disabled'}></div>
      <div class="field"><label>${L('تاريخ آخر تغيير', 'Last change date')}</label><input id="oi-d" type="date" value="${v.oil_last_date || ''}" ${ed ? '' : 'disabled'}></div>
      <div class="field span2"><label>${L('الموعد الجاي', 'Next change')}</label><div>${o.next != null ? `<b class="ltr">${fmt(o.next)} km</b> ` : ''}${o.html}</div></div></div><div id="oi-h"></div>`,
    foot: ed ? `<button class="btn green" id="oi-now">✔ ${L('اتغير الزيت دلوقتي', 'Oil changed now')}</button><button class="btn" id="oi-save">${L('حفظ', 'Save')}</button>` : '' });
  S.sb.from('vehicle_service').select('*').eq('vehicle_id', v.id).order('id', { ascending: false }).limit(10).then(({ data }) => { const el = $('#oi-h', m.el); if (el && (data || []).length)
    el.innerHTML = `<h3 class="sec">${L('آخر مرات التغيير', 'Last changes')}</h3><table class="grid"><tbody>${data.map(x => `<tr><td>${esc(x.done_date)}</td><td class="ltr">${x.km != null ? fmt(x.km) + ' km' : ''}</td><td>${esc(x.by_name || '')}</td></tr>`).join('')}</tbody></table>`; });
  if (!ed) return;
  const save = async patch => { const { error } = await S.sb.from('vehicles').update(patch).eq('id', v.id); if (error) return fail(error); Object.assign(v, patch); m.close(); toast(L('اتحفظ', 'Saved')); after && after(); };
  $('#oi-save', m.el).onclick = () => save({ oil_interval_km: Number($('#oi-iv', m.el).value) || 5000, oil_last_km: $('#oi-km', m.el).value === '' ? null : Number($('#oi-km', m.el).value), oil_last_date: $('#oi-d', m.el).value || null });
  $('#oi-now', m.el).onclick = async () => {
    if (v.odometer_km == null && $('#oi-km', m.el).value === '') return toast(L('مفيش قراءة عداد — اكتب العداد عند التغيير', 'No odometer reading — type the odometer at the change'), true);
    const km = v.odometer_km != null ? Number(v.odometer_km) : Number($('#oi-km', m.el).value);
    await S.sb.from('vehicle_service').insert({ vehicle_id: v.id, kind: 'oil', km, done_date: today(), by_name: myName() });
    save({ oil_interval_km: Number($('#oi-iv', m.el).value) || 5000, oil_last_km: km, oil_last_date: today(), oil_alert_km: null });
  };
}
PAGES.fleet_gps = { t: L('التتبع المباشر', 'Live tracking'), ico: '🛰', r: () => pageFleetGps(), g: 'fleet' };
if (typeof EN === 'object') EN['التتبع المباشر'] = 'Live tracking';

// =====================================================================================
// Supplier dues (from the PO payment terms), procurement payment requests, supplier payment alerts
// =====================================================================================
const supAddDays = (d, n) => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + (Number(n) || 0)); return x.toISOString().slice(0, 10); };
const dayDiff = d => Math.round((new Date(String(d).slice(0, 10) + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 86400000);
async function supplierDues() {
  const q = async fn => { try { return await fn(); } catch (e) { return []; } };
  const pos = (await q(() => fetchAll(() => S.sb.from('purchase_orders').select('id,po_no,supplier_id,project_no,status,pay_terms,payment_terms,po_date,appr_at,appr1_at,received_at,category')))).filter(p => !['draft', 'cancelled'].includes(p.status));
  if (!pos.length) return [];
  const [vp, invs, recs, lines, sups] = await Promise.all([q(() => fetchAll(() => S.sb.from('v_pos').select('id,total,supplier_name'))), q(() => fetchAll(() => S.sb.from('po_invoices').select('po_id,term_idx,inv_date,status,move_id,amount'))),
    q(() => fetchAll(() => S.sb.from('po_receipts').select('po_id,rcv_date,created_at'))), q(() => fetchAll(() => S.sb.from('payment_sheet_lines').select('po_id,bill_id,amount,approved_amount,decision,paid_move_id,term_idx,sheet_id'))),
    q(() => fetchAll(() => S.sb.from('suppliers').select('id,name')))]);
  const out = [];
  for (const p of pos) {
    const v = vp.find(x => x.id === p.id) || {}, total = nz(v.total); if (total <= 0) continue;
    let T = (p.pay_terms || []).filter(t => nz(t.pct) > 0);
    if (!T.length) T = [{ pct: 100, text: p.payment_terms || '' }];
    const pinv = invs.filter(x => x.po_id === p.id && x.status !== 'rejected'), bills = new Set(pinv.map(x => x.move_id).filter(Boolean));
    const pl = lines.filter(l => l.po_id === p.id || (l.bill_id && bills.has(l.bill_id)));
    let paid = pl.filter(l => l.paid_move_id).reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    let queued = pl.filter(l => !l.paid_move_id && l.decision !== 'rejected').reduce((a, l) => a + nz(l.approved_amount ?? l.amount), 0);
    const rc = recs.filter(x => x.po_id === p.id).map(x => x.rcv_date || String(x.created_at || '').slice(0, 10)).filter(Boolean).sort()[0] || (p.received_at ? String(p.received_at).slice(0, 10) : null);
    const apr = String(p.appr_at || p.appr1_at || p.po_date || '').slice(0, 10) || null;
    T.forEach((t, i) => {
      const o = termOn(t), amt = Math.round(total * nz(t.pct)) / 100;
      const inv = pinv.filter(x => Number(x.term_idx) === i).map(x => x.inv_date).filter(Boolean).sort()[0] || (T.length === 1 ? pinv.map(x => x.inv_date).filter(Boolean).sort()[0] : null);
      const base = o.on === 'po' ? apr : o.on === 'receipt' ? rc : o.on === 'invoice' ? inv : o.date;
      const due = base ? (o.on === 'date' ? base : supAddDays(base, o.days)) : null;
      const p1 = Math.min(paid, amt); paid -= p1; const q1 = Math.min(queued, amt - p1); queued -= q1;
      const left = Math.round((amt - p1) * 100) / 100; if (left <= 0.5) return;
      out.push({ po: p, total, supplier: v.supplier_name || sups.find(s => s.id === p.supplier_id)?.name || '', supplier_id: p.supplier_id, idx: i, term: t, on: o, amount: amt, left, inSheet: q1 > 0.5, due, days: due ? dayDiff(due) : null });
    });
  }
  return out.sort((a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : 1);
}
const dueBucket = d => d.due == null ? 'wait' : d.days < 0 ? 'over' : d.days === 0 ? 'today' : d.days <= 7 ? 'week' : d.days <= 31 ? 'month' : 'later';
const DUE_B = { over: [L('متأخر', 'Overdue'), 'out'], today: [L('النهارده', 'Today'), 'ret'], week: [L('الأسبوع ده', 'This week'), 'ret'], month: [L('الشهر ده', 'This month'), 'in'], later: [L('بعد كده', 'Later'), 'gray'], wait: [L('مستني حدث (استلام / فاتورة)', 'Waiting for an event (receipt / invoice)'), 'gray'] };
async function ensureDraftSheet() {
  let sh = (await fetchAll(() => S.sb.from('payment_sheets').select('*').eq('status', 'draft').order('id', { ascending: false }).limit(1)))[0];
  if (!sh) { const { count } = await S.sb.from('payment_sheets').select('id', { count: 'exact', head: true });
    const { data, error } = await S.sb.from('payment_sheets').insert({ ps_no: `PS-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`, status: 'draft', sheet_date: today(), created_by_name: myName() }).select().single(); if (error) throw error; sh = data; }
  return sh;
}
async function partnerFor(supplierId, name) {
  await accLoad();
  let pt = supplierId ? ACC.partners.find(p => p.supplier_id === supplierId) : null;
  if (!pt && name) pt = ACC.partners.find(p => String(p.name).trim().toLowerCase() === String(name).trim().toLowerCase());
  if (!pt) { const { data, error } = await S.sb.from('acc_partners').insert({ name: name || ('Supplier ' + supplierId), kind: 'vendor', supplier_id: supplierId || null }).select().single(); if (error) throw error; pt = data; ACC.partners.push(pt); }
  return pt;
}
async function addDueToSheet(d) {
  const sh = await ensureDraftSheet(), pt = await partnerFor(d.supplier_id, d.supplier);
  const { error } = await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pt.id, supplier_id: d.supplier_id || null, po_id: d.po.id, term_idx: d.idx, amount: d.left,
    note: `${d.po.po_no} — ${L('دفعة', 'instalment')} ${d.idx + 1} (${fmt(d.term.pct, 0)}%) ${d.term.text || ''}`.trim() });
  if (error) throw error; return sh;
}
function dueRow(d, i, acc) {
  const b = dueBucket(d);
  return `<tr><td><b>${esc(d.supplier)}</b></td><td class="ltr"><span class="link" data-dpo="${d.po.id}">${esc(d.po.po_no)}</span></td><td>${d.idx + 1}. ${fmt(d.term.pct, 0)}% <span class="muted">${esc(d.term.text || '')}</span><div class="muted" style="font-size:11px">${esc(TERM_ON[d.on.on])}${d.on.on !== 'date' && d.on.days ? ' + ' + d.on.days + ' ' + L('يوم', 'days') : ''}</div></td>
    <td class="num">${money(d.left)}</td><td class="ltr">${esc(d.due || '—')}</td><td><span class="pill ${DUE_B[b][1]}">${DUE_B[b][0]}${d.days != null && d.days < 0 ? ' ' + (-d.days) + ' ' + L('يوم', 'd') : ''}</span>${d.inSheet ? ` <span class="pill in">${L('في البيمنت شيت', 'In payment sheet')}</span>` : ''}</td>
    <td>${acc && !d.inSheet && d.due ? `<button class="btn green sm" data-dadd="${i}">➕ ${L('للبيمنت شيت', 'To payment sheet')}</button>` : ''}</td></tr>`;
}
async function pageSupDues() {
  const acc = can.acc(), P = $('#page');
  P.innerHTML = `<div class="page-head"><h1>📅 ${L('مستحقات الموردين', 'Supplier dues')}</h1><div class="grow"></div></div><div class="loading">…</div>`;
  const [dues, reqs, alerts] = await Promise.all([supplierDues(), fetchAll(() => S.sb.from('pay_requests').select('*').eq('status', 'requested').order('id')).catch(() => []), fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').order('needed_by')).catch(() => [])]);
  const sum = k => dues.filter(d => dueBucket(d) === k).reduce((a, d) => a + d.left, 0), cnt = k => dues.filter(d => dueBucket(d) === k).length;
  P.innerHTML = `<div class="page-head"><h1>📅 ${L('مستحقات الموردين', 'Supplier dues')}</h1><div class="grow"></div></div>
    <div class="kpis">${['over', 'today', 'week', 'month', 'later', 'wait'].map(k => `<div class="kpi ${k === 'over' && cnt(k) ? 'bad' : ''}"><div class="v num">${money(sum(k))}</div><div class="l">${DUE_B[k][0]} (${cnt(k)})</div></div>`).join('')}</div>
    ${alerts.length ? `<h3 class="sec">🔔 ${L('تنبيهات المشتريات على موردين', 'Procurement alerts on suppliers')} (${alerts.length})</h3><div class="sa-list">${alerts.map(a => supAlertHtml(a, acc)).join('')}</div>` : ''}
    ${reqs.length ? `<h3 class="sec">💸 ${L('طلبات صرف من المشتريات', 'Payment requests from procurement')} (${reqs.length})</h3><table class="grid"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('لمين', 'Payee')}</th><th>${L('أمر الشراء', 'PO')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('مطلوب قبل', 'Needed by')}</th><th>${L('السبب', 'Reason')}</th><th>${L('من', 'By')}</th><th></th></tr></thead><tbody>
      ${reqs.map(r => `<tr><td class="ltr"><b>${esc(r.req_no || '#' + r.id)}</b></td><td>${esc(r.payee)}</td><td class="ltr">${r.po_id ? `<span class="link" data-dpo="${r.po_id}">PO</span>` : ''}</td><td class="num">${money(r.amount)}</td><td class="ltr">${esc(r.needed_by || '')}</td><td>${esc(r.reason || '')}${r.file_path ? ` <span class="link" data-rf="${esc(r.file_path)}">📎</span>` : ''}</td><td>${esc(r.by_name || '')}</td>
        <td>${acc ? `<button class="btn green sm" data-rok="${r.id}">➕ ${L('للبيمنت شيت', 'To payment sheet')}</button> <button class="btn ghost sm" data-rno="${r.id}">✖</button>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <h3 class="sec">📦 ${L('دفعات أوامر الشراء', 'PO instalments')}</h3>
    <table class="grid"><thead><tr><th>${L('المورد', 'Supplier')}</th><th>${L('أمر الشراء', 'PO')}</th><th>${L('الدفعة', 'Instalment')}</th><th>${L('المتبقي', 'Remaining')}</th><th>${L('تاريخ الاستحقاق', 'Due date')}</th><th>${L('الحالة', 'Status')}</th><th></th></tr></thead>
      <tbody>${dues.map((d, i) => dueRow(d, i, acc)).join('') || `<tr><td colspan="7" class="muted">${L('مفيش مستحقات', 'No dues')}</td></tr>`}</tbody></table>`;
  $$('[data-dpo]', P).forEach(a => a.onclick = () => openPo(Number(a.dataset.dpo)));
  $$('[data-rf]', P).forEach(a => a.onclick = () => downloadPath(a.dataset.rf));
  $$('[data-dadd]', P).forEach(b => b.onclick = async () => { b.disabled = true; try { const sh = await addDueToSheet(dues[Number(b.dataset.dadd)]); toast(`✔ ${sh.ps_no}`); pageSupDues(); } catch (e) { fail(e); b.disabled = false; } });
  $$('[data-rok]', P).forEach(b => b.onclick = async () => { b.disabled = true; try { const r = reqs.find(x => x.id === Number(b.dataset.rok)); const sh = await ensureDraftSheet(), pt = await partnerFor(r.supplier_id, r.payee);
      const { data: ln, error } = await S.sb.from('payment_sheet_lines').insert({ sheet_id: sh.id, decision: 'pending', partner_id: pt.id, supplier_id: r.supplier_id || null, po_id: r.po_id || null, amount: r.amount, pay_request_id: r.id, note: `${r.req_no || ''} ${r.reason || ''}`.trim() }).select().single(); if (error) throw error;
      await S.sb.from('pay_requests').update({ status: 'in_sheet', sheet_id: sh.id, line_id: ln.id, acc_by_name: myName(), acc_at: new Date().toISOString() }).eq('id', r.id);
      await notify('procurement', `💸 ${r.req_no || ''} ${r.payee}: ${L('اتضاف للبيمنت شيت', 'added to the payment sheet')} ${sh.ps_no}`, { kind: 'proc', ref: r.id }); toast(`✔ ${sh.ps_no}`); pageSupDues(); } catch (e) { fail(e); b.disabled = false; } });
  $$('[data-rno]', P).forEach(b => b.onclick = async () => { const n = await prompt2(L('سبب الرفض', 'Reason'), ''); if (!n) return; const r = reqs.find(x => x.id === Number(b.dataset.rno));
    await S.sb.from('pay_requests').update({ status: 'rejected', acc_note: n, acc_by_name: myName(), acc_at: new Date().toISOString() }).eq('id', r.id);
    await notify('procurement', `💸 ${r.req_no || ''} ${r.payee}: ${L('اترفض', 'rejected')} — ${n}`, { kind: 'proc', ref: r.id }); pageSupDues(); });
  wireSupAlerts(P, alerts, pageSupDues);
}
function supAlertTxt(a) {
  const d = a.needed_by ? dayDiff(a.needed_by) : null; const when = d == null ? '' : d < 0 ? L('متأخر', 'overdue') : d === 0 ? L('النهارده', 'today') : d === 1 ? L('بكرة', 'tomorrow') : d === 2 ? L('بعد بكرة', 'after tomorrow') : a.needed_by;
  return `🔔 <b>${esc(a.payee)}</b> — ${L('لازم ياخد', 'must receive')} <b class="num">${a.amount ? money(a.amount) : '—'}</b> ${when ? `<b>${esc(when)}</b>` : ''}${a.alert_count > 1 ? ` <span class="pill out">×${a.alert_count}</span>` : ''}
    ${a.note ? `<span class="muted"> — ${esc(a.note)}</span>` : ''} <span class="muted">(${esc(a.by_name || '')})</span>`;
}
function supAlertHtml(a, acc) {
  const d = a.needed_by ? dayDiff(a.needed_by) : null;
  return `<div class="malert ${d != null && d <= 0 ? '' : 'warn'}"><div>${supAlertTxt(a)}</div>${acc ? `<button class="btn green sm" data-sad="${a.id}">✔ ${L('اتعمل', 'Done')}</button>` : `<button class="btn ghost sm" data-sar="${a.id}">🔁 ${L('نبّه تاني', 'Alert again')}</button>`}</div>`;
}
function wireSupAlerts(root, alerts, after) {
  $$('[data-sad]', root).forEach(b => b.onclick = async () => { const a = alerts.find(x => x.id === Number(b.dataset.sad)); const n = await prompt2(L('اتعمل إيه؟ (اختياري)', 'What was done? (optional)'), L('اتدفع / اتضاف للبيمنت شيت', 'Paid / added to the payment sheet'));
    await S.sb.from('supplier_alerts').update({ status: 'done', done_note: n || null, done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', a.id);
    await notify('procurement', `🔔 ${a.payee}: ${L('الحسابات ردت', 'accounts answered')} — ${n || ''}`, { kind: 'proc', ref: a.id }); after && after(); });
  $$('[data-sar]', root).forEach(b => b.onclick = () => supAlertAgain(alerts.find(x => x.id === Number(b.dataset.sar)), after));
}
async function supAlertAgain(a, after) {
  const log = (a.alert_log || []).concat([{ at: new Date().toISOString(), by: myName() }]);
  const { error } = await S.sb.from('supplier_alerts').update({ alert_count: (a.alert_count || 1) + 1, alert_log: log }).eq('id', a.id); if (error) return fail(error);
  await notify('accountant', `🔔 ${L('تنبيه تاني', 'Repeat alert')} (×${(a.alert_count || 1) + 1}): ${a.payee} ${a.amount ? money(a.amount) : ''} ${a.needed_by || ''}`, { kind: 'supalert', ref: a.id }); toast(L('اتبعت التنبيه تاني', 'Alert sent again')); after && after();
}
// accounts dashboard: dues summary + procurement requests + supplier alerts
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'acc' || !can.acc() || S.page === 'acc_sup_dues') return;
  const [dues, reqs, alerts] = await Promise.all([q(() => supplierDues()), q(() => fetchAll(() => S.sb.from('pay_requests').select('id').eq('status', 'requested'))), q(() => fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').order('needed_by')))]);
  alerts.forEach(a => out.push({ txt: supAlertTxt(a), btn: L('اتعمل', 'Done'), fn: async () => { await S.sb.from('supplier_alerts').update({ status: 'done', done_by_name: myName(), done_at: new Date().toISOString() }).eq('id', a.id); await notify('procurement', `🔔 ${a.payee}: ${L('الحسابات ردت — اتعمل', 'accounts answered — done')}`, { kind: 'proc', ref: a.id }); go(S.page); } }));
  if (reqs.length) out.push({ txt: `💸 <b>${reqs.length}</b> ${L('طلب صرف من المشتريات مستني', 'payment request(s) from procurement waiting')}`, btn: L('افتح', 'Open'), fn: () => go('acc_sup_dues') });
  const b = k => dues.filter(d => dueBucket(d) === k && !d.inSheet); const over = b('over'), td = b('today'), wk = b('week');
  if (over.length || td.length || wk.length) out.push({ cls: over.length ? '' : 'warn', txt: `📅 ${L('مستحقات الموردين', 'Supplier dues')}: ${over.length ? `<b class="neg">${L('متأخر', 'overdue')} ${money(over.reduce((a, d) => a + d.left, 0))} (${over.length})</b> · ` : ''}${L('النهارده', 'today')} ${money(td.reduce((a, d) => a + d.left, 0))} (${td.length}) · ${L('الأسبوع ده', 'this week')} ${money(wk.reduce((a, d) => a + d.left, 0))} (${wk.length})`, btn: L('التفاصيل', 'Details'), fn: () => go('acc_sup_dues') });
});
// accounts dashboard KPI card (next to "payables")
{ const tryCard = async () => { if (S.page !== 'acc_dash' || !can.acc()) return; const k = $('#page .kpis'); if (!k || $('#sd-kpi')) return; const dues = await supplierDues();
    const s = f => dues.filter(f).reduce((a, d) => a + d.left, 0);
    k.insertAdjacentHTML('beforeend', `<div class="kpi link" id="sd-kpi" title="${L('مستحقات الموردين', 'Supplier dues')}"><div class="v num">${money(s(d => d.due && d.days <= 7))}</div><div class="l">${L('مستحق للموردين خلال أسبوع', 'Due to suppliers within a week')} <span class="neg">(${L('متأخر', 'overdue')} ${money(s(d => d.due && d.days < 0))})</span></div></div>`);
    $('#sd-kpi').onclick = () => go('acc_sup_dues'); };
  const base = go; go = async function (p, r) { await base(p, r); try { await tryCard(); } catch (e) { console.warn(e); } }; }

// ---------------- procurement: payment request + supplier payment alert ----------------
async function supPick() { if (!S.suppliers) S.suppliers = await fetchAll(() => S.sb.from('suppliers').select('id,name').order('name')).catch(() => []); return S.suppliers; }
async function payRequestForm(pre = {}) {
  const sups = await supPick();
  const m = modal({ title: '💸 ' + L('طلب صرف للحسابات', 'Payment request to accounts'), body: `<div class="form-grid">
      <div class="field span2"><label>${L('المورد / مقدم الخدمة', 'Supplier / service provider')} *</label><input id="pr-p" list="pr-sl" value="${esc(pre.payee || '')}" placeholder="${L('اختار مورد أو اكتب اسم مقدم الخدمة', 'Pick a supplier or type a service provider')}"><datalist id="pr-sl">${sups.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('المبلغ', 'Amount')} *</label><input id="pr-a" type="number" step="0.01" class="ltr" value="${pre.amount || ''}"></div>
      <div class="field"><label>${L('مطلوب قبل', 'Needed by')}</label><input id="pr-d" type="date" value="${pre.needed_by || today()}"></div>
      <div class="field span2"><label>${L('السبب / مقابل إيه', 'Reason / for')}</label><input id="pr-r" value="${esc(pre.reason || '')}"></div>
      <div class="field span2"><label>${L('مرفق (فاتورة / عرض سعر) — اختياري', 'Attachment (invoice / quote) — optional')}</label><input id="pr-f" type="file"></div></div>`,
    foot: `<button class="btn green" id="pr-ok">${L('إرسال للحسابات', 'Send to accounts')}</button>` });
  $('#pr-ok', m.el).onclick = async () => {
    const payee = $('#pr-p', m.el).value.trim(), amount = Number($('#pr-a', m.el).value) || 0; if (!payee || amount <= 0) return toast(L('اكتب المورد والمبلغ', 'Enter the payee and amount'), true);
    const sup = sups.find(s => s.name.trim().toLowerCase() === payee.toLowerCase());
    const f = $('#pr-f', m.el).files[0]; let file_path = null; if (f) { try { file_path = (await uploadFiles('PO', 'procurement', [f]))[0]; } catch (e) { return fail(e); } }
    const { count } = await S.sb.from('pay_requests').select('id', { count: 'exact', head: true });
    const req_no = `PRQ-${today().slice(0, 4)}-${String((count || 0) + 1).padStart(3, '0')}`;
    const { data, error } = await S.sb.from('pay_requests').insert({ req_no, payee, supplier_id: sup?.id || null, po_id: pre.po_id || null, project_no: pre.project_no || null, amount, reason: $('#pr-r', m.el).value.trim() || null, needed_by: $('#pr-d', m.el).value || null, file_path, status: 'requested', by_name: myName() }).select().single();
    if (error) return fail(error);
    await notify('accountant', `💸 ${req_no}: ${L('طلب صرف', 'payment request')} — ${payee} — ${money(amount)}${data.needed_by ? ' — ' + L('قبل', 'by') + ' ' + data.needed_by : ''}`, { kind: 'payreq', ref: data.id, project_no: pre.project_no || null });
    m.close(); toast(`✔ ${req_no}`); if (S.page === 'proc_pay') pageProcPay(); };
}
async function supAlertForm(pre = {}) {
  const sups = await supPick();
  const m = modal({ title: '🔔 ' + L('تنبيه دفع لمورد (مش طلب صرف)', 'Supplier payment alert (not a payment request)'), body: `<div class="msg">${L('ده تنبيه للحسابات إن المورد ده لازم ياخد فلوس في ميعاد معين. ممكن تكرره، وكل مرة بتتعد وتتسجل.', 'An alert to accounts that this supplier must be paid by a date. You can repeat it; every repeat is counted and logged.')}</div><div class="form-grid">
      <div class="field span2"><label>${L('المورد', 'Supplier')} *</label><input id="sa-p" list="sa-sl" value="${esc(pre.payee || '')}"><datalist id="sa-sl">${sups.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist></div>
      <div class="field"><label>${L('المبلغ', 'Amount')}</label><input id="sa-a" type="number" step="0.01" class="ltr" value="${pre.amount || ''}"></div>
      <div class="field"><label>${L('إمتى', 'When')}</label><select id="sa-w"><option value="0">${L('النهارده', 'Today')}</option><option value="1">${L('بكرة', 'Tomorrow')}</option><option value="2">${L('بعد بكرة', 'After tomorrow')}</option><option value="d">${L('تاريخ…', 'Date…')}</option></select></div>
      <div class="field hidden" id="sa-dw"><label>${L('التاريخ', 'Date')}</label><input id="sa-d" type="date" value="${today()}"></div>
      <div class="field span2"><label>${L('ملاحظة', 'Note')}</label><input id="sa-n" placeholder="${L('مثلاً: مش هيسلم الشحنة غير لما ياخد الدفعة', 'e.g. will not deliver until paid')}"></div></div>`,
    foot: `<button class="btn green" id="sa-ok">🔔 ${L('نبّه الحسابات', 'Alert accounts')}</button>` });
  $('#sa-w', m.el).onchange = e => $('#sa-dw', m.el).classList.toggle('hidden', e.target.value !== 'd');
  $('#sa-ok', m.el).onclick = async () => {
    const payee = $('#sa-p', m.el).value.trim(); if (!payee) return toast(L('اختار المورد', 'Choose the supplier'), true);
    const w = $('#sa-w', m.el).value, needed_by = w === 'd' ? $('#sa-d', m.el).value : supAddDays(today(), Number(w));
    const sup = sups.find(s => s.name.trim().toLowerCase() === payee.toLowerCase()), amount = Number($('#sa-a', m.el).value) || null;
    const old = (await fetchAll(() => S.sb.from('supplier_alerts').select('*').eq('status', 'open').eq('payee', payee)).catch(() => []))[0];
    if (old) { await supAlertAgain(old); m.close(); if (S.page === 'proc_pay') pageProcPay(); return; }   // same supplier still open → count it as a repeat
    const { data, error } = await S.sb.from('supplier_alerts').insert({ payee, supplier_id: sup?.id || null, po_id: pre.po_id || null, amount, needed_by, note: $('#sa-n', m.el).value.trim() || null, status: 'open', alert_count: 1, by_name: myName(), alert_log: [{ at: new Date().toISOString(), by: myName() }] }).select().single();
    if (error) return fail(error);
    await notify('accountant', `🔔 ${payee} — ${L('لازم ياخد', 'must receive')} ${amount ? money(amount) : ''} ${L('قبل', 'by')} ${needed_by}`, { kind: 'supalert', ref: data.id });
    m.close(); toast(L('اتبعت التنبيه للحسابات', 'Alert sent to accounts')); if (S.page === 'proc_pay') pageProcPay(); };
}
const PRQ_ST = { requested: [L('عند الحسابات', 'With accounts'), 'ret'], in_sheet: [L('في البيمنت شيت', 'In payment sheet'), 'in'], paid: [L('اتدفع', 'Paid'), 'in'], rejected: [L('مرفوض', 'Rejected'), 'out'] };
async function pageProcPay() {
  const P = $('#page'), pr = can.proc();
  const [reqs, alerts] = await Promise.all([fetchAll(() => S.sb.from('pay_requests').select('*').order('id', { ascending: false }).limit(200)).catch(() => []), fetchAll(() => S.sb.from('supplier_alerts').select('*').order('id', { ascending: false }).limit(200)).catch(() => [])]);
  // a request whose payment-sheet line got paid → paid
  const ins = reqs.filter(r => r.status === 'in_sheet' && r.line_id);
  if (ins.length) { const ls = (await S.sb.from('payment_sheet_lines').select('id,paid_move_id,decision').in('id', ins.map(r => r.line_id))).data || [];
    for (const r of ins) { const l = ls.find(x => x.id === r.line_id); const st = l?.paid_move_id ? 'paid' : l?.decision === 'rejected' ? 'rejected' : null;
      if (st) { r.status = st; S.sb.from('pay_requests').update({ status: st }).eq('id', r.id).then(() => {}, () => {}); } } }
  P.innerHTML = `<div class="page-head"><h1>💸 ${L('طلبات الصرف وتنبيهات الموردين', 'Payment requests & supplier alerts')}</h1><div class="grow"></div>
      ${pr ? `<button class="btn ghost" id="pp-al">🔔 ${L('تنبيه دفع لمورد', 'Supplier payment alert')}</button><button class="btn green" id="pp-rq">+ ${L('طلب صرف', 'Payment request')}</button>` : ''}</div>
    <h3 class="sec">🔔 ${L('التنبيهات المفتوحة', 'Open alerts')}</h3><div class="sa-list">${alerts.filter(a => a.status === 'open').map(a => supAlertHtml(a, false)).join('') || `<div class="muted">${L('مفيش', 'None')}</div>`}</div>
    <h3 class="sec">💸 ${L('طلبات الصرف', 'Payment requests')}</h3><table class="grid"><thead><tr><th>${L('رقم', 'No.')}</th><th>${L('لمين', 'Payee')}</th><th>${L('المبلغ', 'Amount')}</th><th>${L('مطلوب قبل', 'Needed by')}</th><th>${L('السبب', 'Reason')}</th><th>${L('الحالة', 'Status')}</th></tr></thead><tbody>
      ${reqs.map(r => `<tr><td class="ltr"><b>${esc(r.req_no || '')}</b></td><td>${esc(r.payee)}</td><td class="num">${money(r.amount)}</td><td class="ltr">${esc(r.needed_by || '')}</td><td>${esc(r.reason || '')}</td><td><span class="pill ${PRQ_ST[r.status]?.[1]}">${PRQ_ST[r.status]?.[0]}</span>${r.acc_note ? ' — ' + esc(r.acc_note) : ''}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">${L('مفيش', 'None')}</td></tr>`}</tbody></table>
    <h3 class="sec">✔ ${L('تنبيهات اتردت', 'Answered alerts')}</h3><table class="grid"><tbody>${alerts.filter(a => a.status !== 'open').slice(0, 30).map(a => `<tr><td>${esc(a.payee)}</td><td class="num">${a.amount ? money(a.amount) : ''}</td><td class="ltr">${esc(a.needed_by || '')}</td><td>×${a.alert_count}</td><td>${esc(a.done_note || '')} — ${esc(a.done_by_name || '')}</td></tr>`).join('') || `<tr><td class="muted">${L('مفيش', 'None')}</td></tr>`}</tbody></table>`;
  if ($('#pp-rq')) $('#pp-rq').onclick = () => payRequestForm();
  if ($('#pp-al')) $('#pp-al').onclick = () => supAlertForm();
  wireSupAlerts(P, alerts, pageProcPay);
}
// buttons on the purchase order page
{ const base = openPo; openPo = async function (id) { await base(id); if (!can.proc()) return; const h = $('#page .page-head'); if (!h || $('#po-prq')) return;
    const { data: p } = await S.sb.from('v_pos').select('id,po_no,supplier_id,supplier_name,project_no,total,status').eq('id', id).maybeSingle(); if (!p || ['draft', 'cancelled'].includes(p.status)) return;
    h.insertAdjacentHTML('beforeend', `<button class="btn ghost" id="po-prq">💸 ${L('طلب صرف', 'Payment request')}</button><button class="btn ghost" id="po-sal">🔔 ${L('تنبيه دفع', 'Payment alert')}</button>`);
    $('#po-prq').onclick = () => payRequestForm({ payee: p.supplier_name, po_id: p.id, project_no: p.project_no, reason: p.po_no });
    $('#po-sal').onclick = () => supAlertForm({ payee: p.supplier_name, po_id: p.id }); }; }
Object.assign(PAGES, {
  acc_sup_dues: { t: L('مستحقات الموردين', 'Supplier dues'), ico: '📅', r: () => pageSupDues(), g: 'acc' },
  proc_pay: { t: L('طلبات الصرف والتنبيهات', 'Payment requests & alerts'), ico: '💸', r: () => pageProcPay(), g: 'proc' } });
// procurement dashboard: open alerts it raised that accounts did not answer yet
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'proc' || !can.proc() || S.page === 'proc_pay') return;
  const al = await q(() => fetchAll(() => S.sb.from('supplier_alerts').select('id,payee,amount,needed_by,alert_count').eq('status', 'open')));
  if (al.length) out.push({ cls: 'warn', txt: `🔔 ${al.length} ${L('تنبيه دفع لموردين لسه الحسابات ما ردتش عليه', 'supplier payment alert(s) not answered by accounts yet')} — ${al.slice(0, 3).map(a => esc(a.payee)).join('، ')}`, btn: L('افتح', 'Open'), fn: () => go('proc_pay') });
});
if (typeof NOTICE_GO === 'object') Object.assign(NOTICE_GO, { payreq: 'acc_sup_dues', supalert: 'acc_sup_dues' });

// =====================================================================================
// Desktop updates: a full-screen update screen — the program stops, the download shows on screen,
// then the program reopens on the new version (the installed shell stays as it is)
// =====================================================================================
(function () {
  if (!window.desktop || !window.desktop.checkUpdate || !window.desktop.applyUpdate) return;
  const cmpV = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
  let shown = false;
  async function currentVer() { const v = String(await window.desktop.version() || ''); return /web/.test(v) ? null : v.trim(); }
  async function manifest() {
    const cfg = await window.desktop.getConfig(); if (!cfg?.supabaseUrl) return null;
    const base = cfg.supabaseUrl.replace(/\/+$/, '') + '/storage/v1/object/public/app-updates/';
    const r = await fetch(base + 'manifest.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null;
    const m = await r.json(); m._base = base; return m;
  }
  // rough download speed from a ~1 MB sample, to show a progress estimate while the program downloads
  async function sampleSpeed(m) {
    const f = (m.files || []).filter(x => x.s > 300000 && x.s < 2000000).sort((a, b) => a.s - b.s)[0]; if (!f) return null;
    const t0 = performance.now(); const r = await fetch(m._base + m.folder + '/' + f.p + '?s=' + Date.now(), { cache: 'no-store' }); await r.arrayBuffer();
    return f.s / Math.max(0.2, (performance.now() - t0) / 1000);   // bytes per second
  }
  function overlay(m) {
    let o = $('#upd-screen'); if (!o) { o = document.createElement('div'); o.id = 'upd-screen'; document.body.appendChild(o); }
    $('#upd-bar')?.remove();
    const total = (m.files || []).reduce((a, f) => a + (f.s || 0), 0);
    o.innerHTML = `<div class="upd-card"><img src="logo.png" alt="RAFCO"><h2>${L('تحديث جديد للبرنامج', 'New program update')} <span class="ltr">v${esc(m.version)}</span></h2>
      <div class="upd-notes">${esc(((t) => { const k = t.slice(1).search(/تحديث \d+\.\d+\.\d+:/); return k >= 0 ? t.slice(0, k + 1) : t; })(String(m.notes || '')).split(' — ').slice(0, 8).join(' • ')).slice(0, 700)}</div>
      <div id="upd-st"><div class="upd-msg">⏳ ${L('البرنامج هيقف ويبدأ التحديث خلال', 'The program will stop and update in')} <b id="upd-cd">20</b> ${L('ثانية — احفظ أي شغل مفتوح', 'seconds — save any open work')}</div>
        <button class="btn green" id="upd-now">⬇ ${L('ابدأ التحديث دلوقتي', 'Update now')}</button></div></div>`;
    let left = 20; const tm = setInterval(() => { left--; const c = $('#upd-cd'); if (c) c.textContent = left; if (left <= 0) { clearInterval(tm); go1(); } }, 1000);
    $('#upd-now').onclick = () => { clearInterval(tm); go1(); };
    let started = false;
    async function go1() {
      if (started) return; started = true;
      const st = $('#upd-st'); const t0 = Date.now(); let speed = null, pct = 0;
      st.innerHTML = `<div class="upd-msg">⬇ ${L('جاري تحميل التحديث… البرنامج واقف لحد ما يخلص', 'Downloading the update… the program is stopped until it finishes')}</div>
        <div class="upd-prog"><div id="upd-fill"></div></div><div class="upd-sub"><span id="upd-pct">0%</span> · <span class="ltr">${(total / 1048576).toFixed(1)} MB</span> · <span id="upd-el">0 ${L('ث', 's')}</span></div>`;
      sampleSpeed(m).then(s => { speed = s; }, () => {});
      const ti = setInterval(() => { const el = (Date.now() - t0) / 1000; $('#upd-el') && ($('#upd-el').textContent = Math.round(el) + ' ' + L('ث', 's'));
        pct = speed ? Math.min(95, (el * speed / Math.max(total, 1)) * 100) : Math.min(90, pct + (90 - pct) * 0.04);
        if ($('#upd-fill')) $('#upd-fill').style.width = pct.toFixed(0) + '%'; if ($('#upd-pct')) $('#upd-pct').textContent = pct.toFixed(0) + '%'; }, 500);
      let v = null, err = null; try { v = await window.desktop.checkUpdate(); } catch (e) { err = e.message; }
      clearInterval(ti);
      if (v) {
        $('#upd-fill').style.width = '100%'; $('#upd-pct').textContent = '100%';
        st.insertAdjacentHTML('beforeend', `<div class="upd-msg ok">✔ ${L('التحديث خلص — البرنامج بيفتح تاني…', 'Update finished — the program is reopening…')}</div>`);
        setTimeout(() => window.desktop.applyUpdate(), 1500);
      } else {
        st.innerHTML = `<div class="upd-msg bad">⚠ ${L('التحميل ما كملش', 'The download did not finish')}${err ? ' — ' + esc(err) : ''} — ${L('غالباً النت', 'probably the connection')}</div>
          <button class="btn green" id="upd-retry">🔁 ${L('حاول تاني', 'Try again')}</button> <button class="btn ghost" id="upd-skip">${L('كمّل على النسخة الحالية', 'Continue on the current version')}</button>`;
        $('#upd-retry').onclick = () => { started = false; go1(); };
        $('#upd-skip').onclick = () => { o.remove(); shown = false; };
      }
    }
  }
  async function poll() {
    if (shown) return;
    try {
      const cur = await currentVer(); if (!cur) return;
      const m = await manifest(); if (!m || !m.version || cmpV(m.version, cur) <= 0) return;
      const sv = window.desktop.shellVersion ? await window.desktop.shellVersion() : null;
      if (m.minShell && sv && cmpV(sv, m.minShell) < 0) return;   // needs a new installer — the old message handles it
      shown = true; overlay(m);
    } catch (e) { console.warn('update poll', e); }
  }
  // the program's own background download finished → same screen (it goes fast because the files are already there)
  window.desktop.onUpdateReady && window.desktop.onUpdateReady(() => { if (!shown) poll(); });
  setTimeout(poll, 6000);
  setInterval(poll, 5 * 60 * 1000);
})();

// ======================================================================
//  2.12.2 — a quotation released while Word could not convert has no PDF: make it now (desktop) when Sales sends or downloads it
// ======================================================================
async function ensureQuotePdf(r) {
  const { data: d } = await S.sb.from('quote_docs').select('id,rev,docx_path,pdf_path').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d || d.pdf_path || !d.docx_path) return d;
  if (!window.desktop?.docxToPdf) return d;
  const st = toast(L('جاري تحويل الكوتيشن لـ PDF…', 'Making the quotation PDF…'));
  try {
    const { blob, name } = await getBlob(d.docx_path);
    const pdfName = String(name || `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}`).replace(/^[a-z0-9]+_(?=RAFCO)/, '').replace(/\.docx$/i, '') + '.pdf';
    const res = await window.desktop.docxToPdf(new Uint8Array(await blob.arrayBuffer()), pdfName);
    if (res?.error) throw new Error(res.error);
    const path = await putFile(r.pcode, 'quotation', pdfName, new Blob([res.pdf], { type: 'application/pdf' }));
    await S.sb.from('quote_docs').update({ pdf_path: path }).eq('id', d.id);
    return { ...d, pdf_path: path };
  } catch (e) {
    toast(L('Word مقدرش يحول الكوتيشن PDF: ', 'Word could not make the PDF: ') + (e.message || e), true); return d;
  }
}

// ======================================================================
//  2.12.3 — a task the PM put on hold: no timer start / resume for the engineer or the department head until the PM lifts it
// ======================================================================
{ const base = openJob; openJob = async function (j, stage) {
    await base(j, stage);
    const { data: f } = await S.sb.from('eng_jobs').select('pm_hold,pm_hold_reason,pm_held_by_name,pm_held_at').eq('id', j.id).maybeSingle();
    if (!f?.pm_hold) return;
    const { body, foot } = lastModal(); if (!body || !foot) return;
    ['#jt-go', '#jt-res', '#jt-back', '#oj-acc', '#jt-fin'].forEach(s => $(s, foot)?.remove());
    body.insertAdjacentHTML('afterbegin', `<div class="msg err">⏸ ${L('مدير المشروع عامل هولد على الشغلانة دي — الشغل واقف لحد ما يفك الهولد', 'The PM put this task on hold — work stops until the hold is lifted')}${f.pm_hold_reason ? ': <b>' + esc(f.pm_hold_reason) + '</b>' : ''} <span class="muted">(${esc(f.pm_held_by_name || '')} ${esc(String(f.pm_held_at || '').slice(0, 10))})</span></div>`);
  }; }

// ======================================================================
//  2.12.4 — fabrication (assembly): a stage can only be done when the stage right before it is DONE and has QC OK
//  (the old rule let a piece skip a stage that was not done yet). N/A stages are skipped over.
// ======================================================================
{ const ORDER = ['st_fab', 'st_weld', 'st_blast', 'st_paint'];
  const base = setStage; setStage = async function (o) {
    if (o?.dept === 'fabrication' && o.val === 'yes' && ORDER.indexOf(o.stage) > 0 && o.items?.length) {
      const { data: fresh, error } = await S.sb.from('fab_items').select('id,mark,piece_no,qc,st_fab,st_weld,st_blast,st_paint').in('id', o.items.map(i => i.id));
      if (error) { fail(error); return false; }
      const why = { notdone: [], wait: [], rej: [] };
      for (const i of fresh || []) {
        let p = ORDER.indexOf(o.stage) - 1; while (p >= 0 && i[ORDER[p]] === 'na') p--;
        if (p < 0) continue; const pk = ORDER[p], q = (i.qc || {})[pk], tag = `${i.mark}-${i.piece_no || 1}`;
        if (i[pk] !== 'yes') why.notdone.push(`${tag} (${STAGE_LBL(pk)})`);
        else if (q?.st === 'rej') why.rej.push(`${tag} (${STAGE_LBL(pk)})`);
        else if (q?.st !== 'ok') why.wait.push(`${tag} (${STAGE_LBL(pk)})`);
      }
      const n = why.notdone.length + why.wait.length + why.rej.length;
      if (n) {
        const part = (arr, t) => arr.length ? `<p><b>${t} (${arr.length}):</b> <span class="ltr">${esc(arr.slice(0, 15).join('، '))}${arr.length > 15 ? ' …' : ''}</span></p>` : '';
        modal({ title: '⛔ ' + L('مينفعش تنقل للمرحلة دي', 'Cannot move to this stage'),
          body: `<p>${L('أي قطعة لازم تكون خلّصت المرحلة اللي قبلها وأخدت QC OK عليها قبل ما تتنقل للمرحلة اللي بعدها.', 'Each piece must have finished the stage before it and got QC OK on it before it moves on.')}</p>
            ${part(why.notdone, L('المرحلة اللي قبلها لسه ما خلصتش', 'Previous stage not done yet'))}${part(why.wait, L('مستنية QC OK على المرحلة اللي قبلها', 'Waiting for QC OK on the previous stage'))}${part(why.rej, L('مرفوضة من QC — لازم تتصلّح وتتفحص تاني', 'Rejected by QC — fix and re-inspect'))}
            <p class="muted">${n === o.items.length ? '' : L('شيل القطع دي من التحديد وكمّل بالباقي.', 'Untick these pieces and carry on with the rest.')}</p>` });
        return false;
      }
    }
    return base(o);
  }; }

// ======================================================================
//  2.12.5 — the PM (or the CEO) can take back a shipping request: "Cancel for now" with a reason, as long as nothing left the factory
// ======================================================================
{ const PRE = ['requested', 'prod_ok', 'store_ok', 'rent_requested', 'fleet', 'scheduled', 'loading'];
  const base = openTrip; openTrip = async function (id, after) {
    await base(id, after);
    if (!(isCEO() || can.pm())) return;
    const [{ data: t }, tvs] = await Promise.all([S.sb.from('transport_requests').select('*').eq('id', id).single(), fetchAll(() => S.sb.from('trip_vehicles').select('id,dn_id').eq('tr_id', id)).catch(() => [])]);
    if (!t || !PRE.includes(t.status)) return;
    const { bg, foot } = lastModal(); if (!foot) return;
    if (tvs.some(v => v.dn_id)) { foot.insertAdjacentHTML('afterbegin', `<span class="muted">${L('في عربيات اتعمل لها دليفري نوت — مينفعش تتلغي', 'Some vehicles already have a delivery note — cannot be cancelled')}</span>`); return; }
    foot.insertAdjacentHTML('afterbegin', `<button class="btn red" id="tp-cfn">✖ ${L('إلغاء الشحن دلوقتي (Cancel for now)', 'Cancel for now')}</button>`);
    $('#tp-cfn', foot).onclick = async () => {
      const r = await prompt2(L('سبب إلغاء طلب الشحن (إجباري)', 'Reason for cancelling the shipment (required)'), ''); if (r === null) return;
      if (!r.trim()) return toast(L('السبب إجباري', 'The reason is required'), true);
      if (!(await confirmBox(`${L('إلغاء طلب الشحن', 'Cancel shipping request')} ${t.tr_no}؟ ${L('القطع هترجع متاحة للشحن تاني.', 'The pieces become available to ship again.')}`))) return;
      const note = `${L('اتلغى', 'Cancelled')} (${myName()}): ${r.trim()}`;
      const { error } = await S.sb.from('transport_requests').update({ status: 'cancelled', notes: (t.notes ? t.notes + ' — ' : '') + note }).eq('id', id); if (error) return fail(error);
      await logEvent({ pcode: t.project_no }, 'trip:cancelled', `${t.tr_no} — ${r.trim()} (${myName()})`);
      const to = ['fabrication', 'dept:fabrication', 'storekeeper', 'fleet', isCEO() ? 'pm' : 'ceo'];
      await notify(to, `✖ ${t.tr_no} ${t.project_no}: ${isCEO() ? L('المدير العام', 'the CEO') : L('مدير المشروع', 'the PM')} ${L('لغى طلب الشحن — وقّفوا التجهيز', 'cancelled the shipping request — stop preparing it')} — ${r.trim()}`, { project_no: t.project_no, kind: 'fleet', ref: id });
      bg?.remove(); refreshInbox(); toast(L('طلب الشحن اتلغى ✔', 'Shipping request cancelled ✔')); after ? after() : go(S.page);
    };
  }; }

// ======================================================================
//  2.12.5 — the store gets an alert on its module when fleet has set the vehicles and drivers (status "loading")
// ======================================================================
MOD_ALERT_HOOKS.push(async (g, out, q) => {
  if (g !== 'store' || !isStore()) return;
  const trs = await q(() => fetchAll(() => S.sb.from('transport_requests').select('id,tr_no,project_no,item_ids,weight_kg,destination,depart_at').eq('status', 'loading').order('id')));
  if (!trs.length) return;
  const tvs = await q(() => fetchAll(() => S.sb.from('trip_vehicles').select('tr_id,plate,driver_name,dn_id').in('tr_id', trs.map(t => t.id))));
  trs.forEach(t => { const vs = tvs.filter(v => v.tr_id === t.id), left = vs.filter(v => !v.dn_id);
    out.push({ txt: `🚛 <b class="ltr">${esc(t.tr_no || '')}</b> — ${esc(t.project_no)} ${esc(pname(t.project_no))} — ${fmt((t.item_ids || []).length)} ${L('قطعة', 'pcs')} / ${fmt(nz(t.weight_kg) / 1000, 2)} t → ${esc(t.destination || '')}
      — ${vs.map(v => `<span class="ltr">${esc(v.plate || '')}</span>${v.driver_name ? ' (' + esc(v.driver_name) + ')' : ''}${v.dn_id ? ' ✔' : ''}`).join('، ')}${t.depart_at ? ` — ${L('التحرك', 'departs')} <span class="num">${esc(String(t.depart_at).slice(0, 16).replace('T', ' '))}</span>` : ''}
      <span class="muted">${L('الحركة جهزت العربيات والسواقين — حمّل واعمل الدليفري نوت', 'fleet set the vehicles and drivers — load and issue the delivery notes')}${vs.length && left.length < vs.length ? ` (${vs.length - left.length}/${vs.length} ${L('اتحملت', 'loaded')})` : ''}</span>`,
      btn: L('افتح', 'Open'), fn: () => openTrip(t.id) }); });
});
{ const ob = openByCode; openByCode = async function (it) { const [, , , kind, x] = it;
    if (kind === 'trip') { const { data: t } = await S.sb.from('transport_requests').select('status').eq('id', x).maybeSingle();
      if (t?.status === 'loading') { await go('store_ship'); return openTrip(x); } }
    return ob(it); }; }

// ======================================================================
//  2.12.5 — QC check record per item: every OK / Reject is kept (date + time automatic, note, photos of the problem);
//  the item history (production stages → QC checks → shipping) opens from QC, Fabrication and Project Management
// ======================================================================
function qcCheckForm(st, sel, k) {
  return new Promise(res => {
    const lbl = (QC_ST.find(x => x[0] === k) || [k, k, k]);
    const m = modal({ title: `${st === 'ok' ? '✔ QC OK' : '✖ QC Reject'} — ${L(lbl[2], lbl[1])} — ${sel.length} ${L('قطعة', 'pcs')}`,
      body: `<p class="ltr muted">${esc(sel.slice(0, 12).map(i => i.mark + (i.kind === 'part' ? '' : '-' + (i.piece_no || 1))).join('، '))}${sel.length > 12 ? ' …' : ''}</p>
        <div class="field"><label>${st === 'rej' ? L('المشكلة / سبب الرفض *', 'Problem / reject reason *') : L('ملاحظة (اختياري)', 'Note (optional)')}</label><textarea id="qf-n" rows="3"></textarea></div>
        <div class="field"><label>📷 ${L('صور (اختياري)', 'Photos (optional)')}</label><input type="file" id="qf-f" accept="image/*" multiple capture="environment"><div id="qf-pv" class="qc-thumbs"></div></div>
        <div class="muted" style="font-size:12px">🕘 ${L('التاريخ والوقت بيتسجلوا أوتوماتيك', 'Date and time are recorded automatically')}: <span class="num">${esc(dtShort(new Date().toISOString()))}</span> — ${esc(myName())}</div>`,
      foot: `<button class="btn ${st === 'ok' ? 'green' : 'red'}" id="qf-ok">${st === 'ok' ? '✔ QC OK' : '✖ Reject'}</button>` });
    let done = false; const fin = v => { if (done) return; done = true; res(v); };
    $('#qf-f', m.el).onchange = e => { $('#qf-pv', m.el).innerHTML = [...e.target.files].map(f => `<img src="${URL.createObjectURL(f)}">`).join(''); };
    $('#qf-ok', m.el).onclick = () => { const note = $('#qf-n', m.el).value.trim(); if (st === 'rej' && !note) return toast(L('اكتب المشكلة', 'Describe the problem'), true);
      const files = [...$('#qf-f', m.el).files]; m.close(); fin({ note, files }); };
    new MutationObserver((_, o) => { if (!document.body.contains(m.el)) { o.disconnect(); fin(null); } }).observe(document.body, { childList: true, subtree: true });
  });
}
const QC_STAGE_ORDER = [['cut', 'Cutting', 'القص'], ['st_fab', 'Fabrication', 'التجميع'], ['st_weld', 'Welding', 'اللحام'], ['st_blast', 'Sand Blasting', 'الساند بلاست'], ['st_paint', 'Painting', 'الدهان'], ['ship', 'Before shipping', 'قبل الشحن']];
async function itemHistory(id) {
  const { data: i } = await S.sb.from('fab_items').select('*').eq('id', id).maybeSingle(); if (!i) return toast(L('القطعة مش موجودة', 'Item not found'), true);
  const [checks, work, dn] = await Promise.all([
    fetchAll(() => S.sb.from('qc_checks').select('*').eq('item_id', id).order('checked_at')).catch(() => []),
    fetchAll(() => S.sb.from('stage_work').select('stage,person_name,role,hours,work_date').eq('item_id', id)).catch(() => []),
    i.dn_id ? S.sb.from('delivery_notes').select('*').eq('id', i.dn_id).maybeSingle().then(r => r.data, () => null) : null]);
  const tag = i.mark + (i.kind === 'part' ? '' : '-' + (i.piece_no || 1));
  const stages = QC_STAGE_ORDER.filter(([k]) => i.kind === 'part' ? k === 'cut' : k !== 'cut');
  const doneOf = k => k === 'cut' ? (i.cut ? i.cut_at || true : null) : k === 'ship' ? (i.ready_ship ? i.ready_at || true : null) : (i[k] === 'yes' ? i[k + '_at'] || true : i[k] === 'na' ? 'na' : null);
  const rows = stages.map(([k, en, ar]) => { const d = doneOf(k), ws = work.filter(w => w.stage === k), cs = checks.filter(c => c.stage === k), last = cs[cs.length - 1];
    const state = d === 'na' ? '<span class="muted">N/A</span>' : last ? (last.result === 'ok' ? '<span class="pill in">QC ✔</span>' : '<span class="pill out">✖ ' + L('مرفوضة', 'Rejected') + '</span>') : d ? '<span class="pill ret">' + L('مستنية QC', 'Waiting QC') + '</span>' : '<span class="muted">—</span>';
    return `<div class="ih-st"><div class="ih-h"><b>${L(ar, en)}</b> ${state}${d && d !== 'na' && d !== true ? ` <span class="muted num">${L('اتعمل', 'done')} ${esc(String(d).slice(0, 10))}</span>` : ''}
        ${ws.length ? `<span class="muted"> — ${esc([...new Set(ws.map(w => w.person_name))].join('، '))} · ${fmt(ws.reduce((a, w) => a + nz(w.hours), 0), 1)}h</span>` : ''}</div>
      ${cs.length ? `<div class="ih-cs">${cs.map((c, n) => `<div class="ih-c ${c.result}"><span class="num">${n + 1}.</span> ${c.result === 'ok' ? '✔ OK' : '✖ Reject'} — <span class="num">${esc(dtShort(c.checked_at))}</span> — ${esc(c.checked_by_name || '')}
          ${c.note ? `<div>${esc(c.note)}</div>` : ''}${(c.photos || []).length ? `<div class="qc-thumbs">${c.photos.map(p => `<img data-ph="${esc(p)}" alt="📷" title="${L('دوس للتكبير', 'click to enlarge')}">`).join('')}</div>` : ''}</div>`).join('')}</div>` : ''}</div>`; }).join('');
  const ship = dn ? `<div class="ih-st"><div class="ih-h"><b>🚚 ${L('الشحن', 'Shipping')}</b> <span class="pill in">DN ${esc(dn.dn_no || '')}</span> <span class="muted">${esc(dn.truck_no || '')} — ${esc(dn.driver_name || '')} — <span class="num">${esc(dtShort(dn.issued_at || dn.created_at))}</span>${(dn.received_at || dn.recv_at) ? ` — ${L('اتستلمت في الموقع', 'received at site')} <span class="num">${esc(dtShort(dn.received_at || dn.recv_at))}</span>` : ''}</span></div></div>` : '';
  const m = modal({ wide: true, title: `🕘 ${L('سجل القطعة', 'Item history')} — ${i.project_no} — ${tag}`,
    body: `<div class="form-grid ro"><div><label>Mark</label><b class="ltr">${esc(tag)}</b></div><div><label>${L('القطاع', 'Profile')}</label><span class="ltr">${esc(i.profile || '')}</span></div><div><label>${L('الطول', 'Length')}</label>${fmt(i.length_mm)} mm</div><div><label>${L('الوزن', 'Weight')}</label>${fmt(i.weight_kg, 1)} kg</div>
      <div><label>${L('عدد فحوصات QC', 'QC checks')}</label>${checks.length} (${checks.filter(c => c.result === 'rej').length} ${L('رفض', 'rejected')})</div><div><label>${L('المكان', 'Location')}</label>${esc(i.location || 'factory')}</div></div>
      <div class="ih">${rows}${ship}</div>${!checks.length && Object.keys(i.qc || {}).length ? `<p class="muted">${L('الفحوصات القديمة قبل التحديث ده محفوظ منها آخر نتيجة بس.', 'Checks before this update kept only their latest result.')}</p>` : ''}` });
  $$('[data-ph]', m.el).forEach(async img => { try { const { blob } = await getBlob(img.dataset.ph); img.src = URL.createObjectURL(blob); img.onclick = () => modal({ wide: true, title: '📷 ' + tag, body: `<img src="${img.src}" style="max-width:100%">` }); } catch (e) { img.alt = '⚠'; } });
}
// open the history by clicking a mark in the QC and Fabrication tables (rows that carry the item id)
document.addEventListener('click', e => {
  const g = PAGES[S.page]?.g; if (!['qa', 'fab', 'pm'].includes(g)) return;
  const cell = e.target.closest('td'); const tr = cell?.closest('tr'); if (!tr || !cell.querySelector('b') || !cell.classList.contains('ltr')) return;
  const id = Number(tr.dataset.iid || tr.querySelector('input[data-id]')?.dataset.id); if (!id || cell.cellIndex > 2) return;
  e.preventDefault(); itemHistory(id);
}, true);
// PM: a search by mark + the pieces with QC rejects, inside the project's Fabrication tab
{ const base = pmFab; pmFab = function (el, prog) { base(el, prog);
    const pno = S._pjCode || $('#page .page-head h1')?.textContent?.match(/P\d{4}/)?.[0]; if (!pno) return;
    el.insertAdjacentHTML('beforeend', `<div class="card"><h3 class="sec">🕘 ${L('سجل القطع — فحوصات QC والمراحل لحد الشحن', 'Item history — QC checks and stages up to shipping')}</h3>
      <input type="search" id="ih-q" placeholder="${L('اكتب المارك (مثلاً C3)', 'Type the mark (e.g. C3)')}" class="ltr"><div id="ih-r"></div></div>`);
    const R = $('#ih-r', el);
    const draw = async () => { const q = $('#ih-q', el).value.trim();
      let rows;
      if (q) rows = await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,kind,profile,qc').eq('project_no', pno).eq('approved', true).ilike('mark', q + '%').in('kind', ['assembly', 'part']).order('mark').order('piece_no').limit(60)).catch(() => []);
      else { const rej = await fetchAll(() => S.sb.from('qc_checks').select('item_id').eq('project_no', pno).eq('result', 'rej')).catch(() => []); const ids = [...new Set(rej.map(r => r.item_id))].slice(0, 60);
        rows = ids.length ? await fetchAll(() => S.sb.from('fab_items').select('id,mark,piece_no,kind,profile,qc').in('id', ids).order('mark')).catch(() => []) : []; }
      R.innerHTML = rows.length ? `${q ? '' : `<p class="muted">${L('القطع اللي اترفضت من QC مرة واحدة على الأقل:', 'Pieces rejected by QC at least once:')}</p>`}<div class="tbl-wrap"><table class="grid"><thead><tr><th>Mark</th><th>${L('القطاع', 'Profile')}</th><th>QC</th><th></th></tr></thead><tbody>
        ${rows.map(i => { const qs = Object.entries(i.qc || {}), rj = qs.filter(([, v]) => v?.st === 'rej'); return `<tr><td class="ltr"><b>${esc(i.mark)}${i.kind === 'part' ? '' : '-' + (i.piece_no || 1)}</b></td><td class="ltr">${esc(i.profile || '')}</td>
          <td>${rj.length ? `<span class="pill out">✖ ${rj.length}</span>` : qs.length ? '<span class="pill in">✔</span>' : '—'}</td><td><button class="btn ghost sm" data-ih="${i.id}">🕘 ${L('السجل', 'History')}</button></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="muted">${q ? L('مفيش قطع بالمارك ده', 'No piece with that mark') : L('مفيش قطع اترفضت من QC', 'No QC rejects')}</div>`;
      $$('[data-ih]', R).forEach(b => b.onclick = () => itemHistory(Number(b.dataset.ih))); };
    let t; $('#ih-q', el).oninput = () => { clearTimeout(t); t = setTimeout(draw, 350); }; draw();
  }; }
{ const base = openProject; openProject = async function (code, tab) { S._pjCode = code; return base(code, tab); }; }

// ======================================================================
//  2.12.5 — Round 13: client contacts (Sales / PM / QC), Word + PDF quotation editing by Sales,
//  automatic "Send to client" e-mails (quotation, design / detailing packages, QA/QC documents), QC records the client code
// ======================================================================
const CT_DEPTS = [['commercial', 'Commercial / Procurement', 'تجاري / مشتريات'], ['technical', 'Technical office', 'مكتب فني'], ['qa', 'QA/QC', 'الجودة'], ['project', 'Project management', 'إدارة المشروع'],
  ['installation', 'Installation', 'التركيبات'], ['site', 'Site', 'الموقع'], ['accounts', 'Accounts', 'الحسابات'], ['other', 'Other', 'أخرى']];
const ctDept = k => { const d = CT_DEPTS.find(x => x[0] === k); return d ? L(d[2], d[1]) : (k || ''); };
const canCt = () => isCEO() || can.sales() || can.pm() || qaCan();
async function loadContacts(pno) { return pno ? fetchAll(() => S.sb.from('project_contacts').select('*').eq('project_no', pno).order('dept').order('id')).catch(() => []) : []; }

async function contactsPanel(el, pno, opt = {}) {
  const rows = await loadContacts(pno), ed = canCt();
  const client = opt.client_id ? (S.clients || []).find(c => c.id === opt.client_id) : null;
  el.innerHTML = `<div class="card ct-card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 class="sec" style="margin:0">📇 ${L('جهات اتصال العميل', 'Client contacts')} <span class="muted">(${rows.length})</span></h3><div class="grow"></div>
      ${ed ? `<button class="btn green sm" id="ct-add">+ ${L('إضافة', 'Add')}</button>` : ''}</div>
    <p class="muted" style="font-size:12px;margin:4px 0">${L('لستة واحدة للمشروع — السيلز ومدير المشروع والجودة بيضيفوا عليها، وكل "Send to client" بيختار منها.', 'One list per project — Sales, the PM and QC add to it; every "Send to client" picks from it.')}</p>
    ${rows.length ? `<div class="tbl-wrap"><table class="grid"><thead><tr><th>${L('الاسم', 'Name')}</th><th>${L('الوظيفة', 'Position')}</th><th>${L('القسم', 'Department')}</th><th>E-mail</th><th>${L('موبايل', 'Mobile')}</th><th>${L('أضافه', 'Added by')}</th><th></th></tr></thead><tbody>
      ${rows.map(c => `<tr><td>${esc(c.name || '')}</td><td>${esc(c.position || '')}</td><td>${esc(ctDept(c.dept))}</td><td class="ltr">${esc(c.email || '')}</td><td class="ltr">${esc(c.phone || '')}</td><td class="muted">${esc(c.added_by_name || '')}</td>
        <td style="white-space:nowrap">${ed ? `<button class="btn ghost sm" data-cte="${c.id}">✎</button> <button class="btn ghost sm" data-ctd="${c.id}">✕</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="muted">${L('لسه مفيش جهات اتصال', 'No contacts yet')}${client?.email && ed ? ` — <a class="link" id="ct-cl">${L('أضف إيميل العميل من بياناته', 'add the client e-mail from its record')} (<span class="ltr">${esc(client.email)}</span>)</a>` : ''}</div>`}</div>`;
  const form = c => { const m = modal({ title: c ? '✎ ' + L('تعديل جهة اتصال', 'Edit contact') : '+ ' + L('جهة اتصال للعميل', 'Client contact'), body: `<div class="form-grid">
      <div class="field"><label>${L('الاسم', 'Name')}</label><input id="cf-n" value="${esc(c?.name || '')}"></div><div class="field"><label>${L('الوظيفة', 'Position')}</label><input id="cf-p" value="${esc(c?.position || '')}" placeholder="Project Manager / QA Engineer…"></div>
      <div class="field"><label>${L('القسم عند العميل', 'Client department')}</label><select id="cf-d">${CT_DEPTS.map(([k, en, ar]) => `<option value="${k}" ${k === (c?.dept || opt.dept || 'commercial') ? 'selected' : ''}>${L(ar, en)}</option>`).join('')}</select></div>
      <div class="field"><label>E-mail *</label><input id="cf-e" class="ltr" type="email" value="${esc(c?.email || '')}"></div><div class="field"><label>${L('موبايل', 'Mobile')}</label><input id="cf-m" class="ltr" value="${esc(c?.phone || '')}"></div></div>`,
      foot: `${c ? '' : `<button class="btn ghost" id="cf-more">${L('حفظ وإضافة غيره', 'Save & add another')}</button>`}<button class="btn green" id="cf-ok">${L('حفظ', 'Save')}</button>` });
    const save = async more => { const row = { name: $('#cf-n', m.el).value.trim() || null, position: $('#cf-p', m.el).value.trim() || null, dept: $('#cf-d', m.el).value, email: $('#cf-e', m.el).value.trim().toLowerCase(), phone: $('#cf-m', m.el).value.trim() || null };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return toast(L('اكتب إيميل صحيح', 'Enter a valid e-mail'), true);
      const { error } = c ? await S.sb.from('project_contacts').update(row).eq('id', c.id) : await S.sb.from('project_contacts').insert({ ...row, project_no: pno, client_id: opt.client_id || null, added_by_name: myName() });
      if (error) return fail(error); m.close(); await contactsPanel(el, pno, opt); if (more) form(null); };
    $('#cf-ok', m.el).onclick = () => save(false); $('#cf-more', m.el)?.addEventListener('click', () => save(true)); };
  $('#ct-add', el)?.addEventListener('click', () => form(null));
  $('#ct-cl', el)?.addEventListener('click', async () => { const { error } = await S.sb.from('project_contacts').insert({ project_no: pno, client_id: client.id, name: client.contact_person || client.name || null, dept: 'commercial', email: String(client.email).toLowerCase(), phone: client.phone || null, added_by_name: myName() }); if (error) return fail(error); contactsPanel(el, pno, opt); });
  $$('[data-cte]', el).forEach(b => b.onclick = () => form(rows.find(c => c.id === Number(b.dataset.cte))));
  $$('[data-ctd]', el).forEach(b => b.onclick = async () => { if (!(await confirmBox(L('حذف جهة الاتصال دي؟', 'Delete this contact?')))) return; const { error } = await S.sb.from('project_contacts').delete().eq('id', Number(b.dataset.ctd)); if (error) return fail(error); contactsPanel(el, pno, opt); });
}

// the e-mail to the client, written and attached automatically: recipients from the project contacts (department first),
// New e-mail or Reply on the client's latest mail about the project; onSent runs only after the mail really left
async function composeToClient({ pno, dept, subject, html, files = [], fileChoices = null, words, extra = [], preferReply = false, onSent, title }) {
  let st; try { st = await mailCall('status'); } catch (e) { return fail(e); }
  if (!st.linked) { toast(L('اربط إيميلك الأول من RAFCO Mail', 'Link your e-mail first in RAFCO Mail'), true); return go('mail'); }
  MB.selfAddr = st.email; S._mailSig = st.signature || '';
  const cts = await loadContacts(pno);
  const all = [...cts.map(c => ({ email: c.email, name: c.name, pos: c.position, dept: c.dept })), ...extra.filter(e => e && !cts.some(c => c.email === String(e).toLowerCase())).map(e => ({ email: String(e).toLowerCase(), name: '', dept: '' }))];
  const inDept = all.filter(c => c.dept === dept); const def = new Set((inDept.length ? inDept : all).map(c => c.email));
  const m = modal({ wide: true, title: title || '📤 Send to client — ' + pno, body: `
      ${all.length ? `<h4>${L('هيتبعت لمين', 'Recipients')}</h4><div class="ct-pick">${all.map((c, i) => `<label class="chk"><select data-rc="${i}" class="sm"><option value="to" ${def.has(c.email) ? 'selected' : ''}>To</option><option value="cc">Cc</option><option value="" ${def.has(c.email) ? '' : 'selected'}>—</option></select>
        <b>${esc(c.name || c.email)}</b> <span class="muted">${esc([c.pos, ctDept(c.dept)].filter(Boolean).join(' — '))}</span> <span class="ltr muted">${esc(c.email)}</span></label>`).join('')}</div>`
        : `<div class="msg wait">${L('مفيش جهات اتصال للمشروع ده — ضيفها من "جهات اتصال العميل"، أو اكتب الإيميل في الخطوة الجاية', 'No contacts for this project — add them in "Client contacts", or type the address in the next step')}</div>`}
      ${fileChoices ? `<h4>📎 ${L('الملفات', 'Files')}</h4><div class="ct-pick">${fileChoices.map((f, i) => `<label class="chk"><input type="checkbox" data-fc="${i}" ${f.on ? 'checked' : ''}> <span class="ltr">${esc(f.name)}</span> <span class="muted">${f.size ? fmt(f.size / 1048576, 1) + ' MB' : ''}</span></label>`).join('')}</div>
        <div class="muted" style="font-size:12px">${L('الإيميل بيستحمل لحد حوالي 20 ميجا مرفقات', 'An e-mail takes up to about 20 MB of attachments')}</div>` : ''}
      <div class="chks col" style="margin-top:8px"><label class="chk"><input type="radio" name="ctm" value="new" ${preferReply ? '' : 'checked'}> ✉ ${L('إيميل جديد', 'New e-mail')}</label>
        <label class="chk"><input type="radio" name="ctm" value="reply" ${preferReply ? 'checked' : ''}> ↩ ${L('Reply على آخر إيميل للعميل عن المشروع', "Reply on the client's latest mail about the project")}</label></div><div id="ct-th"></div>`,
    foot: `<button class="btn green" id="ct-go">${L('جهّز الإيميل ›', 'Prepare the e-mail ›')}</button>` });
  let th = [];
  const pickNow = () => { const to = [], cc = []; $$('[data-rc]', m.el).forEach(s => { const c = all[Number(s.dataset.rc)]; if (s.value === 'to') to.push(c.email); if (s.value === 'cc') cc.push(c.email); }); return { to, cc }; };
  const loadTh = async () => { const box = $('#ct-th', m.el); if ($('[name="ctm"]:checked', m.el).value !== 'reply') return box.innerHTML = '';
    box.innerHTML = '<div class="loading">…</div>'; th = [];
    const addrs = [...new Set([...pickNow().to, ...pickNow().cc, ...all.map(c => c.email)])].slice(0, 6);
    for (const a of addrs) { try { th.push(...((await mailCall('thread', { address: a, words })).items || [])); } catch (e) { /* */ } }
    const seen = new Set(); th = th.filter(x => { const k = x.folder + ':' + x.uid; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 12);
    box.innerHTML = th.length ? th.map((x, i) => `<label class="chk"><input type="radio" name="ct-t" value="${i}" ${i ? '' : 'checked'}> <b>${esc(x.subject || '(no subject)')}</b> <span class="muted">${esc(dtShort(x.date))} — ${esc(x.folder === 'INBOX' ? who(x.from) : 'To: ' + who(x.to))}</span></label>`).join('<br>')
      : `<div class="muted">${L('مفيش إيميلات قديمة مع العميل عن المشروع — هيتعمل إيميل جديد', 'No earlier mails with the client about the project — a new e-mail will be made')}</div>`; };
  $$('[name="ctm"]', m.el).forEach(x => x.onchange = loadTh); if (preferReply) loadTh();
  $('#ct-go', m.el).onclick = async () => {
    const { to, cc } = pickNow(), mode = $('[name="ctm"]:checked', m.el).value, ti = Number($('[name="ct-t"]:checked', m.el)?.value);
    const b = $('#ct-go', m.el); b.disabled = true; b.textContent = L('بيجهز…', 'Preparing…');
    let F = [...files];
    try { if (fileChoices) for (const [i, f] of fileChoices.entries()) { if (!$(`[data-fc="${i}"]`, m.el)?.checked) continue; const { blob } = await getBlob(f.path); F.push(new File([blob], f.name, { type: blob.type || '' })); } }
    catch (e) { b.disabled = false; b.textContent = L('جهّز الإيميل ›', 'Prepare the e-mail ›'); return fail(e); }
    const mb = F.reduce((a, f) => a + f.size, 0) / 1048576; if (mb > 20 && !(await confirmBox(`${L('المرفقات', 'Attachments')} ${fmt(mb, 1)} MB — ${L('ممكن الإيميل يترفض. تكمل؟', 'the mail may be refused. Continue?')}`))) { b.disabled = false; b.textContent = L('جهّز الإيميل ›', 'Prepare the e-mail ›'); return; }
    m.close();
    let cm;
    if (mode === 'reply' && th[ti]) { MB.folder = th[ti].folder; const src = await mailCall('get', { folder: th[ti].folder, uid: th[ti].uid, peek: true });
      cm = mailCompose({ mode: 'reply', src, html, files: F, project_no: pno, title: `↩ Reply — ${pno}` });
      const from = (src.from[0] || {}).address?.toLowerCase(); const ccAll = [...to, ...cc].filter(a => a && a !== from); setTimeout(() => { const i = $('#mc-cc', cm.el); if (i) i.value = [i.value, ...ccAll].filter(Boolean).join(', '); }, 30); }
    else { cm = mailCompose({ to: to.join(', '), subject, html, files: F, project_no: pno, title: title || `✉ ${pno}` }); setTimeout(() => { const i = $('#mc-cc', cm.el); if (i && cc.length) i.value = cc.join(', '); }, 30); }
    const sb = $('#mc-go', cm.el), orig = sb.onclick; sb.onclick = async () => { const r = await orig(); if (r && onSent) { try { await onSent(r); } catch (e) { fail(e); } } return r; };
  };
}

// ---------------- Sales: contacts card on the order + the quotation Word / PDF (download, edit in Word, upload → new PDF) ----------------
{ const base = openRfq; openRfq = async function (id, tab) { await base(id, tab);
    try { const { data: r } = await S.sb.from('rfqs').select('id,pcode,client_id,status,project_name').eq('id', id).maybeSingle(); if (!r?.pcode) return;
      const anchor = $('#r8-ban') || $('.flowbar'); if (!anchor || $('#rfq-ct')) return;
      anchor.insertAdjacentHTML('afterend', `<details id="rfq-ct" class="ct-det"><summary>📇 ${L('جهات اتصال العميل', 'Client contacts')}</summary><div id="rfq-ct-b"></div></details><div id="rfq-q"></div>`);
      const det = $('#rfq-ct'); const n = (await loadContacts(r.pcode)).length; if (!n && can.sales()) det.open = true;
      $('summary', det).insertAdjacentHTML('beforeend', ` <span class="muted">(${n})</span>`);
      det.addEventListener('toggle', () => { if (det.open && !$('#rfq-ct-b').innerHTML) contactsPanel($('#rfq-ct-b'), r.pcode, { client_id: r.client_id, dept: 'commercial' }); }); if (det.open) contactsPanel($('#rfq-ct-b'), r.pcode, { client_id: r.client_id, dept: 'commercial' });
      quoteFilesBox($('#rfq-q'), r);
    } catch (e) { console.warn(e); } }; }
async function quoteFilesBox(el, r) {
  const { data: d } = await S.sb.from('quote_docs').select('id,rev,docx_path,pdf_path,released_at,edited_by_name,edited_at').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d || !(isCEO() || can.sales() || ME().role === 'engineering')) return;
  el.innerHTML = `<div class="card q-files"><b>📄 ${L('الكوتيشن', 'Quotation')} Rev${revS(d.rev)}</b>
    ${d.docx_path ? `<button class="btn ghost sm" id="qf-w">⬇ Word</button>` : ''}${d.pdf_path ? `<button class="btn ghost sm" id="qf-p">⬇ PDF</button>` : `<span class="pill ret">PDF ${L('لسه', 'not yet')}</span>`}
    ${d.docx_path && window.desktop?.docxToPdf ? `<label class="btn green sm">✎ ${L('ارفع الوورد بعد التعديل → PDF جديد', 'Upload the edited Word → new PDF')}<input type="file" id="qf-up" accept=".docx" hidden></label>` : ''}
    ${d.edited_by_name ? `<span class="muted">${L('آخر تعديل', 'last edited')}: ${esc(d.edited_by_name)} <span class="num">${esc(dtShort(d.edited_at))}</span></span>` : ''}
    <div class="muted" style="font-size:12px">${L('عايز تعدل التنسيق أو تضيف الكارت بتاعك؟ نزّل الوورد، عدّل وسيڤ، وارفعه هنا — البرنامج بيعمل PDF جديد ويحفظ الاتنين على الكوتيشن.', 'Want to change the format or add your card? Download the Word, edit and save, then upload it here — a new PDF is made and both are kept on the quotation.')}</div></div>`;
  $('#qf-w', el)?.addEventListener('click', () => downloadPath(d.docx_path)); $('#qf-p', el)?.addEventListener('click', () => downloadPath(d.pdf_path));
  $('#qf-up', el)?.addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return;
    const base = `RAFCO_Quotation_${r.pcode}_${String(r.project_name || '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().replace(/\s+/g, '_')}_Rev${revS(d.rev)}`;
    const st = toast(L('جاري رفع الوورد وعمل الـ PDF…', 'Uploading the Word and making the PDF…'));
    try { const res = await window.desktop.docxToPdf(new Uint8Array(await f.arrayBuffer()), base + '.pdf'); if (res?.error) throw new Error('Word: ' + res.error);
      const dx = await putFile(r.pcode, 'quotation', base + '.docx', f); const px = await putFile(r.pcode, 'quotation', base + '.pdf', new Blob([res.pdf], { type: 'application/pdf' }));
      const { error } = await S.sb.from('quote_docs').update({ docx_path: dx, pdf_path: px, edited_by_name: myName(), edited_at: new Date().toISOString() }).eq('id', d.id); if (error) throw error;
      await logEvent(r, 'note', `${L('الكوتيشن اتعدلت من السيلز (Word + PDF جديد)', 'Quotation edited by Sales (new Word + PDF)')} Rev${revS(d.rev)} — ${myName()}`);
      toast(L('اتحفظ الوورد والـ PDF الجديد ✔', 'New Word and PDF saved ✔')); quoteFilesBox(el, r); } catch (er) { fail(er); } });
}
// Sales "Send to client": the quotation PDF, To = the client contacts, Reply on the client's last mail (the RFQ) by default
sendToClient = async function (r) {
  const d0 = await ensureQuotePdf(r); const { data: d } = await S.sb.from('quote_docs').select('*').eq('rfq_id', r.id).not('released_at', 'is', null).order('rev', { ascending: false }).limit(1).maybeSingle();
  if (!d?.pdf_path) return toast(L('مفيش PDF للكوتيشن لسه', 'No quotation PDF yet'), true);
  const client = (S.clients || []).find(c => c.id === r.client_id) || {};
  const { blob } = await getBlob(d.pdf_path); const pdf = new File([blob], `RAFCO_Quotation_${r.pcode}_Rev${revS(d.rev)}.pdf`, { type: 'application/pdf' });
  const html = `Dear ${esc(client.contact_person || 'Sir')},<br><br>Please find attached our quotation <b>RAFCO_Quotation_${esc(r.pcode)} Rev${revS(d.rev)}</b> for <b>${esc(r.project_name || '')}</b>.<br>We remain at your disposal for any clarification.<br><br>Best regards,`;
  composeToClient({ pno: r.pcode, dept: 'commercial', subject: `RAFCO Quotation ${r.pcode} Rev${revS(d.rev)} — ${r.project_name || ''}`, html, files: [pdf], words: `${r.pcode} ${r.project_name || ''}`, extra: [client.email], preferReply: true,
    title: `📤 Send to client — ${r.pcode} — Rev${revS(d.rev)}`,
    onSent: async () => { await S.sb.from('quote_docs').update({ status: 'sent' }).eq('id', d.id); await logEvent(r, 'note', `Quotation Rev${revS(d.rev)} ${L('اتبعتت للعميل بالإيميل', 'e-mailed to the client')}`); } });
};

// ---------------- PM: contacts tab on the project + design / detailing packages e-mailed to the client ----------------
addProjTab('contacts', () => '📇 ' + L('جهات اتصال العميل', 'Client contacts'), async (el, code) => { const { data: p } = await S.sb.from('projects').select('client_id').eq('project_no', code).maybeSingle(); contactsPanel(el, code, { client_id: p?.client_id, dept: 'project' }); });
async function pmSendPackage(p, stage, j, after) {
  const lbl = L(STAGES[stage].ar, STAGES[stage].en), tag = `${p.project_no} ${STAGES[stage].en} P${j.phase || 1} Rev${revS(j.rev)}`;
  const markSent = async how => { const { error } = await S.sb.from('eng_jobs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', j.id); if (error) throw error;
    await logEvent({ pcode: p.project_no }, 'order:' + stage + ':sent', `P${j.phase || 1} Rev${revS(j.rev)}${how ? ' — ' + how : ''}`); refreshInbox(); after(); };
  const m = modal({ title: `📤 ${lbl} — P${j.phase || 1} Rev${revS(j.rev)} — ${L('للعميل', 'to the client')}`, body: `<p>${L('تبعته بالإيميل من هنا (الإيميل والمرفقات بيتجهزوا أوتوماتيك)، ولا اتبعت خلاص بطريقة تانية؟', 'E-mail it from here (mail and attachments are prepared automatically), or was it already sent another way?')}</p>`,
    foot: `<button class="btn ghost" id="ps-done">✔ ${L('اتبعت خلاص (من غير إيميل)', 'Already sent (no e-mail)')}</button><button class="btn green" id="ps-mail">✉ ${L('ابعت بالإيميل', 'Send by e-mail')}</button>` });
  $('#ps-done', m.el).onclick = async () => { m.close(); try { await markSent(''); } catch (e) { fail(e); } };
  $('#ps-mail', m.el).onclick = async () => { m.close(); const fs = await jobFiles(j.id);
    const fileChoices = fs.map(f => ({ name: f.name, path: fileRef(f), size: f.size, on: /\.pdf$/i.test(f.name) }));
    const html = `Dear Sir,<br><br>Please find attached the <b>${esc(STAGES[stage].en)} package — Phase ${j.phase || 1} Rev${revS(j.rev)}</b> for project <b>${esc(p.project_no)} — ${esc(p.name || '')}</b>, submitted for your review and approval.<br><br>Best regards,`;
    composeToClient({ pno: p.project_no, dept: 'technical', subject: `${tag} — ${p.name || ''} — For Approval`, html, fileChoices, words: `${p.project_no} ${p.name || ''}`, title: `📤 ${tag}`, onSent: () => markSent(L('بالإيميل', 'by e-mail')) }); };
}

// ---------------- QA/QC documents: QC prepares → PM OK → QC (or the PM) e-mails it → QC records Code A / B / C with the approval ----------------
QA_ST.pm_ok = [L('مدير المشروع وافق — الجودة تبعته', 'PM OK — QC sends it'), 'ret'];
{ const base = qaPanel; qaPanel = async function (el, pno) { await base(el, pno); if (!el.isConnected) return;
    el.insertAdjacentHTML('beforeend', '<div id="qa-ct"></div>'); const { data: p } = await S.sb.from('projects').select('client_id').eq('project_no', pno).maybeSingle(); contactsPanel($('#qa-ct', el), pno, { client_id: p?.client_id, dept: 'qa' }); }; }
qaDocModal = async function (d, after, view) {
  const fs = await fetchAll(() => S.sb.from('project_files').select('*').eq('job_id', d.id).in('kind', ['qa', 'qa_approval']).order('id')).catch(() => []);
  const docF = fs.filter(f => f.kind === 'qa'), apprF = fs.filter(f => f.kind === 'qa_approval');
  const qa = qaCan() && !view, pm = can.pm() && !view;
  const m = modal({ wide: true, title: `🧪 ${qaLabel(d.kind)} — ${d.project_no} — Rev${d.rev}`, body: `<p><span class="pill ${(QA_ST[d.status] || ['', 'gray'])[1]}">${esc((QA_ST[d.status] || [d.status])[0])}</span> ${d.prepared_by_name ? '— ' + esc(d.prepared_by_name) : ''}${d.pm_ok_by_name ? ` — ${L('موافقة مدير المشروع', 'PM OK')}: ${esc(d.pm_ok_by_name)}` : ''}</p>
      <div class="form-grid"><div class="field span2"><label>${L('العنوان', 'Title')}</label><input id="qd-t" value="${esc(d.title || '')}" ${qa ? '' : 'disabled'}></div></div>
      ${d.kind === 'finishing' ? `<h3 class="sec">${L('نظام التشطيب', 'Finishing system')}</h3><div id="qd-fin">${finishingForm(d.finishing)}</div>` : ''}
      <h3 class="sec">${L('الملفات', 'Files')}</h3><div id="qd-f">${filesHtml(docF, 'qf')}</div>${qa && ['required', 'in_progress', 'ready'].includes(d.status) ? `<input type="file" id="qd-up" multiple>` : ''}
      ${apprF.length ? `<h3 class="sec">✅ ${L('اعتماد العميل', 'Client approval')}</h3><div>${filesHtml(apprF, 'qa2')}</div>` : ''}
      ${d.client_comments ? `<div class="msg wait">${L('كومنتات العميل', 'Client comments')}: ${esc(d.client_comments)}</div>` : ''}
      <div class="field"><label>${L('ملاحظات', 'Notes')}</label><textarea id="qd-n" rows="2" ${qa || pm ? '' : 'disabled'}>${esc(d.notes || '')}</textarea></div>`,
    foot: `${qa && ['required', 'in_progress'].includes(d.status) ? `<button class="btn ghost" id="qd-save">${L('حفظ', 'Save')}</button><button class="btn green" id="qd-ready">✔ ${L('جاهز — لمدير المشروع', 'Ready — to the PM')}</button>` : ''}
      ${pm && d.status === 'ready' ? `<button class="btn green" id="qd-ok">✔ ${L('موافق — الجودة تبعته للعميل', 'OK — QC sends it to the client')}</button><button class="btn ghost" id="qd-mail">📤 ${L('هبعته أنا', 'I will send it')}</button>` : ''}
      ${qa && d.status === 'pm_ok' ? `<button class="btn green" id="qd-mail">📤 Send to client</button><button class="btn ghost" id="qd-sent">✔ ${L('اتبعت خلاص (من غير إيميل)', 'Already sent (no e-mail)')}</button>` : ''}
      ${(qa || isCEO()) && !view && d.status === 'sent' ? ['A', 'B', 'C'].map(c => `<button class="btn ${c === 'C' ? 'red' : 'green'}" data-code="${c}">Code ${c}</button>`).join('') : ''}${isCEO() ? ceoBtn('qa_docs', d.id) : ''}` });
  wireFiles(m.el, docF, 'qf'); wireFiles(m.el, apprF, 'qa2');
  const fin = $('#qd-fin', m.el); if (fin) { const rd = () => { $('#fn-tot', m.el).textContent = fmt(finishingRead(m.el).total_dft, 0); };
    fin.addEventListener('input', rd);
    fin.addEventListener('click', e => { if (e.target.closest('#fn-add')) { const f = finishingRead(m.el); f.coats.push({ coat: '', product: '', dft: '' }); fin.innerHTML = finishingForm(f); return; }
      const x = e.target.closest('[data-fx]'); if (!x) return; const f = finishingRead(m.el); f.coats.splice(Number(x.dataset.fx), 1); fin.innerHTML = finishingForm(f); }); }
  const save = async (extra = {}) => { const patch = { title: $('#qd-t', m.el).value.trim() || null, notes: $('#qd-n', m.el).value.trim() || null, ...extra };
    if (fin && qa) patch.finishing = finishingRead(m.el);
    const up = $('#qd-up', m.el); if (up && up.files.length) await attachFiles(d.project_no, 'qa', [...up.files], { kind: 'qa', job_id: d.id });
    const { error } = await S.sb.from('qa_docs').update(patch).eq('id', d.id); if (error) throw error; };
  const on = (s, f) => { const b = $(s, m.el); if (b) b.onclick = async () => { try { await f(); m.close(); refreshInbox(); after(); } catch (e) { fail(e); } }; };
  on('#qd-save', () => save({ status: d.status === 'required' ? 'in_progress' : d.status, prepared_by_name: myName() }));
  on('#qd-ready', async () => { if (!docF.length && !($('#qd-up', m.el)?.files.length) && d.kind !== 'finishing') throw new Error(L('ارفع ملف المستند', 'Attach the document file'));
    await save({ status: 'ready', prepared_by_name: myName() }); await logEvent({ pcode: d.project_no }, 'qa:ready', `${qaLabel(d.kind)} Rev${d.rev}`);
    await notify('pm', `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} ${L('جاهز — مستني موافقتك', 'is ready — waiting for your OK')}`, { project_no: d.project_no, kind: 'pm' }); });
  on('#qd-ok', async () => { const { error } = await S.sb.from('qa_docs').update({ status: 'pm_ok', pm_ok_at: new Date().toISOString(), pm_ok_by_name: myName(), notes: $('#qd-n', m.el).value.trim() || null }).eq('id', d.id); if (error) throw error;
    await logEvent({ pcode: d.project_no }, 'qa:pm_ok', `${qaLabel(d.kind)} Rev${d.rev}`);
    await notify(['qa', 'dept:qa'], `📤 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} — ${L('مدير المشروع وافق — ابعته للعميل', 'the PM approved — send it to the client')}`, { project_no: d.project_no, kind: 'qa' }); });
  on('#qd-sent', async () => { await save({ status: 'sent', sent_at: new Date().toISOString() }); await logEvent({ pcode: d.project_no }, 'qa:sent', `${qaLabel(d.kind)} Rev${d.rev}`); });
  $('#qd-mail', m.el)?.addEventListener('click', async () => { m.close(); const { data: p } = await S.sb.from('projects').select('name').eq('project_no', d.project_no).maybeSingle();
    const t = `${d.project_no} — ${qaLabel(d.kind)} Rev${revS(d.rev)}${d.title ? ' — ' + d.title : ''}`;
    composeToClient({ pno: d.project_no, dept: 'qa', subject: `${t} — For Approval`, html: `Dear Sir,<br><br>Please find attached <b>${esc(QA_KINDS[d.kind]?.[0] || d.kind)} Rev${revS(d.rev)}</b>${d.title ? ' — ' + esc(d.title) : ''} for project <b>${esc(d.project_no)} — ${esc(p?.name || '')}</b>, submitted for your review and approval.<br><br>Best regards,`,
      fileChoices: docF.map(f => ({ name: f.name, path: fileRef(f), size: f.size, on: true })), words: `${d.project_no} ${p?.name || ''}`, title: `📤 ${t}`,
      onSent: async () => { await S.sb.from('qa_docs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', d.id); await logEvent({ pcode: d.project_no }, 'qa:sent', `${qaLabel(d.kind)} Rev${d.rev} — ${L('بالإيميل', 'by e-mail')}`); refreshInbox(); after(); } }); });
  // the client's answer: QC records the code and attaches the approval (required for A and B)
  $$('[data-code]', m.el).forEach(b => b.onclick = () => { const c = b.dataset.code;
    const cm = modal({ title: `Code ${c} — ${qaLabel(d.kind)} Rev${d.rev}`, body: `<div class="field"><label>📎 ${L('الاعتماد / رد العميل (ملف أو صورة)', 'Approval / client reply (file or photo)')} ${c === 'C' ? '' : '*'}</label><input type="file" id="cc-f" multiple></div>
        <div class="field"><label>${L('كومنتات العميل', 'Client comments')} ${c === 'A' ? '' : '*'}</label><textarea id="cc-n" rows="3"></textarea></div>`, foot: `<button class="btn ${c === 'C' ? 'red' : 'green'}" id="cc-ok">Code ${c}</button>` });
    $('#cc-ok', cm.el).onclick = async () => { const files = [...$('#cc-f', cm.el).files], txt = $('#cc-n', cm.el).value.trim();
      if (c !== 'C' && !files.length) return toast(L('ارفق الاعتماد', 'Attach the approval'), true); if (c !== 'A' && !txt) return toast(L('اكتب كومنتات العميل', 'Enter the client comments'), true);
      try { if (files.length) await attachFiles(d.project_no, 'qa', files, { kind: 'qa_approval', job_id: d.id });
        await S.sb.from('qa_docs').update({ status: c, coded_at: new Date().toISOString(), client_comments: txt || null, coded_by_name: myName() }).eq('id', d.id);
        if (c === 'C') await S.sb.from('qa_docs').insert({ project_no: d.project_no, kind: d.kind, rev: d.rev + 1, status: 'in_progress', title: d.title, finishing: d.finishing });
        await logEvent({ pcode: d.project_no }, 'qa:code', `${qaLabel(d.kind)} Rev${d.rev}: Code ${c}${txt ? ' — ' + txt : ''} (${myName()})`);
        await notify(['pm', 'qa'], `🧪 ${d.project_no}: ${qaLabel(d.kind)} Rev${d.rev} — Code ${c}${c === 'C' ? ' — ' + L('ريفيجن جديدة', 'new revision') : ''}`, { project_no: d.project_no, kind: 'qa' });
        cm.close(); m.close(); refreshInbox(); after(); } catch (e) { fail(e); } }; });
};

// Cleanup round: the 💬 chat button on trips and invoice requests (added in r6) was lost when those two
// screens were rebuilt in r12 — hook it again on the current versions.
{ const hook = (name, info) => { const base = window[name]; if (typeof base !== 'function') return;
    window[name] = async function (...a) { const r = await base.apply(this, a); try { const x = await info(...a); if (x) await addChat(x.type, x.id, x.title, x.pno, x.to); } catch (e) { console.warn(e); } return r; }; };
  const one = async (tbl, id, cols) => (await S.sb.from(tbl).select(cols).eq('id', id).maybeSingle()).data || {};
  hook('openTrip', async id => { const t = await one('transport_requests', id, 'tr_no,project_no'); return { type: 'trip', id, title: `🚚 ${t.tr_no || '#' + id}`, pno: t.project_no }; });
  hook('openInvReq', async r => ({ type: 'invreq', id: r.id, title: `🧾 ${L('طلب فاتورة', 'Invoice request')} — ${r.project_no} ${r.milestone || ''}`, pno: r.project_no, to: ['accountant'] }));
}
