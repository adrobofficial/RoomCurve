// Verifica dopo la calibrazione: giudizio su misure simulate (stanza diversa per ogni cassa, rumore di misura). Uso: node test/verifica.js
const V = require('../app/verifica.js'), G = require('../app/calmath.js').GRID; let n = 0, no = 0; const ok = (c, m) => { n++; if (!c) { no++; console.log('  NO  ' + m); } };
let s = 7; const R = () => (s = s * 16807 % 2147483647) / 2147483647, LBL = ['L', 'R', 'C', 'LFE', 'Ls', 'Rs'];
const onde = (seed, a, f0, f1) => { s = seed * 9973; for (let i = 0; i < 9; i++) R(); const P = Array.from({ length: 14 }, () => [f0 * Math.pow(f1 / f0, R()), (R() * 2 - 1) * a, .15 + R() * .35]); return G.map(f => P.reduce((t, [c, g, w]) => t + g * Math.exp(-((Math.log2(f / c) / w) ** 2)), 0)); };
const stanza = [11, 23, 37, 41, 53, 67].map(x => onde(x, 7, 40, 14000)), filtro = [111, 223, 337, 441, 553, 667].map((x, k) => onde(x, 4, 60, 500));
const rumore = a => G.map(() => (R() * 2 - 1) * a);
const caso = (cambia = {}) => { const ch = {}; for (const k of [0, 1, 2, 4, 5]) { const c = { st: stanza[k], fil: filtro[k], mis: stanza[k], snr: 45, lv: -k, ...(cambia[k] || {}) }, r1 = rumore(.6), r2 = rumore(.6); ch[k] = { prima: c.st.map((v, i) => v + r1[i]), dopo: c.st.map((v, i) => v + c.fil[i] + c.lv + r2[i]), filtro: filtro[k], misura: c.mis.map((v, i) => v + (R() - .5)), lo: 60, hi: 16000, snr: c.snr }; } return { grid: G, ch, prima: 60, dopo: 75 }; };
{ const g = V.giudizio(caso()); ok(g.esito === 'bene' && g.arrivata && g.scarto < 1, 'tutto a posto: ' + JSON.stringify(g)); ok(/è arrivata a tutte le casse/.test(V.frase(g, LBL)), 'lo dice in una frase'); }
{ const g = V.giudizio(caso({ 1: { fil: G.map(() => 0) } })); ok(g.esito === 'manca' && g.ch[1].st === 'manca' && g.ch[0].st === 'ok', 'correzione che non arriva a R'); ok(/non arriva a R/.test(V.frase(g, LBL)), 'dice quale cassa'); }
{ const g = V.giudizio(caso({ 0: { fil: filtro[1] }, 1: { fil: filtro[0] } })); ok(g.esito === 'canale' && g.ch[0].st === 'altra' && g.ch[0].da === 1, 'filtri di L e R scambiati'); }
{ const g = V.giudizio(caso({ 0: { st: stanza[1] }, 1: { st: stanza[0] } })); ok(g.esito === 'canale' && g.scambi.join() === '0,1', 'cavi scambiati dopo la misura: ' + g.scambi); ok(/scambiate/.test(V.frase(g, LBL)), 'dice di controllare i cavi'); }
{ const g = V.giudizio(caso({ 2: { snr: 8 } })); ok(g.esito === 'muta', 'una cassa che non si sente'); }
{ const d = caso(); d.dopo = 52; const g = V.giudizio(d); ok(g.esito === 'peggio' && g.arrivata, 'voto misurato che scende'); d.dopo = 59.5; ok(V.giudizio(d).esito === 'bene', 'mezzo punto in meno non è «peggio»'); }
{ const d = caso(); d.ch[0].filtro = G.map(() => 0); d.ch[0].dopo = d.ch[0].prima.map(v => v + .2); const g = V.giudizio(d); ok(g.ch[0].st === 'piccola' && g.esito === 'bene', 'cassa già a posto: nessun falso allarme'); }
{ let falsi = 0; for (let i = 0; i < 200; i++) { s = 1000 + i * 77; const g = V.giudizio(caso()); if (g.esito !== 'bene') falsi++; } ok(falsi === 0, '200 verifiche buone con rumore diverso: nessun falso allarme (' + falsi + ')'); }
console.log(`Verifica dopo la calibrazione: ${n - no}/${n} prove superate`); process.exit(no ? 1 : 0);
