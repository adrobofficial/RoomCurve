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
    { k: 0, id: 'L', name: 'Bal első' },
    { k: 1, id: 'R', name: 'Jobb első' },
    { k: 2, id: 'C', name: 'Közép' },
    { k: 3, id: 'SUB', name: 'Mélynyomó (sub)' },
    { k: 4, id: 'Ls', name: 'Bal hátsó' },
    { k: 5, id: 'Rs', name: 'Jobb hátsó' }
  ];
  const CURVES = [
    { key: 'home', name: 'Mozi (otthoni film)', desc: 'Teljes basszus, magas enyhén csökkenő' },
    { key: 'music', name: 'Zene', desc: 'Basszus +3 dB, magas enyhén csökkenő' },
    { key: 'harman', name: 'Erős basszus', desc: 'Basszus +6 dB, magas csökkenő' },
    { key: 'warm', name: 'Meleg', desc: 'Lágy magas, dús basszus' },
    { key: 'bright', name: 'Fényes', desc: 'Több magas' },
    { key: 'flat', name: 'Sík', desc: 'Semleges, egyenes vonal' }
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = v => Math.round(v * 10) / 10;
  const r2 = v => Math.round(v * 100) / 100;

  function curvePoints(key) {
    return (CURVES.some(c => c.key === key) ? key : 'home');
  }

  /* Mérésből szoba-korrekció: minden hangfal kap szintet, késleltetést és automatikus EQ-t. */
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

  /* Zene mód: a kész korrekcióra egy enyhe hangszín: +2 dB basszus, +1,5 dB magas. */
  function tonePreset(preset, profile) {
    const p = JSON.parse(JSON.stringify(preset));
    if (profile === 'music') {
      for (const k of CH) {
        if (!p.ch[k]) continue;
        p.ch[k].peq = p.ch[k].peq || [];
        p.ch[k].peq.push({ on: true, type: 'lowshelf', f: 100, q: 0.7, g: 2, tone: true });
        if (k !== 3) p.ch[k].peq.push({ on: true, type: 'highshelf', f: 3500, q: 0.7, g: 1.5, tone: true });
      }
    }
    return p;
  }

  /* Preset -> motor konfiguráció (bemeneti szint, hangerő, mérés átvezetés). */
  function engineSettings(preset, opt) {
    opt = opt || {};
    const fs = opt.fs || 48000;
    const p0 = preset || DSP.defPreset('Szoba');
    const on = !!preset && opt.corrOn !== false && !opt.measuring;
    let hr = 0;
    try { if (preset && opt.corrOn !== false) hr = DSP.headroomDb(preset, { layout: '5.1', fs }); } catch (e) { hr = 0; }
    const p = tonePreset(p0, opt.profile);
    const db = opt.measuring ? 0 : clamp((+opt.vol || 0) - (on ? hr : 0), -60, 0);
    const cfg = DSP.engineConfig(p, {
      layout: '5.1', fs, dspOn: on, vol: db, mute: opt.measuring ? false : !!opt.mute,
      bypass: !!opt.measuring, measuring: !!opt.measuring
    });
    return { cfg, db, hr };
  }

  return { CH, SPEAKERS, CURVES, buildPreset, tonePreset, engineSettings };
});
