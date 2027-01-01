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
  SLIDES.push({ kind: 'video', video: 'media/video/tiktok-6888.mp4',      poster: 'media/posters/tiktok-6888.webp',      segment: null, title: 'TikTok clip' });
  SLIDES.push({ kind: 'video', video: 'media/video/tiktok-6908.mp4',      poster: 'media/posters/tiktok-6908.webp',      segment: null, title: 'TikTok clip' });
  for (let n = 30; n <= 47; n++) SLIDES.push({ kind: 'photo', photo: n, segment: 'sunflower' });

  const TOTAL = SLIDES.length;

  /* ── DOM references ── */
  const $ = id => document.getElementById(id);
  const app = $('app'), introEl = $('intro'), startBtn = $('startBtn'), startHint = $('startHint');
  const slidesEl = $('slides'), stage = $('stage'), progressEl = $('progress'), progressFill = $('progressFill');
  const counterEl = $('counter');
  const pausedBadge = $('pausedBadge'), unmuteBtn = $('unmuteBtn');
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
  let finaleHideTimer = 0, lastWheel = 0;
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

  /* ══════════════ Audio ══════════════
     One shared <audio> element plays all three songs, one after another.
     That way two songs can never overlap (a known iOS Safari problem with
     several audio elements) and iPhone/iPad only keep one song loaded.
     On iOS the volume property is read-only, so fades are skipped there
     and songs are switched instantly (old song paused first). */
  const TRACK_KEYS = Object.keys(TRACK_INFO);
  const audio = new Audio();
  const trackTimes = { letgo: 0, love: 0, sunflower: 0 };  // saved position of each song
  let loadedKey = 'letgo';        // which song is currently loaded in `audio`
  let audioJob = 0;               // invalidates delayed song switches
  let fadeRaf = 0, fadeTimer = 0, switchTimer = 0;

  function initAudio() {
    audio.preload = 'auto';
    try { audio.setAttribute('playsinline', ''); } catch (e) {}
    // Only the first song is prepared up front — the rest load right before use
    audio.src = TRACK_INFO.letgo.src;
    // Check whether volume control works (it doesn't on iOS)
    try {
      audio.volume = 0.5;
      volOk = Math.abs(audio.volume - 0.5) < 0.01;
      audio.volume = 0;
    } catch (e) { volOk = false; }
  }

  function setAudioVol(v) {
    try { audio.volume = Math.max(0, Math.min(1, v)); } catch (e) {}
  }

  function fadeAudio(to, ms) {
    cancelAnimationFrame(fadeRaf); fadeRaf = 0;
    const target = Math.max(0, Math.min(1, to));
    if (target > 0) { clearTimeout(fadeTimer); fadeTimer = 0; }
    if (!volOk) { setAudioVol(target > 0 ? 1 : 0); return; }
    const from = audio.volume;
    if (ms <= 0 || Math.abs(from - target) < 0.004) { setAudioVol(target); return; }
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 2);
      setAudioVol(from + (target - from) * e);
      fadeRaf = k < 1 ? requestAnimationFrame(step) : 0;
    };
    fadeRaf = requestAnimationFrame(step);
  }

  /* Remembers where the loaded song is, so coming back to it continues from there */
  function rememberTime() {
    if (!loadedKey) return;
    const t = audio.currentTime, d = audio.duration;
    if (isFinite(t) && t >= 0 && (!isFinite(d) || t < d - 0.15)) trackTimes[loadedKey] = t;
    else trackTimes[loadedKey] = 0;
  }

  /* Fades the current song out and pauses it. On iOS it pauses immediately. */
  function silenceAudio(ms = 300) {
    audioJob++;
    clearTimeout(switchTimer); switchTimer = 0;
    clearTimeout(fadeTimer); fadeTimer = 0;
    rememberTime();
    if (!volOk) {
      cancelAnimationFrame(fadeRaf); fadeRaf = 0;
      try { audio.pause(); } catch (e) {}
      return;
    }
    fadeAudio(0, ms);
    fadeTimer = setTimeout(() => {
      fadeTimer = 0;
      if (audio.volume <= 0.02) { try { audio.pause(); } catch (e) {} }
    }, Math.max(0, ms) + 45);
  }

  function loadAndPlay(key, { fade = 800, restart = false } = {}) {
    const job = audioJob;
    if (loadedKey !== key) {
      rememberTime();
      loadedKey = key;
      audio.src = TRACK_INFO[key].src;
      try { audio.load(); } catch (e) {}
      const at = restart ? 0 : (trackTimes[key] || 0);
      if (at > 0) {
        const seek = () => {
          if (job !== audioJob || loadedKey !== key) return;
          try { audio.currentTime = at; } catch (e) {}
        };
        if (audio.readyState >= 1) seek();
        else audio.addEventListener('loadedmetadata', seek, { once: true });
      }
    } else if (restart) {
      try { audio.currentTime = 0; } catch (e) {}
      trackTimes[key] = 0;
    }
    audio.muted = !musicOn;
    if (volOk) setAudioVol(0);
    const p = audio.play();
    if (p && p.catch) p.catch(() => { /* needs a touch — retried on the next interaction */ });
    fadeAudio(musicOn ? CONFIG.musicVolume : 0, fade);
  }

  function startTrack(key, { fade = 800, restart = false } = {}) {
    if (!TRACK_INFO[key]) return;
    const job = ++audioJob;
    clearTimeout(switchTimer); switchTimer = 0;
    clearTimeout(fadeTimer); fadeTimer = 0;

    // Same song is already loaded: resume it where it stopped
    if (loadedKey === key && !restart) {
      audio.muted = !musicOn;
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
      fadeAudio(musicOn ? CONFIG.musicVolume : 0, fade);
      return;
    }

    if (!volOk || audio.paused) {
      // iOS / paused player: stop the old song first, then load and start the new one
      cancelAnimationFrame(fadeRaf); fadeRaf = 0;
      try { audio.pause(); } catch (e) {}
      loadAndPlay(key, { fade, restart });
      return;
    }

    // Desktop / Android: quick fade-out, then switch — never two songs at once
    fadeAudio(0, 240);
    switchTimer = setTimeout(() => {
      switchTimer = 0;
      if (job !== audioJob) return;
      try { audio.pause(); } catch (e) {}
      loadAndPlay(key, { fade, restart });
    }, 270);
  }

  function setMuted(muted) {
    musicOn = !muted;
    app.dataset.muted = String(muted);

    if (activeTrack) {
      if (muted) {
        audio.muted = true;
      } else {
        audio.muted = false;
        if (!audio.paused) {
          fadeAudio(isPaused ? 0 : CONFIG.musicVolume, isPaused ? 0 : 450);
        } else if (!isPaused && !scrubbing && !switchTimer && !audio.ended && loadedKey === activeTrack) {
          // playback was blocked or stopped — try again right inside this gesture
          startTrack(activeTrack, { fade: 450 });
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
    audioJob++;
    clearTimeout(fadeTimer); fadeTimer = 0;
    clearTimeout(switchTimer); switchTimer = 0;
    cancelAnimationFrame(fadeRaf); fadeRaf = 0;
    try { audio.pause(); } catch (e) {}
    try { audio.currentTime = 0; } catch (e) {}
    audio.muted = false;
    setAudioVol(0);
    for (const k of TRACK_KEYS) trackTimes[k] = 0;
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
      if (activeTrack) silenceAudio(220);
      return;
    }

    if (key === null) {                         // video slides — music is silent
      if (activeTrack) {
        silenceAudio(450);
        activeTrack = null;
      }
      return;
    }

    if (activeTrack === key) {
      if (audio.paused || loadedKey !== key) {
        startTrack(key, { fade: 520 });
      } else {
        clearTimeout(fadeTimer); fadeTimer = 0;
        audio.muted = !musicOn;
        fadeAudio(musicOn ? CONFIG.musicVolume : 0, 520);
      }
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
    if (isPaused) clearPaused();
    if (current >= TOTAL - 1) { showFinale(); return; }
    activate(current + 1);
  }

  function prev() {
    if (!started || scrubbing) return;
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
      if (activeTrack) silenceAudio(260);
      const v = activeVideo();
      if (v) { try { v.pause(); } catch (e) {} }
    } else {
      const v = activeVideo();
      if (v) {
        const pr = v.play();
        if (pr && pr.catch) pr.catch(() => {});
      }
      if (activeTrack) startTrack(activeTrack, { fade: 480 });
      lastTs = 0;
    }
  }

  /* Stops the music, resets everything and returns to the very first screen */
  function replay() {
    if (!started) return;
    clearTimeout(replayTimer); replayTimer = 0;
    clearTimeout(introHideTimer); introHideTimer = 0;
    clearTimeout(finaleHideTimer); finaleHideTimer = 0;
    resetAllTracks();                                   // music off, every song back to 0:00
    setMuted(false);
    clearPaused();
    hideUnmute();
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

    // Start the first song right inside the user gesture. This unlocks the single
    // audio element for the whole visit, so the other songs can start on a timer.
    activeTrack = 'letgo';
    audioJob++;
    clearTimeout(fadeTimer); fadeTimer = 0;
    clearTimeout(switchTimer); switchTimer = 0;
    cancelAnimationFrame(fadeRaf); fadeRaf = 0;
    trackTimes.letgo = 0;
    if (loadedKey !== 'letgo' || !audio.src) {
      loadedKey = 'letgo';
      audio.src = TRACK_INFO.letgo.src;
      try { audio.load(); } catch (e) {}
    } else {
      try { audio.currentTime = 0; } catch (e) {}
    }
    audio.muted = !musicOn;
    if (volOk) setAudioVol(0);
    const p0 = audio.play();
    if (p0 && p0.catch) p0.catch(() => {});
    fadeAudio(musicOn ? CONFIG.musicVolume : 0, 1400);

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
      // while scrubbing, sound and video are silenced
      if (activeTrack) silenceAudio(160);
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

  /* Any touch/click is one more chance to start the music if the browser blocked it earlier */
  function retryMusic() {
    if (!started || isPaused || inFinale || scrubbing || !activeTrack || switchTimer) return;
    if (audio.paused && !audio.ended && loadedKey === activeTrack) {
      clearTimeout(fadeTimer); fadeTimer = 0;
      audio.muted = !musicOn;
      const pr = audio.play();
      if (pr && pr.catch) pr.catch(() => {});
      fadeAudio(musicOn ? CONFIG.musicVolume : 0, 420);
    }
  }

  function bindButtons() {
    document.addEventListener('pointerdown', retryMusic, true);
    document.addEventListener('touchend', retryMusic, true);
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
      for (const k of TRACK_KEYS) {
        const loaded = loadedKey === k;
        tracks[k] = { loaded, paused: loaded ? audio.paused : true, t: +(loaded ? audio.currentTime : (trackTimes[k] || 0)).toFixed(2), v: +audio.volume.toFixed(2), muted: audio.muted };
      }
      const audioState = { key: loadedKey, paused: audio.paused, ended: audio.ended, t: +audio.currentTime.toFixed(2), d: +(audio.duration || 0).toFixed(2), muted: audio.muted, rs: audio.readyState };
      let video = null;
      if (started && !inFinale && current >= 0 && SLIDES[current].kind === 'video') {
        const v = getVideo(current);
        video = v ? { paused: v.paused, t: +v.currentTime.toFixed(2), d: +(v.duration || 0).toFixed(2), muted: v.muted, rs: v.readyState } : null;
      }
      return { started, starting, current, inFinale, isPaused, scrubbing, activeTrack, musicOn, volOk, elapsed: Math.round(elapsed), tracks, audio: audioState, video,
        progress: progressFill.style.width, counter: counterEl.textContent };
    },
    go: i => activate(i), next, prev, togglePause, toggleMute, replay, showFinale, setMuted, setPaused,
  };

  init();
})();
