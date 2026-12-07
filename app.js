'use strict';
const KEY = 'referee-v1';
const app = document.getElementById('app');
const dlg = document.getElementById('dlg');
let data = load();
let view = 'main';
let wakeLock = null;

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.history) return d; } catch (e) {}
  return { match: null, history: [], halfLength: 45 };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); }
  catch (e) { alert('Could not save on this device. Copy the match report before closing.'); }
}
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const $ = (s, root = document) => root.querySelector(s);
const on = (s, fn, root = document) => { const el = $(s, root); if (el) el.onclick = fn; };
const mmss = ms => { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

/* ---------- match logic ---------- */
// phase: ready, h1, ht, h2, ft. Times come from timestamps, so locking the phone doesn't stop the clock.
const running = m => m.phase === 'h1' || m.phase === 'h2';
const elapsed = m => running(m) ? Date.now() - m.start : (m.phase === 'ready' ? 0 : m.phase === 'ht' ? m.len1 : m.len2);
const lost = m => (m.lost || 0) + (m.lostStart ? Date.now() - m.lostStart : 0);

function minuteLabel(m, e) {
  if (e.when) return e.when;
  const base = e.half === 2 ? m.half : 0;
  const min = Math.floor(e.ms / 60000) + 1;
  return min > m.half ? `${base + m.half}+${min - m.half}'` : `${base + min}'`;
}
// A player is identified by number when there is one, otherwise by name.
const pkey = (team, number, name) => team + ':' + (number !== '' && number != null ? '#' + Number(number) : 'n:' + String(name || '').trim().toLowerCase());
const who = e => (e.number !== '' && e.number != null) ? '#' + e.number + (e.name ? ' ' + e.name : '') : (e.name || '?');
// Score, second yellows and sendings-off are always worked out from the event list, so undo and edit stay consistent.
function analyse(m) {
  const score = [0, 0], yellows = {}, off = {}, second = {};
  for (const e of m.events) {
    const k = pkey(e.team, e.number, e.name);
    if (e.type === 'goal') score[e.own ? 1 - e.team : e.team]++;
    if (e.type === 'yellow') { yellows[k] = (yellows[k] || 0) + 1; if (yellows[k] === 2) { off[k] = true; second[e.id] = true; } }
    if (e.type === 'red') off[k] = true;
  }
  return { score, yellows, off, second };
}
function describe(m, e, a) {
  const what = e.type === 'goal' ? (e.own ? 'Own goal' : 'Goal') : e.type === 'yellow' ? (a.second[e.id] ? 'Second yellow → Red card' : 'Yellow card') : 'Red card';
  const icon = e.type === 'goal' ? '⚽' : e.type === 'red' || a.second[e.id] ? '🟥' : '🟨';
  return `${minuteLabel(m, e)} ${icon} ${what} – ${m.teams[e.team]} ${who(e)}`;
}
const sortEvents = m => m.events.sort((x, y) => x.half - y.half || x.ms - y.ms || x.id - y.id);
function report(m) {
  const a = analyse(m);
  return [`${m.teams[0]} ${a.score[0]} - ${a.score[1]} ${m.teams[1]}`,
    `${new Date(m.date).toLocaleDateString('en-GB')} · halves of ${m.half} min`,
    m.phase === 'ft' ? `Played: 1st half ${mmss(m.len1)}, 2nd half ${mmss(m.len2)}` : 'Match in progress', '',
    ...(m.events.length ? m.events.map(e => describe(m, e, a)) : ['No goals or cards'])].join('\n');
}
function advance() {
  const m = data.match, now = Date.now();
  if (m.phase === 'ready') { m.phase = 'h1'; m.start = now; }
  else if (m.phase === 'h1') { if (!confirm('End the first half?')) return; m.len1 = now - m.start; m.lost1 = lost(m); m.phase = 'ht'; }
  else if (m.phase === 'ht') { m.phase = 'h2'; m.start = now; }
  else if (m.phase === 'h2') { if (!confirm('End the match?')) return; m.len2 = now - m.start; m.lost2 = lost(m); m.phase = 'ft'; }
  m.lost = 0; m.lostStart = null;
  save(); render(); keepAwake();
}
async function keepAwake() {
  const need = data.match && running(data.match) && document.visibilityState === 'visible';
  try {
    if (need && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.onrelease = () => wakeLock = null; }
    if (!need && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) {}
}

/* ---------- dialog for adding and editing ---------- */
function eventDialog(team, type, existing) {
  const m = data.match;
  // The time is taken when the button is tapped, not when the number is confirmed.
  const half = m.phase === 'h2' || m.phase === 'ft' ? 2 : 1;
  const e = existing ? { ...existing } : { id: Date.now(), team, type, number: '', name: '', own: false, half, ms: elapsed(m),
    when: m.phase === 'ht' ? 'HT' : m.phase === 'ft' ? 'FT' : '' };
  let num = String(e.number ?? ''), name = e.name || '';
  const draw = () => {
    const title = { goal: 'Goal', yellow: 'Yellow card', red: 'Red card' };
    dlg.innerHTML = `<h2 style="margin-top:0">${existing ? 'Edit event' : esc(title[e.type] + ' – ' + m.teams[e.team])}</h2>
    ${existing ? `<select id="type">${Object.keys(title).map(t => `<option value="${t}" ${t === e.type ? 'selected' : ''}>${title[t]}</option>`).join('')}</select>
      <select id="team">${m.teams.map((n, i) => `<option value="${i}" ${i === e.team ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      ${e.when ? '' : `<label class="muted">Minute of this half<input id="min" type="number" inputmode="numeric" min="1" max="99" value="${Math.floor(e.ms / 60000) + 1}"></label>`}` : ''}
    ${e.type === 'goal' ? `<label><input type="checkbox" id="own" ${e.own ? 'checked' : ''}>Own goal by a ${esc(m.teams[e.team])} player</label>` : ''}
    <div class="muted center gap">Player number</div><div class="num">${num || '–'}</div><input id="pname" maxlength="30" autocomplete="off" autocapitalize="words" placeholder="Or type the player's name" value="${esc(name)}"><div class="warn"></div>
    <div class="pad">${[1,2,3,4,5,6,7,8,9].map(n => `<button data-n="${n}">${n}</button>`).join('')}<button data-n="del">⌫</button><button data-n="0">0</button><button id="ok" class="go" ${num ? '' : 'disabled'}>Save</button></div>
    <div class="grid"><button id="cancel">Cancel</button>${existing ? '<button id="remove" class="stop">Delete</button>' : '<span></span>'}</div>`;
    const others = { ...m, events: m.events.filter(x => x.id !== e.id) };
    const a = analyse(others);
    const check = () => {
      const has = num !== '' || name.trim() !== '';
      $('#ok', dlg).disabled = !has;
      const k = pkey(e.team, num === '' ? '' : Number(num), name), w = num !== '' ? '#' + Number(num) : name.trim();
      $('.warn', dlg).textContent = !has ? '' : a.off[k] ? `${w} has already been sent off` : a.yellows[k] ? (e.type === 'yellow' ? 'Second yellow: this will be a red card' : `${w} already has a yellow card`) : '';
    };
    const pn = $('#pname', dlg); pn.oninput = () => { name = pn.value; check(); };
    check();
    dlg.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
      const n = b.dataset.n;
      if (n === 'del') num = num.slice(0, -1); else if (num.length < 2 && !(num === '' && n === '0')) num += n;
      draw();
    });
    if (existing) {
      $('#type', dlg).onchange = ev => { e.type = ev.target.value; if (e.type !== 'goal') e.own = false; draw(); };
      $('#team', dlg).onchange = ev => { e.team = Number(ev.target.value); draw(); };
      const min = $('#min', dlg);
      if (min) min.onchange = () => { const v = Math.min(99, Math.max(1, parseInt(min.value, 10) || 1)); e.ms = (v - 1) * 60000; };
    }
    const own = $('#own', dlg); if (own) own.onchange = () => e.own = own.checked;
    on('#cancel', () => dlg.close(), dlg);
    on('#remove', () => { if (!confirm('Delete this event?')) return; m.events = m.events.filter(x => x.id !== e.id); save(); dlg.close(); render(); }, dlg);
    on('#ok', () => {
      e.number = num === '' ? '' : Number(num); e.name = name.trim();
      if (a.off[pkey(e.team, e.number, e.name)] && !confirm(`${who(e)} has already been sent off. Save anyway?`)) return;
      m.events = [...others.events, e]; sortEvents(m); save(); dlg.close(); render();
    }, dlg);
  };
  draw(); dlg.showModal();
}

/* ---------- screens ---------- */
function render() {
  if (view === 'history') return renderHistory();
  data.match ? renderMatch() : renderSetup();
}
function renderSetup() {
  app.innerHTML = `<h1>New match</h1>
  <label>Home team<input id="home" maxlength="24" placeholder="Home"></label>
  <label>Away team<input id="away" maxlength="24" placeholder="Away"></label>
  <label>Length of each half (minutes)<input id="len" type="number" inputmode="numeric" min="1" max="60" value="${data.halfLength}"></label>
  <button id="create" class="go">Create match</button>
  <button id="hist" class="gap">Match history (${data.history.length})</button>`;
  on('#create', () => {
    const len = Number($('#len').value);
    if (!Number.isInteger(len) || len < 1 || len > 60) return alert('Enter a half length from 1 to 60 minutes.');
    data.halfLength = len;
    data.match = { date: Date.now(), half: len, teams: [$('#home').value.trim() || 'Home', $('#away').value.trim() || 'Away'], phase: 'ready', events: [], lost: 0, lostStart: null };
    save(); render();
  });
  on('#hist', () => { view = 'history'; render(); });
}
function renderMatch() {
  const m = data.match, a = analyse(m);
  const label = { ready: 'Ready', h1: '1st half', ht: 'Half-time', h2: '2nd half', ft: 'Full-time' }[m.phase];
  const next = { ready: 'Kick off', h1: 'End 1st half', ht: 'Start 2nd half', h2: 'End match' }[m.phase];
  app.innerHTML = `<div class="center"><div class="muted">${label} · ${m.half} min halves</div><div class="clock" id="clock"></div><div class="muted" id="info"></div></div>
  ${next ? `<button id="next" class="gap ${running(m) ? 'stop' : 'go'}">${next}</button>` : ''}
  ${running(m) ? `<button id="lost" class="gap ${m.lostStart ? 'on' : ''}"></button>` : ''}
  <div class="grid">${[0, 1].map(t => `<div class="col center"><div class="team">${esc(m.teams[t])}</div><div class="score">${a.score[t]}</div>
    ${m.phase === 'ready' ? '' : `<button class="goal" data-a="${t}:goal">⚽ Goal</button><button class="yellow" data-a="${t}:yellow">Yellow</button><button class="red" data-a="${t}:red">Red</button>`}</div>`).join('')}</div>
  <h2>Events</h2>
  ${m.events.length ? [...m.events].reverse().map(e => `<button class="event" data-e="${e.id}">${esc(describe(m, e, a))}</button>`).join('') + '<div class="muted">Tap an event to edit or delete it.</div><button id="undo" class="gap">Undo last entry</button>' : '<div class="muted">Nothing recorded yet.</div>'}
  ${m.phase === 'ft' ? '<h2>Report</h2><pre id="report"></pre><button id="share">Share or copy report</button><button id="finish" class="go gap">Save to history</button>' : ''}
  <button id="hist" class="gap">Match history (${data.history.length})</button>
  <button id="discard" class="gap">Discard match</button>`;
  on('#next', advance);
  on('#lost', () => { if (m.lostStart) { m.lost = lost(m); m.lostStart = null; } else m.lostStart = Date.now(); save(); render(); });
  app.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const [t, type] = b.dataset.a.split(':'); eventDialog(Number(t), type); });
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => eventDialog(null, null, m.events.find(e => e.id === Number(b.dataset.e))));
  on('#undo', () => {
    const last = m.events.reduce((x, y) => y.id > x.id ? y : x);
    if (!confirm('Remove: ' + describe(m, last, a) + '?')) return;
    m.events = m.events.filter(e => e !== last); save(); render();
  });
  if (m.phase === 'ft') {
    $('#report').textContent = report(m);
    on('#share', () => share(report(m)));
    on('#finish', () => { data.history.unshift(m); data.match = null; save(); render(); });
  }
  on('#hist', () => { view = 'history'; render(); });
  on('#discard', () => { if (!confirm('Discard this match? It cannot be recovered.')) return; data.match = null; save(); render(); keepAwake(); });
  tick();
}
function renderHistory() {
  app.innerHTML = `<h1>Match history</h1><button id="back">Back</button>
  ${data.history.length ? data.history.map((m, i) => `<div class="gap"><pre>${esc(report(m))}</pre><div class="grid"><button data-s="${i}">Share or copy</button><button class="stop" data-d="${i}">Delete</button></div></div>`).join('') : '<p class="muted gap">No saved matches yet.</p>'}`;
  on('#back', () => { view = 'main'; render(); });
  app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => share(report(data.history[b.dataset.s])));
  app.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (!confirm('Delete this match? It cannot be recovered.')) return; data.history.splice(Number(b.dataset.d), 1); save(); render(); });
}
async function share(text) {
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); alert('Report copied.'); }
  } catch (e) { if (e.name !== 'AbortError') prompt('Copy the report:', text); }
}
function tick() {
  const m = data.match, c = $('#clock');
  if (!m || !c) return;
  const t = elapsed(m), full = m.half * 60000;
  const base = m.phase === 'h2' || m.phase === 'ft' ? full : 0;
  c.textContent = mmss(base + (m.phase === 'ht' || m.phase === 'ft' ? Math.min(t, full) : t));
  const over = running(m) && t >= full ? `Added time +${mmss(t - full)}` : '';
  $('#info').textContent = running(m) ? over : m.phase === 'ht' ? `1st half played ${mmss(m.len1)}` : m.phase === 'ft' ? `2nd half played ${mmss(m.len2)}` : '';
  c.style.color = over ? '#ff9f0a' : '#fff';
  const b = $('#lost');
  if (b) b.textContent = `${m.lostStart ? 'Stop counting stoppage' : 'Count stoppage'} · ${mmss(lost(m))}`;
}
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => { tick(); keepAwake(); });
document.addEventListener('click', keepAwake);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render(); keepAwake();
