/* RoomCurve - új, egyszerű felület: tiszta számítási mag (nincs benne DOM).
   Csak a meglévő DSP és kalibrációs matematika modulokat használja. */
(function (root, make) {
  const DSP = root.CinemaDSP || (typeof require === 'function' ? require('./dsp.js') : null);
  const CAL = root.CinemaCal || (typeof require === 'function' ? require('./calmath.js') : null);
  const m = make(DSP, CAL);
  if (typeof module === 'object' && module.exports) module.exports = m; else root.UJCore = m;
})(typeof window !== 'undefined' ? window : globalThis, function (DSP, CAL) {
  'use strict';

  const CH = [0, 1, 2, 3, 4, 5];             // 5.1: L R C LFE Ls Rs
  const SPEAKERS = [
    { k: 0, id: 'L', name: 'Front left' },
    { k: 1, id: 'R', name: 'Front right' },
    { k: 2, id: 'C', name: 'Centre' },
    { k: 3, id: 'SUB', name: 'Subwoofer (sub)' },
    { k: 4, id: 'Ls', name: 'Rear left' },
    { k: 5, id: 'Rs', name: 'Rear right' }
  ];
  const CURVES = [
    { key: 'home', name: 'Cinema (home film)', desc: 'Full bass, gently falling highs' },
    { key: 'music', name: 'Music', desc: 'Bass +3 dB, gently falling highs' },
    { key: 'harman', name: 'Extra bass', desc: 'Bass +6 dB, falling highs' },
    { key: 'warm', name: 'Warm', desc: 'Soft highs, rich bass' },
    { key: 'bright', name: 'Bright', desc: 'More highs' },
    { key: 'flat', name: 'Flat', desc: 'Neutral, straight line' }
  ];

  /* Listening places in the room (top view). The place type says where you measure from: chair, armchair, sofa, etc. */
  const ROOM = { w: 600, h: 420, x0: 40, x1: 560, y0: 40, y1: 400, depthM: 4.2 };
  const PLACE_TYPES = [
    { key: 'chair', name: 'Chair', short: 'CHAIR', x: 300, y: 245 },
    { key: 'armchair', name: 'Armchair', short: 'ARMCHAIR', x: 300, y: 255 },
    { key: 'sofa', name: 'Sofa', short: 'SOFA', x: 300, y: 310 },
    { key: 'desk', name: 'Desk', short: 'DESK', x: 300, y: 230 },
    { key: 'bed', name: 'Bed', short: 'BED', x: 330, y: 330 },
    { key: 'stand', name: 'Standing', short: 'STAND', x: 300, y: 260 }
  ];
  function placeType(key) { return PLACE_TYPES.find(t => t.key === key) || PLACE_TYPES[0]; }
  /* Distance of the place from the front wall (metres), from the y coordinate in the drawing. */
  function placeDist(y) {
    const k = (clamp(+y || 0, ROOM.y0, ROOM.y1) - ROOM.y0) / (ROOM.y1 - ROOM.y0);
    return Math.round(k * ROOM.depthM * 10) / 10;
  }
  function newPlace(typeKey, n) {
    const t = placeType(typeKey);
    const num = Math.max(1, n || 1);
    const offs = [0, -70, 70, -140, 140];
    const ox = offs[(num - 1) % offs.length] || 0;
    return {
      id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      type: t.key, name: t.name + (num > 1 ? ' ' + num : ''),
      x: clamp(t.x + ox, ROOM.x0 + 50, ROOM.x1 - 50), y: t.y
    };
  }
  function defaultPlaces() { return [newPlace('chair', 1)]; }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = v => Math.round(v * 10) / 10;
  const r2 = v => Math.round(v * 100) / 100;

  function curvePoints(key) {
    return (CURVES.some(c => c.key === key) ? key : 'home');
  }

  /* Room correction from the measurement: every speaker gets level, delay and automatic EQ. */
  function buildPreset(meas, curveKey, fs) {
    fs = fs || (meas && meas.fs) || 48000;
    const key = curvePoints(curveKey);
    const pts = CAL.targetPts(key);
    const p = DSP.normPreset({ name: 'Szobakorrekció', upmix: 'off' });
    p.id = 'main';
    const tgt = CAL.GRID.map(f => CAL.target(null, pts, f));
    const lvl = k => {
      const d = meas.ch[k].mag.map((v, i) => v - tgt[i]);
      return k === 3 ? CAL.bandMean(d, 35, 80) : CAL.bandMean(d, 500, 2000);
    };
    const mains = [0, 1, 2, 4, 5];
    const ref = mains.reduce((s, k) => s + lvl(k), 0) / mains.length;
    const arrMax = Math.max(...CH.map(k => meas.ch[k].arr));
    for (const k of CH) {
      const isSub = k === 3;
      const trim = clamp(ref - lvl(k), -15, 15);
      const delay = Math.max(0, r2((arrMax - meas.ch[k].arr) * 1000));
      const res = CAL.autoPEQ(meas.ch[k].mag.slice(), {
        custom: pts, fmin: isSub ? 20 : 90, fmax: isSub ? 160 : 20000,
        maxBoost: 4, maxCut: 12, maxFilters: isSub ? 4 : 8, isSub, fs,
        limit: 20000, tol: 1, deadband: 0.5
      });
      p.ch[k] = {
        gain: r1(trim), delay, inv: false, mute: false, xo: null,
        peq: (res.filters || []).map(f => ({ on: true, type: 'peaking', f: f.f, g: f.g, q: f.q }))
      };
    }
    for (let k = 6; k < DSP.CH; k++) p.ch[k].mute = true;
    p.bm = { on: true, xover: 80, subGain: 0, lfeLpf: 120, lfeTrim: 0 };
    p.suono = 2;
    p.tetto = true;
    p.useFir = false;
    p.dialog = 0;
    p.night = false;
    p.limiter = { on: false, ceil: -1, auto: false };
    p.subs = { n: 1, list: [] };
    p.bassSup = [];
    p.bassMimo = false;
    p.artch = null;
    p.subOwn = 0;
    p.calib = { date: new Date().toISOString(), fs, mode: 'peq', target: key };
    return p;
  }

  /* Music mode: a light tone on top of the finished correction: +2 dB bass, +1.5 dB highs. With upmix, stereo music is sent to all speakers. */
  function tonePreset(preset, profile, upmix) {
    const p = JSON.parse(JSON.stringify(preset));
    if (profile === 'music') {
      for (const k of CH) {
        if (!p.ch[k]) continue;
        p.ch[k].peq = p.ch[k].peq || [];
        p.ch[k].peq.push({ on: true, type: 'lowshelf', f: 100, q: 0.7, g: 2, tone: true });
        if (k !== 3) p.ch[k].peq.push({ on: true, type: 'highshelf', f: 3500, q: 0.7, g: 1.5, tone: true });
      }
      if (upmix) p.upmix = 'auto';
    }
    return p;
  }

  /* Preset -> engine configuration (input level, volume, bypass during measurement). */
  function engineSettings(preset, opt) {
    opt = opt || {};
    const fs = opt.fs || 48000;
    const p0 = preset || DSP.defPreset('Szoba');
    const on = !!preset && opt.corrOn !== false && !opt.measuring;
    let hr = 0;
    try { if (preset && opt.corrOn !== false) hr = DSP.headroomDb(preset, { layout: '5.1', fs }); } catch (e) { hr = 0; }
    const p = tonePreset(p0, opt.profile, !!opt.upmixMusic);
    const db = opt.measuring ? 0 : clamp((+opt.vol || 0) - (on ? hr : 0), -60, 0);
    const cfg = DSP.engineConfig(p, {
      layout: '5.1', fs, dspOn: on, vol: db, mute: opt.measuring ? false : !!opt.mute,
      bypass: !!opt.measuring, measuring: !!opt.measuring
    });
    return { cfg, db, hr };
  }

  return { CH, SPEAKERS, CURVES, ROOM, PLACE_TYPES, placeType, placeDist, newPlace, defaultPlaces, buildPreset, tonePreset, engineSettings };
});
