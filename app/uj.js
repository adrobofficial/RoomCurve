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

  const FTYPES = [
    ['peaking', 'Peak'], ['lowshelf', 'Low shelf'], ['highshelf', 'High shelf'],
    ['highpass', 'High-pass'], ['lowpass', 'Low-pass'], ['notch', 'Notch']
  ];

  function defaultCfg() {
    const places = Core.defaultPlaces();
    return {
      setup: { in: '', inName: '', out: '', outName: '', ac3: false },
      vol: 0, mute: false, profile: 'film', upmixMusic: false,
      mic: { deviceId: '', label: '', calName: '', calPts: null },
      curve: 'home', meas: null, preset: null, corrOn: true,
      places, place: places[0].id, measures: {}
    };
  }
  const C = defaultCfg();
  const eng = { ready: false, running: false, devs: [], asio: [], status: null, err: '' };
  let tab = 'setup';
  let mics = [];
  let dirty = false;
  let measuring = false, measCancel = false, measIdx = -1, measProgress = 0;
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
    let places = Array.isArray(o.places) ? o.places.map(sanitizePlace).filter(Boolean) : [];
    if (!places.length) places = d.places;
    const measures = {};
    if (o.measures && typeof o.measures === 'object') {
      for (const k of Object.keys(o.measures)) if (validMeas(o.measures[k])) measures[k] = o.measures[k];
    }
    const place = places.some(p => p.id === o.place) ? o.place : places[0].id;
    // old config: one measurement without a place -> goes to the first place
    if (validMeas(o.meas) && !Object.keys(measures).length) {
      o.meas.place = o.meas.place || { type: places[0].type, name: places[0].name, dist: Core.placeDist(places[0].y) };
      measures[place] = o.meas;
    }
    C.setup = setup; C.mic = mic;
    C.places = places; C.place = place; C.measures = measures;
    C.vol = clamp(+o.vol || 0, -40, 0); C.mute = !!o.mute;
    C.profile = o.profile === 'music' ? 'music' : 'film';
    C.upmixMusic = o.upmixMusic === true;
    C.curve = Core.CURVES.some(c => c.key === o.curve) ? o.curve : 'home';
    C.corrOn = o.corrOn !== false;
    C.meas = measures[place] || null;
    const pr = o.preset ? DSP.normPreset(o.preset) : null;
    C.preset = pr || (C.meas ? Core.buildPreset(C.meas, C.curve, C.meas.fs) : null);
  }
  function sanitizePlace(p) {
    if (!p || typeof p !== 'object') return null;
    const t = Core.placeType(p.type);
    if (!Core.PLACE_TYPES.some(x => x.key === p.type)) return null;
    const R = Core.ROOM;
    const x = +p.x, y = +p.y;
    return {
      id: String(p.id || ('p' + Math.random().toString(36).slice(2, 9))),
      type: t.key, name: String(p.name || t.name).slice(0, 30),
      x: isFinite(x) ? clamp(x, R.x0 + 48, R.x1 - 48) : t.x,
      y: isFinite(y) ? clamp(y, R.y0 + 30, R.y1 - 28) : t.y
    };
  }
  const activePlace = () => C.places.find(p => p.id === C.place) || C.places[0] || null;

  /* ---------- export and import of settings ---------- */
  async function exportCfg() {
    try {
      C.preset = C.preset ? DSP.normPreset(C.preset) : null;
      const data = { app: 'RoomCurve', kind: 'uj-settings', version: 1, date: new Date().toISOString(), cfg: C };
      const p = await X.saveText('RoomCurve-settings.json', JSON.stringify(data, null, 2));
      if (p) toast('Settings saved: ' + String(p).split(/[\\/]/).pop());
    } catch (e) { toast('Export failed.', true); }
  }
  async function importCfg() {
    if (measuring) { toast('Finish or stop the measurement first.'); return; }
    try {
      const f = await X.openText(['json']);
      if (!f) return;
      let o;
      try { o = JSON.parse(f.text || ''); } catch (e) { toast('This file is not a valid RoomCurve settings file.', true); return; }
      const src = o && o.kind === 'uj-settings' && o.cfg ? o.cfg : o;
      if (!src || typeof src !== 'object' || !(src.setup || src.mic || src.preset || src.meas || src.measures)) {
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
      case 'devices': eng.ready = true; eng.devs = m.render || []; eng.asio = m.asio || []; autoPick(); if (!measuring) render(); break;
      case 'status':
        eng.running = !!m.running;
        if (m.running) {
          eng.status = m; eng.err = '';
          if (m.input) { if (m.input.id) C.setup.in = m.input.id; if (m.input.name) C.setup.inName = m.input.name; }
          if (m.output) { if (m.output.id) C.setup.out = m.output.id; if (m.output.name) C.setup.outName = m.output.name; }
          saveCfg(); pushConfig();
        }
        if (!measuring) render();
        break;
      case 'exit': eng.running = false; if (!measuring) render(); break;
      case 'error': eng.err = String(m.msg || m); if (!measuring) render(); break;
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
      const s = Core.engineSettings(C.preset, { profile: C.profile, corrOn: C.corrOn, vol: C.vol, mute: C.mute, fs, measuring, upmixMusic: C.upmixMusic });
      try {
        X.engine({ cmd: 'config', cfg: s.cfg });
        X.engine({ cmd: 'volume', db: s.db, mute: measuring ? false : !!C.mute });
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

  /* ---------- microphones ---------- */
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

  /* ---------- listening places ---------- */
  function selectPlace(id) {
    if (measuring) { toast('You cannot change the place during a measurement.'); return; }
    if (!C.places.some(p => p.id === id) || C.place === id) return;
    C.place = id;
    C.meas = C.measures[id] || null;
    if (C.meas) { C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs); dirty = false; }
    saveCfg(); pushConfig(); render();
    const p = activePlace();
    toast(C.meas ? ('Place: ' + p.name + ' · the correction is built from this measurement.') : ('Place: ' + p.name + ' · no measurement here yet.'));
  }
  function addPlace(type) {
    if (measuring) { toast('You cannot add a place during a measurement.'); return; }
    const n = C.places.filter(p => p.type === type).length + 1;
    const p = Core.newPlace(type, n);
    C.places.push(p);
    C.place = p.id; C.meas = null;
    saveCfg(); pushConfig(); render();
    toast('New place: ' + p.name + ' · drag it in the room to where you measure.');
  }
  function delPlace(id) {
    if (measuring) { toast('You cannot delete a place during a measurement.'); return; }
    const p = C.places.find(x => x.id === id); if (!p) return;
    C.places = C.places.filter(x => x.id !== id);
    delete C.measures[id];
    if (!C.places.length) C.places = Core.defaultPlaces();
    if (!C.places.some(x => x.id === C.place)) {
      C.place = C.places[0].id;
      C.meas = C.measures[C.place] || null;
      if (C.meas) C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs);
    }
    saveCfg(); pushConfig(); render();
    toast('Place deleted: ' + p.name);
  }

  /* ---------- measurement ---------- */
  async function runMeasure() {
    if (measuring) return;
    const pl = activePlace();
    if (!pl) { toast('First choose or add a measurement place (chair, armchair, sofa…).', true); return; }
    if (!C.mic.deviceId) { toast('Choose a microphone.', true); return; }
    if (!C.setup.in || !C.setup.out) { toast('First set the input and the output on the Setup page.', true); tab = 'setup'; render(); return; }
    if (!eng.running) { const ok = await startAudio(); if (!ok) return; }
    measuring = true; measCancel = false; measIdx = -1; measProgress = 0;
    render();
    let ctx = null, stream = null, proc = null, src = null, muteN = null, merger = null, srcs = [];
    try {
      pushConfig(); await sleep(350);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('The microphone is not available.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: C.mic.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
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
      const fs = ctx.sampleRate, T = 2.0, GAP = 0.35, GAIN = 0.08, PAD = 0.15;
      const sweep = CAL.makeSweep(fs, T);
      const buf = ctx.createBuffer(1, sweep.length, fs); buf.getChannelData(0).set(sweep);
      src = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(2048, 1, 1);
      const chunks = []; let frames = 0, capStart = null, first = null;
      proc.onaudioprocess = e => {
        const d = e.inputBuffer.getChannelData(0);
        if (capStart == null) capStart = ctx.currentTime - d.length / fs;
        chunks.push(new Float32Array(d)); frames += d.length;
        if (first) { const f = first; first = null; f(); }
      };
      muteN = ctx.createGain(); muteN.gain.value = 0;
      src.connect(proc); proc.connect(muteN); muteN.connect(ctx.destination);
      await ctx.resume();
      await new Promise(res => { first = res; setTimeout(res, 700); });
      const t0 = ctx.currentTime + 0.35;
      merger = ctx.createChannelMerger(6); merger.connect(ctx.destination);
      srcs = Core.CH.map((k, i) => {
        const s = ctx.createBufferSource(); s.buffer = buf;
        const g = ctx.createGain(); g.gain.value = GAIN;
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
      const rec = new Float32Array(frames); let p = 0;
      for (const c of chunks) { rec.set(c, p); p += c.length; }
      if (capStart == null || !frames) throw new Error('The microphone did not start.');

      /* analysis: one sweep per speaker -> impulse response -> frequency response */
      const padN = Math.round(PAD * fs);
      const irs = {}; const fails = [];
      Core.CH.forEach((k, i) => {
        const nom = Math.round((t0 + i * (T + GAP) - capStart) * fs);
        const a = Math.max(0, nom - padN);
        const b = Math.min(rec.length, nom + Math.round((T + GAP + 0.2) * fs));
        const seg = rec.subarray(a, b);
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
      const gdb = 20 * Math.log10(GAIN);
      const ch = {};
      for (const k of Core.CH) {
        const { ir, o, pad, snr } = irs[k];
        const res = CAL.response(ir, fs, tCommon);
        const mag = res.mag.map((v, i) => Math.round((v - gdb - (calPts ? CAL.interpLog(calPts, CAL.GRID[i]) : 0)) * 100) / 100);
        ch[k] = { mag, arr: Math.round(((o.onset - pad) / fs) * 10000) / 10000, snr };
      }
      const t = Core.placeType(pl.type);
      const meas = { date: new Date().toISOString(), fs, ch, place: { type: pl.type, name: pl.name, dist: Core.placeDist(pl.y) } };
      C.meas = meas;
      C.measures[pl.id] = meas;
      C.preset = Core.buildPreset(meas, C.curve, fs);
      C.corrOn = true; dirty = false;
      saveCfg();
      toast('Measurement done here: ' + pl.name + ' (' + t.name + '). The correction is ready and saved.');
    } catch (e) {
      toast(String((e && e.message) || e), true);
    } finally {
      for (const s of srcs) { try { s.stop(); s.disconnect(); } catch (e) {} }
      try { if (proc) proc.disconnect(); } catch (e) {}
      try { if (src) src.disconnect(); } catch (e) {}
      try { if (merger) merger.disconnect(); } catch (e) {}
      try { if (muteN) muteN.disconnect(); } catch (e) {}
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
          <p class="note">The exported file contains the sound cards, the microphone and the calibration, the target curve, the listening places, the measurements and the filters. Use it to move everything to another PC or a new installation.</p>
          <div class="row"><button class="pri" id="btnExport">Export settings</button>
            <button id="btnImport">Load settings</button></div>
          <p class="note">Loading overwrites the current settings.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>How it works</h3>
        <ol class="how">
          <li><b>Setup</b> (this page): choose the virtual cable as input and the sound card as output, then start the audio.</li>
          <li><b>Measure</b>: microphone and calibration file, target curve, then choose the place where you listen (chair, armchair, sofa…) and measure there.</li>
          <li><b>Correction</b>: the room correction is ready. Per speaker you can change the filters, switch it on or off, set the level and pick the Cinema / Music mode.</li>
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
    const placeTag = $('#mPlaceTag');
    if (placeTag) { const p = activePlace(); placeTag.textContent = p ? p.name : '—'; }
  }
  function curveOptions() {
    return Core.CURVES.map(c => `<option value="${c.key}"${c.key === C.curve ? ' selected' : ''}>${esc(c.name)} — ${esc(c.desc)}</option>`).join('');
  }
  function speakerBox(x, y, w, h, label) {
    return `<g class="spk-svg${label === 'SUB' ? ' sub' : ''}"><rect x="${x}" y="${y}" width="${w}" height="${h}"></rect><text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central">${label}</text></g>`;
  }
  function roomSvg() {
    const R = Core.ROOM;
    const grid = [];
    for (let x = R.x0 + 40; x < R.x1; x += 40) grid.push(`<line class="grid" x1="${x}" y1="${R.y0}" x2="${x}" y2="${R.y1}"></line>`);
    for (let y = R.y0 + 40; y < R.y1; y += 40) grid.push(`<line class="grid" x1="${R.x0}" y1="${y}" x2="${R.x1}" y2="${y}"></line>`);
    const spk = [
      speakerBox(108, 64, 78, 34, 'L'),
      speakerBox(261, 56, 78, 34, 'C'),
      speakerBox(414, 64, 78, 34, 'R'),
      speakerBox(261, 104, 78, 28, 'SUB'),
      speakerBox(58, 276, 44, 78, 'Ls'),
      speakerBox(498, 276, 44, 78, 'Rs')
    ].join('');
    const marks = C.places.map(p => {
      const t = Core.placeType(p.type);
      const on = p.id === C.place, done = !!C.measures[p.id];
      return `<g class="pmk${on ? ' on' : ''}" data-pmk="${esc(p.id)}" transform="translate(${Math.round(p.x)},${Math.round(p.y)})" tabindex="0" role="button" aria-label="${esc(p.name)}">
        <rect x="-48" y="-19" width="96" height="38"></rect>
        <text x="0" y="1" text-anchor="middle" dominant-baseline="central">${esc(t.short)}</text>
        ${done ? `<rect class="tick" x="36" y="-28" width="21" height="21"></rect><text class="tickt" x="46.5" y="-17" text-anchor="middle" dominant-baseline="central">✓</text>` : ''}
      </g>`;
    }).join('');
    return `<svg id="roomSvg" class="room" viewBox="0 0 ${R.w} ${R.h}" role="img" aria-label="Top view of the room with the speakers and the listening places">
      <rect class="room-bg" x="${R.x0}" y="${R.y0}" width="${R.x1 - R.x0}" height="${R.y1 - R.y0}"></rect>
      ${grid.join('')}
      <text class="wall" x="${R.x0 + 12}" y="${R.y0 + 18}">FRONT WALL · SPEAKERS</text>
      <text class="wall" x="${R.x0 + 12}" y="${R.y1 - 10}">REAR WALL</text>
      ${spk}${marks}
    </svg>`;
  }
  function renderMeasure() {
    const micOpts = `<option value="">— choose —</option>` +
      (C.mic.deviceId && !mics.some(m => m.deviceId === C.mic.deviceId) ? `<option value="${esc(C.mic.deviceId)}" selected>${esc(C.mic.label || 'Microphone')} (not connected)</option>` : '') +
      mics.map(m => `<option value="${esc(m.deviceId)}"${m.deviceId === C.mic.deviceId ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
    const cal = C.mic.calPts && C.mic.calPts.length;
    const ap = activePlace();
    const done = ap && C.measures[ap.id];
    const at = ap ? Core.placeType(ap.type) : null;
    const plist = C.places.map(p => {
      const t = Core.placeType(p.type), m = C.measures[p.id];
      return `<div class="prow${p.id === C.place ? ' on' : ''}">
        <button class="pmain" data-psel="${esc(p.id)}"${measuring ? ' disabled' : ''}>
          <span class="pbadge">${esc(t.short)}</span>
          <span class="pinfo"><b>${esc(p.name)}</b><small>${esc(t.name)} · ${nfmt(Core.placeDist(p.y))} m from the front wall</small></span>
          <span class="pst">${m ? 'Measured · ' + esc(new Date(m.date).toLocaleDateString('en-GB')) : 'Not measured'}</span>
        </button>
        <button class="x" data-pdel="${esc(p.id)}" title="Delete place" aria-label="Delete ${esc(p.name)}"${measuring ? ' disabled' : ''}>×</button>
      </div>`;
    }).join('');
    const addBtns = Core.PLACE_TYPES.map(t => `<button class="addbtn" data-addplace="${t.key}"${measuring ? ' disabled' : ''}>+ ${esc(t.name)}</button>`).join('');
    $('#tab-measure').innerHTML = `<div class="wrap1">
      <div class="grid2">
        <div class="card">
          <h3><span class="hnum">01</span>Microphone and calibration</h3>
          <label class="fld"><span>Microphone <small>e.g. UMIK-1</small></span>
            <select data-mic="device"${measuring ? ' disabled' : ''}>${micOpts}</select></label>
          <div class="row"><button id="btnCal"${measuring ? ' disabled' : ''}>Load calibration file</button>
            <button class="sm" id="btnMicRefresh"${measuring ? ' disabled' : ''}>Refresh</button></div>
          ${cal ? `<p class="alert ok">Calibration file: ${esc(C.mic.calName || 'loaded')} · ${C.mic.calPts.length} points</p>`
                : `<p class="alert bad">No calibration file. Without it the measurement is reliable only in the bass.</p>`}
          <p class="note">The file is the .txt or .cal file that came with the microphone (use the 90° file if the microphone points up).</p>
        </div>
        <div class="card">
          <h3><span class="hnum">02</span>Target curve</h3>
          <label class="fld"><span>Target curve <small>this sets the sound the system is tuned to</small></span>
            <select data-curve="1"${measuring ? ' disabled' : ''}>${curveOptions()}</select></label>
          <p class="note">The curve can be changed at any time. If a measurement exists, the correction is recalculated at once.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Where do you measure? <span class="hl" id="mPlaceTag">${esc(ap ? ap.name : '—')}</span></h3>
        <div class="roomwrap">
          ${roomSvg()}
          <div class="roominfo">
            <p class="note">Choose the place where you listen (chair, armchair, sofa, desk, bed, standing), or add a new one. Drag the marker to where the microphone will be: closer to the front wall means a shorter distance.</p>
            <div class="legend"><span><i class="lg blk"></i>Speaker (L, C, R, SUB, Ls, Rs)</span><span><i class="lg yl"></i>The chosen place</span><span><i class="lg tk">✓</i>Already measured</span></div>
            <div class="plist">${plist}</div>
            <div class="addrow"><span class="addlbl">New place:</span>${addBtns}</div>
          </div>
        </div>
      </div>
      <div class="card measurecard">
        <h3><span class="hnum">04</span>Measurement at the chosen place</h3>
        ${ap ? `<p class="note">Chosen place: <b>${esc(ap.name)}</b> (${esc(at.name)}, ${nfmt(Core.placeDist(ap.y))} m). Put the microphone there, at ear height. Keep quiet, close the windows, set the amplifier to your normal listening volume. In one run the program measures all 6 speakers (about 15 s), then builds and saves the correction.</p>
        <div class="prog"><i id="mprog" style="width:${Math.round(measProgress * 100)}%"></i></div>
        <p class="mcur" id="mcur"></p>
        <div class="row">
          <button class="pri big" id="btnMeasure">${measuring ? 'Stop measurement' : done ? 'Measure again here' : 'Start measurement here'}</button>
          ${done && !measuring ? `<button id="btnToCorrect">Go to Correction →</button>` : ''}
        </div>
        ${done && !measuring ? `<p class="alert ok">Last measurement here: ${esc(new Date(done.date).toLocaleString('en-GB'))} · target curve: ${esc((Core.CURVES.find(c => c.key === C.curve) || {}).name || C.curve)} · the correction is saved.</p>` : ''}`
        : `<p class="alert bad">No place is chosen. Add a place with the buttons above (e.g. Chair), then start the measurement.</p>`}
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
    const plName = pl ? Core.placeType(pl.type).name : '';
    const plLabel = pl ? (String(pl.name).toLowerCase() === plName.toLowerCase() ? pl.name : pl.name + ' · ' + plName) : '';
    const baseTxt = pl ? ('Correction based on: ' + esc(plLabel) + ' · ' + nfmt(pl.dist) + ' m')
      : (C.meas ? 'The correction is built from the selected measurement.' : 'No measurement at this place yet: the correction is from the last measurement.');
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
        <h3><span class="hnum">02</span>Filters per speaker</h3>
        <p class="alert" id="corrPlace">${baseTxt}</p>
        <p class="note">Switch off a speaker you do not want to correct, or change its level, delay, phase and filters. You can also change the filter type. The change is heard at once. Use <b>Save</b> to keep it for the next start.</p>
        <div class="row"><button class="pri" id="btnSave">Save</button><span class="savestate" id="saveState">${dirty ? 'Unsaved changes' : 'Saved'}</span>
          <button class="sm" id="btnReset"${C.meas ? '' : ' disabled'}>Recalculate from measurement</button></div>
      </div>
      <div class="spklist">${Core.SPEAKERS.map(speakerHtml).join('')}</div>
    </div>`;
  }
  function render() {
    const p = $('#pill'); if (p) p.innerHTML = pillHtml();
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    for (const id of ['setup', 'measure', 'correct']) { const el = document.getElementById('tab-' + id); if (el) el.hidden = id !== tab; }
    renderSetup(); renderMeasure(); renderCorrect();
  }
  function markDirty() {
    dirty = true;
    const s = $('#saveState'); if (s) s.textContent = 'Unsaved changes';
  }

  /* ---------- dragging a place marker in the room ---------- */
  function svgPoint(svg, ev) {
    const r = svg.getBoundingClientRect(), R = Core.ROOM;
    return { x: (ev.clientX - r.left) / r.width * R.w, y: (ev.clientY - r.top) / r.height * R.h };
  }
  function bindRoomDrag() {
    document.addEventListener('pointerdown', e => {
      if (measuring || tab !== 'measure') return;
      const g = e.target.closest && e.target.closest('[data-pmk]');
      if (!g) return;
      const svg = $('#roomSvg'); if (!svg) return;
      const p = C.places.find(x => x.id === g.dataset.pmk); if (!p) return;
      const pt = svgPoint(svg, e);
      drag = { id: p.id, el: g, svg, dx: pt.x - p.x, dy: pt.y - p.y, sx: e.clientX, sy: e.clientY, moved: false };
      e.preventDefault();
    });
    document.addEventListener('pointermove', e => {
      if (!drag) return;
      const R = Core.ROOM, p = C.places.find(x => x.id === drag.id); if (!p) { drag = null; return; }
      if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 5) return;
      drag.moved = true;
      const pt = svgPoint(drag.svg, e);
      p.x = clamp(pt.x - drag.dx, R.x0 + 48, R.x1 - 48);
      p.y = clamp(pt.y - drag.dy, R.y0 + 30, R.y1 - 28);
      drag.el.setAttribute('transform', `translate(${Math.round(p.x)},${Math.round(p.y)})`);
    });
    document.addEventListener('pointerup', () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) {
        const p = C.places.find(x => x.id === d.id);
        saveCfg();
        const tag = $('#mPlaceTag'); if (tag && p && p.id === C.place) tag.textContent = p.name;
        render();
        if (p) toast('Place: ' + p.name + ' · ' + nfmt(Core.placeDist(p.y)) + ' m from the front wall');
      } else {
        selectPlace(d.id);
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
      e.preventDefault(); selectPlace(g.dataset.pmk);
    });
    document.addEventListener('click', async e => {
      const t = e.target.closest('button, [data-tab]'); if (!t) return;
      if (t.dataset.tab) {
        if (measuring) { toast('Finish or stop the measurement first.'); return; }
        tab = t.dataset.tab;
        if (tab === 'measure') { await refreshMics(); }
        render(); return;
      }
      if (t.disabled) return;
      if (t.dataset.psel) { selectPlace(t.dataset.psel); return; }
      if (t.dataset.pdel) { delPlace(t.dataset.pdel); return; }
      if (t.dataset.addplace) { addPlace(t.dataset.addplace); return; }
      if (t.id === 'btnExport') { await exportCfg(); return; }
      if (t.id === 'btnImport') { await importCfg(); return; }
      if (t.id === 'btnStart') { await startAudio(); return; }
      if (t.id === 'btnStop') { await stopAudio(); return; }
      if (t.id === 'btnRefresh') { eng.devs = []; X.engine({ cmd: 'devices' }); toast('Refreshing sound cards…'); return; }
      if (t.id === 'btnMicRefresh') { await refreshMics(); render(); return; }
      if (t.id === 'btnCal') { await loadCalFile(); return; }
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
        if (!C.meas) { toast('No measurement at this place to recalculate from.', true); return; }
        C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs);
        dirty = false; saveCfg(); pushConfig(); render(); toast('The correction is recalculated from the measurement.'); return;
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
      if (t.dataset.setup === 'in' || t.dataset.setup === 'out') {
        const d = eng.devs.find(x => x.id === t.value);
        if (t.dataset.setup === 'in') { C.setup.in = t.value; C.setup.inName = d ? d.name : ''; }
        else { C.setup.out = t.value; C.setup.outName = d ? d.name : ''; }
        saveCfg(); render();
        if (eng.running && !measuring) { await_restart(); }
        return;
      }
      if (t.dataset.setup === 'ac3') {
        C.setup.ac3 = !!t.checked; saveCfg(); render();
        if (eng.running && !measuring) await_restart();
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
    });
  }
  let restarting = false;
  async function await_restart() {
    if (restarting || measuring) return;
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
