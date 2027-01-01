/* RoomCurve - new, simple interface (English): 3 pages = Setup, Measure, Correction.
   Uses only the local engine (cabina.engine) and local files. No network at all. */
(() => {
  'use strict';
  const DSP = window.CinemaDSP, CAL = window.CinemaCal, Core = window.UJCore;
  const X = window.cabina || {
    engine: () => Promise.resolve(false), loadBlob: async () => null, saveBlob: async () => true,
    on: () => {}, openText: async () => null, saveText: async () => null, appInfo: async () => ({ version: '3.26.0' }), log: () => true
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const nfmt = (v, d = 1) => (+v || 0).toFixed(d);
  const sgn = (v, d = 1) => { v = +v || 0; return (v > 0 ? '+' : '') + v.toFixed(d); };
  const BASE_GAIN = 0.08;   // sweep level used without automatic levels

  /* ---------- light / dark mode (kept in localStorage rc-theme) ---------- */
  const rootEl = document.documentElement;
  let theme = 'light';
  try { theme = localStorage.getItem('rc-theme') || 'light'; } catch (e) {}
  if (theme !== 'dark') theme = 'light';
  function applyTheme(v) {
    theme = v === 'dark' ? 'dark' : 'light';
    rootEl.classList.toggle('dark', theme === 'dark');
    rootEl.style.colorScheme = theme;
    paintThemeBtn();
  }
  function paintThemeBtn() {
    const b = $('#btnTheme'); if (!b) return;
    b.textContent = theme === 'dark' ? '☀ Light' : '☾ Dark';
    b.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    b.setAttribute('aria-label', b.title);
  }
  applyTheme(theme);

  const FTYPES = [
    ['peaking', 'Peak'], ['lowshelf', 'Low shelf'], ['highshelf', 'High shelf'],
    ['highpass', 'High-pass'], ['lowpass', 'Low-pass'], ['notch', 'Notch']
  ];

  function defaultCfg() {
    return {
      setup: { in: '', inName: '', out: '', outName: '', ac3: false },
      vol: 0, mute: false, profile: 'film', upmixMusic: false,
      mic: { deviceId: '', label: '', calName: '', calPts: null },
      curve: 'home', meas: null, preset: null, corrOn: true,
      tone: { bass: 0, speech: 0 }, bm: { on: true, gain: 0 },
      room: Core.normRoom(), spk: Core.normSpk(),
      layout: Core.defaultLayout(), point: 'chair-0', levels: null, measures: {}
    };
  }
  const C = defaultCfg();
  const eng = { ready: false, running: false, devs: [], asio: [], status: null, err: '' };
  let tab = 'setup';
  let mics = [];
  let dirty = false;
  let measuring = false, measCancel = false, measIdx = -1, measProgress = 0;
  let leveling = false, levelMsg = '';
  let toastT = null, saveT = null, pushT = null;
  let drag = null;

  /* ---------- toast and saving ---------- */
  function toast(msg, bad) {
    const t = $('#toast'); if (!t) return;
    t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : '');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), bad ? 6000 : 3200);
  }
  function saveCfg() {
    clearTimeout(saveT);
    saveT = setTimeout(() => { try { X.saveBlob('uj-config.json', JSON.stringify(C)); } catch (e) {} }, 200);
  }

  const validMeas = m => !!(m && m.ch && Core.CH.every(k => m.ch[k] && Array.isArray(m.ch[k].mag)));
  const pointList = () => Core.layoutPoints(C.layout, C.room);
  const activePoint = () => pointList().find(p => p.id === C.point) || pointList()[0];
  const layoutName = () => Core.layoutOf(C.layout.type).name;
  const placeInfo = (n, total) => ({ type: C.layout.type, name: layoutName(), dist: Core.placeDist(C.layout.y, C.room), points: n, total });

  /* Combined room response of all measured seats of the current layout, and the correction from it. */
  function recompute() {
    const pts = pointList();
    const ms = pts.map(p => C.measures[p.id]).filter(validMeas);
    C.meas = Core.combineMeasures(ms);
    if (C.meas) {
      C.meas.place = placeInfo(ms.length, pts.length);
      C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs);
    }
    return C.meas;
  }

  /* Load settings from any object (start-up, import). Every field is repaired safely. */
  function applyCfg(raw) {
    const d = defaultCfg();
    const o = raw && typeof raw === 'object' ? raw : {};
    const setup = Object.assign({}, d.setup, o.setup && typeof o.setup === 'object' ? o.setup : {});
    setup.ac3 = !!setup.ac3;
    const mic = Object.assign({}, d.mic, o.mic && typeof o.mic === 'object' ? o.mic : {});
    if (mic.calPts && !Array.isArray(mic.calPts)) mic.calPts = null;
    if (Array.isArray(mic.calPts)) {
      mic.calPts = mic.calPts.filter(p => Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1])).slice(0, 8000);
      if (!mic.calPts.length) mic.calPts = null;
    }
    // room size and speaker positions (metres); old files get the default room
    const room = Core.normRoom(o.room);
    const spk = Core.normSpk(o.spk, room);
    // layout + measurements (new format: layout/point/measures by seat; old format: places array)
    const measures = {};
    let layout;
    const hasLayout = o.layout && typeof o.layout === 'object' && Core.LAYOUTS.some(l => l.key === o.layout.type);
    if (hasLayout) {
      layout = Core.normLayout(o.layout, room);
      if (o.measures && typeof o.measures === 'object') {
        for (const k of Object.keys(o.measures)) if (validMeas(o.measures[k])) measures[k] = o.measures[k];
      }
    } else if (Array.isArray(o.places) && o.places.length) {
      // old version: free places -> one layout (type of the active place), old measurements mapped seat by seat
      const act = o.places.find(p => p && p.id === o.place) || o.places[0];
      const okType = act && Core.LAYOUTS.some(l => l.key === act.type);
      layout = Core.normLayout({ type: okType ? act.type : 'chair', x: act ? act.x : undefined, y: act ? act.y : undefined }, room);
      const pts = Core.layoutPoints(layout, room);
      const olds = o.places.filter(p => p && p.type === layout.type).sort((a, b) => (+a.x || 0) - (+b.x || 0));
      pts.forEach((pt, i) => {
        const op = olds[i];
        const m = op && o.measures && o.measures[op.id];
        if (validMeas(m)) measures[pt.id] = m;
      });
      if (!Object.keys(measures).length && validMeas(o.meas)) measures[pts[0].id] = o.meas;
    } else {
      layout = Core.defaultLayout();
      if (validMeas(o.meas)) measures[Core.layoutPoints(layout, room)[0].id] = o.meas;
    }
    const pts = Core.layoutPoints(layout, room);
    const point = pts.some(p => p.id === o.point) ? o.point : ((pts.find(p => measures[p.id]) || pts[0]).id);
    let levels = null;
    if (o.levels && typeof o.levels === 'object' && o.levels.ch && typeof o.levels.ch === 'object') {
      const ch = {};
      for (const k of Core.CH) {
        const l = o.levels.ch[k];
        if (l && isFinite(l.db) && isFinite(l.gain) && l.gain > 0) ch[k] = { db: Math.round(+l.db * 10) / 10, gain: clamp(+l.gain, 0.005, 0.6) };
      }
      if (Object.keys(ch).length) levels = { date: o.levels.date || new Date().toISOString(), fs: +o.levels.fs || 48000, ch };
    }
    C.setup = setup; C.mic = mic;
    C.room = room; C.spk = spk;
    C.layout = layout; C.point = point; C.measures = measures; C.levels = levels;
    C.vol = clamp(+o.vol || 0, -40, 0); C.mute = !!o.mute;
    C.profile = o.profile === 'music' ? 'music' : 'film';
    C.upmixMusic = o.upmixMusic === true;
    C.curve = Core.CURVES.some(c => c.key === o.curve) ? o.curve : 'home';
    C.corrOn = o.corrOn !== false;
    const tn = o.tone && typeof o.tone === 'object' ? o.tone : {};
    C.tone = { bass: clamp(+tn.bass || 0, -6, 6), speech: clamp(+tn.speech || 0, 0, 9) };
    const bm = o.bm && typeof o.bm === 'object' ? o.bm : {};
    C.bm = { on: bm.on !== false, gain: clamp(+bm.gain || 0, -10, 10) };
    const pr = o.preset ? DSP.normPreset(o.preset) : null;
    const comb = recompute();
    if (pr && !comb) C.preset = pr;
  }

  /* ---------- export and import of settings ---------- */
  async function exportCfg() {
    try {
      C.preset = C.preset ? DSP.normPreset(C.preset) : null;
      const data = { app: 'RoomCurve', kind: 'uj-settings', version: 2, date: new Date().toISOString(), cfg: C };
      const p = await X.saveText('RoomCurve-settings.json', JSON.stringify(data, null, 2));
      if (p) toast('Settings saved: ' + String(p).split(/[\\/]/).pop());
    } catch (e) { toast('Export failed.', true); }
  }
  /* Old RoomCurve preset file (.roomcurve, type "roomcurve-preset"): saved filters and, if the file has them, the measurements.
     The sound cards and the microphone of this PC stay as they are. */
  function importOldPreset(o) {
    if (!o || o.type !== 'roomcurve-preset' || !o.dsp || !Array.isArray(o.dsp.presets)) return { ok: false, msg: 'This file is not a RoomCurve preset.' };
    if (Number.isFinite(o.v) && o.v > 1) return { ok: false, msg: 'This preset was made with a newer RoomCurve version.' };
    const list = o.dsp.presets.filter(p => p && typeof p === 'object' && !Array.isArray(p) && typeof p.id === 'string' && p.id);
    if (!list.length) return { ok: false, msg: 'This preset file has no filters.' };
    const pick = list.find(p => p.id === o.dsp.cur) || list[0];
    let pr;
    try { pr = DSP.normPreset(pick); } catch (e) { return { ok: false, msg: 'The filters in this file cannot be read.' }; }
    // filter types this interface knows (e.g. old shelf-with-Q types become normal shelves)
    const TYPES = FTYPES.map(f => f[0]);
    for (const k of Core.CH) {
      const c = pr.ch && pr.ch[k]; if (!c) continue;
      c.peq = (c.peq || []).map(f => {
        let ty = f.type;
        if (ty === 'lowshelfq') ty = 'lowshelf'; else if (ty === 'highshelfq') ty = 'highshelf';
        if (!TYPES.includes(ty)) ty = 'peaking';
        return Object.assign({}, f, { type: ty });
      });
    }
    // bass and speech settings of the old program (redirected bass and dialogue boost)
    if (pr.bm && typeof pr.bm === 'object') C.bm = { on: !!pr.bm.on, gain: clamp(+pr.bm.subGain || 0, -10, 10) };
    C.tone.speech = clamp(+pr.dialog || 0, 0, 9);
    pr.dialog = 0;
    const tgt = o.calib && typeof o.calib.target === 'string' ? o.calib.target : '';
    const curve = Core.CURVES.some(c => c.key === tgt) ? tgt : '';
    if (curve) C.curve = curve;
    // measurements inside the file: use the first complete seat and rebuild the correction from it
    let usedMeas = false;
    const need = CAL.GRID.length;
    const okCh = c => c && Array.isArray(c.mag) && c.mag.length === need && c.mag.every(v => typeof v === 'number' && Number.isFinite(v));
    const pos = o.misure && Array.isArray(o.misure.positions) ? o.misure.positions.find(p => p && p.ch && Core.CH.every(k => okCh(p.ch[k]))) : null;
    if (pos) {
      const ch = {};
      for (const k of Core.CH) {
        const c = pos.ch[k];
        ch[k] = { mag: c.mag.map(v => Math.round(v * 100) / 100), arr: isFinite(+c.arr) ? +c.arr : 0, snr: isFinite(+c.snr) ? +c.snr : 0 };
      }
      const meas = { date: (o.misure && o.misure.date) || o.date || new Date().toISOString(), fs: +((o.misure && o.misure.fs) || 48000) || 48000, ch };
      const pt = activePoint();
      C.measures = {}; C.measures[pt ? pt.id : C.point] = meas;
      if (pt) C.point = pt.id;
      C.meas = null;
      const comb = recompute();
      if (comb) { C.corrOn = true; usedMeas = true; }
      else { C.meas = null; C.preset = pr; }
    }
    if (!usedMeas) { C.meas = null; C.preset = pr; }
    const extra = list.length > 1 ? ' (' + list.length + ' saved presets in the file: the active one was used)' : '';
    return { ok: true, msg: (usedMeas ? 'Preset and measurement loaded' : 'Preset loaded') + extra };
  }
  async function importCfg() {
    if (measuring || leveling) { toast('Finish or stop the measurement first.'); return; }
    try {
      const f = await X.openText(['json', 'roomcurve']);
      if (!f) return;
      let o;
      try { o = JSON.parse(String(f.text || '').replace(/^\uFEFF/, '')); } catch (e) { toast('This file is not a valid RoomCurve settings file.', true); return; }
      if (o && o.type === 'roomcurve-preset') {
        const r = importOldPreset(o);
        if (!r.ok) { toast(r.msg, true); return; }
        dirty = false; saveCfg(); pushConfig(); render();
        if (eng.running) await_restart();
        toast(r.msg);
        return;
      }
      const src = o && o.kind === 'uj-settings' && o.cfg ? o.cfg : o;
      if (!src || typeof src !== 'object' || !(src.setup || src.mic || src.preset || src.meas || src.measures || src.places || src.layout)) {
        toast('This file is not a RoomCurve settings file.', true); return;
      }
      applyCfg(src);
      dirty = false; saveCfg(); pushConfig(); render();
      if (eng.running) await_restart();
      toast('Settings loaded: ' + f.name);
    } catch (e) { toast('The file cannot be read.', true); }
  }

  /* ---------- engine ---------- */
  function waitFor(fn, ms) {
    return new Promise(res => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (fn()) { clearInterval(iv); res(true); }
        else if (Date.now() - t0 > ms) { clearInterval(iv); res(false); }
      }, 60);
    });
  }
  function onEngine(m) {
    if (!m || !m.ev) return;
    switch (m.ev) {
      case 'ready': eng.ready = true; try { X.engine({ cmd: 'devices' }); } catch (e) {} break;
      case 'devices': eng.ready = true; eng.devs = m.render || []; eng.asio = m.asio || []; autoPick(); if (!measuring && !leveling) render(); break;
      case 'status':
        eng.running = !!m.running;
        if (m.running) {
          eng.status = m; eng.err = '';
          if (m.input) { if (m.input.id) C.setup.in = m.input.id; if (m.input.name) C.setup.inName = m.input.name; }
          if (m.output) { if (m.output.id) C.setup.out = m.output.id; if (m.output.name) C.setup.outName = m.output.name; }
          saveCfg(); pushConfig();
        }
        if (!measuring && !leveling) render();
        break;
      case 'exit': eng.running = false; if (!measuring && !leveling) render(); break;
      case 'error': eng.err = String(m.msg || m); if (!measuring && !leveling) render(); break;
      default: break;
    }
  }
  const isVirtual = n => /cable|vb-audio|voicemeeter|virtual/i.test(n || '');
  function autoPick() {
    const R = eng.devs;
    if (!C.setup.in || !R.some(d => d.id === C.setup.in)) { const v = R.find(d => isVirtual(d.name)); if (v) { C.setup.in = v.id; C.setup.inName = v.name; } }
    if (!C.setup.out || !R.some(d => d.id === C.setup.out)) { const v = R.find(d => !isVirtual(d.name) && d.ch > 2) || R.find(d => !isVirtual(d.name)); if (v) { C.setup.out = v.id; C.setup.outName = v.name; } }
    saveCfg();
  }
  function pushConfig() {
    if (!eng.running) return;
    clearTimeout(pushT);
    pushT = setTimeout(() => {
      const fs = (eng.status && eng.status.output && eng.status.output.rate) || 48000;
      const s = Core.engineSettings(C.preset, { profile: C.profile, corrOn: C.corrOn, vol: C.vol, mute: C.mute, fs, measuring: measuring || leveling, upmixMusic: C.upmixMusic, tone: C.tone, bm: C.bm });
      try {
        X.engine({ cmd: 'config', cfg: s.cfg });
        X.engine({ cmd: 'volume', db: s.db, mute: (measuring || leveling) ? false : !!C.mute });
      } catch (e) {}
    }, 40);
  }
  async function startAudio() {
    if (!C.setup.in || !C.setup.out) { toast('Choose the input and the output.', true); return false; }
    if (C.setup.in === C.setup.out) { toast('Input and output cannot be the same sound card.', true); return false; }
    eng.err = '';
    X.engine({
      cmd: 'start', in: C.setup.in, out: C.setup.out, inName: C.setup.inName || '', outName: C.setup.outName || '',
      mode: 'exclusive', asio: '', asioMap: [0, 1, 2, 3, 6, 7, 4, 5], bitstream: C.setup.ac3 ? 'ac3' : ''
    });
    const ok = await waitFor(() => eng.running || !!eng.err, 5000);
    if (ok && eng.running) { await sleep(120); pushConfig(); render(); return true; }
    toast(eng.err ? ('Audio did not start: ' + eng.err) : 'Audio did not start. Check the sound cards on the Setup page.', true);
    render();
    return false;
  }
  async function stopAudio() {
    try { X.engine({ cmd: 'stop' }); } catch (e) {}
    await waitFor(() => !eng.running, 2500);
    render();
  }

  /* ---------- microphones and calibration ---------- */
  async function refreshMics() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { mics = []; return; }
      const list = await navigator.mediaDevices.enumerateDevices();
      mics = list.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || ('Microphone ' + (i + 1)) }));
    } catch (e) { mics = []; }
  }
  async function loadCalFile() {
    try {
      const f = await X.openText(['txt', 'cal']);
      if (!f) return;
      const r = CAL.parseCal(f.text || '');
      if (!r.pts || !r.pts.length) { toast('No calibration data could be read from this file.', true); return; }
      C.mic.calName = f.name; C.mic.calPts = r.pts;
      saveCfg(); render(); toast('Calibration file loaded: ' + f.name + ' (' + r.pts.length + ' points)');
    } catch (e) { toast('The file cannot be read.', true); }
  }

  /* Open the microphone and an audio context that plays into the virtual cable (5.1). */
  async function openRig() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('The microphone is not available.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: C.mic.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    } catch (e) {
      throw new Error('The microphone could not be opened. Check that it is connected and not used by another program, then choose it again in card 01.');
    }
    let ctx = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC({ latencyHint: 'playback' });
      // the test signal goes to the virtual cable; from there it goes through the engine to the speakers
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const want = (C.setup.inName || '').toLowerCase();
        const outs = devs.filter(d => d.kind === 'audiooutput');
        const hit = outs.find(d => d.label && d.label.toLowerCase() === want) ||
          outs.find(d => d.label && want && (d.label.toLowerCase().includes(want) || want.includes(d.label.toLowerCase().replace(/\s*\(.*$/, ''))));
        if (hit && ctx.setSinkId) { try { await ctx.setSinkId(hit.deviceId); } catch (e) {} }
      } catch (e) {}
      const maxCh = ctx.destination.maxChannelCount || 2;
      if (maxCh < 6) throw new Error('The virtual cable has only ' + maxCh + ' channels. In Windows sound settings set CABLE Input to 5.1 (CABLE Input → Configure → 5.1 Surround).');
      try { ctx.destination.channelCount = 6; } catch (e) {}
      return { ctx, stream };
    } catch (e) {
      try { stream.getTracks().forEach(t => t.stop()); } catch (e2) {}
      try { if (ctx) await ctx.close(); } catch (e2) {}
      throw e;
    }
  }
  /* Records the microphone; the sound is muted at the speaker output of the AudioContext (only the mic is captured here). */
  function makeRec(ctx, stream) {
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const muteN = ctx.createGain(); muteN.gain.value = 0;
    const chunks = []; let frames = 0, capStart = null, first = null;
    proc.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0);
      if (capStart == null) capStart = ctx.currentTime - d.length / ctx.sampleRate;
      chunks.push(new Float32Array(d)); frames += d.length;
      if (first) { const f = first; first = null; f(); }
    };
    src.connect(proc); proc.connect(muteN); muteN.connect(ctx.destination);
    return {
      wait() { return new Promise(res => { first = res; setTimeout(res, 700); }); },
      capStart() { return capStart; },
      data() { const rec = new Float32Array(frames); let p = 0; for (const c of chunks) { rec.set(c, p); p += c.length; } return rec; },
      stop() {
        try { proc.disconnect(); } catch (e) {}
        try { src.disconnect(); } catch (e) {}
        try { muteN.disconnect(); } catch (e) {}
        try { stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      }
    };
  }

  /* ---------- levels for the measurement signal (per speaker) ---------- */
  function levelGains() {
    const g = {};
    for (const k of Core.CH) {
      const l = C.levels && C.levels.ch && C.levels.ch[k];
      g[k] = l && isFinite(l.gain) && l.gain > 0 ? l.gain : BASE_GAIN;
    }
    return g;
  }
  /* Plays a short sweep on each speaker and listens with the microphone.
     Every speaker is then set to the same level at the microphone (test signal trim per channel).
     The measurement uses these trims. */
  async function runLevels() {
    if (measuring || leveling) return;
    if (!C.mic.deviceId) { toast('Choose a microphone.', true); return; }
    if (!C.setup.in || !C.setup.out) { toast('First set the input and the output on the Setup page.', true); tab = 'setup'; render(); return; }
    if (!eng.running) { const ok = await startAudio(); if (!ok) return; }
    leveling = true; levelMsg = 'Preparing…'; levelDb = {}; render();
    let ctx = null, stream = null, rec = null, merger = null, srcs = [];
    try {
      pushConfig(); await sleep(350);
      const rig = await openRig(); ctx = rig.ctx; stream = rig.stream;
      rec = makeRec(ctx, stream);
      await ctx.resume();
      await rec.wait();
      const fs = ctx.sampleRate, T = 1.2, GAP = 0.25, G0 = BASE_GAIN;
      const sweep = CAL.makeSweep(fs, T);
      const buf = ctx.createBuffer(1, sweep.length, fs); buf.getChannelData(0).set(sweep);
      const t0 = ctx.currentTime + 0.35;
      merger = ctx.createChannelMerger(6); merger.connect(ctx.destination);
      srcs = Core.CH.map((k, i) => {
        const s = ctx.createBufferSource(); s.buffer = buf;
        const g = ctx.createGain(); g.gain.value = G0;
        s.connect(g); g.connect(merger, 0, k); s.start(t0 + i * (T + GAP)); return s;
      });
      const endT = t0 + Core.CH.length * (T + GAP) + 0.3;
      while (ctx.currentTime < endT + 0.2) {
        const i = clamp(Math.floor((ctx.currentTime - t0) / (T + GAP)), -1, Core.CH.length - 1);
        const s = i >= 0 ? Core.SPEAKERS.find(x => x.k === Core.CH[i]) : null;
        levelMsg = i < 0 ? 'Preparing…' : 'Listening: ' + (s ? s.name : '') + ' (' + (i + 1) + ' / ' + Core.CH.length + ')';
        paintLevels();
        await sleep(110);
      }
      const data = rec.data(), cap0 = rec.capStart();
      if (cap0 == null || !data.length) throw new Error('The microphone did not start.');
      // level at the microphone (dBFS RMS) of every speaker's test sweep
      const db = {};
      Core.CH.forEach((k, i) => {
        const a = Math.max(0, Math.round((t0 + i * (T + GAP) - cap0) * fs));
        const b = Math.min(data.length, a + Math.round(T * fs));
        if (b - a < fs * 0.3) return;
        let s = 0;
        for (let j = a; j < b; j++) s += data[j] * data[j];
        const d = 20 * Math.log10(Math.sqrt(s / (b - a)) + 1e-12);
        if (d > -75) db[k] = Math.round(d * 10) / 10;
      });
      const ks = Core.CH.filter(k => db[k] != null);
      if (!ks.length) throw new Error('The microphone did not hear any speaker. Check the speakers, the amplifier volume and the microphone, then try again.');
      const target = Math.max(...ks.map(k => db[k]));
      const ch = {};
      for (const k of ks) {
        const gain = clamp(G0 * Math.pow(10, (target - db[k]) / 20), 0.02, 0.45);
        ch[k] = { db: db[k], gain: Math.round(gain * 1000) / 1000 };
      }
      C.levels = { date: new Date().toISOString(), fs, ch };
      saveCfg();
      const miss = Core.CH.filter(k => db[k] == null).map(k => (Core.SPEAKERS.find(s => s.k === k) || { name: k }).name);
      if (miss.length) toast('Levels set, but the microphone did not hear: ' + miss.join(', ') + '. Check cables and outputs, then try again.', true);
      else toast('Levels set: all speakers reach the microphone at about ' + target.toFixed(0) + ' dB. Ready to measure.');
    } catch (e) {
      toast(String((e && e.message) || e), true);
    } finally {
      for (const s of srcs) { try { s.stop(); s.disconnect(); } catch (e) {} }
      try { if (merger) merger.disconnect(); } catch (e) {}
      try { if (rec) rec.stop(); } catch (e) {}
      try { if (stream) stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      try { if (ctx && ctx.close) await ctx.close(); } catch (e) {}
      leveling = false; levelMsg = '';
      saveCfg(); pushConfig(); render();
    }
  }
  let levelDb = {};

  /* ---------- layout, seats and measurement ---------- */
  function setLayout(type) {
    if (measuring || leveling) { toast('You cannot change the layout now.'); return; }
    if (C.layout.type === type) return;
    const t = Core.layoutOf(type);
    if (!Core.LAYOUTS.some(l => l.key === type)) return;
    C.layout = Core.normLayout({ type: t.key, x: t.x, y: t.y }, C.room);
    C.point = Core.layoutPoints(C.layout, C.room)[0].id;
    C.measures = {};
    C.meas = null; C.preset = null; dirty = false;
    saveCfg(); pushConfig(); render();
    toast('Layout: ' + t.name + ' (' + t.points.length + (t.points.length > 1 ? ' seats' : ' seat') + '). Measurements cleared.');
  }
  function selectPoint(id) {
    if (measuring || leveling) { toast('You cannot change the seat now.'); return; }
    if (!pointList().some(p => p.id === id) || C.point === id) return;
    C.point = id; saveCfg(); render();
  }
  async function runMeasure() {
    if (measuring || leveling) return;
    const pt = activePoint();
    if (!pt) { toast('First choose the layout and the seat.', true); return; }
    if (!C.mic.deviceId) { toast('Choose a microphone.', true); return; }
    if (!C.setup.in || !C.setup.out) { toast('First set the input and the output on the Setup page.', true); tab = 'setup'; render(); return; }
    if (!eng.running) { const ok = await startAudio(); if (!ok) return; }
    measuring = true; measCancel = false; measIdx = -1; measProgress = 0;
    render();
    let ctx = null, stream = null, rec = null, merger = null, srcs = [];
    try {
      pushConfig(); await sleep(350);
      const rig = await openRig(); ctx = rig.ctx; stream = rig.stream;
      rec = makeRec(ctx, stream);
      await ctx.resume();
      await rec.wait();
      const fs = ctx.sampleRate, T = 2.0, GAP = 0.35, PAD = 0.15;
      const gains = levelGains();
      const sweep = CAL.makeSweep(fs, T);
      const buf = ctx.createBuffer(1, sweep.length, fs); buf.getChannelData(0).set(sweep);
      const t0 = ctx.currentTime + 0.35;
      merger = ctx.createChannelMerger(6); merger.connect(ctx.destination);
      srcs = Core.CH.map((k, i) => {
        const s = ctx.createBufferSource(); s.buffer = buf;
        const g = ctx.createGain(); g.gain.value = gains[k];
        s.connect(g); g.connect(merger, 0, k); s.start(t0 + i * (T + GAP)); return s;
      });
      const endT = t0 + Core.CH.length * (T + GAP) + 0.45;
      while (ctx.currentTime < endT + 0.25) {
        if (measCancel) break;
        measIdx = clamp(Math.floor((ctx.currentTime - t0) / (T + GAP)), -1, Core.CH.length - 1);
        measProgress = clamp((ctx.currentTime - t0) / (endT - t0), 0, 1);
        paintMeasure();
        await sleep(110);
      }
      if (measCancel) throw new Error('Measurement stopped.');
      measIdx = Core.CH.length; measProgress = 1; paintMeasure();
      const rdata = rec.data(), cap0 = rec.capStart();
      if (cap0 == null || !rdata.length) throw new Error('The microphone did not start.');

      /* analysis: one sweep per speaker -> impulse response -> frequency response */
      const padN = Math.round(PAD * fs);
      const irs = {}; const fails = [];
      Core.CH.forEach((k, i) => {
        const nom = Math.round((t0 + i * (T + GAP) - cap0) * fs);
        const a = Math.max(0, nom - padN);
        const b = Math.min(rdata.length, nom + Math.round((T + GAP + 0.2) * fs));
        const seg = rdata.subarray(a, b);
        if (b - a < fs * 0.5) { fails.push(k); return; }
        const preA = 0, preB = Math.max(0, Math.min(seg.length, nom - a - 10));
        let np = 0, nn = 0;
        for (let j = preA; j < preB; j++) { np += seg[j] * seg[j]; nn++; }
        const nrms = Math.sqrt(np / Math.max(1, nn));
        let pk = 0;
        const s0 = Math.max(0, nom - a), s1 = Math.min(seg.length, s0 + Math.round(T * fs));
        for (let j = s0; j < s1; j++) { const v = Math.abs(seg[j]); if (v > pk) pk = v; }
        const snrRaw = 20 * Math.log10((pk + 1e-12) / (nrms + 1e-12));
        if (pk < 1e-4 || snrRaw < 8) { fails.push(k); return; }
        const ir = CAL.deconvolve(seg, sweep, fs);
        const o = CAL.onset(ir, fs);
        if (!(o.amp > 1e-6)) { fails.push(k); return; }
        irs[k] = { ir, o, pad: nom - a, snr: Math.round(snrRaw) };
      });
      if (fails.length) {
        const nm = fails.map(k => (Core.SPEAKERS.find(s => s.k === k) || { name: k }).name).join(', ');
        throw new Error('The microphone did not hear: ' + nm + '. Check the speakers, the cables, the amplifier volume and the microphone, then measure again.');
      }
      const tCommon = Math.max(0, Math.min(...Core.CH.map(k => irs[k].o.onset)) - Math.round(fs * 0.002));
      const calPts = C.mic.calPts && C.mic.calPts.length ? C.mic.calPts : null;
      const ch = {};
      for (const k of Core.CH) {
        const { ir, o, pad, snr } = irs[k];
        const res = CAL.response(ir, fs, tCommon);
        const gdb = 20 * Math.log10(gains[k]);
        const mag = res.mag.map((v, i) => Math.round((v - gdb - (calPts ? CAL.interpLog(calPts, CAL.GRID[i]) : 0)) * 100) / 100);
        ch[k] = { mag, arr: Math.round(((o.onset - pad) / fs) * 10000) / 10000, snr };
      }
      const meas = { date: new Date().toISOString(), fs, ch };
      C.measures[pt.id] = meas;
      recompute();
      C.corrOn = true; dirty = false;
      saveCfg();
      const pts = pointList();
      const n = pts.filter(p => C.measures[p.id]).length;
      toast('Measurement done: ' + pt.name + ' (' + layoutName() + ', ' + nfmt(pt.dist) + ' m). ' + n + ' of ' + pts.length + ' seats measured; the correction is built from ' + n + (n > 1 ? ' seats.' : ' seat.'));
    } catch (e) {
      toast(String((e && e.message) || e), true);
    } finally {
      for (const s of srcs) { try { s.stop(); s.disconnect(); } catch (e) {} }
      try { if (merger) merger.disconnect(); } catch (e) {}
      try { if (rec) rec.stop(); } catch (e) {}
      try { if (stream) stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      try { if (ctx && ctx.close) await ctx.close(); } catch (e) {}
      measuring = false; measCancel = false; measIdx = -1;
      saveCfg(); pushConfig(); render();
    }
  }

  /* ---------- interface ---------- */
  function pillHtml() {
    const on = eng.running, corr = on && C.preset && C.corrOn;
    const st = !on ? 'Audio stopped' : C.mute ? 'Audio running · muted' : corr ? 'Correction active' : 'Audio running · no correction';
    return `<span class="dot ${corr ? 'ok' : on ? 'warn' : ''}"></span><div><b>${st}</b><small>${on && eng.status ? esc(eng.status.output.name || '') + (C.setup.ac3 ? ' · AC3' : '') : 'Start the audio on the Setup page'}</small></div>`;
  }
  function devOptions(list, sel, selName) {
    let h = '';
    if (sel && !list.some(d => d.id === sel)) h += `<option value="${esc(sel)}" selected>${esc(selName || sel)} (not connected)</option>`;
    h += `<option value="">— choose —</option>`;
    h += list.map(d => `<option value="${esc(d.id)}"${d.id === sel ? ' selected' : ''}>${esc(d.name)} · ${d.ch} channels · ${(d.rate / 1000).toFixed(1)} kHz</option>`).join('');
    return h;
  }
  function ioCardHtml() {
    const noCable = eng.ready && eng.devs.length && !eng.devs.some(d => isVirtual(d.name));
    return `<div class="card">
      <h3><span class="hnum">01</span>Sound cards</h3>
      ${noCable ? `<p class="alert bad">VB-CABLE not found. Install VB-CABLE (vb-audio.com/Cable), restart Windows, then refresh the list.</p>` : ''}
      <label class="fld"><span>Input · virtual cable <small>all program sound arrives here (CABLE Input)</small></span>
        <select data-setup="in">${devOptions(eng.devs, C.setup.in, C.setup.inName)}</select></label>
      <label class="fld"><span>Output · sound card <small>the amplifier and the speakers are connected here</small></span>
        <select data-setup="out">${devOptions(eng.devs, C.setup.out, C.setup.outName)}</select></label>
      <label class="chk"><input type="checkbox" data-setup="ac3"${C.setup.ac3 ? ' checked' : ''}> <span>AC3 output (for an optical or HDMI amplifier)</span></label>
      <p class="note">Only needed if the amplifier accepts compressed AC3 only. The corrected 5.1 sound goes out as AC3 on the selected output.</p>
      <div class="row"><button class="pri" id="btnStart"${eng.running ? ' hidden' : ''}>Start audio</button>
        <button id="btnStop"${eng.running ? '' : ' hidden'}>Stop audio</button>
        <button class="sm" id="btnRefresh">Refresh sound cards</button></div>
      ${eng.err ? `<p class="alert bad">Engine: ${esc(eng.err)}</p>` : ''}
      ${eng.running ? `<p class="alert ok">Audio running · input: ${esc((eng.status && eng.status.input && eng.status.input.name) || C.setup.inName || '—')} · output: ${esc((eng.status && eng.status.output && eng.status.output.name) || C.setup.outName || '—')} · ${(eng.status && eng.status.output && eng.status.output.rate ? (eng.status.output.rate / 1000) : 48)} kHz</p>` : `<p class="note">Audio is stopped.</p>`}
    </div>`;
  }
  function renderSetup() {
    $('#tab-setup').innerHTML = `<div class="wrap1">
      <div class="grid2">
        ${ioCardHtml()}
        <div class="card">
          <h3><span class="hnum">02</span>Save and load settings</h3>
          <p class="note">The exported file contains the sound cards, the microphone and the calibration, the target curve, the layout and its seats, the measurements, the levels and the filters. Use it to move everything to another PC or a new installation.</p>
          <p class="note">You can also load a preset file from older RoomCurve versions (.roomcurve): its filters are used, and its measurement if the file has one. The sound cards and the microphone stay as they are.</p>
          <div class="row"><button class="pri" id="btnExport">Export settings</button>
            <button id="btnImport">Load settings</button></div>
          <p class="note">Loading overwrites the current settings.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>How it works</h3>
        <ol class="how">
          <li><b>Setup</b> (this page): choose the virtual cable as input and the sound card as output, then start the audio.</li>
          <li><b>Measure</b>: microphone and calibration file, target curve, set the levels automatically, choose the layout (chair, armchair, sofa…) and measure seat by seat.</li>
          <li><b>Correction</b>: the room correction is ready. Per speaker you can change the filters, switch it on or off, set the level and pick the Cinema / Music mode. There you can also move the Bass and Speech sliders and switch the redirected bass on or off.</li>
        </ol>
        <p class="note">In Windows sound settings (mmsys.cpl) set CABLE Input to 5.1 and make it the default, so that all program sound goes through the correction.</p>
      </div></div>`;
  }

  function paintMeasure() {
    const bar = $('#mprog'); if (bar) bar.style.width = Math.round(measProgress * 100) + '%';
    const info = $('#mcur');
    if (info) {
      if (!measuring) info.textContent = '';
      else if (measIdx < 0) info.textContent = 'Preparing…';
      else if (measIdx >= Core.CH.length) info.textContent = 'Analysing…';
      else {
        const s = Core.SPEAKERS.find(x => x.k === Core.CH[measIdx]);
        info.textContent = 'Measuring: ' + (measIdx + 1) + ' / ' + Core.CH.length + (s ? ' · ' + s.name : '');
      }
    }
    const btn = $('#btnMeasure');
    if (btn && measuring) btn.textContent = 'Stop measurement';
  }
  function paintLevels() {
    const msg = $('#lvlMsg'); if (msg && leveling) msg.textContent = levelMsg;
    const btn = $('#btnLevels'); if (btn && leveling) btn.textContent = 'Setting levels…';
    if (leveling && levelDb) {
      for (const k of Core.CH) {
        const el = document.getElementById('lvl-' + k); if (!el) continue;
        const s = Core.SPEAKERS.find(x => x.k === k);
        const txt = el.querySelector('.mst');
        el.classList.toggle('run', levelMsg.indexOf(s.name) >= 0);
      }
    }
  }
  function curveOptions() {
    return Core.CURVES.map(c => `<option value="${c.key}"${c.key === C.curve ? ' selected' : ''}>${esc(c.name)} — ${esc(c.desc)}</option>`).join('');
  }
  function speakerBox(x, y, w, h, label) {
    return `<g class="spk-svg${label === 'SUB' ? ' sub' : ''}"><rect x="${x}" y="${y}" width="${w}" height="${h}"></rect><text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central">${label}</text></g>`;
  }
  function lvlStatus(s) {
    if (leveling) {
      return levelMsg.indexOf(s.name) >= 0 ? 'Listening…' : 'Waiting…';
    }
    const l = C.levels && C.levels.ch && C.levels.ch[s.k];
    if (!l) return C.levels ? 'Not heard' : 'Not set';
    return nfmt(l.db) + ' dB';
  }
  function spkBoxSize(id) { return id === 'SUB' ? [78, 28] : id === 'Ls' || id === 'Rs' ? [44, 78] : [78, 34]; }
  function speakerBoxAt(id) {
    const P = Core.plan(C.room), s = (C.spk && C.spk[id]) || Core.DEF_SPK[id];
    const [bw, bh] = spkBoxSize(id);
    let cx = Core.mx2px(s.x, C.room), cy = Core.my2px(s.y, C.room);
    cx = clamp(cx, P.x0 + bw / 2 + 3, Math.max(P.x0 + bw / 2 + 3, P.x1 - bw / 2 - 3));
    cy = clamp(cy, P.y0 + bh / 2 + 3, Math.max(P.y0 + bh / 2 + 3, P.y1 - bh / 2 - 3));
    return speakerBox(cx - bw / 2, cy - bh / 2, bw, bh, id);
  }
  function roomSvg() {
    const P = Core.plan(C.room), R = P.room, pts = pointList(), multi = pts.length > 1;
    const f1 = v => v.toFixed(1);
    const grid = [];
    for (let m = 1; m < R.w - 0.01; m++) { const x = P.x0 + m * P.s; grid.push(`<line class="grid" x1="${f1(x)}" y1="${f1(P.y0)}" x2="${f1(x)}" y2="${f1(P.y1)}"></line>`); }
    for (let m = 1; m < R.d - 0.01; m++) { const y = P.y0 + m * P.s; grid.push(`<line class="grid" x1="${f1(P.x0)}" y1="${f1(y)}" x2="${f1(P.x1)}" y2="${f1(y)}"></line>`); }
    const spk = Core.SPEAKERS.map(s => speakerBoxAt(s.id)).join('');
    const w = multi ? 76 : 96, hw = w / 2;
    const marks = pts.map(p => {
      const on = p.id === C.point, done = !!C.measures[p.id];
      return `<g class="pmk${on ? ' on' : ''}${multi ? ' small' : ''}" data-pmk="${esc(p.id)}" transform="translate(${Math.round(p.x)},${Math.round(p.y)})" tabindex="0" role="button" aria-label="${esc(p.name)}">
        <rect x="${-hw}" y="-19" width="${w}" height="38"></rect>
        <text x="0" y="1" text-anchor="middle" dominant-baseline="central">${esc(p.short)}</text>
        ${done ? `<rect class="tick" x="${hw - 13}" y="-28" width="21" height="21"></rect><text class="tickt" x="${hw - 2.5}" y="-17" text-anchor="middle" dominant-baseline="central">✓</text>` : ''}
      </g>`;
    }).join('');
    return `<svg id="roomSvg" class="room" viewBox="0 0 ${Core.ROOM.w} ${Core.ROOM.h}" role="img" aria-label="Top view of the room with the speakers and the listening seats">
      <rect class="room-bg" x="${f1(P.x0)}" y="${f1(P.y0)}" width="${f1(P.x1 - P.x0)}" height="${f1(P.y1 - P.y0)}"></rect>
      ${grid.join('')}
      <text class="wall" x="${f1(P.x0)}" y="${f1(P.y0 - 10)}">FRONT WALL · SPEAKERS</text>
      <text class="wall" x="${f1(P.x0)}" y="${f1(P.y1 + 15)}">REAR WALL</text>
      <text class="wall" x="${f1(P.x1)}" y="${f1(P.y1 + 15)}" text-anchor="end">${R.w.toFixed(2)} m × ${R.d.toFixed(2)} m</text>
      ${spk}${marks}
    </svg>`;
  }
  function renderMeasure() {
    const micOpts = `<option value="">— choose —</option>` +
      (C.mic.deviceId && !mics.some(m => m.deviceId === C.mic.deviceId) ? `<option value="${esc(C.mic.deviceId)}" selected>${esc(C.mic.label || 'Microphone')} (not connected)</option>` : '') +
      mics.map(m => `<option value="${esc(m.deviceId)}"${m.deviceId === C.mic.deviceId ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
    const cal = C.mic.calPts && C.mic.calPts.length;
    const pts = pointList();
    const pt = activePoint();
    const done = pt && C.measures[pt.id];
    const measuredN = pts.filter(p => C.measures[p.id]).length;
    const L = Core.layoutOf(C.layout.type);
    const busy = measuring || leveling;
    const lrows = Core.SPEAKERS.map(s => {
      const l = C.levels && C.levels.ch && C.levels.ch[s.k];
      const cls = leveling ? '' : (l ? ' ok' : (C.levels ? ' fail' : ''));
      return `<div class="mrow${cls}" id="lvl-${s.k}"><span class="mid">${esc(s.id)}</span><b>${esc(s.name)}</b><span class="mst">${esc(lvlStatus(s))}</span></div>`;
    }).join('');
    const lvNote = C.levels
      ? `<p class="alert ok">Levels set ${esc(new Date(C.levels.date).toLocaleString('en-GB'))} · every speaker is played at the level shown. The measurement uses these levels.</p>`
      : `<p class="note">Set the levels once before measuring: RoomCurve plays a short sweep on each speaker, listens with the microphone and sets every speaker to the same level.</p>`;
    const layoutBtns = Core.LAYOUTS.map(t => `<button class="addbtn${t.key === C.layout.type ? ' on' : ''}" data-layout="${t.key}"${busy ? ' disabled' : ''}>${esc(t.name)}${t.points.length > 1 ? ' · ' + t.points.length : ''}</button>`).join('');
    const plist = pts.map(p => {
      const m = C.measures[p.id];
      return `<button class="pmain" data-psel="${esc(p.id)}"${busy ? ' disabled' : ''}>
          <span class="pbadge">${esc(p.short)}</span>
          <span class="pinfo"><b>${esc(p.name)}</b><small>${esc(L.name)} · ${nfmt(p.dist)} m from the front wall</small></span>
          <span class="pst">${m ? 'Measured · ' + esc(new Date(m.date).toLocaleDateString('en-GB')) : 'Not measured'}</span>
        </button>`;
    }).join('');
    const sumTxt = measuredN
      ? `Measured ${measuredN} of ${pts.length} seat${pts.length > 1 ? 's' : ''}. The correction is built from ${measuredN > 1 ? 'all ' + measuredN + ' measured seats' : 'the measured seat'}.`
      : '';
    const RM = C.room;
    const lm = Core.layoutMeters(C.layout, RM);
    const seatM = pt ? { x: Core.px2mx(pt.x, RM), y: Core.px2my(pt.y, RM) } : { x: 0, y: 0 };
    const spkRows = Core.SPEAKERS.map(s => {
      const pos = (C.spk && C.spk[s.id]) || Core.DEF_SPK[s.id];
      const dist = Math.hypot(pos.x - seatM.x, pos.y - seatM.y);
      return `<div class="spitem">
          <span class="mid">${esc(s.id)}</span>
          <b class="spname">${esc(s.name)}</b>
          <div class="unit"><input type="number" data-spk="${s.id}" data-xy="x" min="0.1" max="${nfmt(RM.w - 0.1, 2)}" step="0.05" value="${nfmt(pos.x, 2)}"${busy ? ' disabled' : ''} aria-label="${esc(s.name)}: X from the left wall"><small>m</small></div>
          <div class="unit"><input type="number" data-spk="${s.id}" data-xy="y" min="0.1" max="${nfmt(RM.d - 0.1, 2)}" step="0.05" value="${nfmt(pos.y, 2)}"${busy ? ' disabled' : ''} aria-label="${esc(s.name)}: Y from the front wall"><small>m</small></div>
          <span class="spdist" title="Distance from the chosen seat">${nfmt(dist, 2)} m</span>
        </div>`;
    }).join('');
    $('#tab-measure').innerHTML = `<div class="wrap1">
      <div class="grid2">
        <div class="card">
          <h3><span class="hnum">01</span>Microphone and calibration</h3>
          <label class="fld"><span>Microphone <small>e.g. UMIK-1</small></span>
            <select data-mic="device"${busy ? ' disabled' : ''}>${micOpts}</select></label>
          <div class="row"><button id="btnCal"${busy ? ' disabled' : ''}>Load calibration file</button>
            <button class="sm" id="btnMicRefresh"${busy ? ' disabled' : ''}>Refresh</button></div>
          ${cal ? `<p class="alert ok">Calibration file: ${esc(C.mic.calName || 'loaded')} · ${C.mic.calPts.length} points</p>`
                : `<p class="alert bad">No calibration file. Without it the measurement is reliable only in the bass.</p>`}
          <p class="note">The file is the .txt or .cal file that came with the microphone (use the 90° file if the microphone points up).</p>
        </div>
        <div class="card">
          <h3><span class="hnum">02</span>Target curve</h3>
          <label class="fld"><span>Target curve <small>this sets the sound the system is tuned to</small></span>
            <select data-curve="1"${busy ? ' disabled' : ''}>${curveOptions()}</select></label>
          <p class="note">The curve can be changed at any time. If a measurement exists, the correction is recalculated at once.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Levels</h3>
        <p class="note">Put the microphone where you will listen, at ear height. Keep quiet, close the windows, set the amplifier to your normal listening volume. Then press the button: in about 10 seconds the program plays a short sweep on each speaker, listens with the microphone and sets every speaker to the same level. The measurement then uses these levels.</p>
        <div class="mgrid">${lrows}</div>
        <p class="mcur" id="lvlMsg">${leveling ? esc(levelMsg) : ''}</p>
        <div class="row"><button class="pri" id="btnLevels"${busy && !leveling ? ' disabled' : ''}>${leveling ? 'Setting levels…' : 'Set levels automatically'}</button></div>
        ${lvNote}
      </div>
      <div class="card">
        <h3><span class="hnum">04</span>Where do you listen? <span class="hl">${esc(L.name)}</span></h3>
        <div class="roomsize">
          <label class="fld mini"><span>Room width</span><div class="unit"><input type="number" data-room="w" min="2" max="15" step="0.05" value="${nfmt(RM.w, 2)}"${busy ? ' disabled' : ''} aria-label="Room width in metres"><small>m</small></div></label>
          <label class="fld mini"><span>Room length</span><div class="unit"><input type="number" data-room="d" min="2" max="15" step="0.05" value="${nfmt(RM.d, 2)}"${busy ? ' disabled' : ''} aria-label="Room length in metres"><small>m</small></div></label>
          <span class="roomsize-info">${nfmt(RM.w, 2)} m × ${nfmt(RM.d, 2)} m · ${nfmt(RM.w * RM.d, 1)} m² · grid = 1 m</span>
        </div>
        <div class="roomwrap">
          ${roomSvg()}
          <div class="roominfo">
            <div class="addrow"><span class="addlbl">Layout:</span>${layoutBtns}</div>
            <div class="posrow">
              <label class="fld mini"><span>Seat X · from left wall</span><div class="unit"><input type="number" data-lay="x" min="0" max="${nfmt(RM.w, 2)}" step="0.05" value="${nfmt(lm.x, 2)}"${busy ? ' disabled' : ''} aria-label="Seat position from the left wall"><small>m</small></div></label>
              <label class="fld mini"><span>Seat Y · from front wall</span><div class="unit"><input type="number" data-lay="d" min="0" max="${nfmt(RM.d, 2)}" step="0.05" value="${nfmt(lm.d, 2)}"${busy ? ' disabled' : ''} aria-label="Seat distance from the front wall"><small>m</small></div></label>
            </div>
            <p class="note">Choose one layout: its seats stay together${pts.length > 1 ? ' (e.g. left, centre and right on a sofa)' : ''}. Type the place in metres or drag any seat in the room plan to move the whole layout. Changing the layout clears its measurements.</p>
            <div class="legend"><span><i class="lg blk"></i>Speaker (L, C, R, SUB, Ls, Rs)</span><span><i class="lg yl"></i>The chosen seat</span><span><i class="lg tk">✓</i>Already measured</span></div>
            <div class="plist">${plist}</div>
          </div>
        </div>
        <div class="spkpos">
          <div class="spkpos-h"><h4>Speaker positions</h4><span class="note">In metres: X from the left wall, Y from the front wall. The last column is the distance to the chosen seat.</span></div>
          <div class="sptable">
            <div class="sphead"><span></span><span>Speaker</span><span>X · left wall</span><span>Y · front wall</span><span class="spdist">To seat</span></div>
            ${spkRows}
          </div>
        </div>
        <p class="note">These numbers set the room plan and the distances. The sound correction is built from the measurements (each speaker's measured level, arrival time and room response), so the room size and the speaker positions do not change the correction by themselves.</p>
      </div>
      <div class="card measurecard">
        <h3><span class="hnum">05</span>Measurement at the chosen seat: <span class="hl">${esc(pt ? pt.name : '—')}</span></h3>
        ${pt ? `<p class="note">Chosen seat: <b>${esc(pt.name)}</b> (${esc(L.name)}, ${nfmt(pt.dist)} m). Put the microphone there, at ear height, keep quiet and press the button. In one run the program measures all 6 speakers (about 15 s) and then builds the correction${pts.length > 1 ? ' from all measured seats' : ''}.</p>
        <div class="prog"><i id="mprog" style="width:${Math.round(measProgress * 100)}%"></i></div>
        <p class="mcur" id="mcur"></p>
        <div class="row">
          <button class="pri big" id="btnMeasure"${leveling ? ' disabled' : ''}>${measuring ? 'Stop measurement' : done ? 'Measure again here' : 'Start measurement here'}</button>
          ${done && !busy ? `<button id="btnToCorrect">Go to Correction →</button>` : ''}
        </div>
        ${sumTxt ? `<p class="alert${done ? ' ok' : ''}">${esc(sumTxt)}${done ? ' Last here: ' + esc(new Date(done.date).toLocaleString('en-GB')) + ' · target curve: ' + esc((Core.CURVES.find(c => c.key === C.curve) || {}).name || C.curve) + '.' : ''}</p>` : ''}`
        : `<p class="alert bad">No seat is chosen.</p>`}
      </div></div>`;
  }

  function filterTypeOptions(sel) {
    return FTYPES.map(([k, n]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${n}</option>`).join('');
  }
  function speakerHtml(s) {
    const p = C.preset, ch = p.ch[s.k];
    const frows = (ch.peq || []).map((f, i) => `<div class="frow${f.on === false ? ' off' : ''}">
        <label class="chk"><input type="checkbox" data-f="on" data-k="${s.k}" data-i="${i}"${f.on !== false ? ' checked' : ''} title="Filter on"></label>
        <select class="ft" data-f="type" data-k="${s.k}" data-i="${i}" aria-label="Filter type">${filterTypeOptions(f.type)}</select>
        <label>Hz<input type="number" data-f="f" data-k="${s.k}" data-i="${i}" value="${f.f}" min="20" max="20000" step="1"></label>
        <label>dB<input type="number" data-f="g" data-k="${s.k}" data-i="${i}" value="${f.g}" min="-15" max="15" step="0.1"></label>
        <label>Q<input type="number" data-f="q" data-k="${s.k}" data-i="${i}" value="${f.q}" min="-30" max="20" step="0.01"></label>
        <button class="x" data-f="del" data-k="${s.k}" data-i="${i}" title="Delete filter">×</button>
      </div>`).join('');
    return `<div class="card spk${ch.mute ? ' off' : ''}" data-card="${s.k}">
      <div class="spkh"><span class="mid">${esc(s.id)}</span><b>${esc(s.name)}</b>
        <label class="chk right"><input type="checkbox" data-sp="on" data-k="${s.k}"${ch.mute ? '' : ' checked'}> <span>Enabled</span></label></div>
      <div class="spkrow">
        <label>Level<input type="number" data-sp="gain" data-k="${s.k}" value="${ch.gain}" min="-15" max="15" step="0.5"><small>dB</small></label>
        <label>Delay<input type="number" data-sp="delay" data-k="${s.k}" value="${ch.delay}" min="0" max="50" step="0.1"><small>ms</small></label>
        <label class="chk"><input type="checkbox" data-sp="inv" data-k="${s.k}"${ch.inv ? ' checked' : ''}> <span>Invert phase</span></label>
      </div>
      <div class="filters">${frows}
        <button class="sm" data-addf="${s.k}">+ Add filter</button></div>
    </div>`;
  }
  function renderCorrect() {
    if (!C.preset) {
      $('#tab-correct').innerHTML = `<div class="wrap1"><div class="card empty"><h3>No correction yet</h3>
        <p>First do a measurement on the Measure page. After that you can change the filters per speaker here.</p>
        <div class="row"><button class="pri" id="btnGoMeasure">Go to Measure</button></div></div></div>`;
      return;
    }
    const pl = C.meas && C.meas.place ? C.meas.place : null;
    let baseTxt;
    if (pl) {
      const seats = pl.points > 1 ? pl.points + ' of ' + (pl.total || pl.points) + ' seats' : (pl.points === 1 && pl.total > 1 ? '1 of ' + pl.total + ' seats' : 'measured');
      baseTxt = 'Correction based on: ' + esc(pl.name) + ' · ' + seats + ' · ' + nfmt(pl.dist) + ' m';
    } else {
      baseTxt = C.meas ? 'The correction is built from the selected measurement.' : 'Correction loaded from a preset file (no measurement at this seat yet).';
    }
    const music = C.profile === 'music';
    $('#tab-correct').innerHTML = `<div class="wrap1">
      <div class="card">
        <h3><span class="hnum">01</span>Listening mode and volume</h3>
        <div class="modes">
          <button class="mode${C.profile === 'film' ? ' on' : ''}" data-mode="film"><b>Cinema</b><small>The correction as measured</small></button>
          <button class="mode${music ? ' on' : ''}" data-mode="music"><b>Music</b><small>+2 dB bass, +1.5 dB highs</small></button>
        </div>
        <label class="chk upmix${music ? '' : ' dim'}"><input type="checkbox" data-upmix="1"${C.upmixMusic ? ' checked' : ''}${music ? '' : ' disabled'}> <span>Music mode: upmix stereo to 5.1</span></label>
        <p class="note">Stereo music is sent to all speakers (centre and surrounds). Real 5.1 films stay 5.1. Only active in Music mode.</p>
        <div class="volrow">
          <button class="sm" id="btnMute" title="Mute">${C.mute ? 'Muted' : 'Mute'}</button>
          <input type="range" id="volRange" data-vol="1" min="-40" max="0" step="0.5" value="${C.vol}" aria-label="Volume">
          <output id="volOut">${nfmt(C.vol)} dB</output>
        </div>
        <p class="note">0 dB is full volume (with the correction headroom included). The lower the number, the quieter it is.</p>
        <label class="chk"><input type="checkbox" data-corr="1"${C.corrOn ? ' checked' : ''}> <span>Correction on</span></label>
      </div>
      <div class="card">
        <h3><span class="hnum">02</span>Bass and speech</h3>
        <div class="tonegrid">
          <div class="toneblk">
            <label class="tlab" for="toneBass">Bass <small>low shelf 120 Hz · every speaker</small></label>
            <div class="volrow"><input type="range" id="toneBass" data-tone="bass" min="-6" max="6" step="0.5" value="${C.tone.bass}" aria-label="Bass">
              <output id="toneBassOut">${sgn(C.tone.bass)} dB</output></div>
          </div>
          <div class="toneblk">
            <label class="tlab" for="toneSpeech">Speech <small>centre channel + presence 2.5 kHz on the front speakers</small></label>
            <div class="volrow"><input type="range" id="toneSpeech" data-tone="speech" min="0" max="9" step="0.5" value="${C.tone.speech}" aria-label="Speech">
              <output id="toneSpeechOut">${sgn(C.tone.speech)} dB</output></div>
          </div>
        </div>
        <p class="note">Bass lifts or lowers the low end on every speaker. Speech makes voices clearer: it raises the centre channel and adds a small boost at 2.5 kHz on the front speakers. Both sit on top of the room correction and are heard at once.</p>
        <div class="bmrow">
          <label class="chk"><input type="checkbox" data-bm="on"${C.bm.on ? ' checked' : ''}> <span>Redirected bass · bass from the main speakers goes to the subwoofer</span></label>
          <div class="volrow">
            <input type="range" id="bmGain" data-bm="gain" min="-10" max="10" step="0.5" value="${C.bm.gain}"${C.bm.on ? '' : ' disabled'} aria-label="Redirected bass level">
            <output id="bmGainOut">${sgn(C.bm.gain)} dB</output>
          </div>
          <p class="note">On: the bass below 80 Hz is taken from the main speakers and played by the subwoofer. The dB sets the level of that redirected bass: 0 dB is the same level as from the speakers, negative is quieter, positive is louder. Off: the main speakers play full range and the subwoofer gets only the LFE channel.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Filters per speaker</h3>
        <p class="alert" id="corrPlace">${baseTxt}</p>
        <p class="note">Switch off a speaker you do not want to correct, or change its level, delay, phase and filters. You can also change the filter type. The change is heard at once. Use <b>Save</b> to keep it for the next start.</p>
        <div class="row"><button class="pri" id="btnSave">Save</button><span class="savestate" id="saveState">${dirty ? 'Unsaved changes' : 'Saved'}</span>
          <button class="sm" id="btnReset"${C.meas ? '' : ' disabled'}>Recalculate from measurement</button></div>
      </div>
      <div class="spklist">${Core.SPEAKERS.map(speakerHtml).join('')}</div>
    </div>`;
  }
  function render() {
    paintThemeBtn();
    const p = $('#pill'); if (p) p.innerHTML = pillHtml();
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    for (const id of ['setup', 'measure', 'correct']) { const el = document.getElementById('tab-' + id); if (el) el.hidden = id !== tab; }
    renderSetup(); renderMeasure(); renderCorrect();
  }
  function markDirty() {
    dirty = true;
    const s = $('#saveState'); if (s) s.textContent = 'Unsaved changes';
  }

  /* ---------- dragging the layout in the room ---------- */
  function svgPoint(svg, ev) {
    const r = svg.getBoundingClientRect(), R = Core.ROOM;
    return { x: (ev.clientX - r.left) / r.width * R.w, y: (ev.clientY - r.top) / r.height * R.h };
  }
  function paintMarkers(svg, layout) {
    for (const p of Core.layoutPoints(layout, C.room)) {
      const el = svg.querySelector('[data-pmk="' + p.id + '"]');
      if (el) el.setAttribute('transform', `translate(${Math.round(p.x)},${Math.round(p.y)})`);
    }
  }
  function bindRoomDrag() {
    document.addEventListener('pointerdown', e => {
      if (measuring || leveling || tab !== 'measure') return;
      const g = e.target.closest && e.target.closest('[data-pmk]');
      if (!g) return;
      const svg = $('#roomSvg'); if (!svg) return;
      if (!pointList().some(p => p.id === g.dataset.pmk)) return;
      const pt = svgPoint(svg, e);
      drag = {
        id: g.dataset.pmk, svg, sx: e.clientX, sy: e.clientY, moved: false,
        ox: pt.x - C.layout.x, oy: pt.y - C.layout.y, lay: C.layout
      };
      e.preventDefault();
    });
    document.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 5) return;
      drag.moved = true;
      const pt = svgPoint(drag.svg, e);
      const nl = Core.normLayout({ type: C.layout.type, x: pt.x - drag.ox, y: pt.y - drag.oy }, C.room);
      drag.lay = { type: nl.type, x: Math.round(nl.x), y: Math.round(nl.y) };
      paintMarkers(drag.svg, drag.lay);
    });
    document.addEventListener('pointerup', () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) {
        const changed = d.lay.x !== C.layout.x || d.lay.y !== C.layout.y;
        C.layout = d.lay;
        if (changed && C.meas) { C.meas.place = placeInfo(C.meas.place.points || 0, pointList().length); }
        saveCfg(); render();
        toast('Layout: ' + layoutName() + ' · ' + nfmt(Core.placeDist(C.layout.y, C.room)) + ' m from the front wall');
      } else {
        selectPoint(d.id);
      }
    });
  }

  /* ---------- events ---------- */
  function bind() {
    bindRoomDrag();
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = e.target.closest && e.target.closest('[data-pmk]');
      if (!g) return;
      e.preventDefault(); selectPoint(g.dataset.pmk);
    });
    document.addEventListener('click', async e => {
      const t = e.target.closest('button, [data-tab]'); if (!t) return;
      if (t.dataset.tab) {
        if (measuring || leveling) { toast('Finish or stop the current step first.'); return; }
        tab = t.dataset.tab;
        if (tab === 'measure') { await refreshMics(); }
        render(); return;
      }
      if (t.disabled) return;
      if (t.dataset.layout) { setLayout(t.dataset.layout); return; }
      if (t.dataset.psel) { selectPoint(t.dataset.psel); return; }
      if (t.id === 'btnTheme') {
        const nv = theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('rc-theme', nv); } catch (e) {}
        applyTheme(nv); return;
      }
      if (t.id === 'btnExport') { await exportCfg(); return; }
      if (t.id === 'btnImport') { await importCfg(); return; }
      if (t.id === 'btnStart') { await startAudio(); return; }
      if (t.id === 'btnStop') { await stopAudio(); return; }
      if (t.id === 'btnRefresh') { eng.devs = []; X.engine({ cmd: 'devices' }); toast('Refreshing sound cards…'); return; }
      if (t.id === 'btnMicRefresh') { await refreshMics(); render(); return; }
      if (t.id === 'btnCal') { await loadCalFile(); return; }
      if (t.id === 'btnLevels') { await runLevels(); return; }
      if (t.id === 'btnMeasure') { if (measuring) { measCancel = true; toast('Stopping measurement…'); } else await runMeasure(); return; }
      if (t.id === 'btnToCorrect') { tab = 'correct'; render(); return; }
      if (t.id === 'btnGoMeasure') { tab = 'measure'; await refreshMics(); render(); return; }
      if (t.id === 'btnMute') { C.mute = !C.mute; saveCfg(); pushConfig(); render(); return; }
      if (t.id === 'btnSave') {
        C.preset = DSP.normPreset(C.preset);
        saveCfg(); dirty = false; pushConfig();
        const s = $('#saveState'); if (s) s.textContent = 'Saved ✓';
        toast('The correction is saved.'); return;
      }
      if (t.id === 'btnReset') {
        const m = recompute();
        if (!m) { toast('No measurement at this layout to recalculate from.', true); return; }
        dirty = false; saveCfg(); pushConfig(); render(); toast('The correction is recalculated from the measurements.'); return;
      }
      if (t.dataset.mode) {
        C.profile = t.dataset.mode === 'music' ? 'music' : 'film';
        saveCfg(); pushConfig(); render(); return;
      }
      if (t.dataset.addf != null) {
        const k = +t.dataset.addf, ch = C.preset.ch[k];
        ch.peq = ch.peq || [];
        ch.peq.push({ on: true, type: 'peaking', f: 1000, g: 0, q: 1 });
        dirty = true; pushConfig(); render(); return;
      }
      if (t.dataset.f === 'del') {
        const k = +t.dataset.k, i = +t.dataset.i, ch = C.preset.ch[k];
        ch.peq.splice(i, 1); dirty = true; pushConfig(); render(); return;
      }
    });

    document.addEventListener('change', e => {
      const t = e.target; if (!t || !t.dataset) return;
      if (t.dataset.room) {
        const m = Core.layoutMeters(C.layout, C.room);
        const nr = Object.assign({}, C.room); nr[t.dataset.room] = +t.value;
        C.room = Core.normRoom(nr);
        C.spk = Core.normSpk(C.spk, C.room);
        C.layout = Core.layoutAtMeters(C.layout.type, m.x, m.d, C.room);
        const pl = pointList();
        if (!pl.some(p => p.id === C.point)) C.point = pl[0].id;
        if (C.meas) C.meas.place = placeInfo((C.meas.place && C.meas.place.points) || 0, pl.length);
        saveCfg(); render(); return;
      }
      if (t.dataset.spk && t.dataset.xy) {
        const cur = Core.normSpk(C.spk, C.room), id = t.dataset.spk;
        if (!cur[id]) return;
        cur[id] = { x: cur[id].x, y: cur[id].y };
        cur[id][t.dataset.xy === 'y' ? 'y' : 'x'] = +t.value;
        C.spk = Core.normSpk(cur, C.room);
        saveCfg(); render(); return;
      }
      if (t.dataset.lay) {
        const m = Core.layoutMeters(C.layout, C.room);
        if (t.dataset.lay === 'x') m.x = +t.value; else m.d = +t.value;
        C.layout = Core.layoutAtMeters(C.layout.type, m.x, m.d, C.room);
        if (C.meas) C.meas.place = placeInfo((C.meas.place && C.meas.place.points) || 0, pointList().length);
        saveCfg(); render(); return;
      }
      if (t.dataset.setup === 'in' || t.dataset.setup === 'out') {
        const d = eng.devs.find(x => x.id === t.value);
        if (t.dataset.setup === 'in') { C.setup.in = t.value; C.setup.inName = d ? d.name : ''; }
        else { C.setup.out = t.value; C.setup.outName = d ? d.name : ''; }
        saveCfg(); render();
        if (eng.running && !measuring && !leveling) { await_restart(); }
        return;
      }
      if (t.dataset.setup === 'ac3') {
        C.setup.ac3 = !!t.checked; saveCfg(); render();
        if (eng.running && !measuring && !leveling) await_restart();
        return;
      }
      if (t.dataset.mic === 'device') {
        const m = mics.find(x => x.deviceId === t.value);
        C.mic.deviceId = t.value; C.mic.label = m ? m.label : '';
        saveCfg(); render(); return;
      }
      if (t.dataset.curve) {
        C.curve = t.value; saveCfg();
        if (C.meas) {
          C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs);
          dirty = false; saveCfg(); pushConfig();
          toast('Curve changed: the correction is recalculated.');
        }
        render(); return;
      }
      if (t.dataset.bm) {
        if (t.dataset.bm === 'on') { C.bm.on = !!t.checked; saveCfg(); pushConfig(); render(); return; }
        if (t.dataset.bm === 'gain') C.bm.gain = clamp(+t.value || 0, -10, 10);
        saveCfg(); pushConfig(); return;
      }
      if (t.dataset.corr) { C.corrOn = !!t.checked; saveCfg(); pushConfig(); render(); return; }
      if (t.dataset.upmix) { C.upmixMusic = !!t.checked; saveCfg(); pushConfig(); render(); return; }
      if (t.dataset.sp) {
        const k = +t.dataset.k, ch = C.preset.ch[k];
        if (t.dataset.sp === 'on') ch.mute = !t.checked;
        else if (t.dataset.sp === 'inv') ch.inv = !!t.checked;
        else if (t.dataset.sp === 'gain') ch.gain = clamp(+t.value || 0, -15, 15);
        else if (t.dataset.sp === 'delay') ch.delay = clamp(+t.value || 0, 0, 50);
        markDirty(); pushConfig();
        if (t.dataset.sp === 'on') { t.closest('.card').classList.toggle('off', ch.mute); }
        return;
      }
      if (t.dataset.f) {
        const k = +t.dataset.k, i = +t.dataset.i, f = C.preset.ch[k].peq[i]; if (!f) return;
        if (t.dataset.f === 'on') f.on = !!t.checked;
        else if (t.dataset.f === 'type') { if (FTYPES.some(x => x[0] === t.value)) f.type = t.value; }
        else if (t.dataset.f === 'f') f.f = clamp(+t.value || 1000, 20, 20000);
        else if (t.dataset.f === 'g') f.g = clamp(+t.value || 0, -15, 15);
        else if (t.dataset.f === 'q') f.q = clamp(+t.value || 0, -30, 20);
        if (t.dataset.f === 'on') t.closest('.frow').classList.toggle('off', !f.on);
        markDirty(); pushConfig(); return;
      }
    });

    document.addEventListener('input', e => {
      const t = e.target;
      if (t && t.dataset && t.dataset.vol) {
        C.vol = clamp(+t.value || 0, -40, 0);
        const o = $('#volOut'); if (o) o.textContent = nfmt(C.vol) + ' dB';
        saveCfg(); pushConfig();
      }
      if (t && t.dataset && t.dataset.tone) {
        const k = t.dataset.tone === 'speech' ? 'speech' : 'bass';
        C.tone[k] = k === 'speech' ? clamp(+t.value || 0, 0, 9) : clamp(+t.value || 0, -6, 6);
        const o = $(k === 'speech' ? '#toneSpeechOut' : '#toneBassOut');
        if (o) o.textContent = sgn(C.tone[k]) + ' dB';
        saveCfg(); pushConfig();
      }
      if (t && t.dataset && t.dataset.bm === 'gain') {
        C.bm.gain = clamp(+t.value || 0, -10, 10);
        const o = $('#bmGainOut'); if (o) o.textContent = sgn(C.bm.gain) + ' dB';
        saveCfg(); pushConfig();
      }
    });
  }
  let restarting = false;
  async function await_restart() {
    if (restarting || measuring || leveling) return;
    restarting = true;
    try { await stopAudio(); await startAudio(); } finally { restarting = false; render(); }
  }

  /* ---------- start-up ---------- */
  async function init() {
    try {
      const raw = await X.loadBlob('uj-config.json');
      if (raw) applyCfg(JSON.parse(raw));
    } catch (e) {}
    if (X.on) X.on('engine', onEngine);
    bind();
    render();
    try { X.engine({ cmd: 'devices' }); } catch (e) {}
    refreshMics().then(() => { if (tab === 'measure' || !C.mic.deviceId) render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
