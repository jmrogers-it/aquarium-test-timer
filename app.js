'use strict';

// ---- Timer setup: edit names, hints and durations here ----------------------
// Each timer's color is set in style.css by its id.
const TIMERS = [
  { id: 'ammonia', group: 'tests', name: 'Ammonia', sub: 'NH₃/NH₄⁺', seconds: 300,
    hint: '8 drops #1 + 8 drops #2, shake 5 s' },
  { id: 'nitrite', group: 'tests', name: 'Nitrite', sub: 'NO₂⁻', seconds: 300,
    hint: '5 drops, shake 5 s' },
  { id: 'nitrate', group: 'tests', name: 'Nitrate', sub: 'NO₃⁻', seconds: 300,
    hint: 'Start after the 1-minute tube shake' },
  { id: 'mix30', group: 'mixing', name: 'Mix', sub: '30 sec', seconds: 30,
    hint: 'Shake Nitrate bottle #2' },
  { id: 'mix60', group: 'mixing', name: 'Mix', sub: '1 min', seconds: 60,
    hint: 'Shake the Nitrate test tube' },
];
const label = t => t.group === 'mixing' ? `${t.name} ${t.sub}` : t.name;

// ?debug in the URL makes every timer a few seconds long, for testing.
const DEBUG = new URLSearchParams(location.search).has('debug');
if (DEBUG) TIMERS.forEach(t => { t.seconds = t.seconds >= 300 ? 6 : 3; });

const STORE_KEY = 'testkit-timers';
const HOLD_MS = 800;   // press-and-hold time to cancel a running timer
const CIRC = 2 * Math.PI * 27;
const BASE_TITLE = document.title;

// ---- Alarm sound: a soft three-note chime, built as a WAV file --------------
function makeWav(seconds, fill) {
  const rate = 44100, n = Math.floor(rate * seconds);
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  const samples = new Float32Array(n);
  if (fill) fill(samples, rate);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return { url: URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })), samples, rate };
}

function chimeFill(s, rate) {
  // C5, E5, G5, C6: gentle bell partials with a soft attack and long fade.
  const notes = [[523.25, 0], [659.25, 0.45], [783.99, 0.9], [1046.5, 1.35]];
  for (const [f, start] of notes) {
    const i0 = Math.floor(start * rate);
    for (let i = i0; i < s.length; i++) {
      const t = (i - i0) / rate;
      const env = Math.min(1, t / 0.015) * Math.exp(-t / 0.9);
      if (env < 1e-4 && t > 0.1) break;
      s[i] += env * (Math.sin(2 * Math.PI * f * t)
        + 0.25 * Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t / 0.4)
        + 0.08 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t / 0.25));
    }
  }
  let peak = 0;
  for (const x of s) peak = Math.max(peak, Math.abs(x));
  for (let i = 0; i < s.length; i++) s[i] *= 0.85 / peak;
}

const chime = makeWav(4.5, chimeFill);   // loops every 4.5 s while ringing
const silence = makeWav(0.2);

// iPhone/iPad: play through the silent switch (Safari 16.4+).
function setPlaybackSession() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
}
setPlaybackSession();

const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');
audio.src = chime.url;

let audioUnlocked = false, unlocking = false;
let ctx = null, ctxSource = null;

// Browsers only allow sound after a tap. The first tap plays a moment of
// silence on the same audio element, which unlocks it for the alarm later.
async function unlockAudio() {
  setPlaybackSession();
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) try { ctx = new AC(); } catch (e) {}
  }
  if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  if (audioUnlocked || unlocking || ringing().length || testing) return;
  unlocking = true;
  try {
    audio.loop = false;
    audio.src = silence.url;
    await audio.play();
    audioUnlocked = true;
  } catch (e) { /* the alarm will fall back to Web Audio */ }
  unlocking = false;
  // Only switch back if an alarm hasn't already taken over the element.
  if (audio.src === silence.url) { audio.pause(); audio.src = chime.url; audio.load(); }
}

async function startSound(loop) {
  setPlaybackSession();
  audio.loop = loop;
  if (audio.src !== chime.url) audio.src = chime.url;
  audio.currentTime = 0;
  audio.volume = 1;
  try {
    await audio.play();
    return;
  } catch (e) { /* try Web Audio below */ }
  if (ctx) {
    try {
      if (ctx.state !== 'running') await ctx.resume();
      const b = ctx.createBuffer(1, chime.samples.length, chime.rate);
      b.getChannelData(0).set(chime.samples);
      ctxSource = ctx.createBufferSource();
      ctxSource.buffer = b;
      ctxSource.loop = loop;
      ctxSource.connect(ctx.destination);
      ctxSource.start();
    } catch (e) {}
  }
}

function stopSound() {
  audio.pause();
  audio.currentTime = 0;
  if (ctxSource) { try { ctxSource.stop(); } catch (e) {} ctxSource = null; }
}

// ---- Haptics -----------------------------------------------------------------
// Android: the vibration API.
// iPhone: Safari has no vibration API. Since iOS 26.5 the only haptic a web page
// can get is the tick iOS plays when a finger directly taps a real switch
// control. So on iPhone each tappable area gets an invisible
// <input type="checkbox" switch> laid over it: your tap lands on the switch,
// iOS ticks, and the tap is passed on to the app as usual.
const HAPTIC_OVERLAY = new URLSearchParams(location.search).has('hapticoverlay')   // for testing elsewhere
  || (!navigator.vibrate && (/iPhone|iPad|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)));

function addHapticSwitch(host, onTap) {
  if (!HAPTIC_OVERLAY) return;
  const sw = document.createElement('input');
  sw.type = 'checkbox';
  sw.setAttribute('switch', '');
  sw.className = 'haptic';
  sw.tabIndex = -1;
  sw.setAttribute('aria-hidden', 'true');
  sw.addEventListener('click', e => { e.stopPropagation(); onTap(); });
  host.appendChild(sw);
}

function haptic(ms = 12) {   // Android only; iPhone ticks come from the switches
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {}
}

// ---- Keep the screen on ------------------------------------------------------
const wakeEl = document.getElementById('wake');
let wakeLock = null;

function showWake(state) {
  const text = {
    on: 'Screen stays on',
    off: 'Tap a timer to keep the screen on',
    unsupported: 'Screen may sleep — update your browser or iOS',
  };
  wakeEl.querySelector('.wake-text').textContent = text[state];
  wakeEl.className = 'wake ' + (state === 'on' ? 'on' : 'off');
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) { showWake('unsupported'); return; }
  if (wakeLock || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    showWake('on');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
      showWake('off');
      if (document.visibilityState === 'visible') requestWakeLock();
    });
  } catch (e) {
    showWake('off');
  }
}

// ---- Timers ------------------------------------------------------------------
const state = {};   // id -> { status: 'idle' | 'running' | 'ringing', endAt, timeout }
const els = {};
const ringing = () => TIMERS.filter(t => state[t.id].status === 'ringing');
let testing = false;
let vibrateTimer = null;
const testBtn = document.getElementById('test-sound');

function setTesting(on) {
  testing = on;
  testBtn.classList.toggle('playing', on);
  testBtn.setAttribute('aria-label', on ? 'Stop test sound' : 'Test alarm sound');
}

function fmt(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

const GLYPHS = `
  <svg class="g-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.8v12.4a1 1 0 0 0 1.5.86l10-6.2a1 1 0 0 0 0-1.72l-10-6.2a1 1 0 0 0-1.5.86z" fill="currentColor"/></svg>
  <svg class="g-x" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>
  <svg class="g-bell" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a5.5 5.5 0 0 0-5.5 5.5v3.6L4.8 15a1 1 0 0 0 .87 1.5h12.66a1 1 0 0 0 .87-1.5l-1.7-2.9V8.5A5.5 5.5 0 0 0 12 3zm-2.4 15a2.5 2.5 0 0 0 4.8 0z" fill="currentColor"/></svg>`;

function buildCards() {
  for (const t of TIMERS) {
    state[t.id] = { status: 'idle', endAt: 0, timeout: null };
    const b = document.createElement('div');
    b.setAttribute('role', 'button');
    b.tabIndex = 0;
    b.className = 'timer idle';
    b.dataset.id = t.id;
    b.innerHTML = `
      <span class="info">
        <span class="name">${t.name}<small>${t.sub}</small></span>
        <span class="time">${fmt(t.seconds)}</span>
        <span class="status">${t.hint}</span>
      </span>
      <span class="dial" aria-hidden="true">
        <svg class="ring" viewBox="0 0 60 60">
          <circle class="track" cx="30" cy="30" r="27" fill="none" stroke-width="5"/>
          <circle class="arc" cx="30" cy="30" r="27" fill="none" stroke-width="5"
                  stroke-linecap="round" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/>
        </svg>
        <span class="face">${GLYPHS}</span>
      </span>`;
    b.addEventListener('click', () => onTap(t));
    b.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap(t); }
    });
    addHoldToCancel(t, b);
    addHapticSwitch(b, () => onTap(t));
    document.getElementById(t.group).appendChild(b);
    els[t.id] = {
      card: b,
      time: b.querySelector('.time'),
      arc: b.querySelector('.arc'),
      status: b.querySelector('.status'),
      last: '',
    };
  }
}

// A running timer is only cancelled by pressing and holding, so a stray tap
// can't wipe it out. After about a second the card says "Release to cancel";
// letting go then cancels it (on iPhone, that release is what makes the haptic
// tick). Sliding your finger off first keeps the timer running.
// Delete/Backspace cancels from a keyboard.
const skipClick = {};
function addHoldToCancel(t, b) {
  let hold = null, armed = false;
  const disarm = () => {
    clearTimeout(hold); hold = null; armed = false;
    b.classList.remove('holding', 'armed');
    if (state[t.id].status === 'running') els[t.id].status.textContent = 'Hold to cancel';
  };
  b.addEventListener('pointerdown', () => {
    skipClick[t.id] = false;
    if (state[t.id].status !== 'running') return;
    b.classList.add('holding');
    hold = setTimeout(() => {
      armed = true;
      b.classList.add('armed');
      els[t.id].status.textContent = 'Release to cancel';
      haptic(15);
    }, HOLD_MS);
  });
  b.addEventListener('pointerup', () => {
    const cancel = armed && state[t.id].status === 'running';
    disarm();
    if (cancel) {
      skipClick[t.id] = true;   // the click that follows must not restart it
      reset(t);
      haptic(30);
    }
  });
  ['pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, disarm));
  // iPhone: a quick tap on a running timer does nothing, so keep it from
  // reaching the hidden switch (which would tick for no reason).
  b.addEventListener('touchend', e => {
    if (state[t.id].status === 'running' && e.cancelable) e.preventDefault();
  });
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('keydown', e => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && state[t.id].status === 'running') reset(t);
  });
}

function onTap(t) {
  unlockAudio();
  requestWakeLock();
  if (skipClick[t.id]) { skipClick[t.id] = false; return; }
  const s = state[t.id];
  if (s.status === 'idle') { start(t, Date.now() + t.seconds * 1000); haptic(); }
  else if (s.status === 'ringing') { dismiss([t]); haptic(); }
  // running: a short tap does nothing; hold to cancel
}

function start(t, endAt) {
  const s = state[t.id];
  clearTimeout(s.timeout);
  s.status = 'running';
  s.endAt = endAt;
  // One timeout aimed straight at the end time; the 250 ms tick below is a backup.
  s.timeout = setTimeout(() => ring(t), Math.max(0, endAt - Date.now()));
  save();
  render();
}

function reset(t) {
  const s = state[t.id];
  clearTimeout(s.timeout);
  s.status = 'idle';
  s.endAt = 0;
  save();
  render();
}

function ring(t) {
  const s = state[t.id];
  if (s.status !== 'running') return;
  clearTimeout(s.timeout);
  s.status = 'ringing';
  save();
  render();
  if (ringing().length === 1 || testing) {
    if (testing) setTesting(false);
    stopSound();
    startSound(true);
  }
  if (navigator.vibrate && !vibrateTimer) {
    const buzz = () => navigator.vibrate([400, 200, 400]);
    buzz();
    vibrateTimer = setInterval(buzz, 4500);
  }
}

// Stops the given ringing timers. Sound stops once nothing is ringing.
function dismiss(list) {
  for (const t of list) {
    if (state[t.id].status !== 'ringing') continue;
    state[t.id].status = 'idle';
    state[t.id].endAt = 0;
  }
  if (!ringing().length) {
    stopSound();
    if (vibrateTimer) { clearInterval(vibrateTimer); vibrateTimer = null; }
    if (navigator.vibrate) navigator.vibrate(0);
  }
  save();
  render();
}
const dismissAll = () => dismiss(ringing());

function check() {
  const now = Date.now();
  for (const t of TIMERS) {
    const s = state[t.id];
    if (s.status === 'running' && now >= s.endAt) ring(t);
  }
}

const listFmt = window.Intl && Intl.ListFormat ? new Intl.ListFormat('en', { type: 'conjunction' }) : null;
const joinNames = names => listFmt ? listFmt.format(names) : names.join(', ');

function render() {
  const now = Date.now();
  for (const t of TIMERS) {
    const s = state[t.id], e = els[t.id];
    const left = s.status === 'running' ? (s.endAt - now) / 1000 : s.status === 'ringing' ? 0 : t.seconds;
    if (e.last !== s.status) {
      e.last = s.status;
      e.card.classList.toggle('idle', s.status === 'idle');
      e.card.classList.toggle('running', s.status === 'running');
      e.card.classList.toggle('ringing', s.status === 'ringing');
      e.status.textContent = s.status === 'idle' ? t.hint
        : s.status === 'running' ? 'Hold to cancel' : 'Done — tap to stop';
    }
    e.time.textContent = fmt(left);
    // A finished timer shows a full ring rather than an empty one.
    const frac = s.status === 'ringing' ? 1 : Math.max(0, left) / t.seconds;
    e.arc.style.strokeDashoffset = CIRC * (1 - frac);
  }

  const done = ringing();
  document.getElementById('alarm').hidden = done.length === 0;
  if (done.length) {
    const names = done.map(label);
    document.getElementById('alarm-title').textContent =
      done.length > 2 ? `${done.length} timers done` : `${joinNames(names)} done`;
    document.getElementById('alarm-sub').textContent =
      done.length > 2 ? names.join(' · ') : 'Tap Stop to silence';
    document.title = '🔔 ' + names.join(', ') + ' done';
  } else {
    const running = TIMERS.filter(t => state[t.id].status === 'running');
    document.title = running.length
      ? running.map(t => `${label(t)} ${fmt((state[t.id].endAt - now) / 1000)}`).join(' · ')
      : BASE_TITLE;
  }
}

// Running timers survive a page reload (e.g. if the phone reloads the tab).
function save() {
  const data = {};
  for (const t of TIMERS) if (state[t.id].status !== 'idle') data[t.id] = state[t.id].endAt;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) {}
}

function restore() {
  let data = {};
  try { data = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) {}
  const now = Date.now();
  for (const t of TIMERS) {
    const endAt = data[t.id];
    if (!endAt || now - endAt > 15 * 60 * 1000) continue;   // ignore stale timers
    if (endAt > now) start(t, endAt);
    else { state[t.id].status = 'running'; state[t.id].endAt = endAt; ring(t); }
  }
}

// ---- Large title collapses into the bar on scroll ----------------------------
function watchTitle() {
  const bar = document.getElementById('bar');
  if (!('IntersectionObserver' in window)) return;
  new IntersectionObserver(([e]) => bar.classList.toggle('scrolled', !e.isIntersecting),
    { rootMargin: '-60px 0px 0px 0px' }).observe(document.getElementById('title'));
}

// ---- "Add to Home Screen" tip, iPhone/iPad Safari only -----------------------
function installTip() {
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem('testkit-tip-dismissed') === '1'; } catch (e) {}
  const tip = document.getElementById('install-tip');
  if (!(isIOS && !standalone && !dismissed) && !new URLSearchParams(location.search).has('tip')) return;
  tip.hidden = false;
  document.getElementById('install-close').addEventListener('click', () => {
    tip.hidden = true;
    try { localStorage.setItem('testkit-tip-dismissed', '1'); } catch (e) {}
  });
}

// ---- Wire up -----------------------------------------------------------------
buildCards();
restore();
render();
watchTitle();
installTip();
setInterval(() => { check(); render(); }, 250);

const alarmEl = document.getElementById('alarm');
const stopAlarm = () => { unlockAudio(); dismissAll(); haptic(); };
alarmEl.addEventListener('click', stopAlarm);
addHapticSwitch(alarmEl, stopAlarm);
// iOS only applies :active styles when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

testBtn.addEventListener('click', async () => {
  requestWakeLock();
  if (ringing().length) return;
  if (testing) { setTesting(false); stopSound(); return; }
  setTesting(true);
  await startSound(false);
});
audio.addEventListener('ended', () => { if (testing) setTesting(false); });

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { requestWakeLock(); check(); render(); }
});
// Some browsers only grant the wake lock after a tap, so try on any tap too.
document.addEventListener('pointerdown', () => { requestWakeLock(); unlockAudio(); }, { passive: true });

requestWakeLock();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Exposes internals for automated testing when ?debug is in the URL.
if (DEBUG) window.__debug = { audio, chime, isUnlocked: () => audioUnlocked, webAudio: () => !!ctxSource && ctx.state };
