/* RoomCurve - új, egyszerű felület (magyar): 3 lap = Beállítás, Mérés, Korrekció.
   Csak a helyi motort (cabina.engine) és a helyi fájlokat használja. Semmilyen hálózat. */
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
  const nfmt = (v, d = 1) => (+v || 0).toFixed(d).replace('.', ',');

  function defaultCfg() {
    const places = Core.defaultPlaces();
    return {
      setup: { in: '', inName: '', out: '', outName: '', ac3: false },
      vol: 0, mute: false, profile: 'film',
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

  /* ---------- üzenet és mentés ---------- */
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

  /* Beállítások betöltése egy tetszőleges objektumból (indulás, import). Minden mező biztonságosan javul. */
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
    // régi config: egyetlen mérés hely nélkül -> az első helyhez kerül
    if (validMeas(o.meas) && !Object.keys(measures).length) {
      o.meas.place = o.meas.place || { type: places[0].type, name: places[0].name, dist: Core.placeDist(places[0].y) };
      measures[place] = o.meas;
    }
    C.setup = setup; C.mic = mic;
    C.places = places; C.place = place; C.measures = measures;
    C.vol = clamp(+o.vol || 0, -40, 0); C.mute = !!o.mute;
    C.profile = o.profile === 'music' ? 'music' : 'film';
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

  /* ---------- beállítások exportálása és betöltése ---------- */
  async function exportCfg() {
    try {
      C.preset = C.preset ? DSP.normPreset(C.preset) : null;
      const data = { app: 'RoomCurve', kind: 'uj-settings', version: 1, date: new Date().toISOString(), cfg: C };
      const p = await X.saveText('RoomCurve-beallitasok.json', JSON.stringify(data, null, 2));
      if (p) toast('A beállítások elmentve: ' + String(p).split(/[\\/]/).pop());
    } catch (e) { toast('Az exportálás nem sikerült.', true); }
  }
  async function importCfg() {
    if (measuring) { toast('Előbb fejezd be vagy szakítsd meg a mérést.'); return; }
    try {
      const f = await X.openText(['json']);
      if (!f) return;
      let o;
      try { o = JSON.parse(f.text || ''); } catch (e) { toast('Ez a fájl nem érvényes RoomCurve beállítás.', true); return; }
      const src = o && o.kind === 'uj-settings' && o.cfg ? o.cfg : o;
      if (!src || typeof src !== 'object' || !(src.setup || src.mic || src.preset || src.meas || src.measures)) {
        toast('Ez a fájl nem RoomCurve beállítás.', true); return;
      }
      applyCfg(src);
      dirty = false; saveCfg(); pushConfig(); render();
      if (eng.running) await_restart();
      toast('Beállítások betöltve: ' + f.name);
    } catch (e) { toast('A fájl nem olvasható.', true); }
  }

  /* ---------- motor ---------- */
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
      const s = Core.engineSettings(C.preset, { profile: C.profile, corrOn: C.corrOn, vol: C.vol, mute: C.mute, fs, measuring });
      try {
        X.engine({ cmd: 'config', cfg: s.cfg });
        X.engine({ cmd: 'volume', db: s.db, mute: measuring ? false : !!C.mute });
      } catch (e) {}
    }, 40);
  }
  async function startAudio() {
    if (!C.setup.in || !C.setup.out) { toast('Válaszd ki a bemenetet és a kimenetet.', true); return false; }
    if (C.setup.in === C.setup.out) { toast('A bemenet és a kimenet nem lehet ugyanaz a hangkártya.', true); return false; }
    eng.err = '';
    X.engine({
      cmd: 'start', in: C.setup.in, out: C.setup.out, inName: C.setup.inName || '', outName: C.setup.outName || '',
      mode: 'exclusive', asio: '', asioMap: [0, 1, 2, 3, 6, 7, 4, 5], bitstream: C.setup.ac3 ? 'ac3' : ''
    });
    const ok = await waitFor(() => eng.running || !!eng.err, 5000);
    if (ok && eng.running) { await sleep(120); pushConfig(); render(); return true; }
    toast(eng.err ? ('Az audio nem indult el: ' + eng.err) : 'Az audio nem indult el. Nézd meg a hangkártyákat a Beállítás lapon.', true);
    render();
    return false;
  }
  async function stopAudio() {
    try { X.engine({ cmd: 'stop' }); } catch (e) {}
    await waitFor(() => !eng.running, 2500);
    render();
  }

  /* ---------- mikrofonok ---------- */
  async function refreshMics() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { mics = []; return; }
      const list = await navigator.mediaDevices.enumerateDevices();
      mics = list.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || ('Mikrofon ' + (i + 1)) }));
    } catch (e) { mics = []; }
  }
  async function loadCalFile() {
    try {
      const f = await X.openText(['txt', 'cal']);
      if (!f) return;
      const r = CAL.parseCal(f.text || '');
      if (!r.pts || !r.pts.length) { toast('Ebből a fájlból nem tudtam kalibrációs adatot olvasni.', true); return; }
      C.mic.calName = f.name; C.mic.calPts = r.pts;
      saveCfg(); render(); toast('Kalibrációs fájl betöltve: ' + f.name + ' (' + r.pts.length + ' pont)');
    } catch (e) { toast('A fájl nem olvasható.', true); }
  }

  /* ---------- mérési helyek ---------- */
  function selectPlace(id) {
    if (measuring) { toast('Mérés közben nem lehet helyet váltani.'); return; }
    if (!C.places.some(p => p.id === id) || C.place === id) return;
    C.place = id;
    C.meas = C.measures[id] || null;
    if (C.meas) { C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs); dirty = false; }
    saveCfg(); pushConfig(); render();
    const p = activePlace();
    toast(C.meas ? ('Hely: ' + p.name + ' · a korrekció ebből a mérésből készült.') : ('Hely: ' + p.name + ' · itt még nincs mérés.'));
  }
  function addPlace(type) {
    if (measuring) { toast('Mérés közben nem lehet új helyet felvenni.'); return; }
    const n = C.places.filter(p => p.type === type).length + 1;
    const p = Core.newPlace(type, n);
    C.places.push(p);
    C.place = p.id; C.meas = null;
    saveCfg(); pushConfig(); render();
    toast('Új hely: ' + p.name + ' · húzd a szobában oda, ahol mérsz.');
  }
  function delPlace(id) {
    if (measuring) { toast('Mérés közben nem lehet helyet törölni.'); return; }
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
    toast('Hely törölve: ' + p.name);
  }

  /* ---------- mérés ---------- */
  async function runMeasure() {
    if (measuring) return;
    const pl = activePlace();
    if (!pl) { toast('Előbb válassz vagy hozz létre egy mérési helyet (szék, fotel, kanapé…).', true); return; }
    if (!C.mic.deviceId) { toast('Válassz mikrofont.', true); return; }
    if (!C.setup.in || !C.setup.out) { toast('Előbb állítsd be a bemenetet és a kimenetet.', true); tab = 'setup'; render(); return; }
    if (!eng.running) { const ok = await startAudio(); if (!ok) return; }
    measuring = true; measCancel = false; measIdx = -1; measProgress = 0;
    render();
    let ctx = null, stream = null, proc = null, src = null, muteN = null, merger = null, srcs = [];
    try {
      pushConfig(); await sleep(350);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('A mikrofon nem érhető el.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: C.mic.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      // a mérési jelet a virtuális kábelre küldjük, onnan megy át a motoron a hangfalak felé
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const want = (C.setup.inName || '').toLowerCase();
        const outs = devs.filter(d => d.kind === 'audiooutput');
        const hit = outs.find(d => d.label && d.label.toLowerCase() === want) ||
          outs.find(d => d.label && want && (d.label.toLowerCase().includes(want) || want.includes(d.label.toLowerCase().replace(/\s*\(.*$/, ''))));
        if (hit && ctx.setSinkId) { try { await ctx.setSinkId(hit.deviceId); } catch (e) {} }
      } catch (e) {}
      const maxCh = ctx.destination.maxChannelCount || 2;
      if (maxCh < 6) throw new Error('A virtuális kábel csak ' + maxCh + ' csatornás. Windows hangbeállításban állítsd 5.1-re (CABLE Input → Configure → 5.1 Surround).');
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
      if (measCancel) throw new Error('A mérést megszakítottad.');
      measIdx = Core.CH.length; measProgress = 1; paintMeasure();
      const rec = new Float32Array(frames); let p = 0;
      for (const c of chunks) { rec.set(c, p); p += c.length; }
      if (capStart == null || !frames) throw new Error('A mikrofon nem indult el.');

      /* elemzés: minden hangfal külön sweepje -> impulzusválasz -> frekvenciamenet */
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
        throw new Error('A mikrofon nem hallotta: ' + nm + '. Ellenőrizd a hangfalakat, a kábeleket, az erősítő hangerejét és a mikrofont, majd mérd újra.');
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
      toast('A mérés kész itt: ' + pl.name + ' (' + t.name + '). A korrekció elkészült és el van mentve.');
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

  /* ---------- felület ---------- */
  function pillHtml() {
    const on = eng.running, corr = on && C.preset && C.corrOn;
    const st = !on ? 'Az audio áll' : C.mute ? 'Audio fut · némítva' : corr ? 'Korrekció aktív' : 'Audio fut · korrekció nélkül';
    return `<span class="dot ${corr ? 'ok' : on ? 'warn' : ''}"></span><div><b>${st}</b><small>${on && eng.status ? esc(eng.status.output.name || '') + (C.setup.ac3 ? ' · AC3' : '') : 'Indítsd el az audio-t a Beállítás lapon'}</small></div>`;
  }
  function devOptions(list, sel, selName) {
    let h = '';
    if (sel && !list.some(d => d.id === sel)) h += `<option value="${esc(sel)}" selected>${esc(selName || sel)} (nincs csatlakoztatva)</option>`;
    h += `<option value="">— válassz —</option>`;
    h += list.map(d => `<option value="${esc(d.id)}"${d.id === sel ? ' selected' : ''}>${esc(d.name)} · ${d.ch} csatorna · ${(d.rate / 1000).toFixed(1)} kHz</option>`).join('');
    return h;
  }
  function ioCardHtml(compact) {
    const noCable = eng.ready && eng.devs.length && !eng.devs.some(d => isVirtual(d.name));
    return `<div class="card">
      <h3><span class="hnum">${compact ? '02' : '01'}</span>Hangkártyák</h3>
      ${noCable ? `<p class="alert bad">Nem találom a VB-CABLE-t. Telepítsd a VB-CABLE-t (vb-audio.com/Cable), majd indítsd újra a Windows-t, és frissítsd a listát.</p>` : ''}
      <label class="fld"><span>Bemenet · virtuális kábel <small>ide érkezik minden program hangja (CABLE Input)</small></span>
        <select data-setup="in">${devOptions(eng.devs, C.setup.in, C.setup.inName)}</select></label>
      <label class="fld"><span>Kimenet · hangkártya <small>erre van kötve az erősítő és a hangfalak</small></span>
        <select data-setup="out">${devOptions(eng.devs, C.setup.out, C.setup.outName)}</select></label>
      <label class="chk"><input type="checkbox" data-setup="ac3"${C.setup.ac3 ? ' checked' : ''}> <span>AC3 kimenet (optikai vagy HDMI erősítőhöz)</span></label>
      <p class="note">Csak akkor kell, ha az erősítő csak tömörített AC3-at fogad. A javított 5.1 hang a kiválasztott kimeneten AC3-ként megy ki.</p>
      ${compact ? '' : `<div class="row"><button class="pri" id="btnStart"${eng.running ? ' hidden' : ''}>Audio indítása</button>
        <button id="btnStop"${eng.running ? '' : ' hidden'}>Audio leállítása</button>
        <button class="sm" id="btnRefresh">Hangkártyák frissítése</button></div>`}
      ${eng.err ? `<p class="alert bad">Motor: ${esc(eng.err)}</p>` : ''}
      ${eng.running ? `<p class="alert ok">Audio fut · bemenet: ${esc((eng.status && eng.status.input && eng.status.input.name) || C.setup.inName || '—')} · kimenet: ${esc((eng.status && eng.status.output && eng.status.output.name) || C.setup.outName || '—')} · ${(eng.status && eng.status.output && eng.status.output.rate ? (eng.status.output.rate / 1000) : 48)} kHz</p>` : `<p class="note">Az audio jelenleg áll.</p>`}
    </div>`;
  }
  function renderSetup() {
    $('#tab-setup').innerHTML = `<div class="wrap1">
      <div class="grid2">
        ${ioCardHtml(false)}
        <div class="card">
          <h3><span class="hnum">02</span>Beállítások mentése, betöltése</h3>
          <p class="note">Az exportált fájl tartalmazza a hangkártyákat, a mikrofont és a kalibrációt, a célgörbét, a mérési helyeket, a méréseket és a szűrőket. Ezzel tudod átvinni másik gépre vagy egy új telepítésbe.</p>
          <div class="row"><button class="pri" id="btnExport">Beállítások exportálása</button>
            <button id="btnImport">Beállítások betöltése</button></div>
          <p class="note">A betöltés felülírja a mostani beállításokat.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Hogyan működik</h3>
        <ol class="how">
          <li><b>Beállítás</b> (ez a lap): válaszd ki a virtuális kábelt bemenetnek és a hangkártyát kimenetnek, majd indítsd el az audio-t.</li>
          <li><b>Mérés</b>: mikrofon és kalibrációs fájl, célgörbe, majd válaszd ki a helyet (szék, fotel, kanapé…), ahol mérsz / hallgatsz, és mérd meg ott.</li>
          <li><b>Korrekció</b>: kész a szoba-korrekció. Hangfalanként állíthatod a szűrőket, a be/ki kapcsolást, a hangerejét és a Mozi / Zene módot.</li>
        </ol>
        <p class="note">A Windows hangbeállításaiban (mmsys.cpl) állítsd a CABLE Input-ot 5.1-re és tedd alapértelmezetté, hogy minden program hangja átmenjen a korrekción.</p>
      </div></div>`;
  }

  function paintMeasure() {
    const bar = $('#mprog'); if (bar) bar.style.width = Math.round(measProgress * 100) + '%';
    const info = $('#mcur');
    if (info) {
      if (!measuring) info.textContent = '';
      else if (measIdx < 0) info.textContent = 'Felkészülés…';
      else if (measIdx >= Core.CH.length) info.textContent = 'Elemzés…';
      else {
        const s = Core.SPEAKERS.find(x => x.k === Core.CH[measIdx]);
        info.textContent = 'Mérés: ' + (measIdx + 1) + ' / ' + Core.CH.length + (s ? ' · ' + s.name : '');
      }
    }
    const btn = $('#btnMeasure');
    if (btn && measuring) btn.textContent = 'Mérés megszakítása';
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
        <rect x="-46" y="-19" width="92" height="38"></rect>
        <text x="0" y="1" text-anchor="middle" dominant-baseline="central">${esc(t.short)}</text>
        ${done ? `<rect class="tick" x="34" y="-28" width="21" height="21"></rect><text class="tickt" x="44.5" y="-17" text-anchor="middle" dominant-baseline="central">✓</text>` : ''}
      </g>`;
    }).join('');
    return `<svg id="roomSvg" class="room" viewBox="0 0 ${R.w} ${R.h}" role="img" aria-label="A szoba felülnézete a hangfalakkal és a mérési helyekkel">
      <rect class="room-bg" x="${R.x0}" y="${R.y0}" width="${R.x1 - R.x0}" height="${R.y1 - R.y0}"></rect>
      ${grid.join('')}
      <text class="wall" x="${R.x0 + 12}" y="${R.y0 + 18}">ELÜLSŐ FAL · HANGFALAK</text>
      <text class="wall" x="${R.x0 + 12}" y="${R.y1 - 10}">HÁTSÓ FAL</text>
      ${spk}${marks}
    </svg>`;
  }
  function renderMeasure() {
    const micOpts = `<option value="">— válassz —</option>` +
      (C.mic.deviceId && !mics.some(m => m.deviceId === C.mic.deviceId) ? `<option value="${esc(C.mic.deviceId)}" selected>${esc(C.mic.label || 'Mikrofon')} (nincs csatlakoztatva)</option>` : '') +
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
          <span class="pinfo"><b>${esc(p.name)}</b><small>${esc(t.name)} · ${nfmt(Core.placeDist(p.y))} m az elülső faltól</small></span>
          <span class="pst">${m ? 'Megmérve · ' + esc(new Date(m.date).toLocaleDateString('hu-HU')) : 'Nincs mérve'}</span>
        </button>
        <button class="x" data-pdel="${esc(p.id)}" title="Hely törlése" aria-label="${esc(p.name)} törlése"${measuring ? ' disabled' : ''}>×</button>
      </div>`;
    }).join('');
    const addBtns = Core.PLACE_TYPES.map(t => `<button class="addbtn" data-addplace="${t.key}"${measuring ? ' disabled' : ''}>+ ${esc(t.name)}</button>`).join('');
    $('#tab-measure').innerHTML = `<div class="wrap1">
      <div class="grid2">
        <div class="card">
          <h3><span class="hnum">01</span>Mikrofon és kalibráció</h3>
          <label class="fld"><span>Mikrofon <small>pl. UMIK-1</small></span>
            <select data-mic="device"${measuring ? ' disabled' : ''}>${micOpts}</select></label>
          <div class="row"><button id="btnCal"${measuring ? ' disabled' : ''}>Kalibrációs fájl betöltése</button>
            <button class="sm" id="btnMicRefresh"${measuring ? ' disabled' : ''}>Frissítés</button></div>
          ${cal ? `<p class="alert ok">Kalibrációs fájl: ${esc(C.mic.calName || 'betöltve')} · ${C.mic.calPts.length} pont</p>`
                : `<p class="alert bad">Nincs kalibrációs fájl. Enélkül a mérés csak a basszusban megbízható.</p>`}
          <p class="note">A fájl a mikrofonhoz adott .txt vagy .cal fájl (a mikrofonnak a 90°-os fájlja kell, ha felfelé néz).</p>
        </div>
        <div class="card">
          <h3><span class="hnum">02</span>Célgörbe</h3>
          <label class="fld"><span>Célgörbe <small>ez határozza meg, milyen hangzásra igazítja a rendszert</small></span>
            <select data-curve="1"${measuring ? ' disabled' : ''}>${curveOptions()}</select></label>
          <p class="note">A görbe bármikor módosítható. Ha már van mérés, a korrekció azonnal újraszámol.</p>
        </div>
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Hol mérsz? <span class="hl" id="mPlaceTag">${esc(ap ? ap.name : '—')}</span></h3>
        <div class="roomwrap">
          ${roomSvg()}
          <div class="roominfo">
            <p class="note">Válaszd ki azt a helyet, ahol hallgatsz (szék, fotel, kanapé, irodaasztal, ágy, állva), vagy vegyél fel újat. A jelölőt húzd oda, ahol a mikrofon lesz: az elülső falhoz közelebb kisebb a távolság.</p>
            <div class="legend"><span><i class="lg blk"></i>Hangfal (L, C, R, SUB, Ls, Rs)</span><span><i class="lg yl"></i>A kiválasztott hely</span><span><i class="lg tk">✓</i>Már megmérve</span></div>
            <div class="plist">${plist}</div>
            <div class="addrow"><span class="addlbl">Új hely:</span>${addBtns}</div>
          </div>
        </div>
      </div>
      <div class="card measurecard">
        <h3><span class="hnum">04</span>Mérés a kiválasztott helyen</h3>
        ${ap ? `<p class="note">A kiválasztott hely: <b>${esc(ap.name)}</b> (${esc(at.name)}, ${nfmt(Core.placeDist(ap.y))} m). Tedd a mikrofont ide, fülmagasságba. Csend, csukott ablakok, normál hallgatási hangerő. A program egy menetben megméri mind a 6 hangfalat (kb. 15 mp), majd elkészíti és elmenti a korrekciót.</p>
        <div class="prog"><i id="mprog" style="width:${Math.round(measProgress * 100)}%"></i></div>
        <p class="mcur" id="mcur"></p>
        <div class="row">
          <button class="pri big" id="btnMeasure">${measuring ? 'Mérés megszakítása' : done ? 'Újramérés ezen a helyen' : 'Mérés indítása itt'}</button>
          ${done && !measuring ? `<button id="btnToCorrect">Tovább a korrekcióhoz →</button>` : ''}
        </div>
        ${done && !measuring ? `<p class="alert ok">Utolsó mérés ezen a helyen: ${esc(new Date(done.date).toLocaleString('hu-HU'))} · célgörbe: ${esc((Core.CURVES.find(c => c.key === C.curve) || {}).name || C.curve)} · a korrekció el van mentve.</p>` : ''}`
        : `<p class="alert bad">Nincs kiválasztott hely. Vegyél fel egy helyet a fenti gombokkal (pl. Szék), majd indítsd el a mérést.</p>`}
      </div></div>`;
  }

  const FILTNAME = t => t === 'lowshelf' ? 'Mély' : t === 'highshelf' ? 'Magas' : t === 'highpass' ? 'Vág' : t === 'lowpass' ? 'Levág' : 'Csúcs';
  function speakerHtml(s) {
    const p = C.preset, ch = p.ch[s.k];
    const frows = (ch.peq || []).map((f, i) => `<div class="frow${f.on === false ? ' off' : ''}">
        <label class="chk"><input type="checkbox" data-f="on" data-k="${s.k}" data-i="${i}"${f.on !== false ? ' checked' : ''}></label>
        <span class="ft" title="${esc(f.type)}">${FILTNAME(f.type)}</span>
        <label>Hz<input type="number" data-f="f" data-k="${s.k}" data-i="${i}" value="${f.f}" min="20" max="20000" step="1"></label>
        <label>dB<input type="number" data-f="g" data-k="${s.k}" data-i="${i}" value="${f.g}" min="-15" max="15" step="0.1"></label>
        <label>Q<input type="number" data-f="q" data-k="${s.k}" data-i="${i}" value="${f.q}" min="0.3" max="20" step="0.01"></label>
        <button class="x" data-f="del" data-k="${s.k}" data-i="${i}" title="Szűrő törlése">×</button>
      </div>`).join('');
    return `<div class="card spk${ch.mute ? ' off' : ''}" data-card="${s.k}">
      <div class="spkh"><span class="mid">${esc(s.id)}</span><b>${esc(s.name)}</b>
        <label class="chk right"><input type="checkbox" data-sp="on" data-k="${s.k}"${ch.mute ? '' : ' checked'}> <span>Bekapcsolva</span></label></div>
      <div class="spkrow">
        <label>Szint<input type="number" data-sp="gain" data-k="${s.k}" value="${ch.gain}" min="-15" max="15" step="0.5"><small>dB</small></label>
        <label>Késleltetés<input type="number" data-sp="delay" data-k="${s.k}" value="${ch.delay}" min="0" max="50" step="0.1"><small>ms</small></label>
        <label class="chk"><input type="checkbox" data-sp="inv" data-k="${s.k}"${ch.inv ? ' checked' : ''}> <span>Fordított fázis</span></label>
      </div>
      <div class="filters">${frows}
        <button class="sm" data-addf="${s.k}">+ Szűrő hozzáadása</button></div>
    </div>`;
  }
  function renderCorrect() {
    if (!C.preset) {
      $('#tab-correct').innerHTML = `<div class="wrap1"><div class="card empty"><h3>Még nincs kész korrekció</h3>
        <p>Először végezd el a mérést a Mérés lapon. Utána itt tudod hangfalanként módosítani a szűrőket.</p>
        <div class="row"><button class="pri" id="btnGoMeasure">Ugrás a méréshez</button></div></div></div>`;
      return;
    }
    const pl = C.meas && C.meas.place ? C.meas.place : null;
    const plName = pl ? Core.placeType(pl.type).name : '';
    const plLabel = pl ? (String(pl.name).toLowerCase() === plName.toLowerCase() ? pl.name : pl.name + ' · ' + plName) : '';
    const baseTxt = pl ? ('A korrekció alapja: ' + esc(plLabel) + ' · ' + nfmt(pl.dist) + ' m')
      : (C.meas ? 'A korrekció a kiválasztott mérés alapján készült.' : 'Ezen a helyen még nincs mérés: a korrekció az utolsó mérésből maradt.');
    $('#tab-correct').innerHTML = `<div class="wrap1">
      <div class="grid2">
        <div class="card">
          <h3><span class="hnum">01</span>Hallgatási mód és hangerő</h3>
          <div class="modes">
            <button class="mode${C.profile === 'film' ? ' on' : ''}" data-mode="film"><b>Mozi</b><small>A mérés szerinti korrekció</small></button>
            <button class="mode${C.profile === 'music' ? ' on' : ''}" data-mode="music"><b>Zene</b><small>+2 dB basszus, +1,5 dB magas</small></button>
          </div>
          <div class="volrow">
            <button class="sm" id="btnMute" title="Némítás">${C.mute ? 'Némítva' : 'Némítás'}</button>
            <input type="range" id="volRange" data-vol="1" min="-40" max="0" step="0.5" value="${C.vol}" aria-label="Hangerő">
            <output id="volOut">${nfmt(C.vol)} dB</output>
          </div>
          <p class="note">0 dB a teljes hangerő (a korrekció tartalékával együtt). Minél lejjebb a szám, annál halkabb.</p>
          <label class="chk"><input type="checkbox" data-corr="1"${C.corrOn ? ' checked' : ''}> <span>Korrekció bekapcsolva</span></label>
        </div>
        ${ioCardHtml(true)}
      </div>
      <div class="card">
        <h3><span class="hnum">03</span>Hangfalankénti szűrők</h3>
        <p class="alert" id="corrPlace">${baseTxt}</p>
        <p class="note">Kapcsold ki, amelyik hangfalat nem akarod korrigálni, vagy módosítsd a szintet, a késleltetést, a fázist és a szűrőket. A változás azonnal hallható. A <b>Mentés</b> gombbal marad meg a következő indításra is.</p>
        <div class="row"><button class="pri" id="btnSave">Mentés</button><span class="savestate" id="saveState">${dirty ? 'Mentetlen változás' : 'Elmentve'}</span>
          <button class="sm" id="btnReset"${C.meas ? '' : ' disabled'}>Mérésből újraszámol</button></div>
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
    const s = $('#saveState'); if (s) s.textContent = 'Mentetlen változás';
  }

  /* ---------- helyjelölő húzása a szobában ---------- */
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
        if (p) toast('Hely: ' + p.name + ' · ' + nfmt(Core.placeDist(p.y)) + ' m az elülső faltól');
      } else {
        selectPlace(d.id);
      }
    });
  }

  /* ---------- események ---------- */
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
        if (measuring) { toast('Előbb fejezd be vagy szakítsd meg a mérést.'); return; }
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
      if (t.id === 'btnRefresh') { eng.devs = []; X.engine({ cmd: 'devices' }); toast('Hangkártyák frissítése…'); return; }
      if (t.id === 'btnMicRefresh') { await refreshMics(); render(); return; }
      if (t.id === 'btnCal') { await loadCalFile(); return; }
      if (t.id === 'btnMeasure') { if (measuring) { measCancel = true; toast('Mérés megszakítása…'); } else await runMeasure(); return; }
      if (t.id === 'btnToCorrect') { tab = 'correct'; render(); return; }
      if (t.id === 'btnGoMeasure') { tab = 'measure'; await refreshMics(); render(); return; }
      if (t.id === 'btnMute') { C.mute = !C.mute; saveCfg(); pushConfig(); render(); return; }
      if (t.id === 'btnSave') {
        C.preset = DSP.normPreset(C.preset);
        saveCfg(); dirty = false; pushConfig();
        const s = $('#saveState'); if (s) s.textContent = 'Elmentve ✓';
        toast('A korrekció el van mentve.'); return;
      }
      if (t.id === 'btnReset') {
        if (!C.meas) { toast('Ezen a helyen nincs mérés, amiből újra lehetne számolni.', true); return; }
        C.preset = Core.buildPreset(C.meas, C.curve, C.meas.fs);
        dirty = false; saveCfg(); pushConfig(); render(); toast('A korrekció újraszámolva a mérésből.'); return;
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
          toast('Görbe módosítva: a korrekció újraszámolva.');
        }
        render(); return;
      }
      if (t.dataset.corr) { C.corrOn = !!t.checked; saveCfg(); pushConfig(); render(); return; }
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
        else if (t.dataset.f === 'f') f.f = clamp(+t.value || 1000, 20, 20000);
        else if (t.dataset.f === 'g') f.g = clamp(+t.value || 0, -15, 15);
        else if (t.dataset.f === 'q') f.q = clamp(+t.value || 1, 0.3, 20);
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

  /* ---------- indulás ---------- */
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
