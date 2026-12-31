// Az új, egyszerű felület magjának ellenőrzése: mérés -> korrekció -> motor konfiguráció.
const DSP = require('../app/dsp.js');
globalThis.CinemaDSP = DSP;
const CAL = require('../app/calmath.js');
globalThis.CinemaCal = CAL;
const Core = require('../app/uj-core.js');

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('  NO  ' + m); } else console.log('  ok  ' + m); };

// szintetikus mérés: minden hangfal a célgörbéhez közeli, néhány szobapúppal
const GRID = CAL.GRID, fs = 48000;
const pts = CAL.targetPts('home');
const mk = (offset, peaks, arr) => {
  const mag = GRID.map((f, i) => {
    let v = CAL.target(null, pts, f) + offset;
    for (const [pf, pg, pq] of peaks) v += pg / (1 + Math.pow(Math.log2(f / pf) / (1 / pq), 2));
    return v;
  });
  return { mag, arr, snr: 40 };
};
const ch = {
  0: mk(70, [[60, 6, 0.4], [900, -4, 0.6]], 0.0200),
  1: mk(68, [[55, 5, 0.4], [1200, -3, 0.6]], 0.0204),
  2: mk(67, [[80, 4, 0.4]], 0.0198),
  3: mk(75, [[45, 7, 0.3]], 0.0180),
  4: mk(65, [[70, 4, 0.4]], 0.0210),
  5: mk(64, [[75, 3, 0.4]], 0.0215)
};
const meas = { date: new Date().toISOString(), fs, ch };

for (const c of Core.CURVES) {
  const p = Core.buildPreset(meas, c.key, fs);
  ok(p.ch.length === DSP.CH, c.key + ': preset csatornaszám');
  ok(p.bm.on === true && p.bm.xover === 80, c.key + ': basszuskezelés be, 80 Hz');
  ok(p.ch[6].mute && p.ch[7].mute, c.key + ': 6-7 csatorna némítva');
  ok([0, 1, 2, 3, 4, 5].every(k => p.ch[k].peq.length <= (k === 3 ? 4 : 8)), c.key + ': EQ szűrők száma a határon belül');
  ok([0, 1, 2, 3, 4, 5].every(k => Math.abs(p.ch[k].gain) <= 15 && p.ch[k].delay >= 0 && p.ch[k].delay <= 50), c.key + ': szint és késleltetés határon belül');
  ok(p.ch[3].delay > p.ch[0].delay, c.key + ': sub késik a frontokhoz képest (arrival sorrend)');
  const s = Core.engineSettings(p, { profile: 'film', corrOn: true, vol: 0, mute: false, fs });
  ok(s.cfg.Layout === 6 && s.cfg.Bypass === false && s.cfg.BmOn === true, c.key + ': motor konfig 5.1, aktív, basszuskezelés');
  ok(s.cfg.Ch.length >= 8 && s.cfg.Ch[0].Peq.length === p.ch[0].peq.length && s.cfg.Ch[3].Peq.length === p.ch[3].peq.length, c.key + ': motor csatornák és PEQ');
  ok(s.db <= 0 && s.db === -s.hr, c.key + ': hangerő a tartalékkal (' + s.hr.toFixed(1) + ' dB)');
}

const p0 = Core.buildPreset(meas, 'home', fs);
const f = Core.engineSettings(p0, { profile: 'film', corrOn: true, vol: -6, mute: false, fs, measuring: true });
ok(f.cfg.Bypass === true && f.cfg.Measuring === true && f.db === 0, 'mérés alatt: átvezetés, 0 dB');
const off = Core.engineSettings(p0, { profile: 'film', corrOn: false, vol: -6, mute: false, fs });
ok(off.cfg.Bypass === true && off.db === -6, 'kikapcsolt korrekció: tiszta átvezetés a beállított hangerővel');
const mus = Core.engineSettings(p0, { profile: 'music', corrOn: true, vol: 0, mute: false, fs });
const film = Core.engineSettings(p0, { profile: 'film', corrOn: true, vol: 0, mute: false, fs });
ok(mus.cfg.Ch[0].Peq.length === film.cfg.Ch[0].Peq.length + 2, 'zene mód: +2 hangszín szűrő csatornánként');
ok(mus.cfg.Ch[3].Peq.length === film.cfg.Ch[3].Peq.length + 1, 'zene mód: a sub nem kap magas hangszínt');
ok(p0.calib && p0.calib.mode === 'peq' && p0.calib.target === 'home', 'preset jelölése: EQ, görbe');
// zene mód sztereó felmixelése: csak a zene módban, és csak ha kérik
const musUp = Core.engineSettings(p0, { profile: 'music', corrOn: true, vol: 0, mute: false, fs, upmixMusic: true });
const filmUp = Core.engineSettings(p0, { profile: 'film', corrOn: true, vol: 0, mute: false, fs, upmixMusic: true });
ok(mus.cfg.Upmix === 'off' && musUp.cfg.Upmix === 'auto' && filmUp.cfg.Upmix === 'off', 'zene mód sztereó felmixelés: auto upmix csak kérve, filmben soha');
ok(musUp.cfg.Upmix === 'auto' && musUp.cfg.MatUp && JSON.stringify(musUp.cfg.MatUp[4]) !== JSON.stringify(musUp.cfg.MatPass[4]), 'auto upmix: a felmixelő mátrix különbözik az átvezetőtől');
ok(p0.upmix === 'off' && Core.buildPreset(meas, 'music', fs).upmix === 'off', 'a mentett preset upmix nélkül készül');

// kikapcsolt hangfal: a motor nem ad rá hangot
const p2 = JSON.parse(JSON.stringify(p0));
p2.ch[4].mute = true;
const m2 = Core.engineSettings(p2, { profile: 'film', corrOn: true, vol: 0, mute: false, fs });
ok(m2.cfg.Ch[4].Gain === 0, 'kikapcsolt hátsó hangfal: nulla erősítés a motorban');

// listening layout: one type per room, with its seats
ok(Core.LAYOUTS.length === 6 && Core.LAYOUTS.some(l => l.key === 'sofa') && Core.LAYOUTS.some(l => l.key === 'bed'), 'layout types: chair, armchair, sofa, desk, bed, standing');
const sofaPts = Core.layoutPoints({ type: 'sofa', x: 300, y: 315 });
ok(sofaPts.length === 3 && sofaPts.map(p => p.id).join(',') === 'sofa-0,sofa-1,sofa-2', 'sofa: three seats with stable ids');
ok(sofaPts[0].x < sofaPts[1].x && sofaPts[1].x < sofaPts[2].x && sofaPts[1].y !== sofaPts[0].y, 'sofa: left, centre, right positions');
ok(Core.layoutPoints({ type: 'bed', x: 330, y: 330 }).length === 2 && Core.layoutPoints({ type: 'chair', x: 300, y: 245 }).length === 1, 'bed: two seats, chair: one seat');
ok(Core.layoutOf('nope').key === 'chair' && Core.normLayout({ type: 'sofa', x: -999, y: 9999 }).x >= Core.ROOM.x0 && Core.normLayout({ type: 'sofa', x: -999, y: 9999 }).y <= Core.ROOM.y1, 'unknown type -> chair; layout stays inside the room');
const sofaFar = Core.layoutPoints(Core.normLayout({ type: 'sofa', x: -999, y: 9999 }));
ok(sofaFar.every(p => p.x - 40 >= Core.ROOM.x0 && p.x + 40 <= Core.ROOM.x1 && p.y <= Core.ROOM.y1), 'all seats of a moved layout stay inside the room');
ok(Core.placeDist(Core.ROOM.y0) === 0 && Math.abs(Core.placeDist(Core.ROOM.y1) - Core.ROOM.depthM) < 0.05, 'seat distance from the front wall');
const sd = Core.defaultLayout();
ok(sd.type === 'chair' && Core.layoutPoints(sd)[0].id === 'chair-0', 'default layout: chair-0');

// several seats -> one room response: average of the magnitude (dB) and of the arrival time
const sa = JSON.parse(JSON.stringify(meas)); sa.ch[0].mag = sa.ch[0].mag.map(v => v + 2); sa.ch[0].arr = 0.0200;
const sb = JSON.parse(JSON.stringify(meas)); sb.ch[0].mag = sb.ch[0].mag.map(v => v + 6); sb.ch[0].arr = 0.0208;
const cm = Core.combineMeasures([sa, sb]);
ok(cm && cm.points === 2 && Math.abs(cm.ch[0].mag[10] - (sa.ch[0].mag[10] + sb.ch[0].mag[10]) / 2) < 0.02, 'combine: magnitude is the average of the seats');
ok(Math.abs(cm.ch[0].arr - 0.0204) < 1e-6 && cm.ch[3].arr === meas.ch[3].arr, 'combine: arrival time and untouched channels');
ok(Core.combineMeasures([sa]).points === 1 && Math.abs(Core.combineMeasures([sa]).ch[1].mag[5] - sa.ch[1].mag[5]) < 0.006, 'combine: a single seat stays as it is');
ok(Core.combineMeasures([]) === null && Core.combineMeasures([{}, null]) === null, 'combine: no measurement -> null');
const pc = Core.buildPreset(cm, 'home', fs);
ok(pc.ch.length === DSP.CH && pc.ch[0].peq.length <= 8 && pc.calib.target === 'home', 'preset builds from the combined seats');
ok(Math.abs(pc.ch[0].gain) <= 15 && pc.ch[0].delay >= 0 && pc.ch[0].delay <= 50 && pc.bm.xover === 80, 'combined preset: levels, delays and crossover within limits');

console.log(fail ? `\n${fail} hiba` : '\nMinden rendben');
process.exit(fail ? 1 : 0);
