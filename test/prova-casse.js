// Prova delle casse: dalle risposte si capiscono cavi scambiati, uscita sbagliata e canale spento. Uso: node test/prova-casse.js
const P = require('../app/prova-casse.js'); let n = 0, no = 0; const ok = (c, m) => { n++; if (!c) { no++; console.log('  NO  ' + m); } }, L = [0, 1, 2, 3, 4, 5], v = (a, b) => ({ v: a, ...(b != null ? { da: b } : {}) });
{ const e = P.esito({}, L); ok(!e.L.length && e.fatte === 0 && !e.bene, 'nessuna risposta: nessuna conclusione'); }
{ const e = P.esito(Object.fromEntries(L.map(k => [k, v('ok')])), L); ok(e.bene && e.tutte && !e.L.length, 'tutte al posto giusto'); }
{ const e = P.esito({ 0: v('altra', 1), 1: v('altra', 0), 2: v('ok') }, L); ok(e.L.length === 1 && e.L[0].t === 'scambiate' && e.L[0].a === 0 && e.L[0].b === 1, 'sinistra e destra scambiate: un problema solo'); ok(/scambiati/.test(P.frase(e.L[0])), 'detto in parole'); }
{ const e = P.esito({ 4: v('altra', 6), 2: v('muta') }, [0, 1, 2, 3, 4, 5, 6, 7]); ok(e.L.map(x => x.t).join() === 'uscita,muta' && e.L[0].b === 6, 'uscita sbagliata e canale spento'); ok(/non si sente/.test(P.frase(e.L[1])), 'canale spento: cosa controllare'); }
{ const e = P.esito({ 0: v('altra', 1), 1: v('altra', 2), 2: v('altra', 0) }, L); ok(e.L.length === 3 && e.L.every(x => x.t === 'uscita'), 'tre cavi girati: tre uscite sbagliate, niente «scambiate»'); }
{ const e = P.esito({ 0: v('altra'), 1: v('altra', 1) }, L); ok(!e.L.length && !e.bene, '«da un\'altra» senza dire quale: non si inventa niente'); }
{ const e = P.esito({ 0: v('ok'), 1: v('ok'), 5: v('muta') }, [0, 1]); ok(e.bene, 'contano solo le casse dell\'impianto'); }
{ global.window = undefined; const V = require('fs').readFileSync(require('path').join(__dirname, '../app/voci.js'), 'utf8'), g = {}; new Function('window', V)(g); ok(['it', 'en', 'de'].every(l => g.RCVoci[l].length === 8 && g.RCVoci[l].every((x, k) => k === 3 ? x === '' : Buffer.from(x, 'base64').slice(0, 4).toString() === 'OggS')), 'voci: tre lingue, sette casse, il sub usa il rumore'); }
console.log(`Prova delle casse: ${n - no}/${n} prove superate`); process.exit(no ? 1 : 0);
