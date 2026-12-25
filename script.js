(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const DEMO_WIDTH = 480;
  const DEMO_HEIGHT = 270;

  const COLOR_MODE_LABELS = {
    mono: 'Mono',
    rgb: 'RGB',
    sepia: 'Sepia',
    warm: 'Warm',
    cool: 'Cool',
    amber: 'Amber',
    phosphor: 'Green',
    duotone: 'Duotone',
    posterize: 'Posterize',
  };

  const SOLID_PALETTES = {
    mono: {bg: '#000000', fg: '#f2f3f5', invBg: '#f2f3f5', invFg: '#0b0c0e'},
    sepia: {bg: '#100c08', fg: '#d8b78c', invBg: '#ebd9be', invFg: '#2c1f12'},
    warm: {bg: '#110a07', fg: '#f2bc88', invBg: '#f6dfc7', invFg: '#331c11'},
    cool: {bg: '#070c12', fg: '#a9cff2', invBg: '#d8e9f8', invFg: '#102235'},
    amber: {bg: '#0c0905', fg: '#f0b144', invBg: '#f5dfb1', invFg: '#2b1b04'},
    phosphor: {bg: '#060c08', fg: '#68d391', invBg: '#d4f2df', invFg: '#0a2916'},
  };

  const DEFAULT_SETTINGS = {
    columns: 112,
    charset: ' .:;i!+*oxOX#%MW@',
    colorMode: 'mono',
    invert: false,
    aspect: 0.54,
    speed: 1,
    contrast: 1.15,
    brightness: 0,
  };

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    videoUrl: null,
    localBlobUrl: null,
    sourceName: 'knot',
    demoScene: 'knot',
    demoTime: 0,
    isPlaying: true,
    isLooping: true,
    isMuted: true,
    isRecording: false,
    recorder: null,
    recordedChunks: [],
    recordMime: 'video/mp4',
    recordExt: 'mp4',
    recordStartedAt: 0,
    recordTimerId: 0,
    wasLoopingBeforeRecord: true,
    lastLutKey: '',
    lut: new Uint8ClampedArray(256),
    rafId: 0,
    lastNow: 0,
    lastGridReport: 0,
  };

  const el = {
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
    exportFormatHint: document.getElementById('export-format-hint'),
    exportPngBtn: document.getElementById('export-png-btn'),
    exportVideoBtn: document.getElementById('export-video-btn'),
    recordProgressWrap: document.getElementById('record-progress-wrap'),
    recordProgressBar: document.getElementById('record-progress-bar'),
    exportStatus: document.getElementById('export-status'),
    modeGrid: document.getElementById('mode-grid'),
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
    toast: document.getElementById('toast'),
  };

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
    }, 3000);
  }

  function showExportStatus(msg, visible) {
    el.exportStatus.textContent = msg;
    el.exportStatus.classList.toggle('hidden', !visible);
  }

  function sanitizeFileName(raw) {
    const base = String(raw || 'glyphstream')
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return base || 'glyphstream';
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

  function triggerDownloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 2000);
  }

  // Pick native MP4 MediaRecorder MIME when supported, otherwise fall back honestly to WebM
  function detectRecorderFormat() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
      return {mime: '', ext: 'mp4', supported: false, isMp4: false};
    }

    const mp4Candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ];
    for (let i = 0; i < mp4Candidates.length; i++) {
      if (MediaRecorder.isTypeSupported(mp4Candidates[i])) {
        return {mime: mp4Candidates[i], ext: 'mp4', supported: true, isMp4: true};
      }
    }

    const webmCandidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    for (let j = 0; j < webmCandidates.length; j++) {
      if (MediaRecorder.isTypeSupported(webmCandidates[j])) {
        return {mime: webmCandidates[j], ext: 'webm', supported: true, isMp4: false};
      }
    }

    return {mime: '', ext: 'webm', supported: true, isMp4: false};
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

  // Procedural Demo Animations (subtle color variation showcases RGB/Duotone/Posterize instantly)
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
        pts.push({x: x1 * scale, y: y2 * scale, z: z2, phase: i / steps});
      }

      pts.sort(function (a, b) {
        return a.z - b.z;
      });

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const depth = Math.max(0, Math.min(1, (pt.z + 3.1) / 6.2));
        const radius = 10 + depth * 18;
        const light = 0.2 + Math.pow(depth, 1.25) * 0.8;
        const rCol = Math.round((190 + 65 * Math.sin(pt.phase * Math.PI * 2 + t)) * light);
        const gCol = Math.round((175 + 75 * Math.cos(pt.phase * Math.PI * 2 + 1)) * light);
        const bCol = Math.round((205 + 50 * Math.sin(pt.phase * Math.PI * 2 + 2.5)) * light);

        const g = ctx.createRadialGradient(
          pt.x - radius * 0.25,
          pt.y - radius * 0.25,
          radius * 0.1,
          pt.x,
          pt.y,
          radius,
        );
        g.addColorStop(0, 'rgb(' + Math.min(255, rCol + 40) + ',' + Math.min(255, gCol + 40) + ',' + Math.min(255, bCol + 40) + ')');
        g.addColorStop(0.65, 'rgb(' + rCol + ',' + gCol + ',' + bCol + ')');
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
        const rr = Math.round(lum * (0.6 + 0.4 * depth));
        const gg = Math.round(lum * 0.85);
        const bb = Math.round(lum * (1 - 0.35 * depth));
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
        ctx.strokeStyle = 'rgb(' + rr + ',' + gg + ',' + bb + ')';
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
    corona.addColorStop(0, '#fff4d6');
    corona.addColorStop(0.28, '#e8a85a');
    corona.addColorStop(0.6, '#543528');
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
      ctx.fillStyle = 'rgb(' + bright + ',' + Math.round(bright * 0.88) + ',' + Math.round(bright * 0.72) + ')';
      ctx.beginPath();
      ctx.arc(px, py, 2 + (i % 3) * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function getBackgroundForMode(mode, invert) {
    if (SOLID_PALETTES[mode]) {
      return invert ? SOLID_PALETTES[mode].invBg : SOLID_PALETTES[mode].bg;
    }
    if (mode === 'duotone') {
      return invert ? '#f2d9a2' : '#0f1633';
    }
    if (mode === 'posterize') {
      return invert ? '#f0f1f4' : '#07080a';
    }
    return '#000000';
  }

  function duotoneColor(t, invert) {
    const u = Math.max(0, Math.min(1, t));
    // Deep indigo shadows -> warm champagne highlights
    const r0 = invert ? 242 : 42;
    const g0 = invert ? 214 : 60;
    const b0 = invert ? 156 : 138;
    const r1 = invert ? 30 : 246;
    const g1 = invert ? 42 : 216;
    const b1 = invert ? 105 : 158;
    const r = Math.round(r0 + (r1 - r0) * u);
    const g = Math.round(g0 + (g1 - g0) * u);
    const b = Math.round(b0 + (b1 - b0) * u);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function posterizeChannel(v) {
    // Crisp 4-level quantization
    if (v < 64) return 32;
    if (v < 128) return 104;
    if (v < 192) return 178;
    return 248;
  }

  function renderAsciiFrame(sourceEl, srcW, srcH, now) {
    const rect = el.canvasWrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const s = state.settings;
    const mode = s.colorMode;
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

    // Avoid resizing canvas while MediaRecorder is actively capturing frames
    if (!state.isRecording && (el.asciiCanvas.width !== pw || el.asciiCanvas.height !== ph)) {
      el.asciiCanvas.width = pw;
      el.asciiCanvas.height = ph;
    }

    const drawW = el.asciiCanvas.width / dpr;
    const drawH = el.asciiCanvas.height / dpr;
    const bg = getBackgroundForMode(mode, s.invert);
    el.canvasWrap.style.backgroundColor = bg;

    outCtx.save();
    outCtx.scale(dpr, dpr);
    outCtx.fillStyle = bg;
    outCtx.fillRect(0, 0, drawW, drawH);

    const pad = 14;
    const availW = Math.max(80, drawW - pad * 2);
    const availH = Math.max(60, drawH - pad * 2);
    const cellW = Math.min(availW / cols, (availH / rows) * safeAspect);
    const cellH = cellW / safeAspect;
    const startX = (drawW - cellW * cols) / 2;
    const startY = (drawH - cellH * rows) / 2;
    const fontPx = Math.max(4.5, cellH * 0.96);

    outCtx.font = '500 ' + fontPx.toFixed(2) + 'px "JetBrains Mono", ui-monospace, monospace';
    outCtx.textBaseline = 'top';
    outCtx.textAlign = 'left';

    const solid = SOLID_PALETTES[mode];
    if (solid) {
      outCtx.fillStyle = s.invert ? solid.invFg : solid.fg;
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
    } else if (mode === 'duotone') {
      // Pre-bucket into 8 tonal steps for crisp fast rendering
      const bucketColors = new Array(8);
      for (let k = 0; k < 8; k++) {
        bucketColors[k] = duotoneColor(k / 7, s.invert);
      }
      for (let y = 0; y < rows; y++) {
        const rowOff = y * cols * 4;
        const py = startY + y * cellH;
        for (let x = 0; x < cols; x++) {
          const i = rowOff + x * 4;
          const lum = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) | 0;
          const mapped = state.lut[lum];
          const ch = charset[Math.round((mapped / 255) * maxIdx)];
          if (ch !== ' ') {
            outCtx.fillStyle = bucketColors[Math.min(7, mapped >> 5)];
            outCtx.fillText(ch, startX + x * cellW, py);
          }
        }
      }
    } else if (mode === 'posterize') {
      for (let y = 0; y < rows; y++) {
        const rowOff = y * cols * 4;
        const py = startY + y * cellH;
        for (let x = 0; x < cols; x++) {
          const i = rowOff + x * 4;
          const r = s.invert ? 255 - data[i] : data[i];
          const g = s.invert ? 255 - data[i + 1] : data[i + 1];
          const b = s.invert ? 255 - data[i + 2] : data[i + 2];
          const lum = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) | 0;
          const mapped = state.lut[lum];
          const qLum = posterizeChannel(mapped);
          const ch = charset[Math.round((qLum / 255) * maxIdx)];
          if (ch !== ' ') {
            outCtx.fillStyle =
              'rgb(' +
              posterizeChannel(r) +
              ',' +
              posterizeChannel(g) +
              ',' +
              posterizeChannel(b) +
              ')';
            outCtx.fillText(ch, startX + x * cellW, py);
          }
        }
      }
    } else {
      // RGB true-color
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
      el.gridReadout.textContent =
        cols + ' × ' + rows + ' · ' + (COLOR_MODE_LABELS[mode] || 'Mono');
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
              showError('Unable to read pixels from this video.');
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
    el.modeGrid.querySelectorAll('.mode-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.mode === s.colorMode);
    });

    el.invertBtn.classList.toggle('active', s.invert);
    el.invertBtn.setAttribute('aria-pressed', String(s.invert));
    el.invertBtn.textContent = s.invert ? 'Inverted' : 'Invert';

    el.colsSlider.value = String(s.columns);
    el.colsVal.textContent = s.columns + ' cols';

    el.aspectSlider.value = s.aspect.toFixed(2);
    el.aspectVal.textContent = s.aspect.toFixed(2);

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

    if (el.sourceVideo) {
      el.sourceVideo.playbackRate = s.speed;
    }
  }

  function loadVideoStream(url, title) {
    if (state.isRecording) stopVideoExport();
    hideOverlays();
    state.videoUrl = url;
    state.sourceName = sanitizeFileName(title);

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
      showToast('Please select an MP4, WebM, MOV, or OGG video.');
      return;
    }
    if (state.localBlobUrl) {
      URL.revokeObjectURL(state.localBlobUrl);
    }
    const blobUrl = URL.createObjectURL(file);
    state.localBlobUrl = blobUrl;

    el.pickFileLabel.textContent = file.name;
    el.fileMetaText.textContent = formatBytes(file.size) + ' · loaded locally';
    el.demoSwitcher.classList.add('hidden');
    loadVideoStream(blobUrl, file.name);
  }

  // Client-side PNG frame snapshot export
  function exportCurrentFramePng() {
    const canvas = el.asciiCanvas;
    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      showToast('No frame available to export yet.');
      return;
    }
    const fileName = state.sourceName + '-ascii-' + state.settings.colorMode + '.png';
    canvas.toBlob(
      function (blob) {
        if (!blob) {
          showToast('Could not generate PNG image.');
          return;
        }
        triggerDownloadBlob(blob, fileName);
        showToast('Saved ' + fileName);
      },
      'image/png',
    );
  }

  function updateExportButtonLabel() {
    const fmt = detectRecorderFormat();
    if (!fmt.supported) {
      el.exportFormatHint.textContent = 'PNG only in this browser';
      el.exportVideoBtn.textContent = 'Export Video';
      el.exportVideoBtn.disabled = true;
      return;
    }
    el.exportFormatHint.textContent = fmt.isMp4 ? 'PNG & MP4' : 'PNG & WebM';
    if (state.isRecording) {
      el.exportVideoBtn.textContent = 'Stop & Save';
      el.exportVideoBtn.classList.add('recording');
    } else {
      el.exportVideoBtn.textContent = fmt.isMp4 ? 'Export MP4' : 'Export Video';
      el.exportVideoBtn.classList.remove('recording');
    }
  }

  function stopVideoExport() {
    if (!state.recorder || state.recorder.state === 'inactive') {
      state.isRecording = false;
      clearInterval(state.recordTimerId);
      el.recordProgressWrap.classList.add('hidden');
      updateExportButtonLabel();
      return;
    }
    try {
      state.recorder.stop();
    } catch (_) {
      state.isRecording = false;
      clearInterval(state.recordTimerId);
      el.recordProgressWrap.classList.add('hidden');
      updateExportButtonLabel();
    }
  }

  // Client-side MP4 (or native WebM fallback) recording directly from the ASCII canvas
  function toggleVideoExport() {
    if (state.isRecording) {
      stopVideoExport();
      return;
    }

    const fmt = detectRecorderFormat();
    if (!fmt.supported || typeof el.asciiCanvas.captureStream !== 'function') {
      showExportStatus('Your browser does not support in-browser canvas video recording.', true);
      return;
    }

    const canvasStream = el.asciiCanvas.captureStream(30);
    const tracks = canvasStream.getVideoTracks().slice();

    // Include original video audio when available and browser supports captureStream
    if (state.videoUrl && typeof el.sourceVideo.captureStream === 'function') {
      try {
        const mediaStream = el.sourceVideo.captureStream();
        const audioTracks = mediaStream.getAudioTracks();
        for (let i = 0; i < audioTracks.length; i++) {
          tracks.push(audioTracks[i]);
        }
      } catch (_) {
        // Proceed with video-only recording
      }
    }

    const combined = new MediaStream(tracks);
    const options = fmt.mime
      ? {mimeType: fmt.mime, videoBitsPerSecond: 4500000}
      : {videoBitsPerSecond: 4500000};

    let recorder;
    try {
      recorder = new MediaRecorder(combined, options);
    } catch (_) {
      try {
        recorder = new MediaRecorder(combined);
      } catch (err) {
        showExportStatus('Unable to start recording: ' + (err.message || 'Unsupported format.'), true);
        return;
      }
    }

    state.recorder = recorder;
    state.recordedChunks = [];
    state.recordMime = recorder.mimeType || fmt.mime || 'video/webm';
    state.recordExt = state.recordMime.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
    state.isRecording = true;
    state.recordStartedAt = Date.now();
    state.wasLoopingBeforeRecord = state.isLooping;

    recorder.ondataavailable = function (event) {
      if (event.data && event.data.size > 0) {
        state.recordedChunks.push(event.data);
      }
    };

    recorder.onstop = function () {
      clearInterval(state.recordTimerId);
      state.isRecording = false;
      el.recordProgressWrap.classList.add('hidden');
      el.recordProgressBar.style.width = '0%';
      el.sourceVideo.loop = state.wasLoopingBeforeRecord;
      state.isLooping = state.wasLoopingBeforeRecord;
      el.loopBtn.classList.toggle('active', state.isLooping);
      el.loopBtn.setAttribute('aria-pressed', String(state.isLooping));
      updateExportButtonLabel();

      if (state.recordedChunks.length > 0) {
        const blob = new Blob(state.recordedChunks, {type: state.recordMime});
        const fileName =
          state.sourceName + '-ascii-' + state.settings.colorMode + '.' + state.recordExt;
        triggerDownloadBlob(blob, fileName);
        showExportStatus(
          state.recordExt === 'mp4'
            ? 'Downloaded ' + fileName
            : 'Saved ' + fileName + ' (your browser records WebM directly instead of MP4).',
          true,
        );
        showToast('Saved ' + fileName);
      }
      state.recordedChunks = [];
      state.recorder = null;
    };

    recorder.onerror = function () {
      showExportStatus('Recording stopped due to a browser error.', true);
      stopVideoExport();
    };

    // For uploaded videos, restart from 00:00 and auto-stop cleanly when video finishes
    if (state.videoUrl) {
      el.sourceVideo.loop = false;
      state.isLooping = false;
      el.loopBtn.classList.remove('active');
      el.loopBtn.setAttribute('aria-pressed', 'false');
      el.sourceVideo.currentTime = 0;
      playCurrentSource();
    } else {
      state.isPlaying = true;
      updatePlayUi();
    }

    recorder.start(200);
    el.recordProgressWrap.classList.remove('hidden');
    el.recordProgressBar.style.width = state.videoUrl ? '0%' : '100%';
    updateExportButtonLabel();
    showExportStatus(
      state.videoUrl
        ? 'Recording full video… click Stop & Save anytime.'
        : 'Recording demo… 00:00 (click Stop & Save to download).',
      true,
    );

    state.recordTimerId = setInterval(function () {
      if (!state.isRecording) return;
      if (state.videoUrl && Number.isFinite(el.sourceVideo.duration) && el.sourceVideo.duration > 0) {
        const pct = Math.min(100, (el.sourceVideo.currentTime / el.sourceVideo.duration) * 100);
        el.recordProgressBar.style.width = pct.toFixed(1) + '%';
        showExportStatus(
          'Recording ' +
            formatTime(el.sourceVideo.currentTime) +
            ' / ' +
            formatTime(el.sourceVideo.duration) +
            (state.recordExt === 'mp4' ? ' (MP4)' : ' (WebM)'),
          true,
        );
      } else {
        const elapsed = (Date.now() - state.recordStartedAt) / 1000;
        showExportStatus(
          'Recording ' +
            formatTime(elapsed) +
            (state.recordExt === 'mp4' ? ' (MP4)' : ' (WebM)') +
            ' — click Stop & Save to download.',
          true,
        );
      }
    }, 250);
  }

  function bindEvents() {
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

    el.sourceVideo.addEventListener('ended', function () {
      if (state.isRecording) {
        stopVideoExport();
      } else if (!state.isLooping) {
        state.isPlaying = false;
        updatePlayUi();
      }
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
      showError('Unable to play this video. Try an MP4 (H.264) or WebM file.');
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
      e.preventDefault();
      el.dropOverlay.classList.remove('hidden');
    });
    el.canvasWrap.addEventListener('dragleave', function (e) {
      if (e.target === el.dropOverlay || e.target === el.canvasWrap) {
        el.dropOverlay.classList.add('hidden');
      }
    });
    el.canvasWrap.addEventListener('drop', function (e) {
      e.preventDefault();
      el.dropOverlay.classList.add('hidden');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleSelectedFile(e.dataTransfer.files[0]);
      }
    });

    // Demo Switcher
    el.demoSwitcher.addEventListener('click', function (e) {
      const btn = e.target.closest('.text-tab');
      if (!btn || !btn.dataset.demo) return;
      state.demoScene = btn.dataset.demo;
      state.sourceName = btn.dataset.demo;
      el.demoSwitcher.querySelectorAll('.text-tab').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      el.timecode.textContent = 'Demo · ' + btn.textContent;
    });

    // Export Buttons
    el.exportPngBtn.addEventListener('click', exportCurrentFramePng);
    el.exportVideoBtn.addEventListener('click', toggleVideoExport);

    // Extended Color Mode Filter Grid
    el.modeGrid.addEventListener('click', function (e) {
      const btn = e.target.closest('.mode-btn');
      if (!btn || !btn.dataset.mode) return;
      state.settings.colorMode = btn.dataset.mode;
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

    window.addEventListener('beforeunload', function () {
      clearInterval(state.recordTimerId);
      if (state.rafId) cancelAnimationFrame(state.rafId);
      if (state.recorder && state.recorder.state !== 'inactive') {
        try {
          state.recorder.stop();
        } catch (_) {}
      }
      if (state.localBlobUrl) URL.revokeObjectURL(state.localBlobUrl);
    });
  }

  function init() {
    updateExportButtonLabel();
    syncSettingsUi();
    bindEvents();
    startRenderLoop();
  }

  init();
})();
