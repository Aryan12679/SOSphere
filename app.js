/* Sahara 3.0 — Frontend professional prototype
   Features:
   - Auto-SOS timer, continuous tracking, AI verification (simulated)
   - BroadcastChannel/localStorage mesh simulation
   - Nearest-department selection via mocked responder list + haversine distance
   - QR generation using simple data URI (svg)
   - Voice assistant (SpeechRecognition) + voice reply (SpeechSynthesis)
   - SOS history stored in localStorage; export available

   Place this file as: assets/app.js
*/

/* =========================
   Utilities & Constants
   ========================= */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const nowStr = () => new Date().toLocaleString();

/* Simple mock of verified responders with coordinates (lat,lng) */
const VERIFIED_RESPONDERS = [
  { id: 'P001', name:'Central Police Station', type:'police', lat:28.7041, lng:77.1025 },
  { id: 'F001', name:'City Fire Brigade', type:'fire', lat:28.7068, lng:77.1060 },
  { id: 'N001', name:'Rapid Rescue NGO', type:'ngo', lat:28.7090, lng:77.1100 },
  { id: 'H001', name:'Verified Responder A', type:'responder', lat:28.7020, lng:77.0950 }
];

/* =========================
   Math helpers
   ========================= */
// Haversine distance (km)
function haversine(lat1,lon1,lat2,lon2){
  const R = 61; // km
  const d2r = Math.PI/180;
  const dlat = (lat2 - lat1) * d2r;
  const dlon = (lon2 - lon1) * d2r;
  const a = Math.sin(dlat/2) ** 2 + Math.cos(lat1*d2r) * Math.cos(lat2*d2r) * Math.sin(dlon/2) ** 2;
  const c = 2 * Math.asin(Math.sqrt(a));
  return R * c;
}

/* =========================
   Geolocation helpers
   ========================= */
async function getCoords(){
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    try {
      navigator.geolocation.getCurrentPosition(
        p => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
        () => res(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 3000 }
      );
    } catch (e) { res(null); }
  });
}

/* =========================
   Mesh (BroadcastChannel + localStorage fallback)
   ========================= */
const Mesh = (() => {
  const channel = 'sahara-mesh';
  let bc = null;
  const listeners = [];
  try {
    bc = new BroadcastChannel(channel);
    bc.onmessage = e => {
      try { listeners.forEach(fn => fn(e.data)); } catch (e) {}
    };
  } catch (e) {
    // BroadcastChannel unsupported
  }
  window.addEventListener('storage', e => {
    if (e.key === channel && e.newValue) {
      try {
        const d = JSON.parse(e.newValue);
        listeners.forEach(fn => fn(d));
      } catch (err) {}
    }
  });

  function send(payload){
    const d = { ...payload, ts: Date.now() };
    try { bc?.postMessage(d); } catch (e) {}
    try { localStorage.setItem(channel, JSON.stringify(d)); } catch (e) {}
    try { listeners.forEach(fn => fn(d)); } catch (e) {}
    return d;
  }

  function on(fn){ listeners.push(fn); }

  return { send, on };
})();

/* =========================
   Speech helpers
   ========================= */
function speak(text){
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    speechSynthesis.speak(u);
  } catch (e) {}
}

/* =========================
   AI Verification (simulated)
   ========================= */
async function aiVerify({ type, notes, coords }){
  let score = 0;
  if (coords) score += (coords.acc && coords.acc < 50) ? 30 : 10;
  if (notes && notes.length > 20) score += 30;

  // duplication heuristic (recent similar reports within 100m)
  const recent = getHistory().slice(-10);
  for (const r of recent){
    if (r.type === type && coords && r.coords){
      const d = haversine(coords.lat, coords.lng, r.coords.lat, r.coords.lng);
      if (d < 0.1) score += 20;
    }
  }
  // randomness to simulate ML
  score += Math.floor(Math.random() * 20);
  const verified = score >= 50;
  const reason = verified ? `Score ${score} — Verified by heuristics.` : `Score ${score} — Low confidence (flagged).`;
  return { verified, score, reason };
}

/* =========================
   History management (localStorage)
   ========================= */
function getHistory(){
  try { return JSON.parse(localStorage.getItem('sahara_history') || '[]'); }
  catch { return []; }
}
function saveHistory(h){
  try {
    const a = getHistory();
    a.push(h);
    localStorage.setItem('sahara_history', JSON.stringify(a));
    renderHistory();
  } catch (e) { console.warn('saveHistory error', e); }
}
function renderHistory(){
  const el = $('#history');
  const a = getHistory();
  if (!el) return;
  if (!a || a.length === 0) el.textContent = 'No history yet.';
  else el.textContent = a.map(x => `${x.time} | ${x.type.toUpperCase()} | ${x.status}`).reverse().join('\n');
}

/* =========================
   Find nearest responders
   ========================= */
function findNearest(coords, requiredTypes=['police','fire','ngo','responder'], limit=3){
  if (!coords) return [];
  const list = VERIFIED_RESPONDERS
    .map(r => ({ ...r, d: haversine(coords.lat, coords.lng, r.lat, r.lng) }))
    .filter(r => requiredTypes.includes(r.type));
  list.sort((a,b) => a.d - b.d);
  return list.slice(0, limit);
}

/* =========================
   QR generator (simple SVG)
   ========================= */
function generateQR(text){
  // Note: This is a demo "QR-like" SVG — for real QR use a library
  const safe = ('' + text).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><rect width='100%' height='100%' fill='#071922'/><foreignObject x='6' y='6' width='168' height='168'><div xmlns='http://www.w3.org/1999/xhtml' style='font-size:10px;color:#cfe;font-family:monospace;white-space:pre-wrap;'>${safe.slice(0,760)}</div></foreignObject></svg>`;
  try { return 'data:image/svg+xml;base64,' + btoa(svg); } catch (e){ return ''; }
}

/* =========================
   Index page initialization
   ========================= */
async function initIndex(){
  // voice assist
  const btn = $('#voice-btn'), assistOut = $('#assist-output');
  if (btn && (window.SpeechRecognition || window.webkitSpeechRecognition)) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    btn.onclick = () => { if(assistOut) assistOut.textContent = 'Listening...'; try{ rec.start(); }catch(e){} };
    rec.onresult = (e) => {
      const t = e.results[0][0].transcript.toLowerCase();
      if(assistOut) assistOut.textContent = t;
      if (t.includes('accident') || t.includes('injury')) window.location.href = 'accident.html';
      else if (t.includes('crime') || t.includes('help')) window.location.href = 'crime.html';
      else if (t.includes('disaster')|| t.includes('earthquake') || t.includes('flood')) window.location.href = 'disaster.html';
      else if (assistOut) assistOut.textContent = t + ' — type not detected';
    };
    rec.onerror = (e) => { if(assistOut) assistOut.textContent = 'Voice error: ' + (e.error || e.message || 'unknown'); };
  } else {
    if (btn) btn.addEventListener('click', ()=>{ if(assistOut) assistOut.textContent = 'Voice not supported on this browser.'; });
  }

  // mesh handlers
  Mesh.on(d => {
    const el = $('#mesh-log');
    if (el) el.textContent += `\n[${new Date(d.ts).toLocaleTimeString()}] ${String(d.type || 'beacon').toUpperCase()} beacon: ${d.note || ''}`;
  });

  $('#mesh-send')?.addEventListener('click', async () => {
    const c = await getCoords();
    const d = Mesh.send({ type: 'beacon', note: 'Manual broadcast', coords: c });
    const el = $('#mesh-log');
    if (el) el.textContent += `\n[${new Date(d.ts).toLocaleTimeString()}] Sent manual beacon.`;
  });

  $('#mesh-clear')?.addEventListener('click', () => { const el = $('#mesh-log'); if(el) el.textContent = 'Cleared.'; });

  $('#broadcast-btn')?.addEventListener('click', async () => {
    const c = await getCoords();
    const payload = { type:'general', notes:'Manual trigger from dashboard', coords: c, time: nowStr() };
    const nearest = findNearest(c, ['police','fire','ngo','responder'], 4);
    const panel = $('#notify-panel');
    if (panel) panel.textContent = `Sending to ${ nearest.map(n => n.name).join(', ') }`;
    saveHistory({ time: nowStr(), type:'manual', status:'sent', coords: c });
    speak('Beacon sent. Nearest departments notified (simulation).');
  });

  $('#theme-toggle')?.addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
    $('#theme-toggle').textContent = document.body.classList.contains('light-mode') ? 'Dark' : 'Light';
  });

  renderHistory();
}

/* =========================
   Per-page SOS flow
   - attachSOS(prefix, type, requiredTypes)
   prefix: 'crime' => expects elements like #crime-send, #crime-notes, etc.
   ========================= */
function attachSOS(prefix, type, requiredTypes){
  const sendBtn = $(`#${prefix}-send`);
  const cancelBtn = $(`#${prefix}-cancel`);
  const notesEl = $(`#${prefix}-notes`);
  const verifEl = $(`#${prefix}-verif`);
  const locEl = $(`#${prefix}-loc`);
  const mapEl = $(`#${prefix}-map`);
  const notifyEl = $(`#${prefix}-notify`);
  const beaconBtn = $(`#${prefix}-beacon`);
  const meshLogEl = $(`#${prefix}-mesh`);
  const qrEl = $(`#${prefix}-qr`);
  let autoTimer = null;
  let tracking = false;
  let trackId = null;

  // Initial coords display + map iframe
  (async () => {
    const c = await getCoords();
    if (c) {
      if (locEl) locEl.textContent = `lat:${c.lat.toFixed(5)}, lng:${c.lng.toFixed(5)} (±${Math.round(c.acc)}m)`;
      if (mapEl) mapEl.innerHTML = `<iframe width='100%' height='200' frameborder='0' src='https://maps.google.com/?q=${c.lat},${c.lng}&output=embed'></iframe>`;
    } else {
      if (locEl) locEl.textContent = 'Location unavailable (allow geolocation)';
    }
  })();

  // create & send SOS helper
  async function createAndSend(manual=false){
    const notes = notesEl?.value || '';
    const coords = await getCoords();
    if (verifEl) verifEl.textContent = 'Verifying...';
    const ver = await aiVerify({ type, notes, coords });
    if (verifEl) verifEl.textContent = `${ver.reason}`;
    const nearest = findNearest(coords, requiredTypes, 4);
    if (notifyEl) notifyEl.textContent = `Notifying: ${ nearest.map(n => `${n.name} (${n.type}, ${n.d.toFixed(2)} km)` ).join(', ') }`;
    const status = ver.verified ? 'verified' : 'flagged';
    const entry = { time: nowStr(), type, status, notes, coords, verification: ver, notified: nearest };
    saveHistory(entry);
    // send mesh
    Mesh.send({ type, note: notes, coords, verified: ver.verified, verification: ver });
    // speak result
    speak(ver.verified ? `${type} report verified and notified.` : `${type} report flagged. Authorities notified for review.`);
    // update mesh log on page if present
    if (meshLogEl) meshLogEl.textContent += `\n[${new Date().toLocaleTimeString()}] Sent SOS (${status}).`;
    // update notify panel globally
    const globalNotifyPanel = $('#notify-panel');
    if (globalNotifyPanel) {
      try {
        const html = nearest.map(n => `<div class="card-pro p-2 mb-2"><strong style="color:#00d4ff">${n.name}</strong><div style="font-size:13px">${n.type.toUpperCase()} — ${n.d.toFixed(2)} km</div></div>`).join('');
        globalNotifyPanel.innerHTML = `<h6>Notifications & Departments (Simulation)</h6>${html}<div style="margin-top:8px"><b>AI:</b> ${ver.verified? '✅ Verified' : '⚠️ Low confidence'} (${Math.round(ver.score)}%)</div>`;
      } catch(e){}
    }
  }

  sendBtn?.addEventListener('click', async () => { await createAndSend(true); });

  beaconBtn?.addEventListener('click', async () => {
    const c = await getCoords();
    const d = Mesh.send({ type, note: 'Beacon from page', coords: c });
    if (meshLogEl) meshLogEl.textContent += `\n[${new Date(d.ts).toLocaleTimeString()}] Beacon sent.`;
  });

  cancelBtn?.addEventListener('click', () => {
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; if (verifEl) verifEl.textContent = 'Cancelled.'; }
  });

  // Auto-send handling (when user types)
  notesEl?.addEventListener('input', () => {
    if (autoTimer) clearTimeout(autoTimer);
    if ($('#auto-send')?.checked) {
      autoTimer = setTimeout(async () => { await createAndSend(false); autoTimer = null; }, 10000);
    }
  });

  // Tracking
  $(`#${prefix}-track`)?.addEventListener('click', async () => {
    if (tracking) {
      tracking = false;
      if (trackId) navigator.geolocation.clearWatch(trackId);
      $(`#${prefix}-track`).textContent = 'Start Tracking';
      speak('Tracking stopped.');
      return;
    }
    if (!navigator.geolocation) { alert('Geolocation not available.'); return; }
    tracking = true;
    $(`#${prefix}-track`).textContent = 'Stop Tracking';
    trackId = navigator.geolocation.watchPosition(p => {
      const c = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
      if (locEl) locEl.textContent = `lat:${c.lat.toFixed(5)}, lng:${c.lng.toFixed(5)} (±${Math.round(c.acc)}m)`;
      if (mapEl) mapEl.innerHTML = `<iframe width='100%' height='200' frameborder='0' src='https://maps.google.com/?q=${c.lat},${c.lng}&output=embed'></iframe>`;
      if ($('#continuous-tracking')?.checked) Mesh.send({ type, note: 'tracking-beacon', coords: c });
    }, e => { console.warn(e); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 8000 });
  });

  // QR generation for page
  (async () => {
    const c = await getCoords();
    const data = JSON.stringify({ type, time: nowStr(), coords: c });
    const uri = generateQR(data);
    if (qrEl) qrEl.innerHTML = uri ? `<img src='${uri}' alt='qr'/>` : 'QR not available';
  })();

  // react to incoming mesh messages of same type
  Mesh.on(d => {
    try {
      if (d && d.type === type) {
        if (meshLogEl) meshLogEl.textContent += `\n[${new Date(d.ts).toLocaleTimeString()}] Received beacon.`;
      }
    } catch (e) {}
  });
}

/* =========================
   Initialization on DOMContentLoaded
   ========================= */
document.addEventListener('DOMContentLoaded', () => {
  renderHistory();

  // index-specific init
  if ($('#assist-output') || $('#mesh-log') || $('#broadcast-btn')) {
    try { initIndex(); } catch (e) { console.warn('initIndex error', e); }
  }

  // per-page flows: attach if DOM contains relevant elements
  try {
    if ($('#crime-send')) attachSOS('crime', 'crime', ['police','responder']);
    if ($('#acc-send')) attachSOS('acc', 'accident', ['fire','police','responder','ngo']);
    if ($('#dis-send')) attachSOS('dis', 'disaster', ['fire','ngo','responder']);
  } catch (e) { console.warn('attachSOS error', e); }

  // export & clear history
  $('#export-history')?.addEventListener('click', () => {
    const data = JSON.stringify(getHistory(), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sahara_history.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  $('#clear-history')?.addEventListener('click', () => {
    localStorage.removeItem('sahara_history');
    renderHistory();
    $('#history') && ($('#history').textContent = 'No history yet.');
  });

  // theme persistence small helper
  if (localStorage.getItem('sahara_theme') === 'light') document.body.classList.add('light-mode');
});

/* =========================
   End of app.js
   ========================= */
