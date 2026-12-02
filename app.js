/**
 * PrivateTV-IPTV — Frontend Logic
 * Le chiamate Xtream ora partono DIRETTAMENTE dal browser dell'utente
 */

/* ════════════════ CONFIG ════════════════ */
const WORKER_URL = 'https://privatetv-api.thecryptoking25.workers.dev'; // Solo per gestione licenze
const CACHE_TTL = 6 * 3600 * 1000; // 6 ore cache
const HOME_MOVIE_COUNT = 20;
const HOME_SERIES_COUNT = 20;
const RECENT_MAX = 15;

/* ════════════════ UTILS ════════════════ */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

let toastT;
function toast(m) {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 3000);
}

function shuffle(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Genera ID dispositivo stabile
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
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  }).then(r => r.json());
}

/* ════════════════ LOCK SCREEN ════════════════ */
const DEVICE_ID = getDeviceId();
let unlockPoll = null;

async function registerDevice() {
  $('#lockId').textContent = DEVICE_ID;
  $('#lockStatus').textContent = 'Registrazione dispositivo...';
  $('#lockStatus').className = 'lock-status';
  try {
    const res = await api('/api/device/register', {
      method: 'POST',
      body: JSON.stringify({ id: DEVICE_ID }),
    });
    if (res.status === 'active') {
      unlockDevice();
    } else {
      $('#lockStatus').textContent = 'In attesa di attivazione da parte dell\'admin...';
      startPolling();
    }
  } catch (e) {
    $('#lockStatus').textContent = 'Errore di rete: ' + e.message;
    $('#lockStatus').className = 'lock-status err';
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
        host: res.host, username: res.username, password: res.password,
      }));
      localStorage.setItem('privatetv_device_type', res.deviceType);
      unlockDevice();
    }
  } catch (e) { /* silenzioso durante polling */ }
}

function unlockDevice() {
  const creds = JSON.parse(localStorage.getItem('privatetv_credentials') || 'null');
  if (!creds) {
    $('#lockStatus').textContent = 'Errore: credenziali mancanti';
    $('#lockStatus').className = 'lock-status err';
    return;
  }
  $('#lockScreen').classList.add('hidden');
  document.body.classList.remove('locked');
  state.creds = creds;
  $('#chipUser').textContent = creds.host.replace(/https?:\/\//, '').replace(/:\d+$/, '').slice(0, 18);
  loadHome();
  setFocus($('.tab.active'));
  toast('Benvenuto su PrivateTV-IPTV');
}

$('#btnCopyId').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(DEVICE_ID);
    toast('✓ ID copiato: ' + DEVICE_ID);
  } catch {
    toast('Impossibile copiare: ' + DEVICE_ID);
  }
});
$('#btnVerify').addEventListener('click', checkStatus);

/* ════════════════ STATE ════════════════ */
const state = {
  creds: null,
  currentView: 'home',
  liveCategories: [],
  liveChannels: {},
  liveActiveCat: null,
  liveCurrentChannel: null,
  recent: JSON.parse(localStorage.getItem('privatetv_recent') || '[]'),
  filmCategories: [],
  filmStreams: {},
  filmFilter: 'Tutti',
  serieCategories: [],
  serieStreams: {},
  serieFilter: 'Tutti',
  modalItem: null,
  modalType: null,
};

/* ════════════════ XTREAM CLIENT (CHIAMATA DIRETTA DAL BROWSER) ════════════════ */
async function xtream(action, extra = {}) {
  if (!state.creds) throw new Error('Credenziali non disponibili');
  
  const params = new URLSearchParams({
    username: state.creds.username,
    password: state.creds.password,
    action,
    ...extra,
  });
  
  // Chiamata DIRETTA al server Xtream dal browser dell'utente
  const url = `${state.creds.host}/player_api.php?${params.toString()}`;
  
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Xtream error: ${res.status}`);
  
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return [];
  }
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
function setCache(key, data) {
  try { localStorage.setItem('privatetv_' + key, JSON.stringify({ data, ts: Date.now() })); } catch {}
}

/* ════════════════ HOME ════════════════ */
async function loadHome() {
  try {
    const [liveCats, filmCats, serieCats] = await Promise.all([
      getCache('liveCats') || xtream('get_live_categories').then(d => { setCache('liveCats', d); return d; }),
      getCache('filmCats') || xtream('get_vod_categories').then(d => { setCache('filmCats', d); return d; }),
      getCache('serieCats') || xtream('get_series_categories').then(d => { setCache('serieCats', d); return d; }),
    ]);
    state.liveCategories = liveCats || [];
    state.filmCategories = filmCats || [];
    state.serieCategories = serieCats || [];

    const [liveFirst, filmFirst, serieFirst] = await Promise.all([
      getCache('live_' + (liveCats[0]?.category_id || '')) ||
        (liveCats[0] ? xtream('get_live_streams', { category_id: liveCats[0].category_id }).then(d => {
          setCache('live_' + liveCats[0].category_id, d); return d;
        }) : []),
      getCache('film_' + (filmCats[0]?.category_id || '')) ||
        (filmCats[0] ? xtream('get_vod_streams', { category_id: filmCats[0].category_id }).then(d => {
          setCache('film_' + filmCats[0].category_id, d); return d;
        }) : []),
      getCache('serie_' + (serieCats[0]?.category_id || '')) ||
        (serieCats[0] ? xtream('get_series', { category_id: serieCats[0].category_id }).then(d => {
          setCache('serie_' + serieCats[0].category_id, d); return d;
        }) : []),
    ]);

    const recentList = state.recent.length
      ? liveFirst.filter(c => state.recent.includes(c.stream_id)).slice(0, RECENT_MAX)
      : liveFirst.slice(0, RECENT_MAX);
    renderLiveRow($('#rowRecent'), recentList);

    const films = shuffle(filmFirst).slice(0, HOME_MOVIE_COUNT);
    renderPosterRow($('#rowMovies'), films, 'film');

    const series = shuffle(serieFirst).slice(0, HOME_SERIES_COUNT);
    renderPosterRow($('#rowSeries'), series, 'serie');

  } catch (e) {
    toast('⚠ Errore caricamento liste: ' + e.message + '. Verifica che il provider supporti CORS.');
    console.error('Errore caricamento home:', e);
  }
}

function renderLiveRow(row, channels) {
  row.innerHTML = channels.map(c => `
    <article class="card live-card" data-stream-id="${c.stream_id}" data-type="live">
      <div class="live-screen">
        <span class="badge-live"><i></i>LIVE</span>
        <div class="chlogo">${(c.name || '').slice(0, 3).toUpperCase()}</div>
      </div>
      <div class="live-bar">
        <span class="live-name">${escapeHtml(c.name || '')}</span>
      </div>
    </article>
  `).join('');
}

function renderPosterRow(row, items, type) {
  row.innerHTML = items.map(m => {
    const title = type === 'film' ? (m.name || '') : (m.name || '');
    const sub = type === 'film' ? (m.rating || m.year || '—') : (m.series_id ? 'Serie TV' : '');
    const q = m.rating ? (m.rating + '★') : (m.year || '');
    return `
      <article class="card poster" data-type="${type}" data-id="${type === 'film' ? m.stream_id : m.series_id}">
        <div class="poster-art art-${((m.stream_id || m.series_id || 1) % 8) + 1}">
          <span class="qchip">${q}</span>
          <div class="pt">${escapeHtml(title)}</div>
        </div>
        <div class="poster-meta">
          <div class="pm-t">${escapeHtml(title)}</div>
          <div class="pm-s">${sub}</div>
        </div>
      </article>
    `;
  }).join('');
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ════════════════ DIRETTE ════════════════ */
let liveHls = null, liveMpeg = null;

async function loadLive() {
  if (!state.liveCategories.length) {
    state.liveCategories = getCache('liveCats') || await xtream('get_live_categories');
    setCache('liveCats', state.liveCategories);
  }
  renderLiveCats();
  if (state.liveCategories.length && !state.liveActiveCat) {
    selectLiveCat(state.liveCategories[0].category_id);
  }
}

function renderLiveCats() {
  $('#liveCats').innerHTML = '<div class="col-kicker">CATEGORIE</div>' +
    state.liveCategories.map(c => `
      <button class="cat-btn ${c.category_id === state.liveActiveCat ? 'active' : ''}" data-cat="${c.category_id}">
        ${escapeHtml(c.category_name || '—')}
      </button>
    `).join('');
}

async function selectLiveCat(catId) {
  state.liveActiveCat = catId;
  renderLiveCats();
  if (!state.liveChannels[catId]) {
    const cached = getCache('live_' + catId);
    if (cached) {
      state.liveChannels[catId] = cached;
    } else {
      $('#channelList').innerHTML = '<div class="player-idle">Caricamento canali...</div>';
      state.liveChannels[catId] = await xtream('get_live_streams', { category_id: catId }) || [];
      setCache('live_' + catId, state.liveChannels[catId]);
    }
  }
  renderChannels();
}

function renderChannels() {
  const list = state.liveChannels[state.liveActiveCat] || [];
  const q = ($('#liveSearch').value || '').toLowerCase();
  const filtered = list.filter(c => !q || (c.name || '').toLowerCase().includes(q));
  $('#channelList').innerHTML = filtered.length
    ? filtered.map(c => `
        <div class="ch-item ${state.liveCurrentChannel?.stream_id === c.stream_id ? 'on-air' : ''}" data-stream-id="${c.stream_id}">
          <div class="ch-logo">${(c.name || '').slice(0, 2).toUpperCase()}</div>
          <div class="ch-txt">
            <div class="ch-name">${escapeHtml(c.name || '')}</div>
            <div class="ch-now">${escapeHtml(c.epg_now || '')}</div>
          </div>
        </div>
      `).join('')
    : '<div class="player-idle">Nessun canale trovato</div>';
}

$('#liveSearch').addEventListener('input', renderChannels);

async function playLive(channel) {
  state.liveCurrentChannel = channel;
  $$('.ch-item').forEach(el => el.classList.toggle('on-air', +el.dataset.streamId === channel.stream_id));

  state.recent = [channel.stream_id, ...state.recent.filter(x => x !== channel.stream_id)].slice(0, RECENT_MAX);
  localStorage.setItem('privatetv_recent', JSON.stringify(state.recent));

  $('#liveIdle').hidden = true;
  $('#liveTitle').textContent = channel.name || '';

  const ext = (channel.stream_icon || channel.container_extension || '').toLowerCase();
  const url = `${state.creds.host}/live/${state.creds.username}/${state.creds.password}/${channel.stream_id}.${ext || 'm3u8'}`;
  await playVideo($('#liveVideo'), url, $('#liveBanner'));
}

$('#liveVideo').addEventListener('click', () => {
  const v = $('#liveVideo');
  v.paused ? v.play() : v.pause();
});

/* ════════════════ PLAYER ENGINE ════════════════ */
function destroyPlayer(video) {
  if (liveHls) { try { liveHls.destroy(); } catch {} liveHls = null; }
  if (liveMpeg) { try { liveMpeg.destroy(); } catch {} liveMpeg = null; }
  video.pause();
  video.removeAttribute('src');
  video.load();
}

async function playVideo(video, url, bannerEl) {
  destroyPlayer(video);
  if (bannerEl) bannerEl.hidden = true;

  const ext = url.split('.').pop().split('?')[0].toLowerCase();

  // iOS native HLS
  const iosNative = /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    video.canPlayType('application/vnd.apple.mpegurl');

  if (ext === 'm3u8' || iosNative) {
    if (iosNative || !window.Hls || !Hls.isSupported()) {
      video.src = url;
      video.setAttribute('playsinline', '');
      video.play().catch(() => mixedContentWarn(video, bannerEl));
    } else {
      liveHls = new Hls({ maxBufferLength: 30 });
      liveHls.loadSource(url);
      liveHls.attachMedia(video);
      liveHls.on(Hls.Events.ERROR, (_, d) => {
        if (d.fatal) mixedContentWarn(video, bannerEl);
      });
      video.play().catch(() => {});
    }
  } else if (ext === 'ts' && window.mpegts && mpegts.isSupported()) {
    liveMpeg = mpegts.createPlayer({ type: 'mpegts', url: url, isLive: true });
    liveMpeg.attachMedia(video);
    liveMpeg.load();
    liveMpeg.play().catch(() => mixedContentWarn(video, bannerEl));
  } else {
    video.src = url;
    video.setAttribute('playsinline', '');
    video.play().catch(() => mixedContentWarn(video, bannerEl));
  }
}

function mixedContentWarn(video, bannerEl) {
  if (bannerEl) {
    bannerEl.hidden = false;
    bannerEl.textContent = '⚠ Contenuto misto bloccato. Abilita "Contenuti non sicuri" nelle impostazioni del browser per questo sito.';
  }
  toast('Mixed content bloccato: vedi banner nel player');
}

/* ════════════════ FILM / SERIE ════════════════ */
async function loadFilms() {
  if (!state.filmCategories.length) {
    state.filmCategories = getCache('filmCats') || await xtream('get_vod_categories');
    setCache('filmCats', state.filmCategories);
  }
  renderFilmPills();
  await loadFilmGrid();
}

function renderFilmPills() {
  const pills = ['Tutti', ...state.filmCategories.map(c => c.category_name)];
  $('#filmPills').innerHTML = pills.map(p =>
    `<button class="pill ${p === state.filmFilter ? 'active' : ''}" data-g="${p}">${escapeHtml(p)}</button>`
  ).join('');
}

async function loadFilmGrid() {
  const cats = state.filmCategories.slice(0, 5);
  for (const c of cats) {
    if (!state.filmStreams[c.category_id]) {
      const cached = getCache('film_' + c.category_id);
      if (cached) state.filmStreams[c.category_id] = cached;
      else {
        state.filmStreams[c.category_id] = await xtream('get_vod_streams', { category_id: c.category_id }) || [];
        setCache('film_' + c.category_id, state.filmStreams[c.category_id]);
      }
    }
  }
  const allFilms = Object.values(state.filmStreams).flat();
  const filtered = state.filmFilter === 'Tutti' ? allFilms :
    allFilms.filter(f => f.category_name === state.filmFilter);
  $('#filmCount').textContent = filtered.length + ' titoli';
  $('#filmGrid').innerHTML = filtered.map(m => `
    <article class="card poster" data-type="film" data-id="${m.stream_id}">
      <div class="poster-art art-${(m.stream_id % 8) + 1}">
        <span class="qchip">${m.rating || m.year || ''}</span>
        <div class="pt">${escapeHtml(m.name || '')}</div>
      </div>
      <div class="poster-meta">
        <div class="pm-t">${escapeHtml(m.name || '')}</div>
        <div class="pm-s">${m.year || ''} · ${m.genre || ''}</div>
      </div>
    </article>
  `).join('');
}

async function loadSerie() {
  if (!state.serieCategories.length) {
    state.serieCategories = getCache('serieCats') || await xtream('get_series_categories');
    setCache('serieCats', state.serieCategories);
  }
  renderSeriePills();
  await loadSerieGrid();
}

function renderSeriePills() {
  const pills = ['Tutti', ...state.serieCategories.map(c => c.category_name)];
  $('#seriePills').innerHTML = pills.map(p =>
    `<button class="pill ${p === state.serieFilter ? 'active' : ''}" data-g="${p}">${escapeHtml(p)}</button>`
  ).join('');
}

async function loadSerieGrid() {
  const cats = state.serieCategories.slice(0, 5);
  for (const c of cats) {
    if (!state.serieStreams[c.category_id]) {
      const cached = getCache('serie_' + c.category_id);
      if (cached) state.serieStreams[c.category_id] = cached;
      else {
        state.serieStreams[c.category_id] = await xtream('get_series', { category_id: c.category_id }) || [];
        setCache('serie_' + c.category_id, state.serieStreams[c.category_id]);
      }
    }
  }
  const allSeries = Object.values(state.serieStreams).flat();
  const filtered = state.serieFilter === 'Tutti' ? allSeries :
    allSeries.filter(s => s.category_name === state.serieFilter);
  $('#serieCount').textContent = filtered.length + ' titoli';
  $('#serieGrid').innerHTML = filtered.map(s => `
    <article class="card poster" data-type="serie" data-id="${s.series_id}">
      <div class="poster-art art-${(s.series_id % 8) + 1}">
        <span class="qchip">${s.year || ''}</span>
        <div class="pt">${escapeHtml(s.name || '')}</div>
      </div>
      <div class="poster-meta">
        <div class="pm-t">${escapeHtml(s.name || '')}</div>
        <div class="pm-s">${s.seasons || 0} stagioni</div>
      </div>
    </article>
  `).join('');
}

/* ════════════════ MODALE DETTAGLIO ════════════════ */
function openDetail(type, id) {
  state.modalType = type;
  const item = type === 'film'
    ? Object.values(state.filmStreams).flat().find(m => +m.stream_id === +id)
    : Object.values(state.serieStreams).flat().find(s => +s.series_id === +id);

  if (!item) { toast('Dati non disponibili'); return; }
  state.modalItem = item;

  $('#mArt').className = 'modal-art art-' + ((item.stream_id || item.series_id || 1) % 8 + 1);
  $('#mArt').innerHTML = `<div class="pt" style="font-size:20px">${escapeHtml(item.name || '')}</div>`;
  $('#mKicker').textContent = (type === 'film' ? 'FILM' : 'SERIE TV') + ' · ' + (item.genre || item.category_name || '');
  $('#mTitle').textContent = item.name || '';
  $('#mMeta').innerHTML = [
    item.year, item.rating ? item.rating + '★' : '', item.genre,
    type === 'serie' ? (item.seasons + ' stagioni') : '',
  ].filter(Boolean).join(' <span style="color:#3a3a3a">•</span> ');
  $('#mDesc').textContent = item.plot || 'Nessuna trama disponibile.';

  if (type === 'serie') {
    loadSeriesEpisodes(item.series_id);
  } else {
    $('#mEpisodes').hidden = true;
  }

  $('#modal').hidden = false;
  requestAnimationFrame(() => $('#modal').classList.add('open'));
  setFocus($('#mPlay'), false);
}

async function loadSeriesEpisodes(seriesId) {
  $('#mEpisodes').hidden = false;
  $('#mEpisodes').innerHTML = '<div class="player-idle">Caricamento episodi...</div>';
  try {
    const info = await xtream('get_series_info', { series_id: seriesId });
    const seasons = info.episodes || {};
    const seasonNums = Object.keys(seasons).sort((a, b) => +a - +b);
    if (!seasonNums.length) {
      $('#mEpisodes').innerHTML = '<div class="player-idle">Nessun episodio disponibile</div>';
      return;
    }
    const renderSeason = (sn) => {
      const eps = seasons[sn] || [];
      return eps.map(e => `
        <div class="ep-item" data-episode-id="${e.id}" data-stream-id="${e.stream_id || e.id}" data-ext="${e.container_extension || 'mp4'}">
          <span class="ep-num">${e.episode_num || '—'}</span>
          <span class="ep-title">${escapeHtml(e.title || 'Episodio ' + e.episode_num)}</span>
        </div>
      `).join('');
    };
    $('#mEpisodes').innerHTML = `
      <h3>Episodi</h3>
      <select class="season-select">
        ${seasonNums.map(s => `<option value="${s}">Stagione ${s}</option>`).join('')}
      </select>
      <div class="ep-list">${renderSeason(seasonNums[0])}</div>
    `;
    const sel = $('#mEpisodes .season-select');
    sel.addEventListener('change', () => {
      $('#mEpisodes .ep-list').innerHTML = renderSeason(sel.value);
    });
  } catch (e) {
    $('#mEpisodes').innerHTML = '<div class="player-idle">Errore caricamento episodi</div>';
  }
}

function closeModal() {
  $('#modal').classList.remove('open');
  setTimeout(() => { $('#modal').hidden = true; $('#mEpisodes').innerHTML = ''; }, 300);
  setFocus($('.tab.active'), false);
}
$('#mClose').addEventListener('click', closeModal);
$('#modalBackdrop').addEventListener('click', closeModal);

$('#mPlay').addEventListener('click', () => {
  if (state.modalType !== 'film') { toast('Seleziona un episodio dalla lista'); return; }
  playVod(state.modalItem);
  closeModal();
});

/* ════════════════ PLAYER VOD ════════════════ */
let vodHls = null;
function playVod(item) {
  const ext = item.container_extension || 'mp4';
  const url = `${state.creds.host}/movie/${state.creds.username}/${state.creds.password}/${item.stream_id}.${ext}`;
  $('#vodTitle').textContent = item.name || '';
  $('#vod').hidden = false;
  const video = $('#vodVideo');
  if (vodHls) { try { vodHls.destroy(); } catch {} vodHls = null; }
  playVideo(video, url, $('#vodBanner'));
}
$('#vodBack').addEventListener('click', () => {
  destroyPlayer($('#vodVideo'));
  $('#vod').hidden = true;
});

/* ════════════════ NAVIGAZIONE ════════════════ */
function switchView(v) {
  state.currentView = v;
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  window.scrollTo({ top: 0 });
  if (v === 'home') loadHome();
  else if (v === 'dirette') loadLive();
  else if (v === 'film') loadFilms();
  else if (v === 'serie') loadSerie();
  setFocus($('.tab.active'), false);
}

/* ════════════════ CLICK DELEGATO ════════════════ */
document.addEventListener('click', e => {
  const t = e.target;
  const tab = t.closest('.tab'); if (tab) { switchView(tab.dataset.view); return; }
  const arrow = t.closest('.row-arrow');
  if (arrow) {
    const row = arrow.parentElement.querySelector('.row');
    row.scrollBy({ left: +arrow.dataset.dir * row.clientWidth * 0.85, behavior: REDUCED ? 'auto' : 'smooth' });
    return;
  }
  const cat = t.closest('.cat-btn');
  if (cat) { selectLiveCat(cat.dataset.cat); return; }
  const ch = t.closest('.ch-item');
  if (ch) {
    const id = +ch.dataset.streamId;
    const list = state.liveChannels[state.liveActiveCat] || [];
    const c = list.find(x => +x.stream_id === id);
    if (c) playLive(c);
    return;
  }
  const pill = t.closest('.pill');
  if (pill) {
    const g = pill.dataset.g;
    if (pill.closest('#filmPills')) { state.filmFilter = g; loadFilmGrid(); }
    else { state.serieFilter = g; loadSerieGrid(); }
    return;
  }
  const poster = t.closest('.poster');
  if (poster) {
    openDetail(poster.dataset.type, poster.dataset.id);
    return;
  }
  const liveCard = t.closest('[data-type="live"]');
  if (liveCard) {
    switchView('dirette');
    const sid = +liveCard.dataset.streamId;
    setTimeout(() => {
      const found = Object.values(state.liveChannels).flat().find(c => +c.stream_id === sid);
      if (found) playLive(found);
    }, 1200);
    return;
  }
  const ep = t.closest('.ep-item');
  if (ep) {
    const item = state.modalItem;
    const ext = ep.dataset.ext || 'mp4';
    const streamId = ep.dataset.streamId || ep.dataset.episodeId;
    const url = `${state.creds.host}/series/${state.creds.username}/${state.creds.password}/${streamId}.${ext}`;
    $('#vodTitle').textContent = item.name + ' — ' + (ep.querySelector('.ep-title')?.textContent || '');
    closeModal();
    $('#vod').hidden = false;
    playVideo($('#vodVideo'), url, $('#vodBanner'));
    return;
  }
});

/* ════════════════ REFRESH ════════════════ */
$('#btnRefresh').addEventListener('click', async () => {
  const b = $('#btnRefresh');
  b.classList.remove('spin');
  void b.offsetWidth;
  b.classList.add('spin');
  ['liveCats', 'filmCats', 'serieCats'].forEach(k => localStorage.removeItem('privatetv_' + k));
  Object.keys(localStorage).filter(k => k.startsWith('privatetv_live_') || k.startsWith('privatetv_film_') || k.startsWith('privatetv_serie_'))
    .forEach(k => localStorage.removeItem(k));
  state.liveChannels = {}; state.filmStreams = {}; state.serieStreams = {};
  state.liveCategories = []; state.filmCategories = []; state.serieCategories = [];
  switchView(state.currentView);
  toast('✓ Catalogo aggiornato');
});

/* ════════════════ KEYBOARD NAVIGATION (TV) ════════════════ */
let focusEl = null;
function setFocus(el, scroll = true) {
  if (!el) return;
  if (focusEl) focusEl.classList.remove('focused');
  focusEl = el;
  el.classList.add('focused');
  if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
}
function visibleItems() {
  return [...document.querySelectorAll('.card,.tab,.pill,.cat-btn,.ch-item,.ep-item,.btn,.pctrl,.row-arrow,.modal-close,.refresh')].filter(el => {
    if (el.hidden) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  });
}
function navigate(dir) {
  const items = visibleItems();
  if (!items.length) return;
  if (!focusEl || !items.includes(focusEl)) { setFocus(items[0]); return; }
  const r = focusEl.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bs = Infinity;
  for (const el of items) {
    if (el === focusEl) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - cx, dy = by - cy;
    let p, c;
    if (dir === 'left') { if (dx >= -6) continue; p = -dx; c = Math.abs(dy); }
    else if (dir === 'right') { if (dx <= 6) continue; p = dx; c = Math.abs(dy); }
    else if (dir === 'up') { if (dy >= -6) continue; p = -dy; c = Math.abs(dx); }
    else { if (dy <= 6) continue; p = dy; c = Math.abs(dx); }
    const s = p + c * 2.2;
    if (s < bs) { bs = s; best = el; }
  }
  if (best) setFocus(best);
}

document.addEventListener('keydown', e => {
  const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');

  if (e.key === 'Escape' || e.keyCode === 461 || e.keyCode === 10009) {
    if (!$('#vod').hidden) { $('#vodBack').click(); e.preventDefault(); return; }
    if (!$('#modal').hidden) { closeModal(); e.preventDefault(); return; }
    if (typing) { ae.blur(); return; }
    if (state.currentView !== 'home') { switchView('home'); e.preventDefault(); }
    return;
  }
  if (typing) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); ae.blur(); }
    return;
  }
  const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'];
  if (!keys.includes(e.key)) return;
  e.preventDefault();
  if (!$('#lockScreen').classList.contains('hidden')) return;
  if (e.key === 'Enter') {
    if (focusEl) focusEl.click();
    else setFocus(visibleItems()[0]);
    return;
  }
  navigate(e.key.replace('Arrow', '').toLowerCase());
});

document.addEventListener('mouseover', e => {
  const n = e.target.closest('.card,.tab,.pill,.cat-btn,.ch-item,.ep-item,.btn,.pctrl');
  if (n && n.offsetParent && n !== focusEl) setFocus(n, false);
});

/* ════════════════ ROW ARROWS ════════════════ */
$$('.row-arrow').forEach(b => {
  b.addEventListener('click', () => {
    const row = b.parentElement.querySelector('.row');
    row.scrollBy({ left: +b.dataset.dir * row.clientWidth * 0.85, behavior: REDUCED ? 'auto' : 'smooth' });
  });
});

/* ════════════════ INIT ════════════════ */
document.body.classList.add('locked');
const savedCreds = JSON.parse(localStorage.getItem('privatetv_credentials') || 'null');
if (savedCreds) {
  state.creds = savedCreds;
  $('#lockId').textContent = DEVICE_ID;
  $('#lockStatus').textContent = 'Verifica licenza...';
  checkStatus();
} else {
  registerDevice();
}