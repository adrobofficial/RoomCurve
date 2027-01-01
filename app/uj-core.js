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

  /* Real room in metres (width left-right, length front-rear) and default speaker positions.
     Coordinates in metres: X from the left wall, Y from the front wall. */
  const DEF_ROOM = { w: 6.0, d: 4.2 };
  const DEF_SPK = {
    L: { x: 1.2, y: 0.5 }, C: { x: 3.0, y: 0.4 }, R: { x: 4.8, y: 0.5 },
    SUB: { x: 3.0, y: 0.9 }, Ls: { x: 0.5, y: 3.2 }, Rs: { x: 5.5, y: 3.2 }
  };
  function normRoom(r) {
    r = r && typeof r === 'object' ? r : {};
    const w = +r.w, d = +r.d;
    return { w: isFinite(w) ? clamp(Math.round(w * 100) / 100, 2, 15) : DEF_ROOM.w, d: isFinite(d) ? clamp(Math.round(d * 100) / 100, 2, 15) : DEF_ROOM.d };
  }
  /* Drawing plan: the room drawn to scale inside the 600 x 420 box, centred. */
  function plan(room) {
    const R = normRoom(room);
    const s = Math.min((ROOM.x1 - ROOM.x0) / R.w, (ROOM.y1 - ROOM.y0) / R.d);
    const wpx = R.w * s, hpx = R.d * s;
    const x0 = ROOM.x0 + ((ROOM.x1 - ROOM.x0) - wpx) / 2, y0 = ROOM.y0 + ((ROOM.y1 - ROOM.y0) - hpx) / 2;
    return { room: R, s, x0, y0, x1: x0 + wpx, y1: y0 + hpx };
  }
  function mx2px(mx, room) { const P = plan(room); return P.x0 + clamp(+mx || 0, 0, P.room.w) * P.s; }
  function my2px(my, room) { const P = plan(room); return P.y0 + clamp(+my || 0, 0, P.room.d) * P.s; }
  function px2mx(px, room) { const P = plan(room); return Math.round(clamp(((+px || 0) - P.x0) / P.s, 0, P.room.w) * 100) / 100; }
  function px2my(py, room) { const P = plan(room); return Math.round(clamp(((+py || 0) - P.y0) / P.s, 0, P.room.d) * 100) / 100; }
  /* Speaker positions from the walls, in metres, clamped inside the room. */
  function normSpk(spk, room) {
    const R = normRoom(room), out = {};
    for (const s of SPEAKERS) {
      const d = DEF_SPK[s.id];
      const src = spk && spk[s.id] && typeof spk[s.id] === 'object' ? spk[s.id] : d;
      const x = +src.x, y = +src.y;
      out[s.id] = {
        x: Math.round(clamp(isFinite(x) ? x : d.x, 0.1, R.w - 0.1) * 100) / 100,
        y: Math.round(clamp(isFinite(y) ? y : d.y, 0.1, R.d - 0.1) * 100) / 100
      };
    }
    return out;
  }
  /* Half-width of the widest point of a layout, in room units (keeps the whole layout inside the room). */
  function layoutSpread(t) { return Math.max(...t.points.map(p => Math.abs(p.dx))) + 52; }
  function layoutYBands(P) {
    const h = P.y1 - P.y0, m = Math.min(30, h * 0.15), m2 = Math.min(28, h * 0.15);
    return [P.y0 + m, P.y1 - m2];
  }
  /* Clamp a layout so that every point stays inside the room. */
  function normLayout(l, room) {
    const P = plan(room), t = layoutOf(l && l.type);
    const sp = Math.min(layoutSpread(t), Math.max(0, (P.x1 - P.x0) / 2));
    const x = +l?.x, y = +l?.y, [yMin, yMax] = layoutYBands(P);
    return {
      type: t.key,
      x: isFinite(x) ? clamp(x, P.x0 + sp, P.x1 - sp) : t.x,
      y: isFinite(y) ? clamp(y, yMin, Math.max(yMin, yMax)) : t.y
    };
  }
  /* Seat points of a layout: id, name, position in the room drawing and distance from the front wall. */
  function layoutPoints(layout, room) {
    const P = plan(room), L = normLayout(layout, room), t = layoutOf(L.type);
    const [yMin, yMax] = layoutYBands(P);
    return t.points.map((p, i) => {
      const y = clamp(L.y + p.dy, yMin, Math.max(yMin, yMax));
      return {
        id: t.key + '-' + i, type: t.key, name: p.name, x: L.x + p.dx, y,
        dist: placeDist(y, room),
        short: t.points.length > 1 ? (t.key === 'bed' ? 'BED ' + (i === 0 ? 'L' : 'R') : t.key.toUpperCase() + ' ' + (i + 1)) : t.name.toUpperCase()
      };
    });
  }
  function defaultLayout() { const t = LAYOUTS[0]; return { type: t.key, x: t.x, y: t.y }; }
  /* Distance of a point from the front wall (metres), from the y coordinate in the drawing. */
  function placeDist(y, room) {
    const P = plan(room);
    const k = (clamp(+y || 0, P.y0, P.y1) - P.y0) / (P.y1 - P.y0);
    return Math.round(k * P.room.d * 10) / 10;
  }
  /* Layout position in metres: X from the left wall, D from the front wall. */
  function layoutMeters(layout, room) {
    const L = normLayout(layout, room);
    return { x: px2mx(L.x, room), d: px2my(L.y, room) };
  }
  /* Layout placed at exact metres from the walls. */
  function layoutAtMeters(type, mx, md, room) {
    const t = layoutOf(type);
    return normLayout({ type: t.key, x: mx2px(mx, room), y: my2px(md, room) }, room);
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

  /* Music mode: a light tone on top of the finished correction: +2 dB bass, +1.5 dB highs. With upmix, stereo music is sent to all speakers.
     Bass and speech (tone): bass is a low shelf on every speaker; speech raises the centre channel and adds presence at 2.5 kHz on the front speakers. */
  function tonePreset(preset, profile, upmix, tone) {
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
    const T = tone && typeof tone === 'object' ? tone : {};
    const bass = clamp(+T.bass || 0, -6, 6), speech = clamp(+T.speech || 0, 0, 9);
    if (bass) {
      for (const k of CH) {
        if (!p.ch[k]) continue;
        p.ch[k].peq = p.ch[k].peq || [];
        p.ch[k].peq.push({ on: true, type: 'lowshelf', f: 120, q: 0.7, g: bass, tone: true });
      }
    }
    if (speech) {
      p.dialog = (+p.dialog || 0) + speech;
      for (const k of [0, 1, 2]) {
        if (!p.ch[k]) continue;
        p.ch[k].peq = p.ch[k].peq || [];
        p.ch[k].peq.push({ on: true, type: 'peaking', f: 2500, q: 0.9, g: speech * (k === 2 ? 0.5 : 0.6) });
      }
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
    const p = tonePreset(p0, opt.profile, !!opt.upmixMusic, opt.tone);
    // redirected bass: on/off and level (dB) for the bass sent from the main channels to the subwoofer
    if (opt.bm && typeof opt.bm === 'object') {
      if (!p.bm) p.bm = {};
      if (opt.bm.on != null) p.bm.on = !!opt.bm.on;
      p.bm.subGain = clamp(+opt.bm.gain || 0, -10, 10);
    }
    const db = opt.measuring ? 0 : clamp((+opt.vol || 0) - (on ? hr : 0), -60, 0);
    const cfg = DSP.engineConfig(p, {
      layout: '5.1', fs, dspOn: on, vol: db, mute: opt.measuring ? false : !!opt.mute,
      bypass: !!opt.measuring, measuring: !!opt.measuring
    });
    return { cfg, db, hr };
  }

  return { CH, SPEAKERS, CURVES, ROOM, DEF_ROOM, DEF_SPK, LAYOUTS, layoutOf, normRoom, normSpk, plan, mx2px, my2px, px2mx, px2my, normLayout, layoutPoints, defaultLayout, placeDist, layoutMeters, layoutAtMeters, combineMeasures, buildPreset, tonePreset, engineSettings };
});
