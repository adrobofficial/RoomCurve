/* RoomCurve - új, egyszerű felület (magyar): 3 lap = Beállítás, Mérés, Korrekció.
   Csak a helyi motort (cabina.engine) és a helyi fájlokat használja. Semmilyen hálózat. */
(() => {
  'use strict';
  const DSP = window.CinemaDSP, CAL = window.CinemaCal, Core = window.UJCore;
  const X = window.cabina || {
    engine: () => Promise.resolve(false), loadBlob: async () => null, saveBlob: async () => true,
    on: () => {}, openText: async () => null, appInfo: async () => ({ version: '3.26.0' }), log: () => true
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const nfmt = (v, d = 1) => (+v || 0).toFixed(d).replace('.', ',');

  const C = {
    setup: { in: '', inName: '', out: '', outName: '', ac3: false },
    vol: 0, mute: false, profile: 'film',
    mic: { deviceId: '', label: '', calName: '', calPts: null },
    curve: 'home', meas: null, preset: null, corrOn: true
  };
  const eng = { ready: false, running: false, devs: [], asio: [], status: null, err: '' };
  let tab = 'setup';
  let mics = [];
  let dirty = false;
  let measuring = false, measCancel = false, measIdx = -1, measState = {}, measProgress = 0;
  let toastT = null, saveT = null, pushT = null;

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

  /* ---------- mérés ---------- */
  async function runMeasure() {
    if (measuring) return;
    if (!C.mic.deviceId) { toast('Válassz mikrofont.', true); return; }
    if (!C.setup.in || !C.setup.out) { toast('Előbb állítsd be a bemenetet és a kimenetet.', true); tab = 'setup'; render(); return; }
    if (!eng.running) { const ok = await startAudio(); if (!ok) return; }
    measuring = true; measCancel = false; measIdx = -1; measState = {}; measProgress = 0;
    for (const k of Core.CH) measState[k] = '';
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
        if (pk < 1e-4 || snrRaw < 8) { fails.push(k); measState[k] = 'fail'; return; }
        const ir = CAL.deconvolve(seg, sweep, fs);
        const o = CAL.onset(ir, fs);
        if (!(o.amp > 1e-6)) { fails.push(k); measState[k] = 'fail'; return; }
        irs[k] = { ir, o, pad: nom - a, snr: Math.round(snrRaw) };
        measState[k] = 'ok';
      });
      paintMeasure();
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
      C.meas = { date: new Date().toISOString(), fs, ch };
      C.preset = Core.buildPreset(C.meas, C.curve, fs);
      C.corrOn = true; dirty = false;
      saveCfg();
      toast('A mérés kész. A korrekció elkészült és el van mentve.');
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
    return `<span class="led ${corr ? 'ok' : on ? 'warn' : ''}"></span><div><b>${st}</b><small>${on && eng.status ? esc(eng.status.output.name || '') + (C.setup.ac3 ? ' · AC3' : '') : 'Indítsd el az audio-t az 1. lapon'}</small></div>`;
  }
  function devOptions(list, sel, selName, virtualHint) {
    let h = '';
    if (sel && !list.some(d => d.id === sel)) h += `<option value="${esc(sel)}" selected>${esc(selName || sel)} (nincs csatlakoztatva)</option>`;
    h += `<option value="">— válassz —</option>`;
    h += list.map(d => `<option value="${esc(d.id)}"${d.id === sel ? ' selected' : ''}>${esc(d.name)} · ${d.ch} csatorna · ${(d.rate / 1000).toFixed(1)} kHz${virtualHint && !isVirtual(d.name) && d.ch >= 2 ? '' : ''}</option>`).join('');
    return h;
  }
  function ioCardHtml(compact) {
    const noCable = eng.ready && eng.devs.length && !eng.devs.some(d => isVirtual(d.name));
    return `<div class="card">
      <h3>Hang bemenet és kimenet</h3>
      ${noCable ? `<p class="note bad">Nem találom a VB-CABLE-t. Telepítsd a VB-CABLE-t (vb-audio.com/Cable), majd indítsd újra a Windows-t és frissítsd a listát.</p>` : ''}
      <label class="fld"><span>Bemenet · virtuális kábel <small>ide érkezik minden program hangja (CABLE Input)</small></span>
        <select data-setup="in">${devOptions(eng.devs, C.setup.in, C.setup.inName)}</select></label>
      <label class="fld"><span>Kimenet · hangkártya <small>erre van kötve az erősítő és a hangfalak</small></span>
        <select data-setup="out">${devOptions(eng.devs, C.setup.out, C.setup.outName)}</select></label>
      <label class="chk"><input type="checkbox" data-setup="ac3"${C.setup.ac3 ? ' checked' : ''}> <span>AC3 kimenet (optikai vagy HDMI erősítőhöz)</span></label>
      <p class="note">Csak akkor kell, ha az erősítő csak tömörített AC3-at fogad. A javított 5.1 hang a kiválasztott kimeneten AC3-ként megy ki.</p>
      ${compact ? '' : `<div class="row"><button class="pri" id="btnStart"${eng.running ? ' hidden' : ''}>Audio indítása</button>
        <button id="btnStop"${eng.running ? '' : ' hidden'}>Audio leállítása</button>
        <button class="sm" id="btnRefresh">Hangkártyák frissítése</button></div>`}
      ${eng.err ? `<p class="note bad">Motor: ${esc(eng.err)}</p>` : ''}
      ${eng.running ? `<p class="note ok">Audio fut · bemenet: ${esc((eng.status && eng.status.input && eng.status.input.name) || C.setup.inName || '—')} · kimenet: ${esc((eng.status && eng.status.output && eng.status.output.name) || C.setup.outName || '—')} · ${(eng.status && eng.status.output && eng.status.output.rate ? (eng.status.output.rate / 1000) : 48)} kHz</p>` : `<p class="note">Az audio jelenleg áll.</p>`}
    </div>`;
  }
  function renderSetup() {
    $('#tab-setup').innerHTML = `<div class="wrap1">${ioCardHtml(false)}
      <div class="card">
        <h3>Hogyan működik</h3>
        <ol class="how">
          <li><b>Beállítás</b> (ez a lap): válaszd ki a virtuális kábelt bemenetnek és a hangkártyát kimenetnek, majd indítsd el az audio-t.</li>
          <li><b>Mérés</b>: mikrofon és kalibrációs fájl, célgörbe, majd egy gomb: a program megméri mind a 6 hangfalat.</li>
          <li><b>Korrekció</b>: kész a szoba-korrekció. Hangfalanként állíthatod a szűrőket, a hangfalonkénti be/ki kapcsolást, a hangerőt és a Film / Zene módot.</li>
        </ol>
        <p class="note">A Windows hangbeállításaiban (mmsys.cpl) állítsd a CABLE Input-ot 5.1-re és tedd alapértelmezetté, hogy minden program hangja átmenjen a korrekción.</p>
      </div></div>`;
  }

  function spkStatusLabel(k) {
    if (measState[k] === 'ok') return 'Kész';
    if (measState[k] === 'fail') return 'Nem hallható';
    const i = Core.CH.indexOf(k);
    if (measIdx >= 0 && i === measIdx) return 'Mérés…';
    if (measIdx >= 0 && i < measIdx) return 'Kész';
    return 'Várakozik';
  }
  function paintMeasure() {
    const bar = $('#mprog'); if (bar) bar.style.width = Math.round(measProgress * 100) + '%';
    for (const k of Core.CH) {
      const row = document.getElementById('mst-' + k); if (!row) continue;
      const st = spkStatusLabel(k);
      row.className = 'mrow ' + (measState[k] || (measIdx >= 0 && Core.CH.indexOf(k) === measIdx ? 'run' : ''));
      row.querySelector('.mst').textContent = st;
    }
    const btn = $('#btnMeasure'); if (btn && measuring) btn.textContent = 'Mérés megszakítása';
    const info = $('#mcur'); if (info && measuring) {
      const s = Core.SPEAKERS.find(x => x.k === Core.CH[Math.max(0, measIdx)]);
      info.textContent = measIdx < 0 ? 'Felkészülés…' : (measIdx >= Core.CH.length ? 'Elemzés…' : 'Most mér: ' + (s ? s.name : ''));
    }
  }
  function curveOptions() {
    return Core.CURVES.map(c => `<option value="${c.key}"${c.key === C.curve ? ' selected' : ''}>${esc(c.name)} — ${esc(c.desc)}</option>`).join('');
  }
  function renderMeasure() {
    const micOpts = `<option value="">— válassz —</option>` +
      (C.mic.deviceId && !mics.some(m => m.deviceId === C.mic.deviceId) ? `<option value="${esc(C.mic.deviceId)}" selected>${esc(C.mic.label || 'Mikrofon')} (nincs csatlakoztatva)</option>` : '') +
      mics.map(m => `<option value="${esc(m.deviceId)}"${m.deviceId === C.mic.deviceId ? ' selected' : ''}>${esc(m.label)}</option>`).join('');
    const cal = C.mic.calPts && C.mic.calPts.length;
    const done = C.meas && C.meas.date;
    const rows = Core.SPEAKERS.map(s => `<div class="mrow${measState[s.k] ? ' ' + measState[s.k] : ''}" id="mst-${s.k}">
        <span class="mid">${esc(s.id)}</span><b>${esc(s.name)}</b><span class="mst">${spkStatusLabel(s.k)}</span></div>`).join('');
    $('#tab-measure').innerHTML = `<div class="wrap1">
      <div class="card">
        <h3>1 · Mikrofon és kalibrációs fájl</h3>
        <label class="fld"><span>Mikrofon <small>pl. UMIK-1</small></span>
          <select data-mic="device"${measuring ? ' disabled' : ''}>${micOpts}</select></label>
        <div class="row"><button id="btnCal"${measuring ? ' disabled' : ''}>Kalibrációs fájl betöltése</button>
          <button class="sm" id="btnMicRefresh"${measuring ? ' disabled' : ''}>Frissítés</button></div>
        ${cal ? `<p class="note ok">Kalibrációs fájl: ${esc(C.mic.calName || 'betöltve')} · ${C.mic.calPts.length} pont</p>`
              : `<p class="note bad">Nincs kalibrációs fájl. Enélkül a mérés csak a basszusban megbízható.</p>`}
        <p class="note">A fájl a mikrofonhoz adott .txt vagy .cal fájl (a mikrofonnak a 90°-os fájlja kell, ha felfelé néz).</p>
      </div>
      <div class="card">
        <h3>2 · Célgörbe</h3>
        <label class="fld"><span>Célgörbe <small>ez határozza meg, milyen hangzásra igazítja a rendszert</small></span>
          <select data-curve="1"${measuring ? ' disabled' : ''}>${curveOptions()}</select></label>
        <p class="note">A görbe bármikor módosítható. Ha már van mérés, a korrekció azonnal újraszámol.</p>
      </div>
      <div class="card">
        <h3>3 · Mérés</h3>
        <p class="note">Tedd a mikrofont a hallgatási helyre (fülmagasságba). Csukd be az ablakokat, legyen csend. Az erősítő legyen normál hallgatási hangerőn. A program mind a 6 hangfalat egyenként megméri, kb. 15 másodperc alatt.</p>
        <div class="mgrid">${rows}</div>
        <div class="prog"><i id="mprog" style="width:${Math.round(measProgress * 100)}%"></i></div>
        <p class="note" id="mcur"></p>
        <div class="row">
          <button class="pri big" id="btnMeasure">${measuring ? 'Mérés megszakítása' : done ? 'Újramérés' : 'Mérés indítása'}</button>
          ${done && !measuring ? `<button id="btnToCorrect">Tovább a korrekcióhoz →</button>` : ''}
        </div>
        ${done && !measuring ? `<p class="note ok">Utolsó mérés: ${esc(new Date(C.meas.date).toLocaleString('hu-HU'))} · célgörbe: ${esc((Core.CURVES.find(c => c.key === C.curve) || {}).name || C.curve)} · a korrekció el van mentve.</p>` : ''}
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
        <p>Először végezd el a mérést a 2. lapon. Utána itt tudod hangfalanként módosítani a szűrőket.</p>
        <div class="row"><button class="pri" id="btnGoMeasure">Ugrás a méréshez</button></div></div></div>`;
      return;
    }
    $('#tab-correct').innerHTML = `<div class="wrap1">
      <div class="card">
        <h3>Hallgatási mód és hangerő</h3>
        <div class="modes">
          <button class="mode${C.profile === 'film' ? ' on' : ''}" data-mode="film"><b>Mozi</b><small>A mérés szerinti korrekció</small></button>
          <button class="mode${C.profile === 'music' ? ' on' : ''}" data-mode="music"><b>Zene</b><small>+2 dB basszus, +1,5 dB magas</small></button>
        </div>
        <div class="volrow">
          <button class="sm" id="btnMute" title="Némítás">${C.mute ? '🔇 Némítva' : '🔊 Némítás'}</button>
          <input type="range" id="volRange" data-vol="1" min="-40" max="0" step="0.5" value="${C.vol}" aria-label="Hangerő">
          <output id="volOut">${nfmt(C.vol)} dB</output>
        </div>
        <p class="note">0 dB a teljes hangerő (a korrekció tartalékával együtt). Minél lejjebb a szám, annál halkabb.</p>
        <label class="chk"><input type="checkbox" data-corr="1"${C.corrOn ? ' checked' : ''}> <span>Korrekció bekapcsolva</span></label>
      </div>
      ${ioCardHtml(true)}
      <div class="card">
        <h3>Hangfalankénti szűrők</h3>
        <p class="note">Kapcsold ki, amelyik hangfalat nem akarod korrigálni, vagy módosítsd a szintet, a késleltetést, a fázist és a szűrőket. A változás azonnal hallható. A <b>Mentés</b> gombbal marad meg a következő indításra is.</p>
        <div class="row"><button class="pri" id="btnSave">Mentés</button><span class="savestate" id="saveState">${dirty ? 'Mentetlen változás' : 'Elmentve'}</span>
          <button class="sm" id="btnReset">Mérésből újraszámol</button></div>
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

  /* ---------- események ---------- */
  function bind() {
    document.addEventListener('click', async e => {
      const t = e.target.closest('button, [data-tab]'); if (!t) return;
      if (t.dataset.tab) {
        if (measuring) { toast('Előbb fejezd be vagy szakítsd meg a mérést.'); return; }
        tab = t.dataset.tab;
        if (tab === 'measure') { await refreshMics(); }
        render(); return;
      }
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
        if (!C.meas) { toast('Nincs mérés, amiből újra lehetne számolni.', true); return; }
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
      if (raw) {
        const o = JSON.parse(raw) || {};
        Object.assign(C, o);
        C.setup = Object.assign({ in: '', inName: '', out: '', outName: '', ac3: false }, o.setup || {});
        C.mic = Object.assign({ deviceId: '', label: '', calName: '', calPts: null }, o.mic || {});
        if (C.preset) C.preset = DSP.normPreset(C.preset);
      }
    } catch (e) {}
    if (X.on) X.on('engine', onEngine);
    bind();
    render();
    try { X.engine({ cmd: 'devices' }); } catch (e) {}
    refreshMics().then(() => { if (tab === 'measure' || !C.mic.deviceId) render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
