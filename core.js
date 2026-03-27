/*
  PitchIQ · core.js — Gamification engine
*/

const STATE_KEY = 'pitchiq_state';

// XP thresholds per level
const LEVEL_XP = [0, 150, 350, 650, 1100, 1700, 2500, 3600, 5000, 7000, 10000];

// Level names — Grassroots → G.O.A.T
const LEVEL_NAMES = [
  '', // placeholder (levels are 1-indexed)
  'Grassroots',
  'Sunday League',
  'Amateur',
  'Semi-Pro',
  'Professional',
  'Elite',
  'Champion',
  'Legend',
  'Icon',
  'G.O.A.T',
];

const HEARTS_MAX    = 5;
const HEARTS_REFILL = 30 * 60 * 1000; // 30 minutes in ms

const defaultState = {
  name:        '',
  position:    '',
  dob:         null,
  ageGroup:    '',
  xp:          0,
  level:       1,
  hearts:      HEARTS_MAX,
  heartsLastDrained: null,
  streak:      0,
  lastPlayed:  null,
  totalDrills: 0,
  accuracy:    0,
  packsAvailable: 0,
  cards:       [],
  analysis:    { tactical:0, technical:0, decision:0, physical:0 },
};

function loadState() {
  try { return { ...defaultState, ...JSON.parse(localStorage.getItem(STATE_KEY) || '{}') }; }
  catch { return { ...defaultState }; }
}
function saveState(s) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch {}
}

function getLevelName(level) {
  return LEVEL_NAMES[Math.min(level, LEVEL_NAMES.length - 1)] || 'G.O.A.T';
}

function computeLevel(xp) {
  for (let i = LEVEL_XP.length - 1; i >= 0; i--) {
    if (xp >= LEVEL_XP[i]) return i + 1;
  }
  return 1;
}

function nextLevelXP(level) {
  return LEVEL_XP[Math.min(level, LEVEL_XP.length - 1)] || 99999;
}

// ── Heart management ──
function getEffectiveHearts(state) {
  if (state.hearts >= HEARTS_MAX) return HEARTS_MAX;
  if (!state.heartsLastDrained) return HEARTS_MAX;
  const elapsed = Date.now() - state.heartsLastDrained;
  const refilled = Math.floor(elapsed / HEARTS_REFILL);
  return Math.min(HEARTS_MAX, state.hearts + refilled);
}

function getRefillMs(state) {
  if (!state.heartsLastDrained || state.hearts >= HEARTS_MAX) return 0;
  const elapsed = Date.now() - state.heartsLastDrained;
  return HEARTS_REFILL - (elapsed % HEARTS_REFILL);
}

// ── Hub display refresh ──
function refreshHubDisplay(state) {
  const level  = computeLevel(state.xp);
  const maxXP  = nextLevelXP(level);
  const hearts = getEffectiveHearts(state);

  if (window.updateXP) window.updateXP(state.xp, maxXP, level);

  // Level name badge
  ['hub-level-name','profile-level-name'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = getLevelName(level);
  });

  // Hearts display
  const heartsEl = document.getElementById('hub-hearts');
  if (heartsEl) {
    heartsEl.innerHTML = '';
    for (let i = 0; i < HEARTS_MAX; i++) {
      const heart = document.createElement('span');
      heart.className = 'heart' + (i >= hearts ? ' lost' : '');
      heart.innerHTML = i < hearts
        ? `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" stroke-width="1.6" style="stroke:var(--c-magenta);fill:rgba(224,42,255,0.2);">
             <path d="M12 21.5C12 21.5 3 15.2 3 8.7A4.7 4.7 0 0112 6.2a4.7 4.7 0 019 2.5C21 15.2 12 21.5 12 21.5z"/>
           </svg>`
        : `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" stroke-width="1.6" style="stroke:rgba(255,255,255,0.15);">
             <path d="M12 21.5C12 21.5 3 15.2 3 8.7A4.7 4.7 0 0112 6.2a4.7 4.7 0 019 2.5C21 15.2 12 21.5 12 21.5z"/>
           </svg>`;
      heartsEl.appendChild(heart);
    }
  }

  // Packs badge
  const packsBadge = document.getElementById('packs-badge');
  if (packsBadge) {
    packsBadge.textContent  = state.packsAvailable || 0;
    packsBadge.style.display = state.packsAvailable > 0 ? 'flex' : 'none';
  }

  // Stats
  const els = {
    'stat-streak':   state.streak,
    'stat-drills':   state.totalDrills,
    'stat-accuracy': state.accuracy + '%',
    'stat-level':    getLevelName(level),
    'profile-xp':    state.xp,
    'profile-streak':state.streak,
    'profile-level': 'Level ' + level,
  };
  Object.entries(els).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  });
}

// ── Public: use a heart ──
function useHeart() {
  const state = loadState();
  const current = getEffectiveHearts(state);
  if (current <= 0) return false;
  state.hearts = current - 1;
  state.heartsLastDrained = Date.now();
  saveState(state);
  refreshHubDisplay(state);
  if (state.hearts === 0) {
    // Show out of hearts screen
    if (window.pitchIQTransition) window.pitchIQTransition('screen-no-hearts');
    return false;
  }
  return true;
}

// ── Public: add XP and check level up ──
function addXP(amount) {
  const state   = loadState();
  const prevLvl = computeLevel(state.xp);
  state.xp     += amount;
  const newLvl  = computeLevel(state.xp);
  state.level   = newLvl;
  saveState(state);
  if (window.updateXP) window.updateXP(state.xp, nextLevelXP(newLvl), newLvl);
  if (window.showToast) window.showToast(`+${amount} XP`);
  // Level up!
  if (newLvl > prevLvl) {
    setTimeout(() => triggerLevelUp(newLvl), 600);
  }
}

function triggerLevelUp(level) {
  const nameEl = document.getElementById('levelup-name');
  const lvlEl  = document.getElementById('levelup-level');
  if (nameEl) nameEl.textContent = getLevelName(level);
  if (lvlEl)  lvlEl.textContent  = 'Level ' + level;
  if (window.pitchIQTransition) window.pitchIQTransition('screen-levelup');
  if (window.launchConfetti)    window.launchConfetti(60);
}

// ── Public: complete a drill ──
function completeDrill(correct, total) {
  const state = loadState();
  state.totalDrills++;
  const today = new Date().toDateString();
  if (state.lastPlayed !== today) {
    state.streak++;
    state.lastPlayed = today;
    // Award pack every 7-day streak or every 5 drills
    if (state.streak % 7 === 0 || state.totalDrills % 5 === 0) {
      state.packsAvailable = (state.packsAvailable || 0) + 1;
      if (window.showToast) window.showToast('🎁 New pack earned!');
    }
  }
  const pct = Math.round((correct / Math.max(1, total)) * 100);
  state.accuracy = Math.round(((state.accuracy * (state.totalDrills - 1)) + pct) / state.totalDrills);
  saveState(state);
  addXP(correct * 5 + (pct === 100 ? 20 : 0));
  refreshHubDisplay(state);
}

// ── Boot ──
(function init() {
  const state = loadState();
  // Check streak continuity
  const today     = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  if (state.lastPlayed && state.lastPlayed !== today && state.lastPlayed !== yesterday) {
    state.streak = 0;
    saveState(state);
  }
  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => refreshHubDisplay(state), 500);
  });
  window.coreAPI = { addXP, completeDrill, loadState, saveState, useHeart,
                     getEffectiveHearts, getRefillMs, HEARTS_MAX, getLevelName,
                     LEVEL_NAMES, computeLevel };
})();
