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

  /* Listening layout: ONE type per room, with its seats (points). The type says where you listen: chair, armchair, sofa, desk, bed, standing. */
  const ROOM = { w: 600, h: 420, x0: 40, x1: 560, y0: 40, y1: 400, depthM: 4.2 };
  const LAYOUTS = [
    { key: 'chair', name: 'Chair', x: 300, y: 245, points: [{ dx: 0, dy: 0, name: 'Chair' }] },
    { key: 'armchair', name: 'Armchair', x: 300, y: 255, points: [{ dx: 0, dy: 0, name: 'Armchair' }] },
    { key: 'sofa', name: 'Sofa', x: 300, y: 315, points: [{ dx: -84, dy: 0, name: 'Sofa left' }, { dx: 0, dy: 8, name: 'Sofa centre' }, { dx: 84, dy: 0, name: 'Sofa right' }] },
    { key: 'desk', name: 'Desk', x: 300, y: 235, points: [{ dx: 0, dy: 0, name: 'Desk' }] },
    { key: 'bed', name: 'Bed', x: 330, y: 330, points: [{ dx: -58, dy: 0, name: 'Bed left' }, { dx: 58, dy: 0, name: 'Bed right' }] },
    { key: 'stand', name: 'Standing', x: 300, y: 260, points: [{ dx: 0, dy: 0, name: 'Standing' }] }
  ];
  function layoutOf(key) { return LAYOUTS.find(l => l.key === key) || LAYOUTS[0]; }
  /* Half-width of the widest point of a layout, in room units (keeps the whole layout inside the room). */
  function layoutSpread(t) { return Math.max(...t.points.map(p => Math.abs(p.dx))) + 52; }
  /* Clamp a layout so that every point stays inside the room. */
  function normLayout(l) {
    const t = layoutOf(l && l.type);
    const sp = layoutSpread(t);
    const x = +l?.x, y = +l?.y;
    return {
      type: t.key,
      x: isFinite(x) ? clamp(x, ROOM.x0 + sp, ROOM.x1 - sp) : t.x,
      y: isFinite(y) ? clamp(y, ROOM.y0 + 30, ROOM.y1 - 28) : t.y
    };
  }
  /* Seat points of a layout: id, name, position in the room drawing and distance from the front wall. */
  function layoutPoints(layout) {
    const L = normLayout(layout), t = layoutOf(L.type);
    return t.points.map((p, i) => {
      const y = clamp(L.y + p.dy, ROOM.y0 + 30, ROOM.y1 - 28);
      return {
        id: t.key + '-' + i, type: t.key, name: p.name, x: L.x + p.dx, y,
        dist: placeDist(y),
        short: t.points.length > 1 ? (t.key === 'bed' ? 'BED ' + (i === 0 ? 'L' : 'R') : t.key.toUpperCase() + ' ' + (i + 1)) : t.name.toUpperCase()
      };
    });
  }
  function defaultLayout() { const t = LAYOUTS[0]; return { type: t.key, x: t.x, y: t.y }; }
  /* Distance of a point from the front wall (metres), from the y coordinate in the drawing. */
  function placeDist(y) {
    const k = (clamp(+y || 0, ROOM.y0, ROOM.y1) - ROOM.y0) / (ROOM.y1 - ROOM.y0);
    return Math.round(k * ROOM.depthM * 10) / 10;
  }
  /* Several measured seats of one layout -> one room response.
     The frequency response (dB) is averaged over the measured seats; arrival time is averaged too. */
  function combineMeasures(list) {
    const ms = (list || []).filter(m => m && m.ch && CH.every(k => m.ch[k] && Array.isArray(m.ch[k].mag)));
    if (!ms.length) return null;
    const fs = ms[0].fs || 48000;
    const ch = {};
    for (const k of CH) {
      const n = Math.min(...ms.map(m => m.ch[k].mag.length));
      const mag = new Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (const m of ms) s += +m.ch[k].mag[i] || 0;
        mag[i] = Math.round((s / ms.length) * 100) / 100;
      }
      const arr = ms.reduce((a, m) => a + (+m.ch[k].arr || 0), 0) / ms.length;
      ch[k] = { mag, arr: Math.round(arr * 10000) / 10000, snr: Math.min(...ms.map(m => +m.ch[k].snr || 0)) };
    }
    return { date: ms[ms.length - 1].date, fs, ch, points: ms.length };
  }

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

  return { CH, SPEAKERS, CURVES, ROOM, LAYOUTS, layoutOf, normLayout, layoutPoints, defaultLayout, placeDist, combineMeasures, buildPreset, tonePreset, engineSettings };
});
