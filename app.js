(function () {
  'use strict';

  // Hardcoded Cloudinary public identifiers (unsigned upload — no API secret)
  const CLOUDINARY_CLOUD_NAME = 'vbq4c4rn';
  const CLOUDINARY_UPLOAD_PRESET = 'ML video';

  const DEMO_WIDTH = 480;
  const DEMO_HEIGHT = 270;

  const DEFAULT_SETTINGS = {
    columns: 112,
    charset: ' .:;i!+*oxOX#%MW@',
    mono: true,
    invert: false,
    aspect: 0.54,
    speed: 1,
    contrast: 1.15,
    brightness: 0,
  };

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    viewerMode: false,
    videoUrl: null,
    localBlobUrl: null,
    selectedFile: null,
    videoTitle: 'Demo · Knot',
    demoScene: 'knot',
    demoTime: 0,
    isPlaying: true,
    isLooping: true,
    isMuted: true,
    isUploading: false,
    shareUrl: '',
    lastLutKey: '',
    lut: new Uint8ClampedArray(256),
    rafId: 0,
    lastNow: 0,
    lastGridReport: 0,
  };

  // DOM References
  const el = {
    creatorHeader: document.getElementById('creator-header'),
    viewerHeader: document.getElementById('viewer-header'),
    viewerVideoName: document.getElementById('viewer-video-name'),
    viewerAdjustBtn: document.getElementById('viewer-adjust-btn'),
    viewerCopyBtn: document.getElementById('viewer-copy-btn'),
    viewerDrawer: document.getElementById('viewer-drawer'),
    workspace: document.getElementById('workspace'),
    sidebar: document.getElementById('sidebar'),
    headerUploadBtn: document.getElementById('header-upload-btn'),
    sourceVideo: document.getElementById('source-video'),
    demoCanvas: document.getElementById('demo-canvas'),
    asciiCanvas: document.getElementById('ascii-canvas'),
    canvasWrap: document.getElementById('canvas-wrap'),
    fileInput: document.getElementById('file-input'),
    autoplayOverlay: document.getElementById('autoplay-overlay'),
    overlayPlayBtn: document.getElementById('overlay-play-btn'),
    dropOverlay: document.getElementById('drop-overlay'),
    loadingOverlay: document.getElementById('loading-overlay'),
    errorOverlay: document.getElementById('error-overlay'),
    errorOverlayMsg: document.getElementById('error-overlay-msg'),
    scrubTrack: document.getElementById('scrub-track'),
    scrubFill: document.getElementById('scrub-fill'),
    scrubInput: document.getElementById('scrub-input'),
    playBtn: document.getElementById('play-btn'),
    restartBtn: document.getElementById('restart-btn'),
    loopBtn: document.getElementById('loop-btn'),
    muteBtn: document.getElementById('mute-btn'),
    timecode: document.getElementById('timecode'),
    gridReadout: document.getElementById('grid-readout'),
    transportSpeed: document.getElementById('transport-speed'),
    fullscreenBtn: document.getElementById('fullscreen-btn'),
    stageColumn: document.getElementById('stage-column'),
    pickFileBtn: document.getElementById('pick-file-btn'),
    pickFileLabel: document.getElementById('pick-file-label'),
    fileMetaText: document.getElementById('file-meta-text'),
    demoSwitcher: document.getElementById('demo-switcher'),
    uploadShareBtn: document.getElementById('upload-share-btn'),
    progressWrap: document.getElementById('progress-wrap'),
    progressBar: document.getElementById('progress-bar'),
    uploadFeedback: document.getElementById('upload-feedback'),
    shareResult: document.getElementById('share-result'),
    shareUrlText: document.getElementById('share-url-text'),
    copyLinkBtn: document.getElementById('copy-link-btn'),
    openLinkBtn: document.getElementById('open-link-btn'),
    modeMono: document.getElementById('mode-mono'),
    modeRgb: document.getElementById('mode-rgb'),
    invertBtn: document.getElementById('invert-btn'),
    sidebarSpeed: document.getElementById('sidebar-speed'),
    presetRow: document.getElementById('preset-row'),
    charsetInput: document.getElementById('charset-input'),
    colsSlider: document.getElementById('cols-slider'),
    colsVal: document.getElementById('cols-val'),
    aspectSlider: document.getElementById('aspect-slider'),
    aspectVal: document.getElementById('aspect-val'),
    contrastSlider: document.getElementById('contrast-slider'),
    contrastVal: document.getElementById('contrast-val'),
    brightnessSlider: document.getElementById('brightness-slider'),
    brightnessVal: document.getElementById('brightness-val'),
    resetBtn: document.getElementById('reset-btn'),
    vModeMono: document.getElementById('v-mode-mono'),
    vModeRgb: document.getElementById('v-mode-rgb'),
    vInvertBtn: document.getElementById('v-invert-btn'),
    vCols: document.getElementById('v-cols'),
    vColsVal: document.getElementById('v-cols-val'),
    vAspect: document.getElementById('v-aspect'),
    vAspectVal: document.getElementById('v-aspect-val'),
    vSpeed: document.getElementById('v-speed'),
    toast: document.getElementById('toast'),
  };

  // Offscreen sampling canvas for fast pixel extraction
  const sampleCanvas = document.createElement('canvas');
  const sampleCtx = sampleCanvas.getContext('2d', {willReadFrequently: true});
  const demoCtx = el.demoCanvas.getContext('2d');
  const outCtx = el.asciiCanvas.getContext('2d');

  let toastTimer = 0;

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 2800);
  }

  function isSafeVideoUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (url.startsWith('blob:')) return true;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (_) {
      return false;
    }
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const val = bytes / Math.pow(1024, i);
    return (val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)) + ' ' + units[i];
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function clamp(num, min, max, fallback) {
    const n = Number(num);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function copyToClipboard(text, message) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(function () {
          showToast(message || 'Link copied.');
        })
        .catch(function () {
          fallbackCopy(text, message);
        });
      return;
    }
    fallbackCopy(text, message);
  }

  function fallbackCopy(text, message) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(message || 'Link copied.');
    } catch (_) {
      showToast('Copy the URL directly from the box.');
    }
    document.body.removeChild(ta);
  }

  // Build shareable URL preserving playback look in query parameters (zero 404 on GitHub Pages)
  function buildShareUrl(remoteVideoUrl) {
    const base = window.location.href.split('?')[0].split('#')[0];
    const params = new URLSearchParams();
    params.set('v', remoteVideoUrl);
    params.set('mono', state.settings.mono ? '1' : '0');
    if (state.settings.invert) params.set('invert', '1');
    if (state.settings.columns !== DEFAULT_SETTINGS.columns) {
      params.set('cols', String(Math.round(state.settings.columns)));
    }
    if (Math.abs(state.settings.aspect - DEFAULT_SETTINGS.aspect) > 0.005) {
      params.set('aspect', state.settings.aspect.toFixed(2));
    }
    if (Math.abs(state.settings.speed - 1) > 0.01) {
      params.set('speed', state.settings.speed.toFixed(2));
    }
    if (Math.abs(state.settings.contrast - DEFAULT_SETTINGS.contrast) > 0.01) {
      params.set('contrast', state.settings.contrast.toFixed(2));
    }
    if (state.settings.brightness !== 0) {
      params.set('brightness', String(Math.round(state.settings.brightness)));
    }
    if (state.settings.charset !== DEFAULT_SETTINGS.charset) {
      params.set('chars', state.settings.charset);
    }
    return base + '?' + params.toString();
  }

  function parseShareParams() {
    const search = new URLSearchParams(window.location.search);
    const hashRaw = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
    const hash = new URLSearchParams(hashRaw);

    const pick = function (k) {
      return search.has(k) ? search.get(k) : hash.get(k);
    };

    const videoParam = pick('v');
    if (videoParam && isSafeVideoUrl(videoParam)) {
      state.viewerMode = true;
      state.videoUrl = videoParam;
      const cleanName = (function () {
        try {
          const u = new URL(videoParam);
          const part = u.pathname.split('/').filter(Boolean).pop() || 'Shared Video';
          return decodeURIComponent(part).slice(0, 48);
        } catch (_) {
          return 'Shared Video';
        }
      })();
      state.videoTitle = cleanName;
    }

    const monoVal = pick('mono');
    if (monoVal === '0' || monoVal === 'false') state.settings.mono = false;
    if (monoVal === '1' || monoVal === 'true') state.settings.mono = true;
    if (pick('rgb') === '1') state.settings.mono = false;

    const invVal = pick('invert');
    if (invVal === '1' || invVal === 'true') state.settings.invert = true;
    if (invVal === '0' || invVal === 'false') state.settings.invert = false;

    if (pick('cols') !== null) {
      state.settings.columns = Math.round(clamp(pick('cols'), 48, 180, DEFAULT_SETTINGS.columns));
    }
    if (pick('aspect') !== null) {
      state.settings.aspect = Number(clamp(pick('aspect'), 0.35, 0.85, DEFAULT_SETTINGS.aspect).toFixed(2));
    }
    if (pick('speed') !== null) {
      state.settings.speed = Number(clamp(pick('speed'), 0.25, 2, 1).toFixed(2));
    }
    if (pick('contrast') !== null) {
      state.settings.contrast = Number(clamp(pick('contrast'), 0.3, 2.6, DEFAULT_SETTINGS.contrast).toFixed(2));
    }
    if (pick('brightness') !== null) {
      state.settings.brightness = Math.round(clamp(pick('brightness'), -80, 80, 0));
    }
    const charsVal = pick('chars');
    if (charsVal && charsVal.length >= 2) {
      state.settings.charset = charsVal.slice(0, 96);
    }
  }

  function updateLut() {
    const s = state.settings;
    const key = s.brightness + '|' + s.contrast + '|' + s.invert;
    if (key === state.lastLutKey) return;
    state.lastLutKey = key;

    const offset = s.brightness * 1.275;
    for (let i = 0; i < 256; i++) {
      let v = (i - 128) * s.contrast + 128 + offset;
      if (v < 0) v = 0;
      if (v > 255) v = 255;
      if (s.invert) v = 255 - v;
      state.lut[i] = Math.round(v);
    }
  }

  // Procedural Monochrome Demo Animations
  function drawDemoScene(t) {
    const w = DEMO_WIDTH;
    const h = DEMO_HEIGHT;
    const ctx = demoCtx;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    if (state.demoScene === 'knot') {
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      const pts = [];
      const steps = 190;
      const cosY = Math.cos(t * 0.55);
      const sinY = Math.sin(t * 0.55);
      const cosX = Math.cos(t * 0.3 + 0.5);
      const sinX = Math.sin(t * 0.3 + 0.5);

      for (let i = 0; i < steps; i++) {
        const phi = (i / steps) * Math.PI * 2;
        const r = Math.cos(3 * phi) + 2.1;
        const x = r * Math.cos(2 * phi);
        const y = r * Math.sin(2 * phi);
        const z = -Math.sin(3 * phi) * 1.1;

        const x1 = x * cosY - z * sinY;
        const z1 = x * sinY + z * cosY;
        const y2 = y * cosX - z1 * sinX;
        const z2 = y * sinX + z1 * cosX;
        const scale = 230 / (6.3 - z2);
        pts.push({x: x1 * scale, y: y2 * scale, z: z2});
      }

      pts.sort(function (a, b) {
        return a.z - b.z;
      });

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const depth = Math.max(0, Math.min(1, (pt.z + 3.1) / 6.2));
        const radius = 10 + depth * 18;
        const lum = Math.round((0.18 + Math.pow(depth, 1.3) * 0.82) * 255);
        const g = ctx.createRadialGradient(
          pt.x - radius * 0.25,
          pt.y - radius * 0.25,
          radius * 0.1,
          pt.x,
          pt.y,
          radius,
        );
        g.addColorStop(0, 'rgb(' + Math.min(255, lum + 35) + ',' + Math.min(255, lum + 35) + ',' + Math.min(255, lum + 35) + ')');
        g.addColorStop(0.65, 'rgb(' + lum + ',' + lum + ',' + lum + ')');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (state.demoScene === 'waves') {
      const rows = 20;
      const cols = 60;
      for (let r = 0; r < rows; r++) {
        const depth = r / (rows - 1);
        const baseY = h * 0.2 + depth * h * 0.72;
        const amp = 14 + depth * 26;
        const lum = Math.round(50 + Math.pow(depth, 0.9) * 200);
        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const xn = c / cols;
          const x = xn * w;
          const dx = xn - 0.5;
          const dy = depth - 0.45;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const y =
            baseY +
            Math.sin(xn * 10 + t * 2 + r * 0.4) * amp * 0.6 +
            Math.cos(dist * 18 - t * 2.8) * amp * 0.45;
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgb(' + lum + ',' + lum + ',' + lum + ')';
        ctx.lineWidth = 2.5 + depth * 6;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      return;
    }

    // Eclipse
    const cx = w * 0.5 + Math.sin(t * 0.4) * 16;
    const cy = h * 0.5 + Math.cos(t * 0.3) * 8;
    const corona = ctx.createRadialGradient(cx, cy, 48, cx, cy, 138);
    corona.addColorStop(0, '#ffffff');
    corona.addColorStop(0.28, '#cfcfcf');
    corona.addColorStop(0.6, '#444444');
    corona.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(cx, cy, 138, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 24; i++) {
      const seed = i * 2.4;
      const dist = 76 + (i % 6) * 24;
      const ang = seed + t * (0.28 + (i % 3) * 0.1);
      const px = cx + Math.cos(ang) * dist * 1.4;
      const py = cy + Math.sin(ang) * dist * 0.6;
      const bright = Math.round((0.4 + 0.6 * Math.abs(Math.sin(t * 1.6 + seed))) * 255);
      ctx.fillStyle = 'rgb(' + bright + ',' + bright + ',' + bright + ')';
      ctx.beginPath();
      ctx.arc(px, py, 2 + (i % 3) * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderAsciiFrame(sourceEl, srcW, srcH, now) {
    const rect = el.canvasWrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const s = state.settings;
    const safeAspect = clamp(s.aspect, 0.35, 0.85, 0.54);
    const cols = Math.round(clamp(s.columns, 40, 200, 112));
    const rows = Math.max(14, Math.min(130, Math.round(cols * (srcH / srcW) * safeAspect)));

    if (sampleCanvas.width !== cols || sampleCanvas.height !== rows) {
      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
    }

    sampleCtx.fillStyle = '#000000';
    sampleCtx.fillRect(0, 0, cols, rows);
    sampleCtx.drawImage(sourceEl, 0, 0, cols, rows);
    const data = sampleCtx.getImageData(0, 0, cols, rows).data;

    updateLut();
    const charset = s.charset && s.charset.length >= 2 ? s.charset : DEFAULT_SETTINGS.charset;
    const maxIdx = charset.length - 1;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = Math.floor(rect.width);
    const vh = Math.floor(rect.height);
    const pw = Math.floor(vw * dpr);
    const ph = Math.floor(vh * dpr);

    if (el.asciiCanvas.width !== pw || el.asciiCanvas.height !== ph) {
      el.asciiCanvas.width = pw;
      el.asciiCanvas.height = ph;
    }

    const bg = s.mono && s.invert ? '#f2f3f5' : '#000000';
    const fg = s.invert ? '#0b0c0e' : '#f2f3f5';
    el.canvasWrap.style.backgroundColor = bg;

    outCtx.save();
    outCtx.scale(dpr, dpr);
    outCtx.fillStyle = bg;
    outCtx.fillRect(0, 0, vw, vh);

    const pad = 14;
    const availW = Math.max(80, vw - pad * 2);
    const availH = Math.max(60, vh - pad * 2);
    const cellW = Math.min(availW / cols, (availH / rows) * safeAspect);
    const cellH = cellW / safeAspect;
    const startX = (vw - cellW * cols) / 2;
    const startY = (vh - cellH * rows) / 2;
    const fontPx = Math.max(4.5, cellH * 0.96);

    outCtx.font = '500 ' + fontPx.toFixed(2) + 'px "JetBrains Mono", ui-monospace, monospace';
    outCtx.textBaseline = 'top';
    outCtx.textAlign = 'left';

    if (s.mono) {
      outCtx.fillStyle = fg;
      for (let y = 0; y < rows; y++) {
        let line = '';
        const rowOff = y * cols * 4;
        for (let x = 0; x < cols; x++) {
          const i = rowOff + x * 4;
          const lum = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) | 0;
          const mapped = state.lut[lum];
          line += charset[Math.round((mapped / 255) * maxIdx)];
        }
        outCtx.fillText(line, startX, startY + y * cellH);
      }
    } else {
      for (let y = 0; y < rows; y++) {
        const rowOff = y * cols * 4;
        const py = startY + y * cellH;
        for (let x = 0; x < cols; x++) {
          const i = rowOff + x * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = (r * 0.2126 + g * 0.7152 + b * 0.0722) | 0;
          const mapped = state.lut[lum];
          const ch = charset[Math.round((mapped / 255) * maxIdx)];
          if (ch !== ' ') {
            const boost = s.invert ? 1 : Math.min(1.4, 0.85 + mapped / 320);
            outCtx.fillStyle =
              'rgb(' +
              Math.min(255, Math.round(r * boost)) +
              ',' +
              Math.min(255, Math.round(g * boost)) +
              ',' +
              Math.min(255, Math.round(b * boost)) +
              ')';
            outCtx.fillText(ch, startX + x * cellW, py);
          }
        }
      }
    }

    outCtx.restore();

    if (now - state.lastGridReport > 400) {
      state.lastGridReport = now;
      el.gridReadout.textContent = cols + ' × ' + rows + ' · ' + (s.mono ? 'Mono' : 'RGB');
    }
  }

  function startRenderLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.lastNow = performance.now();

    function tick(now) {
      const dt = Math.min(0.1, (now - state.lastNow) / 1000);
      state.lastNow = now;

      if (state.videoUrl) {
        const v = el.sourceVideo;
        if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
          try {
            renderAsciiFrame(v, v.videoWidth, v.videoHeight, now);
          } catch (err) {
            if (err && err.name === 'SecurityError') {
              showError('This video blocks cross-origin canvas reading (CORS).');
              state.isPlaying = false;
              updatePlayUi();
            }
          }
        }
      } else {
        if (state.isPlaying) {
          state.demoTime += dt * state.settings.speed;
        }
        drawDemoScene(state.demoTime);
        renderAsciiFrame(el.demoCanvas, DEMO_WIDTH, DEMO_HEIGHT, now);
      }

      state.rafId = requestAnimationFrame(tick);
    }

    state.rafId = requestAnimationFrame(tick);
  }

  function hideOverlays() {
    el.autoplayOverlay.classList.add('hidden');
    el.loadingOverlay.classList.add('hidden');
    el.errorOverlay.classList.add('hidden');
  }

  function showError(msg) {
    el.loadingOverlay.classList.add('hidden');
    el.autoplayOverlay.classList.add('hidden');
    el.errorOverlayMsg.textContent = msg;
    el.errorOverlay.classList.remove('hidden');
  }

  function updatePlayUi() {
    el.playBtn.textContent = state.isPlaying ? 'Pause' : 'Play';
    el.playBtn.setAttribute('aria-label', state.isPlaying ? 'Pause' : 'Play');
  }

  function syncSettingsUi() {
    const s = state.settings;
    el.modeMono.classList.toggle('active', s.mono);
    el.modeRgb.classList.toggle('active', !s.mono);
    el.vModeMono.classList.toggle('active', s.mono);
    el.vModeRgb.classList.toggle('active', !s.mono);

    el.invertBtn.classList.toggle('active', s.invert);
    el.invertBtn.setAttribute('aria-pressed', String(s.invert));
    el.invertBtn.textContent = s.invert ? 'Inverted' : 'Invert';

    el.vInvertBtn.classList.toggle('active', s.invert);
    el.vInvertBtn.setAttribute('aria-pressed', String(s.invert));

    el.colsSlider.value = String(s.columns);
    el.colsVal.textContent = s.columns + ' cols';
    el.vCols.value = String(s.columns);
    el.vColsVal.textContent = String(s.columns);

    el.aspectSlider.value = s.aspect.toFixed(2);
    el.aspectVal.textContent = s.aspect.toFixed(2);
    el.vAspect.value = s.aspect.toFixed(2);
    el.vAspectVal.textContent = s.aspect.toFixed(2);

    el.contrastSlider.value = s.contrast.toFixed(2);
    el.contrastVal.textContent = s.contrast.toFixed(2);

    el.brightnessSlider.value = String(s.brightness);
    el.brightnessVal.textContent = (s.brightness > 0 ? '+' : '') + s.brightness;

    el.charsetInput.value = s.charset;
    el.presetRow.querySelectorAll('.chip-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.chars === s.charset);
    });

    el.transportSpeed.value = String(s.speed);
    el.sidebarSpeed.value = String(s.speed);
    el.vSpeed.value = String(s.speed);

    if (el.sourceVideo) {
      el.sourceVideo.playbackRate = s.speed;
    }

    if (state.shareUrl) {
      const updated = buildShareUrl(state.shareUrl);
      el.shareUrlText.textContent = updated;
      el.openLinkBtn.href = updated;
    }
  }

  function loadVideoStream(url, title) {
    hideOverlays();
    state.videoUrl = url;
    state.videoTitle = title || 'Video';

    el.scrubTrack.classList.remove('hidden');
    el.muteBtn.classList.remove('hidden');
    el.timecode.textContent = '00:00 / 00:00';
    el.loadingOverlay.classList.remove('hidden');

    const v = el.sourceVideo;
    v.loop = state.isLooping;
    v.muted = state.isMuted;
    v.playbackRate = state.settings.speed;
    v.src = url;
    v.load();
  }

  function playCurrentSource() {
    if (state.videoUrl) {
      const v = el.sourceVideo;
      if (v.ended) v.currentTime = 0;
      v.play()
        .then(function () {
          state.isPlaying = true;
          el.autoplayOverlay.classList.add('hidden');
          updatePlayUi();
        })
        .catch(function () {
          state.isPlaying = false;
          el.autoplayOverlay.classList.remove('hidden');
          updatePlayUi();
        });
      return;
    }
    state.isPlaying = true;
    updatePlayUi();
  }

  function togglePlay() {
    if (state.videoUrl) {
      if (el.sourceVideo.paused || el.sourceVideo.ended) {
        playCurrentSource();
      } else {
        el.sourceVideo.pause();
        state.isPlaying = false;
        updatePlayUi();
      }
      return;
    }
    state.isPlaying = !state.isPlaying;
    updatePlayUi();
  }

  function handleSelectedFile(file) {
    if (!file || !file.type.startsWith('video/')) {
      showFeedback('Please choose an MP4, WebM, MOV, or OGG video file.', true);
      return;
    }

    if (state.localBlobUrl) {
      URL.revokeObjectURL(state.localBlobUrl);
    }
    const blobUrl = URL.createObjectURL(file);
    state.localBlobUrl = blobUrl;
    state.selectedFile = file;
    state.shareUrl = '';

    el.pickFileLabel.textContent = file.name;
    el.fileMetaText.textContent = formatBytes(file.size) + ' · uploading…';
    el.demoSwitcher.classList.add('hidden');
    el.uploadShareBtn.classList.add('hidden');
    el.shareResult.classList.add('hidden');
    showFeedback('', false);

    loadVideoStream(blobUrl, file.name);
    uploadToCloudinary();
  }

  function showFeedback(msg, visible) {
    el.uploadFeedback.textContent = msg;
    el.uploadFeedback.classList.toggle('hidden', !visible);
  }

  // Direct Unsigned Video Upload to Cloudinary using hardcoded Cloud Name & Preset
  function uploadToCloudinary() {
    if (!state.selectedFile || state.isUploading) return;

    state.isUploading = true;
    showFeedback('', false);
    el.uploadShareBtn.classList.add('hidden');
    el.uploadShareBtn.disabled = true;
    el.progressWrap.classList.remove('hidden');
    el.progressBar.style.width = '4%';
    el.shareResult.classList.add('hidden');

    const endpoint =
      'https://api.cloudinary.com/v1_1/' +
      encodeURIComponent(CLOUDINARY_CLOUD_NAME) +
      '/video/upload';
    const formData = new FormData();
    formData.append('file', state.selectedFile);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);

    xhr.upload.onprogress = function (e) {
      if (e.lengthComputable) {
        const pct = Math.min(96, Math.round((e.loaded / e.total) * 100));
        el.progressBar.style.width = pct + '%';
        el.fileMetaText.textContent =
          formatBytes(state.selectedFile.size) + ' · uploading ' + pct + '%';
      }
    };

    xhr.onload = function () {
      state.isUploading = false;
      el.uploadShareBtn.disabled = false;
      el.progressWrap.classList.add('hidden');

      let json = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch (_) {
        json = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && json && isSafeVideoUrl(json.secure_url)) {
        state.shareUrl = json.secure_url;
        const fullShareUrl = buildShareUrl(json.secure_url);
        el.fileMetaText.textContent = formatBytes(state.selectedFile.size) + ' · uploaded';
        el.shareUrlText.textContent = fullShareUrl;
        el.openLinkBtn.href = fullShareUrl;
        el.shareResult.classList.remove('hidden');
        copyToClipboard(fullShareUrl, 'Share link ready and copied.');
        return;
      }

      el.fileMetaText.textContent = formatBytes(state.selectedFile.size) + ' · upload failed';
      el.uploadShareBtn.classList.remove('hidden');
      const apiMsg =
        (json && json.error && json.error.message) ||
        'Cloudinary upload failed (HTTP ' + xhr.status + '). Verify the unsigned preset is active.';
      showFeedback(apiMsg, true);
    };

    xhr.onerror = function () {
      state.isUploading = false;
      el.uploadShareBtn.disabled = false;
      el.progressWrap.classList.add('hidden');
      el.fileMetaText.textContent = formatBytes(state.selectedFile.size) + ' · upload failed';
      el.uploadShareBtn.classList.remove('hidden');
      showFeedback('Network error while uploading to Cloudinary. Click Retry Upload.', true);
    };

    xhr.send(formData);
  }

  function bindEvents() {
    // Source Video Element Events
    el.sourceVideo.addEventListener('loadedmetadata', function () {
      el.loadingOverlay.classList.add('hidden');
      const d = Number.isFinite(el.sourceVideo.duration) ? el.sourceVideo.duration : 0;
      el.scrubInput.max = String(d || 1);
      el.timecode.textContent = formatTime(0) + ' / ' + formatTime(d);
      el.sourceVideo.playbackRate = state.settings.speed;
      playCurrentSource();
    });

    el.sourceVideo.addEventListener('timeupdate', function () {
      const t = el.sourceVideo.currentTime || 0;
      const d = Number.isFinite(el.sourceVideo.duration) ? el.sourceVideo.duration : 0;
      el.scrubInput.value = String(t);
      el.scrubFill.style.width = d > 0 ? Math.min(100, (t / d) * 100) + '%' : '0%';
      el.timecode.textContent = formatTime(t) + ' / ' + formatTime(d);
    });

    el.sourceVideo.addEventListener('play', function () {
      state.isPlaying = true;
      el.autoplayOverlay.classList.add('hidden');
      updatePlayUi();
    });

    el.sourceVideo.addEventListener('pause', function () {
      state.isPlaying = false;
      updatePlayUi();
    });

    el.sourceVideo.addEventListener('error', function () {
      showError('Unable to play this video. Verify the link is a valid MP4/WebM stream with CORS enabled.');
    });

    // Transport Controls
    el.canvasWrap.addEventListener('click', function () {
      if (el.autoplayOverlay.classList.contains('hidden')) togglePlay();
    });
    el.overlayPlayBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      playCurrentSource();
    });
    el.playBtn.addEventListener('click', togglePlay);
    el.restartBtn.addEventListener('click', function () {
      if (state.videoUrl) {
        el.sourceVideo.currentTime = 0;
        playCurrentSource();
      } else {
        state.demoTime = 0;
        state.isPlaying = true;
        updatePlayUi();
      }
    });
    el.loopBtn.addEventListener('click', function () {
      state.isLooping = !state.isLooping;
      el.sourceVideo.loop = state.isLooping;
      el.loopBtn.classList.toggle('active', state.isLooping);
      el.loopBtn.setAttribute('aria-pressed', String(state.isLooping));
    });
    el.muteBtn.addEventListener('click', function () {
      state.isMuted = !state.isMuted;
      el.sourceVideo.muted = state.isMuted;
      el.muteBtn.textContent = state.isMuted ? 'Unmute' : 'Mute';
      el.muteBtn.setAttribute('aria-label', state.isMuted ? 'Unmute audio' : 'Mute audio');
    });
    el.scrubInput.addEventListener('input', function () {
      if (state.videoUrl) {
        el.sourceVideo.currentTime = Number(el.scrubInput.value);
      }
    });
    el.fullscreenBtn.addEventListener('click', function () {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {});
      } else if (el.stageColumn.requestFullscreen) {
        el.stageColumn.requestFullscreen().catch(function () {});
      }
    });
    document.addEventListener('fullscreenchange', function () {
      el.fullscreenBtn.textContent = document.fullscreenElement ? 'Exit Full' : 'Fullscreen';
    });

    // File Upload & Drag-and-Drop
    el.headerUploadBtn.addEventListener('click', function () {
      el.fileInput.click();
    });
    el.pickFileBtn.addEventListener('click', function () {
      el.fileInput.click();
    });
    el.fileInput.addEventListener('change', function () {
      if (el.fileInput.files && el.fileInput.files[0]) {
        handleSelectedFile(el.fileInput.files[0]);
      }
      el.fileInput.value = '';
    });

    el.canvasWrap.addEventListener('dragover', function (e) {
      if (state.viewerMode) return;
      e.preventDefault();
      el.dropOverlay.classList.remove('hidden');
    });
    el.canvasWrap.addEventListener('dragleave', function (e) {
      if (e.target === el.dropOverlay || e.target === el.canvasWrap) {
        el.dropOverlay.classList.add('hidden');
      }
    });
    el.canvasWrap.addEventListener('drop', function (e) {
      if (state.viewerMode) return;
      e.preventDefault();
      el.dropOverlay.classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleSelectedFile(e.dataTransfer.files[0]);
      }
    });

    // Retry Upload & Copy Share Link
    el.uploadShareBtn.addEventListener('click', uploadToCloudinary);
    el.copyLinkBtn.addEventListener('click', function () {
      if (state.shareUrl) {
        copyToClipboard(buildShareUrl(state.shareUrl), 'Share link copied.');
      }
    });

    // Demo Switcher
    el.demoSwitcher.addEventListener('click', function (e) {
      const btn = e.target.closest('.text-tab');
      if (!btn || !btn.dataset.demo) return;
      state.demoScene = btn.dataset.demo;
      el.demoSwitcher.querySelectorAll('.text-tab').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      el.timecode.textContent = 'Demo · ' + btn.textContent;
    });

    // ASCII Controls (Creator)
    el.modeMono.addEventListener('click', function () {
      state.settings.mono = true;
      syncSettingsUi();
    });
    el.modeRgb.addEventListener('click', function () {
      state.settings.mono = false;
      syncSettingsUi();
    });
    el.invertBtn.addEventListener('click', function () {
      state.settings.invert = !state.settings.invert;
      syncSettingsUi();
    });
    el.colsSlider.addEventListener('input', function () {
      state.settings.columns = Number(el.colsSlider.value);
      syncSettingsUi();
    });
    el.aspectSlider.addEventListener('input', function () {
      state.settings.aspect = Number(el.aspectSlider.value);
      syncSettingsUi();
    });
    el.contrastSlider.addEventListener('input', function () {
      state.settings.contrast = Number(el.contrastSlider.value);
      syncSettingsUi();
    });
    el.brightnessSlider.addEventListener('input', function () {
      state.settings.brightness = Number(el.brightnessSlider.value);
      syncSettingsUi();
    });
    el.charsetInput.addEventListener('input', function () {
      state.settings.charset = el.charsetInput.value;
      syncSettingsUi();
    });
    el.presetRow.addEventListener('click', function (e) {
      const btn = e.target.closest('.chip-btn');
      if (!btn || !btn.dataset.chars) return;
      state.settings.charset = btn.dataset.chars;
      syncSettingsUi();
    });
    el.resetBtn.addEventListener('click', function () {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
      syncSettingsUi();
    });

    // Speed selectors kept in sync
    function onSpeedChange(val) {
      state.settings.speed = Number(val);
      syncSettingsUi();
    }
    el.transportSpeed.addEventListener('change', function () {
      onSpeedChange(el.transportSpeed.value);
    });
    el.sidebarSpeed.addEventListener('change', function () {
      onSpeedChange(el.sidebarSpeed.value);
    });

    // Viewer Controls
    el.viewerAdjustBtn.addEventListener('click', function () {
      const isHidden = el.viewerDrawer.classList.toggle('hidden');
      el.viewerAdjustBtn.setAttribute('aria-expanded', String(!isHidden));
    });
    el.viewerCopyBtn.addEventListener('click', function () {
      if (state.videoUrl) {
        copyToClipboard(buildShareUrl(state.videoUrl), 'Share link copied.');
      }
    });
    el.vModeMono.addEventListener('click', function () {
      state.settings.mono = true;
      syncSettingsUi();
    });
    el.vModeRgb.addEventListener('click', function () {
      state.settings.mono = false;
      syncSettingsUi();
    });
    el.vInvertBtn.addEventListener('click', function () {
      state.settings.invert = !state.settings.invert;
      syncSettingsUi();
    });
    el.vCols.addEventListener('input', function () {
      state.settings.columns = Number(el.vCols.value);
      syncSettingsUi();
    });
    el.vAspect.addEventListener('input', function () {
      state.settings.aspect = Number(el.vAspect.value);
      syncSettingsUi();
    });
    el.vSpeed.addEventListener('change', function () {
      onSpeedChange(el.vSpeed.value);
    });

    window.addEventListener('beforeunload', function () {
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (state.localBlobUrl) URL.revokeObjectURL(state.localBlobUrl);
    });
  }

  function init() {
    parseShareParams();
    syncSettingsUi();
    bindEvents();

    if (state.viewerMode && state.videoUrl) {
      el.creatorHeader.classList.add('hidden');
      el.viewerHeader.classList.remove('hidden');
      el.sidebar.classList.add('hidden');
      el.workspace.classList.add('viewer-mode');
      el.viewerVideoName.textContent = state.videoTitle;
      loadVideoStream(state.videoUrl, state.videoTitle);
    }

    startRenderLoop();
  }

  init();
})();
