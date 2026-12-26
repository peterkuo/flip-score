'use strict';

const STORAGE_KEY = 'flip-score:state:v1';
const LANG_KEY = 'flip-score:lang';
const SCHEMA_VERSION = 1;
const MAX_UNDO = 50;
const MAX_SCORE = 199;
const MAX_SETS = 9;

const SPORTS = {
  badminton: { target: 21, cap: 30, winBy: 2, bestOf: 3, autoServe: true, serveMode: 'rally', deciderTarget: 21 },
  tabletennis: { target: 11, cap: 0, winBy: 2, bestOf: 5, autoServe: true, serveMode: 'tt', deciderTarget: 11 },
  volleyball: { target: 25, cap: 0, winBy: 2, bestOf: 5, autoServe: true, serveMode: 'rally', deciderTarget: 15 },
  basketball: { target: 0, cap: 0, winBy: 1, bestOf: 0, autoServe: false, serveMode: 'manual', deciderTarget: 0 },
  custom: { target: 15, cap: 0, winBy: 2, bestOf: 3, autoServe: false, serveMode: 'manual', deciderTarget: 15 }
};

function defaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    sport: 'badminton',
    target: 21,
    bestOf: 3,
    autoServe: true,
    sound: true,
    wakeLock: true,
    theme: 'light',
    sides: [
      { id: 0, name: '', colorSlot: 0, score: 0, sets: 0 },
      { id: 1, name: '', colorSlot: 1, score: 0, sets: 0 }
    ],
    serve: 0, // visual side index: 0 = left/top, 1 = right/bottom
    lastServeStart: 0,
    setHistory: [] // [[leftScore, rightScore], ...] aligned with visual sides[0], sides[1]
  };
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function sanitizeName(val) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 24);
}

function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const sport = Object.hasOwn(SPORTS, raw.sport) ? raw.sport : base.sport;
  const rule = SPORTS[sport];
  const sidesRaw = Array.isArray(raw.sides) && raw.sides.length === 2 ? raw.sides : base.sides;
  return {
    schemaVersion: SCHEMA_VERSION,
    sport,
    target: clampInt(raw.target, 0, MAX_SCORE, rule.target),
    bestOf: [0, 1, 3, 5, 7].includes(Number(raw.bestOf)) ? Number(raw.bestOf) : rule.bestOf,
    autoServe: typeof raw.autoServe === 'boolean' ? raw.autoServe : rule.autoServe,
    sound: typeof raw.sound === 'boolean' ? raw.sound : true,
    wakeLock: typeof raw.wakeLock === 'boolean' ? raw.wakeLock : true,
    theme: raw.theme === 'dark' ? 'dark' : 'light',
    sides: sidesRaw.map((s, idx) => ({
      id: s && s.id === 1 ? 1 : s && s.id === 0 ? 0 : idx,
      name: sanitizeName(s?.name),
      colorSlot: s && s.colorSlot === 1 ? 1 : s && s.colorSlot === 0 ? 0 : idx,
      score: clampInt(s?.score, 0, MAX_SCORE, 0),
      sets: clampInt(s?.sets, 0, MAX_SETS, 0)
    })),
    serve: raw.serve === 1 ? 1 : 0,
    lastServeStart: raw.lastServeStart === 1 ? 1 : 0,
    setHistory: Array.isArray(raw.setHistory)
      ? raw.setHistory
          .filter(pair => Array.isArray(pair) && pair.length === 2)
          .slice(0, MAX_SETS * 2)
          .map(pair => [clampInt(pair[0], 0, MAX_SCORE, 0), clampInt(pair[1], 0, MAX_SCORE, 0)])
      : []
  };
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return defaultState();
    return normalizeState(JSON.parse(saved));
  } catch {
    return defaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing failures gracefully.
  }
}

function cloneSnapshot() {
  return {
    sport: state.sport,
    target: state.target,
    bestOf: state.bestOf,
    autoServe: state.autoServe,
    sides: state.sides.map(s => ({ ...s })),
    serve: state.serve,
    lastServeStart: state.lastServeStart,
    setHistory: state.setHistory.map(pair => [pair[0], pair[1]])
  };
}

function pushUndo() {
  undoStack.push(cloneSnapshot());
  if (undoStack.length > MAX_UNDO) undoStack.shift();
}

// Parse non-sensitive share parameters from URL hash (#sport=badminton&t=21&bo=3&a=...&b=...)
function applyHashParams() {
  if (typeof location === 'undefined' || !location.hash || location.hash.length < 2) return;
  try {
    const params = new URLSearchParams(location.hash.slice(1));
    let changed = false;
    const sport = params.get('sport');
    if (sport && Object.hasOwn(SPORTS, sport)) {
      const rule = SPORTS[sport];
      state.sport = sport;
      state.target = rule.target;
      state.bestOf = rule.bestOf;
      state.autoServe = rule.autoServe;
      changed = true;
    }
    if (params.has('t')) {
      state.target = clampInt(params.get('t'), 0, MAX_SCORE, state.target);
      changed = true;
    }
    if (params.has('bo')) {
      const bo = Number(params.get('bo'));
      if ([0, 1, 3, 5, 7].includes(bo)) {
        state.bestOf = bo;
        changed = true;
      }
    }
    if (params.has('a')) {
      state.sides[0].name = sanitizeName(params.get('a'));
      changed = true;
    }
    if (params.has('b')) {
      state.sides[1].name = sanitizeName(params.get('b'));
      changed = true;
    }
    if (changed) {
      // Clear hash params so reload does not reapply stale values over saved match progress.
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  } catch {
    // Ignore malformed URL hash.
  }
}

let state = loadState();
applyHashParams();
const undoStack = [];
let editingSide = 0;
let toastTimer = null;
let confirmResetArmed = false;
let confirmResetTimer = null;
let wakeLockSentinel = null;
let wakeLockSupported = typeof navigator !== 'undefined' && Boolean(navigator.wakeLock?.request);

// Used by site.js to prevent reloading an installed app mid-match.
function isMatchClean() {
  return state.sides[0].score === 0 &&
    state.sides[1].score === 0 &&
    state.sides[0].sets === 0 &&
    state.sides[1].sets === 0 &&
    state.setHistory.length === 0 &&
    undoStack.length === 0;
}

// Language resolution (per languages.md: URL ?lang -> saved -> primary browser lang -> en)
let activeLang = 'en';
function resolveLanguage() {
  try {
    const param = new URLSearchParams(location.search).get('lang');
    const urlLang = param ? matchLanguage(param) : null;
    if (urlLang) return urlLang;
  } catch {}
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored) {
      const matched = matchLanguage(stored);
      if (matched) return matched;
    }
  } catch {}
  return detectLanguage(navigator.languages, navigator.language);
}

function t(key) {
  return messages[activeLang]?.[key] ?? messages.en[key] ?? key;
}

function formatTeamName(sideIdx) {
  const s = state.sides[sideIdx];
  if (s.name) return s.name;
  return s.id === 0 ? t('defaultTeamA') : t('defaultTeamB');
}

function effectiveTarget() {
  const rule = SPORTS[state.sport];
  if (state.sport === 'volleyball' && state.bestOf > 0) {
    const setsNeeded = Math.ceil(state.bestOf / 2);
    if (state.sides[0].sets === setsNeeded - 1 && state.sides[1].sets === setsNeeded - 1 && state.target === 25) {
      return rule.deciderTarget;
    }
  }
  return state.target;
}

function setsToWin() {
  return state.bestOf > 0 ? Math.ceil(state.bestOf / 2) : 0;
}

function evaluateSetStatus() {
  const a = state.sides[0].score;
  const b = state.sides[1].score;
  const target = effectiveTarget();
  const rule = SPORTS[state.sport];
  const need = setsToWin();
  const matchWinner = need > 0
    ? (state.sides[0].sets >= need ? 0 : state.sides[1].sets >= need ? 1 : -1)
    : -1;
  if (matchWinner !== -1) {
    return { kind: 'matchWin', side: matchWinner };
  }
  if (target <= 0) {
    return { kind: 'none', side: -1 };
  }
  const winBy = rule.winBy;
  const cap = (state.sport === 'badminton' && target === rule.target) ? rule.cap : 0;
  const wonByScore = s => {
    const mine = s === 0 ? a : b;
    const opp = s === 0 ? b : a;
    if (cap > 0 && mine >= cap && mine > opp) return true;
    return mine >= target && mine - opp >= winBy;
  };
  if (wonByScore(0)) return { kind: 'setWin', side: 0 };
  if (wonByScore(1)) return { kind: 'setWin', side: 1 };

  const isPointFor = s => {
    const mine = s === 0 ? a : b;
    const opp = s === 0 ? b : a;
    const next = mine + 1;
    if (cap > 0 && next >= cap && next > opp) return true;
    return next >= target && next - opp >= winBy;
  };
  if (isPointFor(0)) {
    const isMatch = need > 0 && state.sides[0].sets === need - 1;
    return { kind: isMatch ? 'matchPoint' : 'setPoint', side: 0 };
  }
  if (isPointFor(1)) {
    const isMatch = need > 0 && state.sides[1].sets === need - 1;
    return { kind: isMatch ? 'matchPoint' : 'setPoint', side: 1 };
  }
  return { kind: 'none', side: -1 };
}

function triggerHaptic() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12);
    }
  } catch {
    // Ignore devices without vibration support.
  }
}

function showToast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.hidden = false;
  if (typeof el.showPopover === 'function') {
    try { el.showPopover(); } catch {}
  }
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (typeof el.hidePopover === 'function') {
      try { el.hidePopover(); } catch {}
    }
    el.hidden = true;
  }, 1800);
}

// Format score with zero-padded two digits (or natural 3 digits >= 100)
function formatScore(value) {
  return value < 10 ? '0' + value : String(value);
}

// Split-flap DOM animation controller
const flapState = [
  { shown: state.sides[0].score, timer: null },
  { shown: state.sides[1].score, timer: null }
];

function setFlapText(unit, selector, text) {
  const el = unit.querySelector(selector + ' .flap-glyph');
  if (el) el.textContent = text;
}

function syncFlapDigitsAttr() {
  const useThree = state.sport === 'basketball' || state.sides[0].score >= 100 || state.sides[1].score >= 100;
  for (const id of ['flapA', 'flapB']) {
    const unit = document.getElementById(id);
    if (unit) unit.dataset.digits = useThree ? '3' : '2';
  }
}

function updateFlap(sideIdx, newValue, animate = true, forcedDir = null) {
  const unit = document.getElementById(sideIdx === 0 ? 'flapA' : 'flapB');
  if (!unit) return;
  const fs = flapState[sideIdx];
  const oldValue = fs.shown;
  const oldText = formatScore(oldValue);
  const newText = formatScore(newValue);

  if (fs.timer) {
    clearTimeout(fs.timer);
    fs.timer = null;
  }

  unit.classList.remove('is-flip-fwd', 'is-flip-back');
  fs.shown = newValue;

  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduced || oldValue === newValue) {
    setFlapText(unit, '.flap-static-top', newText);
    setFlapText(unit, '.flap-static-bottom', newText);
    setFlapText(unit, '.flap-leaf-top', newText);
    setFlapText(unit, '.flap-leaf-bottom', newText);
    return;
  }

  const dir = forcedDir !== null ? forcedDir : (newValue > oldValue ? 1 : -1);
  if (dir >= 0) {
    setFlapText(unit, '.flap-static-top', newText);
    setFlapText(unit, '.flap-static-bottom', oldText);
    setFlapText(unit, '.flap-leaf-top', oldText);
    setFlapText(unit, '.flap-leaf-bottom', newText);
  } else {
    setFlapText(unit, '.flap-static-top', oldText);
    setFlapText(unit, '.flap-static-bottom', newText);
    setFlapText(unit, '.flap-leaf-top', newText);
    setFlapText(unit, '.flap-leaf-bottom', oldText);
  }
  // Force clean reflow so rapid repeated taps restart CSS gravity animation smoothly.
  void unit.offsetWidth;
  unit.classList.add(dir >= 0 ? 'is-flip-fwd' : 'is-flip-back');
  fs.timer = setTimeout(() => {
    unit.classList.remove('is-flip-fwd', 'is-flip-back');
    setFlapText(unit, '.flap-static-top', newText);
    setFlapText(unit, '.flap-static-bottom', newText);
    fs.timer = null;
  }, 360);
}

function sportDisplayName(code) {
  const map = {
    badminton: 'sportBadminton',
    tabletennis: 'sportTableTennis',
    volleyball: 'sportVolleyball',
    basketball: 'sportBasketball',
    custom: 'sportCustom'
  };
  return t(map[code] || 'sportCustom');
}

function updateWakeLockStatus() {
  const el = document.getElementById('wakeLockStatus');
  if (!el) return;
  if (!wakeLockSupported) {
    el.textContent = t('wakeLockUnsupported');
  } else if (!state.wakeLock) {
    el.textContent = t('wakeLockOff');
  } else if (wakeLockSentinel) {
    el.textContent = t('wakeLockOn');
  } else {
    el.textContent = t('wakeLockPending');
  }
}

async function syncWakeLock() {
  if (!wakeLockSupported) {
    updateWakeLockStatus();
    return;
  }
  if (!state.wakeLock || document.hidden) {
    if (wakeLockSentinel) {
      const old = wakeLockSentinel;
      wakeLockSentinel = null;
      await old.release().catch(() => {});
    }
    updateWakeLockStatus();
    return;
  }
  if (wakeLockSentinel) {
    updateWakeLockStatus();
    return;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) {
        wakeLockSentinel = null;
        updateWakeLockStatus();
      }
    });
    wakeLockSentinel = sentinel;
  } catch {
    wakeLockSentinel = null;
  }
  updateWakeLockStatus();
}

function render(animate = false, flipDirs = null) {
  document.documentElement.dataset.theme = state.theme;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = state.theme === 'dark' ? '#121416' : '#eae6de';

  // Sound toggle sync
  const soundTop = document.getElementById('soundToggleTop');
  const soundChk = document.getElementById('soundToggle');
  if (soundTop) soundTop.setAttribute('aria-pressed', String(state.sound));
  if (soundChk) soundChk.checked = state.sound;
  if (typeof FlipSound !== 'undefined') FlipSound.setEnabled(state.sound);

  // Team names & stripes
  for (let i = 0; i < 2; i++) {
    const suffix = i === 0 ? 'A' : 'B';
    const nameEl = document.getElementById('teamName' + suffix);
    const stripeEl = document.getElementById('stripe' + suffix);
    const serveBtn = document.getElementById('serveBtn' + suffix);
    const setNum = document.getElementById('setNum' + suffix);
    const bball = document.getElementById('bballPts' + suffix);
    const flapBtn = document.getElementById('flapBtn' + suffix);
    const teamLabel = formatTeamName(i);
    if (nameEl) nameEl.textContent = teamLabel;
    if (stripeEl) stripeEl.classList.toggle('is-b', state.sides[i].colorSlot === 1);
    if (serveBtn) {
      serveBtn.setAttribute('aria-pressed', String(state.serve === i));
      serveBtn.setAttribute('aria-label', teamLabel + ' — ' + t('serveLabel'));
    }
    if (setNum) setNum.textContent = String(state.sides[i].sets);
    if (bball) bball.hidden = state.sport !== 'basketball';
    if (flapBtn) flapBtn.setAttribute('aria-label', teamLabel + ' +1');
  }

  syncFlapDigitsAttr();
  updateFlap(0, state.sides[0].score, animate, flipDirs ? flipDirs[0] : null);
  updateFlap(1, state.sides[1].score, animate, flipDirs ? flipDirs[1] : null);

  // Badge & status pills
  const badge = document.getElementById('sportBadge');
  if (badge) {
    const target = effectiveTarget();
    badge.textContent = target > 0
      ? `${sportDisplayName(state.sport)} · ${target}`
      : sportDisplayName(state.sport);
  }

  const evalStatus = evaluateSetStatus();
  const pillA = document.getElementById('statusPillA');
  const pillB = document.getElementById('statusPillB');
  for (const [idx, pill] of [[0, pillA], [1, pillB]]) {
    if (!pill) continue;
    if (evalStatus.side === idx && evalStatus.kind !== 'none') {
      pill.hidden = false;
      pill.classList.toggle('is-b', state.sides[idx].colorSlot === 1);
      pill.classList.toggle('is-win', evalStatus.kind === 'setWin' || evalStatus.kind === 'matchWin');
      pill.textContent = t(evalStatus.kind + 'Badge');
    } else {
      pill.hidden = true;
    }
  }

  const boardEl = document.querySelector('.board');
  if (boardEl) {
    const started = state.sides[0].score > 0 || state.sides[1].score > 0 ||
      state.sides[0].sets > 0 || state.sides[1].sets > 0 || state.setHistory.length > 0;
    boardEl.dataset.started = started ? 'true' : 'false';
  }

  const historyEl = document.getElementById('setHistory');
  if (historyEl) {
    if (state.setHistory.length > 0) {
      historyEl.hidden = false;
      historyEl.textContent = state.setHistory.map(pair => `${pair[0]}-${pair[1]}`).join(' · ');
    } else {
      historyEl.hidden = true;
      historyEl.textContent = '';
    }
  }

  const nextSetActions = document.getElementById('nextSetActions');
  const shareWinBtn = document.getElementById('shareWinBtn');
  if (nextSetActions) {
    nextSetActions.hidden = evalStatus.kind !== 'setWin';
  }
  if (shareWinBtn) {
    shareWinBtn.hidden = evalStatus.kind !== 'matchWin';
  }

  const undoBtn = document.getElementById('undoBtn');
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;

  // Sync settings form fields
  const sportSel = document.getElementById('sportSelect');
  const targetIn = document.getElementById('targetScoreInput');
  const boSel = document.getElementById('bestOfSelect');
  const autoServeChk = document.getElementById('autoServeToggle');
  const wakeChk = document.getElementById('wakeLockToggle');
  const themeSel = document.getElementById('themeSelect');
  if (sportSel) sportSel.value = state.sport;
  if (targetIn && document.activeElement !== targetIn) targetIn.value = String(state.target);
  if (boSel) boSel.value = String(state.bestOf);
  if (autoServeChk) autoServeChk.checked = state.autoServe;
  if (wakeChk) wakeChk.checked = state.wakeLock;
  if (themeSel) themeSel.value = state.theme;

  updateWakeLockStatus();

  // Dynamic page title with live score
  document.title = `${state.sides[0].score}:${state.sides[1].score} · ${t('appName')}`;
}

function addScore(sideIdx, delta) {
  if (delta > 0) {
    const currentStatus = evaluateSetStatus();
    if (currentStatus.kind === 'setWin' || currentStatus.kind === 'matchWin') {
      showToast(t('setLockedToast'));
      return;
    }
  }
  const prev = state.sides[sideIdx].score;
  const next = clampInt(prev + delta, 0, MAX_SCORE, prev);
  if (next === prev) return;
  pushUndo();
  state.sides[sideIdx].score = next;

  // Auto-rotate serve rules
  if (state.autoServe && delta > 0) {
    const rule = SPORTS[state.sport];
    if (rule.serveMode === 'rally') {
      state.serve = sideIdx;
    } else if (rule.serveMode === 'tt') {
      const a = state.sides[0].score;
      const b = state.sides[1].score;
      const total = a + b;
      const target = effectiveTarget() || 11;
      const inDeuce = a >= target - 1 && b >= target - 1;
      if (inDeuce) {
        state.serve = total % 2 === 0 ? state.lastServeStart : 1 - state.lastServeStart;
      } else {
        const block = Math.floor(total / 2);
        state.serve = block % 2 === 0 ? state.lastServeStart : 1 - state.lastServeStart;
      }
    }
  }

  saveState();
  const status = evaluateSetStatus();
  const flipDirs = [null, null];
  flipDirs[sideIdx] = delta >= 0 ? 1 : -1;
  render(true, flipDirs);
  triggerHaptic();

  if (typeof FlipSound !== 'undefined') {
    if (status.kind === 'setWin' || status.kind === 'matchWin') {
      FlipSound.playSetWin();
    } else {
      FlipSound.playFlip(delta >= 0 ? 1 : -1);
    }
  }
}

function toggleServe(sideIdx) {
  if (state.serve === sideIdx) return;
  pushUndo();
  state.serve = sideIdx;
  const a = state.sides[0].score;
  const b = state.sides[1].score;
  if (a === 0 && b === 0) {
    state.lastServeStart = sideIdx;
  } else if (SPORTS[state.sport].serveMode === 'tt') {
    // Keep manual serve correction intact on subsequent table-tennis points.
    const total = a + b;
    const target = effectiveTarget() || 11;
    const inDeuce = a >= target - 1 && b >= target - 1;
    const parity = inDeuce ? (total % 2) : (Math.floor(total / 2) % 2);
    state.lastServeStart = parity === 0 ? sideIdx : 1 - sideIdx;
  }
  saveState();
  render(false);
  if (typeof FlipSound !== 'undefined') FlipSound.playFlip(1);
}

function adjustSet(sideIdx, delta = 1) {
  const cur = state.sides[sideIdx].sets;
  const next = delta < 0 ? Math.max(0, cur - 1) : (cur + 1) % (MAX_SETS + 1);
  if (next === cur) return;
  pushUndo();
  state.sides[sideIdx].sets = next;
  saveState();
  render(false);
  if (typeof FlipSound !== 'undefined') FlipSound.playFlip(delta < 0 ? -1 : 1);
}

function swapSides() {
  pushUndo();
  const temp = state.sides[0];
  state.sides[0] = state.sides[1];
  state.sides[1] = temp;
  state.serve = 1 - state.serve;
  state.lastServeStart = 1 - state.lastServeStart;
  state.setHistory = state.setHistory.map(pair => [pair[1], pair[0]]);
  saveState();
  render(true, [1, 1]);
  triggerHaptic();
  if (typeof FlipSound !== 'undefined') FlipSound.playSwap();
  showToast(t('swappedToast'));
}

function nextSet(swapAfter = false) {
  const status = evaluateSetStatus();
  pushUndo();
  const a = state.sides[0].score;
  const b = state.sides[1].score;
  if (a > 0 || b > 0) {
    state.setHistory.push([a, b]);
  }
  if (status.kind === 'setWin' && (status.side === 0 || status.side === 1)) {
    state.sides[status.side].sets = clampInt(state.sides[status.side].sets + 1, 0, MAX_SETS, state.sides[status.side].sets);
  }
  state.sides[0].score = 0;
  state.sides[1].score = 0;
  state.lastServeStart = 1 - state.lastServeStart;
  state.serve = state.lastServeStart;
  if (swapAfter) {
    const temp = state.sides[0];
    state.sides[0] = state.sides[1];
    state.sides[1] = temp;
    state.serve = 1 - state.serve;
    state.lastServeStart = 1 - state.lastServeStart;
    state.setHistory = state.setHistory.map(pair => [pair[1], pair[0]]);
  }
  saveState();
  render(true, [-1, -1]);
  triggerHaptic();
  if (typeof FlipSound !== 'undefined') FlipSound.playSwap();
  showToast(swapAfter ? t('swapNextSetToast') : t('nextSetToast'));
}

function clearCurrentSet() {
  const helpDialog = document.getElementById('helpDialog');
  if (state.sides[0].score === 0 && state.sides[1].score === 0) {
    if (helpDialog?.open) helpDialog.close();
    return;
  }
  pushUndo();
  state.sides[0].score = 0;
  state.sides[1].score = 0;
  saveState();
  if (helpDialog?.open) helpDialog.close();
  render(true, [-1, -1]);
  if (typeof FlipSound !== 'undefined') FlipSound.playFlip(-1);
  showToast(t('clearedSetToast'));
}

function newMatch() {
  const btn = document.getElementById('newMatchBtn');
  if (!confirmResetArmed) {
    confirmResetArmed = true;
    if (btn) btn.textContent = t('confirmNewMatchBtn');
    if (confirmResetTimer) clearTimeout(confirmResetTimer);
    confirmResetTimer = setTimeout(() => {
      confirmResetArmed = false;
      if (btn) btn.textContent = t('newMatchBtn');
    }, 4000);
    return;
  }
  confirmResetArmed = false;
  if (confirmResetTimer) clearTimeout(confirmResetTimer);
  if (btn) btn.textContent = t('newMatchBtn');
  pushUndo();
  state.sides[0].score = 0;
  state.sides[1].score = 0;
  state.sides[0].sets = 0;
  state.sides[1].sets = 0;
  state.serve = 0;
  state.lastServeStart = 0;
  state.setHistory = [];
  saveState();
  const helpDialog = document.getElementById('helpDialog');
  if (helpDialog?.open) helpDialog.close();
  render(true, [-1, -1]);
  if (typeof FlipSound !== 'undefined') FlipSound.playSwap();
  showToast(t('newMatchToast'));
}

function undoLast() {
  if (undoStack.length === 0) return;
  const snap = undoStack.pop();
  const flipDirs = [
    snap.sides[0].score === state.sides[0].score ? null : -1,
    snap.sides[1].score === state.sides[1].score ? null : -1
  ];
  state.sport = snap.sport;
  state.target = snap.target;
  state.bestOf = snap.bestOf;
  state.autoServe = snap.autoServe;
  state.sides = snap.sides;
  state.serve = snap.serve;
  state.lastServeStart = snap.lastServeStart;
  state.setHistory = Array.isArray(snap.setHistory) ? snap.setHistory : [];
  saveState();
  render(true, flipDirs);
  if (typeof FlipSound !== 'undefined') FlipSound.playFlip(-1);
}

// Build non-sensitive share text & setup URL
function buildShareText() {
  const nameA = formatTeamName(0);
  const nameB = formatTeamName(1);
  const sets = `${state.sides[0].sets}-${state.sides[1].sets}`;
  const sport = sportDisplayName(state.sport);
  if (state.setHistory.length > 0) {
    const historyStr = state.setHistory.map(pair => `${pair[0]}-${pair[1]}`).join(', ');
    if (state.sides[0].score === 0 && state.sides[1].score === 0) {
      return `${sport}: ${nameA} ${state.sides[0].sets} : ${state.sides[1].sets} ${nameB} (${historyStr})`;
    }
    return `${sport}: ${nameA} ${state.sides[0].score} : ${state.sides[1].score} ${nameB} (${t('setsLabel')} ${sets} · ${historyStr})`;
  }
  return `${sport}: ${nameA} ${state.sides[0].score} : ${state.sides[1].score} ${nameB} (${t('setsLabel')} ${sets})`;
}

function buildShareUrl() {
  const params = new URLSearchParams();
  params.set('sport', state.sport);
  if (state.target !== SPORTS[state.sport].target) params.set('t', String(state.target));
  if (state.bestOf !== SPORTS[state.sport].bestOf) params.set('bo', String(state.bestOf));
  if (state.sides[0].name) params.set('a', state.sides[0].name);
  if (state.sides[1].name) params.set('b', state.sides[1].name);
  const base = location.protocol === 'file:'
    ? 'https://peterkuo.github.io/flip-score/'
    : location.origin + location.pathname;
  return `${base}#${params.toString()}`;
}

async function copyText(text, successMsg) {
  const statusEl = document.getElementById('shareStatus');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg);
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = successMsg;
    }
  } catch {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = text;
    }
  }
}

async function handleShare() {
  const text = buildShareText();
  const url = buildShareUrl();
  if (navigator.share) {
    try {
      await navigator.share({ title: t('appName'), text, url });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  await copyText(`${text}\n${url}`, t('copiedScoreToast'));
}

// Render bold-highlighted guide paragraphs cleanly without raw HTML injection (R034)
function setRichParagraph(id, text) {
  const el = document.getElementById(id);
  if (!el) return;
  el.replaceChildren();
  const parts = String(text || '').split(/\*\*([^*]+)\*\*/g);
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    if (i % 2 === 1) {
      const strong = document.createElement('strong');
      strong.textContent = parts[i];
      el.append(strong);
    } else {
      el.append(document.createTextNode(parts[i]));
    }
  }
}

function applyLanguage(lang) {
  activeLang = Object.hasOwn(messages, lang) ? lang : 'en';
  document.documentElement.lang = activeLang;
  document.documentElement.dir = activeLang === 'ar' ? 'rtl' : 'ltr';

  const appTitle = document.getElementById('appTitle');
  if (appTitle) appTitle.textContent = t('appName');
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.content = t('appName') + ' — ' + t('metaDesc');

  const ver = document.getElementById('version');
  if (ver && typeof RELEASE === 'string') {
    ver.replaceChildren();
    ver.append(document.createTextNode(`${RELEASE} · Beta `));
    const span = document.createElement('span');
    span.className = 'author-tag';
    span.textContent = 'by TaiOne';
    ver.append(span);
  }

  for (const el of document.querySelectorAll('[data-text]')) {
    const key = el.dataset.text;
    if (key) el.textContent = t(key);
  }

  const helpBtn = document.getElementById('help');
  if (helpBtn) helpBtn.setAttribute('aria-label', t('help'));
  const closeBtn = document.getElementById('close');
  if (closeBtn) closeBtn.setAttribute('aria-label', t('close'));
  const teamClose = document.getElementById('teamDialogClose');
  if (teamClose) teamClose.setAttribute('aria-label', t('close'));
  const langSelect = document.getElementById('language');
  if (langSelect) langSelect.setAttribute('aria-label', t('language'));
  const soundTop = document.getElementById('soundToggleTop');
  if (soundTop) {
    soundTop.setAttribute('aria-label', t('soundLabel'));
    soundTop.setAttribute('title', t('soundLabel'));
  }

  setRichParagraph('guideScoring', t('guideScoring'));
  setRichParagraph('guideSides', t('guideSides'));
  setRichParagraph('guideShortcuts', t('guideShortcuts'));
  setRichParagraph('guidePrivacy', t('guidePrivacy'));

  const moreApps = document.getElementById('moreApps');
  if (moreApps) moreApps.setAttribute('aria-label', `${t('moreApps')} (${t('opensNewTab')})`);

  const offlineLink = document.getElementById('offline');
  if (offlineLink) offlineLink.download = 'flip-score.html';

  const autoOpt = document.querySelector('#language option[value="auto"]');
  if (autoOpt) autoOpt.textContent = t('auto');

  render(false);
}

function initLanguageSelect() {
  const sel = document.getElementById('language');
  if (!sel) return;
  sel.replaceChildren();
  const auto = document.createElement('option');
  auto.value = 'auto';
  auto.textContent = t('auto');
  sel.append(auto);
  for (const [code, dict] of Object.entries(messages)) {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = dict.name;
    sel.append(opt);
  }
  let stored = null;
  try { stored = localStorage.getItem(LANG_KEY); } catch {}
  sel.value = stored && Object.hasOwn(messages, stored) ? stored : 'auto';
  sel.addEventListener('change', () => {
    const val = sel.value;
    try {
      if (val === 'auto') localStorage.removeItem(LANG_KEY);
      else localStorage.setItem(LANG_KEY, val);
    } catch {}
    applyLanguage(val === 'auto' ? detectLanguage(navigator.languages, navigator.language) : val);
  });
}

function openTeamDialog(sideIdx) {
  editingSide = sideIdx;
  const dlg = document.getElementById('teamDialog');
  const input = document.getElementById('teamDialogInput');
  if (!dlg || !input) return;
  input.value = state.sides[sideIdx].name;
  input.placeholder = state.sides[sideIdx].id === 0 ? t('defaultTeamA') : t('defaultTeamB');
  if (!dlg.open) dlg.showModal();
  input.focus();
  input.select();
}

function openHelpDialog() {
  const helpDialog = document.getElementById('helpDialog');
  confirmResetArmed = false;
  if (confirmResetTimer) clearTimeout(confirmResetTimer);
  const nmb = document.getElementById('newMatchBtn');
  if (nmb) nmb.textContent = t('newMatchBtn');
  const shareStatus = document.getElementById('shareStatus');
  if (shareStatus) shareStatus.hidden = true;
  if (helpDialog && !helpDialog.open) helpDialog.showModal();
}

function bindEvents() {
  const helpDialog = document.getElementById('helpDialog');
  const teamDialog = document.getElementById('teamDialog');

  document.getElementById('help')?.addEventListener('click', openHelpDialog);

  document.getElementById('soundToggleTop')?.addEventListener('click', () => {
    state.sound = !state.sound;
    saveState();
    render(false);
    if (state.sound && typeof FlipSound !== 'undefined') FlipSound.playFlip(1);
    showToast(state.sound ? t('soundOnToast') : t('soundOffToast'));
  });

  // Main plate +1 and side controls
  document.getElementById('flapBtnA')?.addEventListener('click', () => addScore(0, 1));
  document.getElementById('flapBtnB')?.addEventListener('click', () => addScore(1, 1));
  document.getElementById('minusBtnA')?.addEventListener('click', () => addScore(0, -1));
  document.getElementById('minusBtnB')?.addEventListener('click', () => addScore(1, -1));
  document.getElementById('plus2BtnA')?.addEventListener('click', () => addScore(0, 2));
  document.getElementById('plus3BtnA')?.addEventListener('click', () => addScore(0, 3));
  document.getElementById('plus2BtnB')?.addEventListener('click', () => addScore(1, 2));
  document.getElementById('plus3BtnB')?.addEventListener('click', () => addScore(1, 3));
  document.getElementById('serveBtnA')?.addEventListener('click', () => toggleServe(0));
  document.getElementById('serveBtnB')?.addEventListener('click', () => toggleServe(1));
  const setBtnA = document.getElementById('setBtnA');
  const setBtnB = document.getElementById('setBtnB');
  setBtnA?.addEventListener('click', () => adjustSet(0, 1));
  setBtnB?.addEventListener('click', () => adjustSet(1, 1));
  setBtnA?.addEventListener('contextmenu', e => { e.preventDefault(); adjustSet(0, -1); });
  setBtnB?.addEventListener('contextmenu', e => { e.preventDefault(); adjustSet(1, -1); });
  document.getElementById('teamNameBtnA')?.addEventListener('click', () => openTeamDialog(0));
  document.getElementById('teamNameBtnB')?.addEventListener('click', () => openTeamDialog(1));

  document.getElementById('swapBtn')?.addEventListener('click', swapSides);
  document.getElementById('undoBtn')?.addEventListener('click', undoLast);
  document.getElementById('nextSetBtn')?.addEventListener('click', () => nextSet(false));
  document.getElementById('swapNextSetBtn')?.addEventListener('click', () => nextSet(true));
  document.getElementById('shareWinBtn')?.addEventListener('click', handleShare);

  // Share buttons in Help
  document.getElementById('shareBtn')?.addEventListener('click', handleShare);
  document.getElementById('copyScoreBtn')?.addEventListener('click', () => copyText(buildShareText(), t('copiedScoreToast')));
  document.getElementById('copyUrlBtn')?.addEventListener('click', () => copyText(buildShareUrl(), t('copiedLinkToast')));

  // Settings controls
  document.getElementById('sportSelect')?.addEventListener('change', e => {
    const sport = e.target.value;
    if (!Object.hasOwn(SPORTS, sport)) return;
    pushUndo();
    const rule = SPORTS[sport];
    state.sport = sport;
    state.target = rule.target;
    state.bestOf = rule.bestOf;
    state.autoServe = rule.autoServe;
    // Reset stale scores/sets when switching to a different sport (reversible via Undo).
    state.sides[0].score = 0;
    state.sides[1].score = 0;
    state.sides[0].sets = 0;
    state.sides[1].sets = 0;
    state.serve = 0;
    state.lastServeStart = 0;
    state.setHistory = [];
    saveState();
    render(false);
  });

  document.getElementById('targetScoreInput')?.addEventListener('change', e => {
    state.target = clampInt(e.target.value, 0, MAX_SCORE, state.target);
    saveState();
    render(false);
  });

  document.getElementById('bestOfSelect')?.addEventListener('change', e => {
    const val = Number(e.target.value);
    if ([0, 1, 3, 5, 7].includes(val)) {
      state.bestOf = val;
      saveState();
      render(false);
    }
  });

  document.getElementById('themeSelect')?.addEventListener('change', e => {
    state.theme = e.target.value === 'dark' ? 'dark' : 'light';
    saveState();
    render(false);
  });

  document.getElementById('autoServeToggle')?.addEventListener('change', e => {
    state.autoServe = Boolean(e.target.checked);
    saveState();
    render(false);
  });

  document.getElementById('soundToggle')?.addEventListener('change', e => {
    state.sound = Boolean(e.target.checked);
    saveState();
    render(false);
    if (state.sound && typeof FlipSound !== 'undefined') FlipSound.playFlip(1);
  });

  document.getElementById('wakeLockToggle')?.addEventListener('change', e => {
    state.wakeLock = Boolean(e.target.checked);
    saveState();
    syncWakeLock();
  });

  document.getElementById('resetSetBtn')?.addEventListener('click', clearCurrentSet);
  document.getElementById('newMatchBtn')?.addEventListener('click', newMatch);

  // Team rename dialog
  document.getElementById('teamDialogForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const input = document.getElementById('teamDialogInput');
    if (input) {
      state.sides[editingSide].name = sanitizeName(input.value);
      saveState();
      render(false);
    }
    teamDialog?.close();
  });
  document.getElementById('teamDialogCancel')?.addEventListener('click', () => teamDialog?.close());
  document.getElementById('teamDialogClose')?.addEventListener('click', () => teamDialog?.close());

  // Error recovery banner reset button (works safely both online and in offline.html)
  document.getElementById('errorReset')?.addEventListener('click', () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    state = defaultState();
    undoStack.length = 0;
    const banner = document.getElementById('errorBanner');
    if (banner) banner.hidden = true;
    render(false);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;
    const tag = (e.target?.tagName || '').toLowerCase();
    const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') return; // dialog handles Escape natively
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inInput) {
      e.preventDefault();
      undoLast();
      return;
    }
    if (inInput || e.ctrlKey || e.metaKey || e.altKey) return;
    if (helpDialog?.open || teamDialog?.open) return;

    const key = e.key.toLowerCase();
    if (e.key === '?' || (e.shiftKey && e.key === '/')) {
      e.preventDefault();
      openHelpDialog();
    } else if (key === 'a' || key === 'q' || e.key === 'ArrowUp') {
      e.preventDefault();
      addScore(0, 1);
    } else if (key === 'z') {
      e.preventDefault();
      addScore(0, -1);
    } else if (key === 'l' || key === 'p' || e.key === 'ArrowDown') {
      e.preventDefault();
      addScore(1, 1);
    } else if (key === 'm') {
      e.preventDefault();
      addScore(1, -1);
    } else if (key === 's') {
      e.preventDefault();
      swapSides();
    } else if (key === 'u') {
      e.preventDefault();
      undoLast();
    } else if (key === 'v' || e.key === ' ') {
      e.preventDefault();
      toggleServe(1 - state.serve);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncWakeLock();
  });
}

// Global error safety net
function installErrorHandlers() {
  const showErr = () => {
    const banner = document.getElementById('errorBanner');
    if (banner) banner.hidden = false;
  };
  window.addEventListener('error', showErr);
  window.addEventListener('unhandledrejection', showErr);
}

installErrorHandlers();
initLanguageSelect();
applyLanguage(resolveLanguage());
bindEvents();
syncWakeLock();
