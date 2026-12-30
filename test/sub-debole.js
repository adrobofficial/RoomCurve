// sub dato per debole, o con l'inizio tagliato: giudicato nella sua banda, col rumore rosa e con lo sweep
const assert = require('assert'), CAL = require('../app/calmath.js'), R = require('../app/righe.js');
const fs = 48000, S = R.make(fs, 6), sf = 4800, M = 9600;
let sd = 7; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647 - 0.5; };
const imp = (type, f) => { let h = new Float64Array(M); h[480] = 1; for (let n = 0; n < 2; n++) { const c = require('../app/dsp.js').biquadCoefs(type, f, Math.SQRT1_2, 0, fs); let z1 = 0, z2 = 0; h = h.map(v => { const o = c[0] * v + z1; z1 = c[1] * v - c[4] * o + z2; z2 = c[2] * v - c[5] * o; return o; }); } return h; };
// sub 12 dB piu' forte delle casse nella sua banda
const main = imp('highpass', 80), sub = imp('lowpass', 90).map(v => v * 4);
const mix = new Float64Array(sf + R.render(S, 0, 0.5).length + M);
for (let k = 0; k < 6; k++) { const y = CAL.convolve(R.render(S, k, 0.5), k === 3 ? sub : main, mix.length - sf); for (let i = 0; i < y.length; i++) mix[sf + i] += y[i]; }
const rms = Math.sqrt(mix.reduce((a, v) => a + v * v, 0) / mix.length), rec = Float32Array.from(mix, v => v + rnd() * rms * 0.9);
const r = R.analyze(rec, sf, S); assert(r.ch, r.bad);
assert(r.ch[0].snr - 10 >= 12, 'le casse si sentono: ' + r.ch[0].snr);
assert(r.ch[3].snrLo != null && r.ch[3].snrLo - 10 >= 25, 'il sub forte si sente nella sua banda: ' + r.ch[3].snrLo + ' (a banda intera ' + r.ch[3].snr.toFixed(1) + ')');

// sweep: sub spento e sub acceso con rumore forte davano lo stesso numero; sotto 200 Hz si separano
const sw = CAL.makeSweep(fs, 3), basso = imp('lowpass', 90), N = Math.round(fs * 4.7), x = CAL.convolve(sw, basso, N - sf);
const sweepSnr = (on, seed) => { let d = seed, z = 0; const r = () => { d = (d * 16807) % 2147483647; return d / 2147483647 - 0.5; };
  const y = new Float32Array(N); for (let i = 0; i < N; i++) { z = 0.995 * z + r(); y[i] = (z * 0.02 + r()) * 0.2 + (on && i >= sf ? x[i - sf] * 0.075 : 0); } return CAL.snrBassi(CAL.deconvolve(y, sw, fs), fs); };
for (const seed of [977, 1954, 2931, 3908]) { assert(sweepSnr(false, seed) < 27, 'sub spento: non deve passare'); assert(sweepSnr(true, seed) >= 27, 'sub acceso: deve passare'); }
// verifica: l'arrivo del sub preso dal rumore è in ritardo e tagliava l'inizio; la sua curva parte dall'inizio delle casse
assert.strictEqual(CAL.inizioCurva({ 0: 18100, 1: 18110, 3: 19800 }, 3, fs), 18100 - 96, 'sub: inizio delle casse');
assert.strictEqual(CAL.inizioCurva({ 0: 18100, 1: 18110, 3: 19800 }, 1, fs), 18110 - 96, 'casse: il proprio arrivo');
// sub più vicino del divano: arriva prima delle casse e non va tagliato
assert.strictEqual(CAL.inizioCurva({ 0: 18100, 1: 18110, 3: 17812 }, 3, fs), 17812 - 96, 'sub prima delle casse: dal suo arrivo');
assert.strictEqual(CAL.inizioCurva({ 0: 18100, 1: 18110, 3: 12000 }, 3, fs), 18100 - 960 - 96, 'sub: al massimo 20 ms prima delle casse');
// stanza che rimbomba a lungo (40 Hz, 2,5 s): la coda non è rumore
const coda = new Float64Array(fs * 3); for (let i = 0; i < coda.length; i++) coda[i] = Math.sin(2 * Math.PI * 40 * i / fs) * Math.exp(-6.9 * i / fs / 2.5) * 0.02; coda[0] += 1;
const lungo = CAL.convolve(CAL.convolve(sw, basso, N - sf), coda, N - sf), rl = new Float32Array(N); for (let i = sf; i < N; i++) rl[i] = lungo[i - sf] * 0.05;
const vl = CAL.snrBassi(CAL.deconvolve(rl, sw, fs), fs); assert(vl >= 27, 'sub che rimbomba, senza rumore: ' + vl.toFixed(1));
const UI = require('fs').readFileSync(require('path').join(__dirname, '../app/calui.js'), 'utf8');
for (const [re, why] of [[/snrBassi\(ir,fs\)/, 'lo sweep usa il calcolo del sub'], [/CAL\.inizioCurva\(/, 'la verifica usa l\'inizio comune'], [/rgS\(RG\.ch\[i\],k\)/, 'la verifica usa il segnale del sub'], [/snr<rgMin\(x,k\)/, 'sub in più con la sua soglia'], [/il sub si sente, ma c'è troppo rumore basso/, 'messaggio del sub coperto dal rumore']]) assert(re.test(UI), why);
console.log('Sub col rumore rosa, con lo sweep e nella verifica: a posto');
