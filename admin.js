/**
 * PrivateTV-IPTV — Admin Panel Logic
 */

const WORKER_URL = 'https://privatetv-api.thecryptoking25.workers.dev';

let ADMIN_KEY = sessionStorage.getItem('privatetv_admin_key') || '';
let devices = [];
let currentDeviceId = null;

const $ = s => document.querySelector(s);

let toastT;
function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2800);
}

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (ADMIN_KEY) headers['Authorization'] = 'Bearer ' + ADMIN_KEY;
  const res = await fetch(WORKER_URL + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Errore');
  return data;
}

/* ════ LOGIN ════ */
$('#btnLogin').addEventListener('click', async () => {
  const key = $('#adminKey').value.trim();
  if (!key) { toast('Inserisci la password'); return; }
  ADMIN_KEY = key;
  try {
    await loadDevices();
    sessionStorage.setItem('privatetv_admin_key', key);
    $('#loginSection').hidden = true;
    $('#adminSection').hidden = false;
    $('#btnLogout').hidden = false;
    toast('✓ Accesso effettuato');
  } catch (e) {
    ADMIN_KEY = '';
    toast('❌ Password errata: ' + e.message);
  }
});

$('#btnLogout').addEventListener('click', () => {
  ADMIN_KEY = '';
  sessionStorage.removeItem('privatetv_admin_key');
  $('#loginSection').hidden = false;
  $('#adminSection').hidden = true;
  $('#btnLogout').hidden = true;
  $('#adminKey').value = '';
});

/* ════ DEVICES ════ */
async function loadDevices() {
  try {
    const res = await api('/api/admin/devices');
    devices = res.devices || [];
    renderDevices();
  } catch (e) {
    if (e.message.includes('401') || e.message.includes('autorizzato')) {
      sessionStorage.removeItem('privatetv_admin_key');
      location.reload();
    } else {
      toast('Errore: ' + e.message);
    }
  }
}

function renderDevices() {
  $('#devCount').textContent = devices.length + ' dispositivi';
  if (!devices.length) {
    $('#deviceList').innerHTML = '<div class="empty">Nessun dispositivo registrato.<br>I dispositivi appariranno qui dopo il primo accesso.</div>';
    return;
  }
  $('#deviceList').innerHTML = devices.map(d => {
    const statusBadge = d.active
      ? '<span class="badge badge-active">LICENZA ATTIVA</span>'
      : '<span class="badge badge-pending">IN ATTESA</span>';
    const dt = d.deviceType || 'unknown';
    const dtIcon = { 'Smart TV': '📺', 'iPhone/iOS': '📱', 'Android': '📱', 'Desktop': '💻' }[dt] || '❓';
    const date = d.lastSeen ? new Date(d.lastSeen).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—';
    return `
      <div class="device ${d.active ? 'active' : ''}" data-id="${d.id}">
        <div class="dev-head">
          <span class="dev-id ${d.active ? 'active' : ''}">${d.id}</span>
          ${statusBadge}
        </div>
        <div class="dev-meta">
          <span class="badge badge-device">${dtIcon} ${dt}</span>
          <span>Ultimo accesso: ${date}</span>
        </div>
        ${d.clientNote ? '<div class="note">' + escapeHtml(d.clientNote) + '</div>' : ''}
      </div>
    `;
  }).join('');
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

$('#deviceList').addEventListener('click', e => {
  const el = e.target.closest('.device');
  if (!el) return;
  currentDeviceId = el.dataset.id;
  const dev = devices.find(d => d.id === currentDeviceId);
  if (!dev) return;
  $('#mDeviceId').textContent = currentDeviceId;
  $('#mNote').value = dev.clientNote || '';
  $('#mHost').value = dev.host || '';
  $('#mUser').value = dev.username || '';
  $('#mPass').value = dev.password || '';
  $('#deviceModal').hidden = false;
});

$('#mClose').addEventListener('click', () => {
  $('#deviceModal').hidden = true;
  currentDeviceId = null;
});

$('#mSave').addEventListener('click', async () => {
  const host = $('#mHost').value.trim();
  const username = $('#mUser').value.trim();
  const password = $('#mPass').value.trim();
  const clientNote = $('#mNote').value.trim();
  if (!host || !username || !password) {
    toast('Host, Username e Password obbligatori'); return;
  }
  try {
    await api('/api/admin/assign', {
      method: 'POST',
      body: JSON.stringify({ id: currentDeviceId, host, username, password, clientNote }),
    });
    toast('✓ Licenza attivata');
    $('#deviceModal').hidden = true;
    await loadDevices();
  } catch (e) {
    toast('Errore: ' + e.message);
  }
});

$('#mDelete').addEventListener('click', async () => {
  if (!confirm('Eliminare definitivamente il dispositivo ' + currentDeviceId + '?')) return;
  try {
    await api('/api/admin/device?id=' + encodeURIComponent(currentDeviceId), { method: 'DELETE' });
    toast('✓ Dispositivo eliminato');
    $('#deviceModal').hidden = true;
    await loadDevices();
  } catch (e) {
    toast('Errore: ' + e.message);
  }
});

$('#btnRefresh').addEventListener('click', () => {
  loadDevices();
  toast('🔄 Aggiornamento...');
});

/* ════ INIT ════ */
if (ADMIN_KEY) {
  loadDevices().then(() => {
    $('#loginSection').hidden = true;
    $('#adminSection').hidden = false;
    $('#btnLogout').hidden = false;
  }).catch(() => {
    sessionStorage.removeItem('privatetv_admin_key');
    ADMIN_KEY = '';
  });
}

// Auto-refresh ogni 30s quando pannello aperto
setInterval(() => {
  if (!$('#adminSection').hidden) loadDevices();
}, 30000);