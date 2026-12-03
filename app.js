/**
 * PrivateTV-IPTV — Frontend Logic (HTTPS + Proxy Compatible)
 */

const WORKER_URL = 'https://privatetv-api.thecryptoking25.workers.dev';
const PROXY_HOST = 'https://proxy-iptv.thecryptoking25.workers.dev';
const CACHE_TTL = 6 * 3600 * 1000; 

const $ = s => document.querySelector(s);
let toastT;
function toast(m) {
  const t = $('#toast'); 
  if(t) {
    t.textContent = m; 
    t.classList.add('show');
    clearTimeout(toastT); 
    toastT = setTimeout(() => t.classList.remove('show'), 3000);
  }
}

// FUNZIONE COPIA COMPATIBILE CON HTTP/HTTPS
function copyToClipboard(text) {
  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();
  try {
    document.execCommand('copy');
    toast('✓ ID copiato: ' + text);
  } catch (err) {
    toast('Impossibile copiare: ' + text);
  }
  document.body.removeChild(textArea);
}

function getDeviceId() {
  let id = localStorage.getItem('privatetv_id');
  if (!id) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
    let s = 'PTV-';
    for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
    s += '-';
    for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
    id = s;
    localStorage.setItem('privatetv_id', id);
  }
  return id;
}

function api(path, opts = {}) {
  return fetch(WORKER_URL + path, { 
    ...opts, 
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } 
  }).then(r => r.json());
}

const DEVICE_ID = getDeviceId();
let unlockPoll = null;

async function registerDevice() {
  if($('#lockId')) $('#lockId').textContent = DEVICE_ID;
  if($('#lockStatus')) $('#lockStatus').textContent = 'Registrazione dispositivo...';
  try {
    const res = await api('/api/device/register', { 
      method: 'POST', 
      body: JSON.stringify({ id: DEVICE_ID }) 
    });
    if (res.status === 'active') unlockDevice();
    else { 
      if($('#lockStatus')) $('#lockStatus').textContent = 'In attesa di attivazione...'; 
      startPolling(); 
    }
  } catch (e) { 
    if($('#lockStatus')) $('#lockStatus').textContent = 'Errore di rete: ' + e.message; 
  }
}

function startPolling() {
  clearInterval(unlockPoll);
  unlockPoll = setInterval(checkStatus, 5000);
}

async function checkStatus() {
  try {
    const res = await api('/api/device/status?id=' + encodeURIComponent(DEVICE_ID));
    if (res.status === 'active') {
      clearInterval(unlockPoll);
      localStorage.setItem('privatetv_credentials', JSON.stringify({ 
        host: res.host, 
        ip: res.ip, 
        username: res.username, 
        password: res.password 
      }));
      unlockDevice();
    }
  } catch (e) {}
}

function unlockDevice() {
  const creds = JSON.parse(localStorage.getItem('privatetv_credentials') || 'null');
  if (!creds) return;
  
  if($('#lockScreen')) $('#lockScreen').classList.add('hidden');
  document.body.classList.remove('locked');
  state.creds = creds;
  
  if($('#chipUser')) $('#chipUser').textContent = creds.host.replace(/https?:\/\//, '').replace(/:\d+$/, '').slice(0, 18);
  loadHome();
  toast('Benvenuto su PrivateTV-IPTV');
}

if($('#btnCopyId')) $('#btnCopyId').addEventListener('click', () => copyToClipboard(DEVICE_ID));
if($('#btnVerify')) $('#btnVerify').addEventListener('click', checkStatus);

const state = { 
  creds: null, 
  liveCategories: [], 
  liveChannels: {}, 
  liveActiveCat: null, 
  liveCurrentChannel: null, 
  recent: JSON.parse(localStorage.getItem('privatetv_recent') || '[]'),
  filmCategories: [],
  filmStreams: {},
  serieCategories: [],
  serieStreams: {}
};

// CHIAMATA TRAMITE PROXY CLOUDFLARE
async function xtream(action, extra = {}) {
  if (!state.creds) throw new Error('Credenziali non disponibili');
  const params = new URLSearchParams({ 
    username: state.creds.username, 
    password: state.creds.password, 
    action, 
    ...extra 
  });
  const host = state.creds.host.endsWith('/') ? state.creds.host.slice(0, -1) : state.creds.host;
  const targetUrl = `${host}/player_api.php?${params.toString()}`;
  let finalUrl = `${PROXY_HOST}/?url=${encodeURIComponent(targetUrl)}`;
  if (state.creds.ip) finalUrl += `&ip=${encodeURIComponent(state.creds.ip)}`;
  console.log('XTREAM ->', finalUrl);

  const res = await fetch(finalUrl);
  if (!res.ok) throw new Error(`Xtream error: ${res.status}`);
  const text = await res.text();
  try { return JSON.parse(text); } catch { return []; }
}

function getCache(key) {
  try {
    const raw = localStorage.getItem('privatetv_' + key);
    if (!raw) return null;
    const { data, ts } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) { localStorage.removeItem('privatetv_' + key); return null; }
    return data;
  } catch { return null; }
}
function setCache(key, data) { try { localStorage.setItem('privatetv_' + key, JSON.stringify({ data, ts: Date.now() })); } catch {} }

async function loadHome() {
  try {
    const liveCats = getCache('liveCats') || await xtream('get_live_categories');
    setCache('liveCats', liveCats);
    state.liveCategories = liveCats || [];
    toast('Catalogo caricato con successo!');
    console.log('Categorie Live caricate:', state.liveCategories.length);
  } catch (e) {
    toast('⚠ Errore: ' + e.message);
    console.error(e);
  }
}

// Inizializzazione
document.addEventListener('DOMContentLoaded', () => {
  const savedCreds = JSON.parse(localStorage.getItem('privatetv_credentials') || 'null');
  if (savedCreds) {
    state.creds = savedCreds;
    checkStatus();
  } else {
    registerDevice();
  }
});
