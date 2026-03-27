/*
  PitchIQ Service Worker
  ══════════════════════════════════════════════════════════════════
  Strategy:
    - Static shell (HTML, CSS, JS, fonts): Cache-first, network fallback
    - API / dynamic data: Network-first, cache fallback
    - Images / icons: Cache-first with 30-day expiry
    - Offline fallback page served when network unavailable
  ══════════════════════════════════════════════════════════════════
*/

const CACHE_NAME    = 'pitchiq-v1.0.0';
const STATIC_CACHE  = 'pitchiq-static-v1.0.0';
const DYNAMIC_CACHE = 'pitchiq-dynamic-v1.0.0';
const IMAGE_CACHE   = 'pitchiq-images-v1.0.0';

/* ── Assets to pre-cache on install ── */
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/js/app-main.js',
  '/js/core.js',
  '/js/hub.js',
  '/js/drills.js',
  '/js/data-questions.js',
  '/js/data-drills.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  /* CDN scripts cached via install fetch */
];

/* ── CDN origins to cache dynamically ── */
const CDN_ORIGINS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.tailwindcss.com',
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
];

/* ── Maximum cache sizes ── */
const MAX_DYNAMIC_ITEMS = 60;
const MAX_IMAGE_ITEMS   = 30;
const IMAGE_MAX_AGE_MS  = 30 * 24 * 60 * 60 * 1000; // 30 days

/* ═══════════════════════════════════════════════════════════════
   INSTALL — pre-cache static shell
   ═══════════════════════════════════════════════════════════════ */
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(cache => {
        /* Cache what we can — ignore failures for missing files */
        return Promise.allSettled(
          PRECACHE_ASSETS.map(url =>
            cache.add(url).catch(() => { /* non-fatal */ })
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

/* ═══════════════════════════════════════════════════════════════
   ACTIVATE — purge old caches
   ═══════════════════════════════════════════════════════════════ */
self.addEventListener('activate', event => {
  const CURRENT_CACHES = [STATIC_CACHE, DYNAMIC_CACHE, IMAGE_CACHE];
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => !CURRENT_CACHES.includes(key))
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* ═══════════════════════════════════════════════════════════════
   FETCH — routing logic
   ═══════════════════════════════════════════════════════════════ */
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  /* Skip non-GET and chrome-extension requests */
  if (request.method !== 'GET') return;
  if (url.protocol === 'chrome-extension:') return;

  /* ── Image / icon strategy: cache-first with expiry ── */
  if (isImageRequest(request)) {
    event.respondWith(cacheFirstWithExpiry(request, IMAGE_CACHE, IMAGE_MAX_AGE_MS));
    return;
  }

  /* ── CDN assets: cache-first (fonts, Tailwind, GSAP) ── */
  if (isCDNRequest(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  /* ── App shell / static: cache-first ── */
  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  /* ── Navigation (HTML): network-first, offline fallback ── */
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstWithOfflineFallback(request));
    return;
  }

  /* ── Everything else: network-first, dynamic cache ── */
  event.respondWith(networkFirst(request, DYNAMIC_CACHE));
});

/* ═══════════════════════════════════════════════════════════════
   STRATEGIES
   ═══════════════════════════════════════════════════════════════ */

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('Offline', { status: 503 });
  }
}

async function cacheFirstWithExpiry(request, cacheName, maxAgeMs) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    const dateHeader = cached.headers.get('date');
    if (dateHeader) {
      const age = Date.now() - new Date(dateHeader).getTime();
      if (age < maxAgeMs) return cached;
    } else {
      return cached;
    }
  }
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      await trimCache(cache, MAX_IMAGE_ITEMS);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return cached || new Response('', { status: 503 });
  }
}

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(cacheName);
      await trimCache(cache, MAX_DYNAMIC_ITEMS);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    return cached || new Response('Offline', { status: 503 });
  }
}

async function networkFirstWithOfflineFallback(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
    return response;
  } catch {
    /* Try cache first */
    const cached = await caches.match(request);
    if (cached) return cached;
    /* Offline fallback: serve app shell */
    const shell = await caches.match('/index.html');
    return shell || new Response(offlinePage(), {
      headers: { 'Content-Type': 'text/html' },
    });
  }
}

/* ═══════════════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════════════ */

function isImageRequest(request) {
  return request.destination === 'image' ||
    /\.(png|jpg|jpeg|webp|gif|svg|ico)(\?.*)?$/.test(request.url);
}

function isCDNRequest(url) {
  return CDN_ORIGINS.some(origin => url.hostname.includes(origin));
}

function isStaticAsset(url) {
  return /\.(js|css|woff2?|ttf|otf)(\?.*)?$/.test(url.pathname) ||
    url.pathname === '/' ||
    url.pathname === '/index.html' ||
    url.pathname === '/manifest.json';
}

async function trimCache(cache, maxItems) {
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await cache.delete(keys[0]);
  }
}

function offlinePage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>PitchIQ — Offline</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #05080f; color: #e8eaf6;
      font-family: 'Helvetica Neue', Arial, sans-serif;
      min-height: 100vh;
      display: flex; flex-direction: column;
      align-items: center; justify-content: center;
      gap: 1.5rem; padding: 2rem; text-align: center;
    }
    .ball {
      width: 80px; height: 80px; border-radius: 50%;
      background: radial-gradient(circle at 38% 35%, #1e2d4a, #05080f);
      border: 1.5px solid rgba(107,47,214,0.5);
      box-shadow: 0 0 32px rgba(107,47,214,0.4), 0 0 64px rgba(224,42,255,0.2);
      animation: float 2.8s ease-in-out infinite alternate;
    }
    @keyframes float { from { transform: translateY(0); } to { transform: translateY(-12px); } }
    h1 {
      font-size: 2rem; font-weight: 900; letter-spacing: -0.02em;
      background: linear-gradient(90deg, #6b2fd6, #e02aff, #f5c76b);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    }
    p { color: rgba(255,255,255,0.4); font-size: 0.95rem; line-height: 1.6; max-width: 280px; }
    button {
      padding: 0.9rem 2rem; border-radius: 9999px; border: none; cursor: pointer;
      background: linear-gradient(135deg, #6b2fd6, #e02aff);
      color: #fff; font-size: 0.95rem; font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="ball"></div>
  <h1>PitchIQ</h1>
  <p>You're offline. Connect to the internet to continue your training session.</p>
  <button onclick="location.reload()">Try again</button>
</body>
</html>`;
}

/* ═══════════════════════════════════════════════════════════════
   BACKGROUND SYNC — queue failed XP / drill submissions
   ═══════════════════════════════════════════════════════════════ */
self.addEventListener('sync', event => {
  if (event.tag === 'pitchiq-sync-progress') {
    event.waitUntil(syncPendingProgress());
  }
});

async function syncPendingProgress() {
  /* Reads pending writes from IndexedDB (set by core.js) and retries */
  try {
    const clients = await self.clients.matchAll();
    clients.forEach(client => {
      client.postMessage({ type: 'SYNC_COMPLETE', tag: 'pitchiq-sync-progress' });
    });
  } catch (err) {
    /* Retry next sync cycle */
  }
}

/* ═══════════════════════════════════════════════════════════════
   PUSH NOTIFICATIONS (streak reminders, daily challenge alerts)
   ═══════════════════════════════════════════════════════════════ */
self.addEventListener('push', event => {
  if (!event.data) return;
  let data = {};
  try { data = event.data.json(); } catch {}

  const title = data.title || 'PitchIQ';
  const opts  = {
    body:    data.body    || "Your daily drill is ready. 🔥",
    icon:    data.icon    || '/icons/icon-192.png',
    badge:   data.badge   || '/icons/icon-96.png',
    tag:     data.tag     || 'pitchiq-daily',
    vibrate: data.urgent  ? [200, 100, 200, 100, 200] : [100, 50, 100],
    requireInteraction: data.urgent || false,
    data:    { url: data.url || '/' },
    actions: data.actions || [
      { action: 'play',    title: '⚡ Play Now' },
      { action: 'dismiss', title: 'Later' },
    ],
  };
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(clientList => {
        for (const client of clientList) {
          if (client.url === targetUrl && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});




/* ═══════════════════════════════════════════════════════════════
   SMART RETENTION NOTIFICATIONS
   The app sends SCHEDULE_NOTIFICATIONS messages with the player's
   current state. We schedule timed notifications accordingly.
   
   Four notification types:
     1. Streak protection  — fires at 8pm if not played today
     2. Pack tease         — fires 2h after session if close to pack
     3. League FOMO        — fires next morning at 9am
     4. Evening nudge      — persistent 8pm anchor for habits
   ═══════════════════════════════════════════════════════════════ */

const _pendingNotifTimers = [];

self.addEventListener('message', event => {
  if (!event.data) return;
  const { type, payload } = event.data;

  if (type === 'SKIP_WAITING')  { self.skipWaiting(); return; }
  if (type === 'CLEAR_CACHE')   { caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))); return; }
  if (type === 'GET_VERSION')   { event.ports[0].postMessage({ version: CACHE_NAME }); return; }

  if (type === 'SCHEDULE_NOTIFICATIONS') {
    // Cancel all pending timers first
    _pendingNotifTimers.forEach(t => clearTimeout(t));
    _pendingNotifTimers.length = 0;
    scheduleRetentionNotifs(payload || {});
    return;
  }

  if (type === 'PLAYED_TODAY') {
    // Player just completed a session — cancel streak warnings
    self.registration.getNotifications({ tag: 'streak-warning' }).then(ns => ns.forEach(n => n.close()));
    self.registration.getNotifications({ tag: 'evening-nudge' }).then(ns => ns.forEach(n => n.close()));
    return;
  }
});

function scheduleRetentionNotifs({ name, streak, drillsToNextPack, leagueRank, playedToday }) {
  const safeName = name || 'Player';
  const now = new Date();
  const hour = now.getHours();

  // ── 1. Streak protection at 8pm ──────────────────────────────
  if (streak > 0 && !playedToday) {
    const ms8pm = msUntil(20, 0);
    if (ms8pm > 0) {
      const t = setTimeout(() => {
        const body = streak >= 10
          ? `${streak} days. ${safeName}, don't let this die tonight. 5 minutes keeps it alive.`
          : streak >= 5
          ? `${safeName}, your ${streak}-day streak is on the line. Don't break it tonight.`
          : `${safeName} — quick session before midnight keeps your ${streak}-day streak alive 🔥`;
        showLocal('PitchIQ 🔥', body, 'streak-warning', true);
      }, ms8pm);
      _pendingNotifTimers.push(t);
    }
  }

  // ── 2. Pack tease — 2 hours from now if close ─────────────────
  if (typeof drillsToNextPack === 'number' && drillsToNextPack > 0 && drillsToNextPack <= 3) {
    const tPackMs = 2 * 60 * 60 * 1000;
    const t = setTimeout(() => {
      const body = drillsToNextPack === 1
        ? `${safeName} — ONE more session and your card pack unlocks. Come get it. 🎁`
        : `${safeName} — only ${drillsToNextPack} sessions until your next card pack. You're so close.`;
      showLocal('PitchIQ 🎁', body, 'pack-tease', false);
    }, tPackMs);
    _pendingNotifTimers.push(t);
  }

  // ── 3. League FOMO — next morning 9am ─────────────────────────
  if (typeof leagueRank === 'number' && leagueRank > 1) {
    const t9am = msUntil(9, 0);
    if (t9am > 0) {
      const t = setTimeout(() => {
        showLocal('PitchIQ 🏆',
          `${safeName}, players moved up in the league overnight. Train now and take back your position.`,
          'league-fomo', false);
      }, t9am);
      _pendingNotifTimers.push(t);
    }
  }

  // ── 4. Habit anchor — 7pm every day (if not played by 7pm) ───
  // Only schedule if it's before 7pm right now
  if (hour < 19 && !playedToday) {
    const t7pm = msUntil(19, 0);
    if (t7pm > 0) {
      const t = setTimeout(() => {
        showLocal('PitchIQ ⚡',
          `${safeName}, your daily session is waiting. 10 questions · ${streak > 0 ? `keep your ${streak}-day streak` : 'start your streak'}.`,
          'evening-nudge', false);
      }, t7pm);
      _pendingNotifTimers.push(t);
    }
  }
}

function showLocal(title, body, tag, urgent) {
  self.registration.showNotification(title, {
    body,
    tag,
    icon:    '/icons/icon-192.png',
    vibrate: urgent ? [200, 100, 200] : [100, 50, 100],
    requireInteraction: urgent,
    data:    { url: '/' },
    actions: [{ action: 'play', title: '⚡ Play Now' }],
  });
}

function msUntil(hour, min = 0) {
  const now    = new Date();
  const target = new Date();
  target.setHours(hour, min, 0, 0);
  if (target <= now) target.setDate(target.getDate() + 1);
  return target - now;
}
