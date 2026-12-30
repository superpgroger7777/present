/* ══════════════════════════════════════════════════════════
   50 Moments — recap logic
   ──────────────────────────────────────────────────────────
   Quick settings live in CONFIG below:
   • CONFIG.name         — birthday girl's name on the finale
   • CONFIG.photoMs      — how long each photo stays on screen
   • CONFIG.replayDelayMs — when "Watch again" appears on the finale
   Songs and videos are mapped to slides in SLIDES.
   ══════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const CONFIG = {
    name: 'Zahra',                  // shown on the finale: "Happy Birthday Dear Zahra."
    photoMs: 6200,                  // how long each photo stays on screen
    firstPhotoMs: 6200,             // first photo
    lastPhotoMs: 8000,              // last photo before the finale
    musicVolume: 0.82,              // songs volume
    videoVolume: 0.95,              // videos volume
    replayDelayMs: 5000,            // "Watch again" appears this long after the finale message
  };

  const TRACK_INFO = {
    letgo:     { src: 'media/music/let-it-go.mp3' },
    love:      { src: 'media/music/love-me-like-that.mp3' },
    sunflower: { src: 'media/music/sunflower.mp3' },
  };

  const photoSrc = n => `media/photos/${String(n).padStart(2, '0')}.webp`;

  /* ── Slide order: 1–17 → 18–29 → 3 videos → 30–47 ── */
  const SLIDES = [];
  for (let n = 1; n <= 17; n++)  SLIDES.push({ kind: 'photo', photo: n, segment: 'letgo' });
  for (let n = 18; n <= 29; n++) SLIDES.push({ kind: 'photo', photo: n, segment: 'love' });
  SLIDES.push({ kind: 'video', video: 'media/video/first-date-goals.mp4', poster: 'media/posters/first-date-goals.webp', segment: null, title: 'First date goals' });
  SLIDES.push({ kind: 'video', video: 'media/video/tiktok-6927.mp4',      poster: 'media/posters/tiktok-6927.webp',      segment: null, title: 'TikTok clip' });
  SLIDES.push({ kind: 'video', video: 'media/video/tiktok-6908.mp4',      poster: 'media/posters/tiktok-6908.webp',      segment: null, title: 'TikTok clip' });
  for (let n = 30; n <= 47; n++) SLIDES.push({ kind: 'photo', photo: n, segment: 'sunflower' });

  const TOTAL = SLIDES.length;

  /* ── DOM references ── */
  const $ = id => document.getElementById(id);
  const app = $('app'), introEl = $('intro'), startBtn = $('startBtn'), startHint = $('startHint');
  const slidesEl = $('slides'), stage = $('stage'), progressEl = $('progress'), progressFill = $('progressFill');
  const counterEl = $('counter');
  const pausedBadge = $('pausedBadge'), hintEl = $('hint'), unmuteBtn = $('unmuteBtn');
  const finaleEl = $('finale'), finaleTitleEl = $('finaleTitle'), replayBtn = $('replayBtn');

  /* ── State ── */
  let started = false, starting = false;
  let current = -1;               // index of the active slide (0..TOTAL-1)
  let inFinale = false;
  let isPaused = false;
  let scrubbing = false;
  let elapsed = 0;                // ms spent on the current photo slide
  let lastTs = 0;
  let activeTrack = null;         // 'letgo' | 'love' | 'sunflower' | null
  let musicOn = true;             // user sound on/off
  let volOk = true;               // whether the browser allows volume control (iOS doesn't)
  let hintTimer = 0, finaleHideTimer = 0, lastWheel = 0;
  let replayTimer = 0, introHideTimer = 0;
  const warmedVideos = new Set();

  /* ══════════════ Building slides ══════════════ */
  const KB_PATHS = [
    { a: 1.03, b: 1.09, xa: 0,    ya: 0,    xb: 0,    yb: -1.0 },
    { a: 1.09, b: 1.03, xa: -1.0, ya: 0,    xb: 0,    yb: 0 },
    { a: 1.03, b: 1.08, xa: 1.0,  ya: 0.4,  xb: 0,    yb: -0.6 },
    { a: 1.085, b: 1.03, xa: 0.6, ya: -0.8, xb: 0,    yb: 0 },
  ];

  function slideDuration(i) {
    if (i === 0) return CONFIG.firstPhotoMs;
    if (i === TOTAL - 1) return CONFIG.lastPhotoMs;
    return CONFIG.photoMs;
  }

  function buildSlides() {
    const frag = document.createDocumentFragment();
    SLIDES.forEach((s, i) => {
      const el = document.createElement('article');
      el.className = `slide slide--${s.kind}`;
      el.dataset.index = i;
      if (s.kind === 'photo') {
        const src = photoSrc(s.photo);
        const dur = slideDuration(i);
        const kb = KB_PATHS[i % KB_PATHS.length];
        el.style.setProperty('--dur', `${dur}ms`);
        el.style.setProperty('--kb-a', kb.a);
        el.style.setProperty('--kb-b', kb.b);
        el.style.setProperty('--kb-xa', `${kb.xa}%`);
        el.style.setProperty('--kb-ya', `${kb.ya}%`);
        el.style.setProperty('--kb-xb', `${kb.xb}%`);
        el.style.setProperty('--kb-yb', `${kb.yb}%`);
        el.innerHTML =
          `<img class="slide__bg" src="${src}" alt="" aria-hidden="true" draggable="false" decoding="async">` +
          `<div class="slide__frame"><img class="slide__img" src="${src}" alt="Moment ${s.photo}" draggable="false" decoding="async"${i < 3 ? ' fetchpriority="high"' : ''}></div>`;
      } else {
        el.innerHTML =
          `<img class="slide__bg" src="${s.poster}" alt="" aria-hidden="true" draggable="false" decoding="async">` +
          `<div class="slide__frame"><video class="slide__video" src="${s.video}" poster="${s.poster}" playsinline webkit-playsinline x5-playsinline preload="metadata" disablepictureinpicture disableremoteplayback aria-label="${s.title}"></video></div>`;
        const v = el.querySelector('video');
        v.addEventListener('ended', () => {
          if (started && !inFinale && !scrubbing && current === i) next({ auto: true });
        });
        v.addEventListener('error', () => {
          // if a video fails to load — move on gently
          if (started && !inFinale && !scrubbing && current === i) {
            setTimeout(() => { if (current === i && !scrubbing && !inFinale) next({ auto: true }); }, 1200);
          }
        });
      }
      s.el = el;
      frag.appendChild(el);
    });
    slidesEl.appendChild(frag);
  }
  const slideEls = () => SLIDES.map(s => s.el);
  let slideNodes = [];

  /* ══════════════ Audio ══════════════ */
  const TRACKS = {};
  function initAudio() {
    for (const key of Object.keys(TRACK_INFO)) {
      const a = new Audio();
      a.preload = 'auto';
      a.src = TRACK_INFO[key].src;
      try { a.volume = 0; } catch (e) {}
      TRACKS[key] = { key, a, fadeRaf: 0, pauseTimer: 0 };
    }
    // Check whether volume control works (it doesn't on iOS)
    try {
      const a = TRACKS.letgo.a;
      a.volume = 0.5;
      volOk = Math.abs(a.volume - 0.5) < 0.01;
      a.volume = 0;
    } catch (e) { volOk = false; }
  }

  function setVol(t, v) {
    try { t.a.volume = Math.max(0, Math.min(1, v)); } catch (e) {}
  }

  function fadeTo(t, to, ms) {
    cancelAnimationFrame(t.fadeRaf); t.fadeRaf = 0;
    const target = Math.max(0, Math.min(1, to));
    if (target > 0) clearTimeout(t.pauseTimer);
    if (!volOk) { setVol(t, target > 0 ? 1 : 0); return; }
    const from = t.a.volume;
    if (ms <= 0 || Math.abs(from - target) < 0.004) { setVol(t, target); return; }
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 2);
      setVol(t, from + (target - from) * e);
      if (k < 1) t.fadeRaf = requestAnimationFrame(step);
      else t.fadeRaf = 0;
    };
    t.fadeRaf = requestAnimationFrame(step);
  }

  function fadeOutPause(t, ms = 350) {
    fadeTo(t, 0, ms);
    clearTimeout(t.pauseTimer);
    t.pauseTimer = setTimeout(() => {
      // pause only once the volume has actually reached zero
      if (!volOk || t.a.volume <= 0.012) { try { t.a.pause(); } catch (e) {} }
    }, volOk ? Math.round(ms) + 45 : 0);
  }

  function fadeOutOthers(exceptKey) {
    for (const k of Object.keys(TRACKS)) {
      if (k === exceptKey) continue;
      const t = TRACKS[k];
      if (!t.a.paused || t.a.volume > 0) fadeOutPause(t, 320);
    }
  }

  function startTrack(key, { fade = 800 } = {}) {
    const t = TRACKS[key];
    if (!t) return;
    fadeOutOthers(key);
    clearTimeout(t.pauseTimer);
    t.a.muted = !musicOn;
    if (volOk && t.a.paused) setVol(t, 0);
    const p = t.a.play();
    if (p && p.catch) p.catch(() => { /* browser wants a gesture — retry on the next touch */ });
    fadeTo(t, musicOn ? CONFIG.musicVolume : 0, fade);
  }

  function setMuted(muted) {
    musicOn = !muted;
    app.dataset.muted = String(muted);

    if (activeTrack) {
      const t = TRACKS[activeTrack];
      if (muted) {
        fadeTo(t, 0, 160);
        t.a.muted = true;
      } else {
        t.a.muted = false;
        if (!t.a.paused && !isPaused) {
          const p = t.a.play(); if (p && p.catch) p.catch(() => {});
          fadeTo(t, CONFIG.musicVolume, 450);
        } else if (!t.a.paused) {
          fadeTo(t, 0, 0);
        }
      }
    }
    const v = activeVideo();
    if (v) {
      if (muted) v.muted = true;
      else {
        v.muted = false;
        if (volOk) { try { v.volume = CONFIG.videoVolume; } catch (e) {} }
        if (v.paused && !isPaused && !inFinale) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      }
    }
    if (!muted) unmuteBtn.hidden = true;
  }

  function toggleMute() { setMuted(musicOn); }

  function resetAllTracks() {
    for (const k of Object.keys(TRACKS)) {
      const t = TRACKS[k];
      cancelAnimationFrame(t.fadeRaf); t.fadeRaf = 0;
      clearTimeout(t.pauseTimer); t.pauseTimer = 0;
      try { t.a.pause(); } catch (e) {}
      try { t.a.currentTime = 0; } catch (e) {}
      t.a.muted = false;
      setVol(t, 0);
    }
    activeTrack = null;
  }

  /* ══════════════ Video ══════════════ */
  function getVideo(i) {
    const s = SLIDES[i];
    return s && s.kind === 'video' ? s.el.querySelector('video') : null;
  }
  function activeVideo() {
    if (!started || inFinale || current < 0) return null;
    return getVideo(current);
  }
  function pauseVideoAt(i) {
    const v = getVideo(i);
    if (!v) return;
    try { v.pause(); } catch (e) {}
    try { v.currentTime = 0; } catch (e) {}
  }
  function hideUnmute() { unmuteBtn.hidden = true; }

  function playCurrentVideo() {
    const v = getVideo(current);
    if (!v) return;
    hideUnmute();
    try { v.currentTime = 0; } catch (e) {}
    try { v.volume = volOk ? CONFIG.videoVolume : 1; } catch (e) {}
    v.muted = !musicOn;
    if (v.muted) unmuteBtn.hidden = false;
    const p = v.play();
    if (p && p.catch) {
      p.catch(() => {
        // Autoplay with sound is blocked (e.g. on iOS) — start muted and offer to turn sound on
        if (!v.muted) {
          v.muted = true;
          if (current >= 0 && SLIDES[current].kind === 'video') unmuteBtn.hidden = false;
          const p2 = v.play();
          if (p2 && p2.catch) p2.catch(() => { if (current >= 0 && SLIDES[current].kind === 'video') unmuteBtn.hidden = false; });
        } else {
          if (current >= 0 && SLIDES[current].kind === 'video') unmuteBtn.hidden = false;
        }
      });
    }
  }

  function warmVideos(i) {
    for (let k = i; k <= i + 2; k++) {
      const s = SLIDES[k];
      if (!s || s.kind !== 'video' || warmedVideos.has(k)) continue;
      warmedVideos.add(k);
      const v = s.el.querySelector('video');
      if (v) {
        v.preload = 'auto';
        try { v.load(); } catch (e) {}
      }
    }
  }

  /* ══════════════ Music: which song plays on which slide ══════════════ */
  function currentSegmentKey() {
    if (inFinale) return 'sunflower';          // Sunflower keeps playing through the finale
    return SLIDES[current] ? SLIDES[current].segment : null;
  }

  function syncMusic() {
    if (!started || scrubbing) return;
    const key = currentSegmentKey();

    if (isPaused) {
      if (activeTrack) fadeOutPause(TRACKS[activeTrack], 220);
      return;
    }

    if (key === null) {                         // video slides — music is silent
      if (activeTrack) {
        fadeOutPause(TRACKS[activeTrack], 450);
        activeTrack = null;
      }
      return;
    }

    if (activeTrack === key) {
      const t = TRACKS[key];
      clearTimeout(t.pauseTimer);
      t.a.muted = !musicOn;
      if (t.a.paused) {
        const p = t.a.play();
        if (p && p.catch) p.catch(() => {});
      }
      fadeTo(t, musicOn ? CONFIG.musicVolume : 0, 520);
      return;
    }

    activeTrack = key;
    startTrack(key, { fade: 900 });
  }

  /* ══════════════ Navigation ══════════════ */
  function updateCounter() {
    const n = inFinale ? TOTAL : Math.max(1, current + 1);
    counterEl.textContent = `${String(n).padStart(2, '0')} / ${TOTAL}`;
    progressEl.setAttribute('aria-valuenow', String(n));
  }

  function setProgress(p) {
    const pct = Math.max(0, Math.min(1, p)) * 100;
    progressFill.style.width = `${pct.toFixed(2)}%`;
  }

  function clearPaused() {
    isPaused = false;
    app.dataset.paused = 'false';
    pausedBadge.classList.remove('is-visible');
  }

  function hideHint() {
    clearTimeout(hintTimer);
    hintEl.classList.remove('is-visible');
  }
  function showHint(duration = 4200) {
    clearTimeout(hintTimer);
    hintEl.classList.add('is-visible');
    hintTimer = setTimeout(() => hintEl.classList.remove('is-visible'), duration);
  }

  /**
   * Shows slide i.
   * preview=true — visuals only (while dragging the progress bar),
   * without starting timers, video or music.
   */
  function activate(i, { preview = false } = {}) {
    i = Math.max(0, Math.min(TOTAL - 1, i));
    const same = current === i;

    if (inFinale) { inFinale = false; hideFinale(); app.dataset.state = 'playing'; }

    if (!same && current >= 0) {
      pauseVideoAt(current);
      slideNodes[current].classList.remove('is-active');
    }
    hideUnmute();

    if (same) {
      // restarting the same slide: replay animations
      pauseVideoAt(i);
      const el = slideNodes[i];
      el.classList.remove('is-active');
      void el.offsetWidth;
      el.classList.add('is-active');
    } else {
      slideNodes[i].classList.add('is-active');
    }

    current = i;
    elapsed = 0;
    lastTs = 0;
    const s = SLIDES[i];
    updateCounter();

    if (preview) {
      setProgress(i / TOTAL);
      return;
    }

    setProgress(i / TOTAL);
    warmVideos(i);
    if (s.kind === 'video') playCurrentVideo();
    syncMusic();
  }

  function hideFinale() {
    finaleEl.classList.remove('is-visible');
    clearTimeout(replayTimer); replayTimer = 0;
    replayBtn.hidden = true;
    clearTimeout(finaleHideTimer);
    finaleHideTimer = setTimeout(() => { if (!inFinale) finaleEl.hidden = true; }, 1000);
  }

  function showFinale() {
    if (inFinale) return;
    hideHint();
    clearPaused();
    inFinale = true;
    if (current >= 0) {
      pauseVideoAt(current);
      slideNodes[current].classList.remove('is-active');
    }
    hideUnmute();

    finaleEl.hidden = false;
    void finaleEl.offsetWidth;
    requestAnimationFrame(() => { if (inFinale) finaleEl.classList.add('is-visible'); });

    // "Watch again" appears by itself a few seconds after the message — never earlier
    replayBtn.hidden = true;
    clearTimeout(replayTimer);
    replayTimer = setTimeout(() => { if (inFinale) replayBtn.hidden = false; }, CONFIG.replayDelayMs);

    app.dataset.state = 'finale';
    updateCounter();
    setProgress(1);
    lastTs = 0;
    syncMusic();
  }

  function next({ auto = false } = {}) {
    if (!started || scrubbing) return;
    if (inFinale) return;
    if (!auto) hideHint();
    if (isPaused) clearPaused();
    if (current >= TOTAL - 1) { showFinale(); return; }
    activate(current + 1);
  }

  function prev() {
    if (!started || scrubbing) return;
    hideHint();
    if (isPaused) clearPaused();
    if (inFinale) {
      inFinale = false;
      hideFinale();
      app.dataset.state = 'playing';
      activate(TOTAL - 1);
      return;
    }
    if (current <= 0) activate(0);
    else activate(current - 1);
  }

  function togglePause() {
    if (!started || inFinale || scrubbing || current < 0) return;
    setPaused(!isPaused);
  }

  function setPaused(p) {
    if (isPaused === p) return;
    isPaused = p;
    app.dataset.paused = String(p);
    pausedBadge.classList.toggle('is-visible', p);
    if (p) {
      hideHint();
      if (activeTrack) fadeOutPause(TRACKS[activeTrack], 260);
      const v = activeVideo();
      if (v) { try { v.pause(); } catch (e) {} }
    } else {
      const v = activeVideo();
      if (v) {
        const pr = v.play();
        if (pr && pr.catch) pr.catch(() => {});
      }
      if (activeTrack) {
        const t = TRACKS[activeTrack];
        clearTimeout(t.pauseTimer);
        t.a.muted = !musicOn;
        const pr = t.a.play();
        if (pr && pr.catch) pr.catch(() => {});
        fadeTo(t, musicOn ? CONFIG.musicVolume : 0, 480);
      }
      lastTs = 0;
    }
  }

  /* Stops the music, resets everything and returns to the very first screen */
  function replay() {
    if (!started) return;
    clearTimeout(replayTimer); replayTimer = 0;
    clearTimeout(introHideTimer); introHideTimer = 0;
    clearTimeout(finaleHideTimer); finaleHideTimer = 0;
    setMuted(false);
    clearPaused();
    hideHint();
    hideUnmute();
    resetAllTracks();                                   // music off, every track back to 0:00
    for (let i = 0; i < TOTAL; i++) {
      if (SLIDES[i].kind === 'video') pauseVideoAt(i);
      if (slideNodes[i]) slideNodes[i].classList.remove('is-active');
    }
    progressEl.classList.remove('is-scrubbing');
    scrubbing = false;
    inFinale = false;
    started = false;
    starting = false;
    current = -1;
    elapsed = 0;
    lastTs = 0;
    finaleEl.classList.remove('is-visible');
    finaleEl.hidden = true;
    replayBtn.hidden = true;
    setProgress(0);
    counterEl.textContent = `01 / ${TOTAL}`;

    // Bring the first screen back with the same soft fade
    app.dataset.state = 'intro';
    startBtn.classList.remove('is-loading');
    startBtn.disabled = false;
    startHint.textContent = 'Tap to start';
    introEl.hidden = false;
    introEl.classList.add('is-leaving');
    void introEl.offsetWidth;
    introEl.classList.remove('is-leaving');
  }

  /* ══════════════ Main loop ══════════════ */
  function tick(ts) {
    requestAnimationFrame(tick);
    if (!started) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(100, Math.max(0, ts - lastTs));
    lastTs = ts;

    if (inFinale) return;
    if (isPaused || scrubbing || current < 0) return;

    const s = SLIDES[current];
    if (!s) return;

    if (s.kind === 'photo') {
      const dur = slideDuration(current);
      elapsed += dt;
      if (elapsed >= dur) {
        elapsed = dur;
        setProgress((current + 1) / TOTAL);
        next({ auto: true });
        return;
      }
      setProgress((current + elapsed / dur) / TOTAL);
    } else {
      const v = getVideo(current);
      if (v && isFinite(v.duration) && v.duration > 0) {
        const frac = Math.max(0, Math.min(1, v.currentTime / v.duration));
        elapsed = frac * 1000;
        setProgress((current + frac) / TOTAL);
      }
    }
  }

  /* ══════════════ Start ══════════════ */
  function wait(ms) { return new Promise(res => setTimeout(res, ms)); }
  function imgReady(i) {
    const s = SLIDES[i];
    if (!s || s.kind !== 'photo') return Promise.resolve();
    const img = s.el.querySelector('.slide__img');
    if (img.complete && img.naturalWidth) return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
    return new Promise(res => {
      const done = () => res();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
      setTimeout(done, 3000);
    });
  }

  async function onStart() {
    if (starting || started) return;
    starting = true;
    startBtn.classList.add('is-loading');
    startBtn.disabled = true;
    startHint.textContent = 'One moment…';

    // Start the first song right inside the user gesture
    activeTrack = 'letgo';
    const t = TRACKS.letgo;
    clearTimeout(t.pauseTimer);
    t.a.muted = false;
    if (volOk) setVol(t, 0);
    const p0 = t.a.play();
    if (p0 && p0.catch) p0.catch(() => {});
    fadeTo(t, CONFIG.musicVolume, 1400);

    // "Unlock" the other two songs so they can start later without a gesture
    for (const k of ['love', 'sunflower']) {
      const a = TRACKS[k].a;
      a.muted = true;
      try {
        const pr = a.play();
        if (pr && pr.then) {
          pr.then(() => { a.pause(); try { a.currentTime = 0; } catch (e) {} a.muted = false; })
            .catch(() => { a.muted = false; });
        } else { a.pause(); a.muted = false; }
      } catch (e) { a.muted = false; }
    }

    // Wait for the first frames to be ready (no longer than 2.4 s)
    await Promise.race([Promise.all([imgReady(0), imgReady(1), imgReady(2)]), wait(2400)]);

    started = true;
    starting = false;
    app.dataset.state = 'playing';
    introEl.classList.add('is-leaving');
    clearTimeout(introHideTimer);
    introHideTimer = setTimeout(() => { introEl.hidden = true; }, 1050);

    current = -1;
    activate(0);
    showHint(4400);
  }

  /* ══════════════ Gestures and controls ══════════════ */
  function bindGestures() {
    // Swipes, taps and press-and-hold (paused while the finger stays on screen)
    let g = null;
    const clearHold = () => { if (g && g.holdTimer) { clearTimeout(g.holdTimer); g.holdTimer = 0; } };
    const onDown = e => {
      if (!started || scrubbing || inFinale) return;
      if (e.target.closest && e.target.closest('button, .progress')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, holding: false, wasPaused: isPaused, holdTimer: 0 };
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      if (!isPaused) {
        g.holdTimer = setTimeout(() => {
          if (!g || g.moved > 12) return;
          g.holding = true;
          setPaused(true);
        }, 340);
      }
    };
    const onMove = e => {
      if (!g || e.pointerId !== g.id) return;
      g.moved = Math.max(g.moved, Math.hypot(e.clientX - g.x, e.clientY - g.y));
      if (g.moved > 12) clearHold();
    };
    const onUp = e => {
      if (!g || e.pointerId !== g.id) return;
      const cur = g;
      clearHold();
      g = null;
      if (e.type === 'pointercancel') { if (cur.holding) setPaused(false); return; }
      if (cur.holding) { setPaused(false); return; }

      const dx = e.clientX - cur.x, dy = e.clientY - cur.y;
      const dt = performance.now() - cur.t;
      const dist = Math.hypot(dx, dy);
      const TH = 38;
      if (Math.abs(dx) > TH || Math.abs(dy) > TH) {
        if (dt > 900) return;
        if (Math.abs(dy) >= Math.abs(dx)) { if (dy < 0) next(); else prev(); }
        else { if (dx < 0) next(); else prev(); }
        return;
      }
      if (dist < 16 && dt < 650) {
        if (cur.wasPaused) { setPaused(false); return; }
        const rect = stage.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        if (x < 0.3) prev(); else next();   // left edge — back, everywhere else — forward
      }
      // Any tap is one more chance to start music if the browser blocked it earlier
      if (activeTrack && !isPaused && !inFinale) {
        const tr = TRACKS[activeTrack];
        if (tr.a.paused) {
          clearTimeout(tr.pauseTimer);
          tr.a.muted = !musicOn;
          const pr = tr.a.play();
          if (pr && pr.catch) pr.catch(() => {});
          fadeTo(tr, musicOn ? CONFIG.musicVolume : 0, 420);
        }
      }
    };
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);

    // Swipe back from the finale
    let fg = null;
    finaleEl.addEventListener('pointerdown', e => {
      if (e.target.closest && e.target.closest('button')) return;
      fg = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    finaleEl.addEventListener('pointerup', e => {
      if (!fg || e.pointerId !== fg.id) return;
      const dx = e.clientX - fg.x, dy = e.clientY - fg.y;
      fg = null;
      if (dx > 42 || dy > 42) prev();
    });
    finaleEl.addEventListener('pointercancel', () => { fg = null; });

    // Mouse wheel on desktop
    app.addEventListener('wheel', e => {
      if (!started || scrubbing) return;
      const now = performance.now();
      if (now - lastWheel < 650) return;
      if (Math.abs(e.deltaY) < 12) return;
      lastWheel = now;
      if (e.deltaY > 0) { if (!inFinale) next(); }
      else prev();
    }, { passive: true });

    // Keyboard
    window.addEventListener('keydown', e => {
      if (!started) return;
      const onButton = e.target && e.target.closest && e.target.closest('button');
      if (e.key === ' ' && onButton) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight': case 'ArrowDown': case 'PageDown':
          e.preventDefault(); if (e.repeat) return;
          if (!inFinale) next();
          break;
        case 'ArrowLeft': case 'ArrowUp': case 'PageUp':
          e.preventDefault(); if (e.repeat) return;
          prev();
          break;
        case ' ':
          e.preventDefault(); if (e.repeat) return;
          if (inFinale) replay(); else togglePause();
          break;
        case 'm': case 'M': case 'ь': case 'Ь':   // Latin and Cyrillic layout
          toggleMute();
          break;
      }
    });
  }

  /* ── Progress bar scrubbing ── */
  function bindProgress() {
    let scrubTarget = -1, scrubEnd = false, pid = null, prevIndex = null;

    const ratioFromEvent = e => {
      const r = progressEl.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    };

    const updateScrub = e => {
      const ratio = ratioFromEvent(e);
      scrubEnd = ratio >= 0.994;
      const idx = Math.min(TOTAL - 1, Math.floor(ratio * TOTAL));
      scrubTarget = idx;
      setProgress(ratio);
      if (idx !== prevIndex) {
        prevIndex = idx;
        activate(idx, { preview: true });
      }
      const n = scrubEnd ? TOTAL : idx + 1;
      counterEl.textContent = `${String(n).padStart(2, '0')} / ${TOTAL}`;
    };

    const begin = e => {
      if (!started || inFinale || scrubbing) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      scrubbing = true; pid = e.pointerId; prevIndex = null; scrubTarget = -1; scrubEnd = false;
      progressEl.classList.add('is-scrubbing');
      try { progressEl.setPointerCapture(pid); } catch (err) {}
      hideHint();
      // while scrubbing, sound and video are silenced
      if (activeTrack) fadeOutPause(TRACKS[activeTrack], 160);
      const v = activeVideo();
      if (v) { try { v.pause(); } catch (err) {} }
      updateScrub(e);
    };

    const move = e => { if (!scrubbing || e.pointerId !== pid) return; updateScrub(e); };

    const finish = e => {
      if (!scrubbing || e.pointerId !== pid) return;
      const end = scrubEnd, target = scrubTarget;
      scrubbing = false; pid = null;
      progressEl.classList.remove('is-scrubbing');
      clearPaused();
      if (end) {
        // dragged to the very end — go straight to the finale
        const last = Math.max(target, 0);
        if (last !== current) activate(last, { preview: true });
        showFinale();
      } else {
        activate(Math.max(0, target));
      }
    };

    progressEl.addEventListener('pointerdown', begin);
    progressEl.addEventListener('pointermove', move);
    progressEl.addEventListener('pointerup', finish);
    progressEl.addEventListener('pointercancel', finish);
  }

  /* ══════════════ Buttons and small details ══════════════ */
  function initFinaleTexts() {
    // The finale shows only this message — no extra text, no buttons.
    const name = (CONFIG.name || '').trim().replace(/[<>&]/g, '');
    finaleTitleEl.innerHTML = name
      ? `Happy Birthday<br><em>Dear ${name}.</em><br><em>Thank You!</em>`
      : 'Happy Birthday<br><em>Dear you.</em><br><em>Thank You!</em>';
  }

  function bindButtons() {
    startBtn.addEventListener('click', onStart);
    replayBtn.addEventListener('click', e => { e.stopPropagation(); replay(); });
    unmuteBtn.addEventListener('click', e => {
      e.stopPropagation();
      setMuted(false);
      const v = activeVideo();
      if (v) {
        v.muted = false;
        if (volOk) { try { v.volume = CONFIG.videoVolume; } catch (err) {} }
        if (!isPaused) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); }
      }
    });
    document.addEventListener('contextmenu', e => { if (started) e.preventDefault(); });
    document.addEventListener('visibilitychange', () => {
      if (!started) return;
      if (document.hidden) {
        const v = activeVideo();
        if (v) { try { v.pause(); } catch (e) {} }
      } else {
        lastTs = 0;
        const v = activeVideo();
        if (v && !isPaused && !inFinale) { const pr = v.play(); if (pr && pr.catch) pr.catch(() => {}); }
        syncMusic();
      }
    });
  }

  /* ══════════════ Boot ══════════════ */
  function init() {
    initAudio();
    buildSlides();
    slideNodes = slideEls();
    initFinaleTexts();
    bindButtons();
    bindGestures();
    bindProgress();
    app.dataset.paused = 'false';
    app.dataset.muted = 'false';
    requestAnimationFrame(tick);
  }

  /* Small debug access to state (doesn't affect the page) */
  window.__recap = {
    get state() {
      const tracks = {};
      for (const k of Object.keys(TRACKS)) {
        const t = TRACKS[k];
        tracks[k] = { paused: t.a.paused, t: +t.a.currentTime.toFixed(2), v: +t.a.volume.toFixed(2), muted: t.a.muted };
      }
      let video = null;
      if (started && !inFinale && current >= 0 && SLIDES[current].kind === 'video') {
        const v = getVideo(current);
        video = v ? { paused: v.paused, t: +v.currentTime.toFixed(2), d: +(v.duration || 0).toFixed(2), muted: v.muted, rs: v.readyState } : null;
      }
      return { started, starting, current, inFinale, isPaused, scrubbing, activeTrack, musicOn, volOk, elapsed: Math.round(elapsed), tracks, video,
        progress: progressFill.style.width, counter: counterEl.textContent };
    },
    go: i => activate(i), next, prev, togglePause, toggleMute, replay, showFinale, setMuted, setPaused,
  };

  init();
})();
