/* Importa filtri PEQ: il riquadro che chiede il canale deve comparire pieno e chiudersi. Senza browser: un DOM finto, il dsp.js vero.
   Fino alla 3.23.0 la funzione stava fuori dal blocco di dspui.js: si apriva il velo scuro vuoto e il programma restava bloccato. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const DSP = require('../app/dsp.js');
let bene = 0, male = 0; const ok = (c, t) => { c ? bene++ : male++; console.log((c ? 'ok   ' : 'NO   ') + t); };
const FILE = 'Prova\r\nPreamp: -6.5 dB\r\nFilter 1: ON PK Fc 49.6 Hz Gain 6.0 dB Q 0.85\r\nFilter 2: ON PK Fc 105.0 Hz Gain -5.9 dB Q 6.92\r\n';

function apri(vista) {
  const corpo = [], ascolta = {}, D = { dsp: { on: true, layout: '2.0', presets: [], cur: '' } }, p = DSP.normPreset({ name: 'Piatta' }); D.dsp.presets.push(p); D.dsp.cur = p.id;
  const nodo = () => { const figli = {}; return { hidden: false, innerHTML: '', querySelector: s => figli[s] ??= { value: '1', checked: true }, }; };
  const vuoto = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : vuoto(), apply: () => vuoto(), set: () => true });
  const document = { getElementById: id => corpo.find(x => x.id === id) || null, createElement: nodo, body: { appendChild: x => corpo.push(x) }, addEventListener: (n, f) => { (ascolta[n] ??= []).push(f); }, querySelector: () => null };
  const st = { salvati: 0, avvisi: [], ridisegni: 0 };
  const A = { $: () => null, esc: x => String(x), uid: () => 'u' + Math.random(), clamp: (x, a, b) => Math.min(b, Math.max(a, x)), D, LBL: ['L', 'R', 'C', 'SW', 'Ls', 'Rs', 'Lr', 'Rr'],
    curPreset: () => p, chList: () => [0, 1], save: () => st.salvati++, applyDSP: () => {}, toast: t => st.avvisi.push(t), bankNm: x => x, X: { openText: async () => ({ name: 'destra.txt', text: FILE }) } };
  const window = { __app: A, CinemaDSP: DSP, CinemaCal: { GRID: [20, 20000] }, RCLavoro: { su: (k, f) => f }, RCGraf: vuoto(), addEventListener: () => {} };
  const ctx = vm.createContext({ window, document, location: { hash: vista === '.espo' ? '#calibrazione' : '#dsp' }, setTimeout, console, devicePixelRatio: 1 });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/dspui.js'), 'utf8'), ctx);
  window.__renderDsp = () => st.ridisegni++;
  const premi = a => ascolta.click[0]({ target: { closest: s => s === '[data-d]' ? { dataset: { d: a }, closest: () => ({}) } : null } });
  return { p, st, corpo, premi };
}

(async () => {
  for (const [nome, vista, tasto] of [['Salva › Esporta › Importa…', '.espo', 'p-imp'], ['DSP › Importa filtri PEQ', '#dspView', 'f-rew']]) {
    const { p, st, corpo, premi } = apri(vista); let errore = null;
    try { await premi(tasto); } catch (e) { errore = e; }
    const b = corpo.find(x => x.id === 'peqImp');
    ok(!!b && /id="peqOk"/.test(b.innerHTML) && /id="peqNo"/.test(b.innerHTML), nome + ': il riquadro ha i suoi pulsanti' + (errore ? ' (' + errore.message + ')' : ''));
    ok(!(b && !b.hidden && !b.innerHTML), nome + ': mai un velo vuoto che blocca il programma');
    const si = b && b.querySelector('#peqOk'); if (!si || !si.onclick) { ok(false, nome + ': «Importa» funziona'); continue; }
    st.ridisegni = 0; si.onclick();
    ok(b.hidden, nome + ': dopo «Importa» il riquadro si chiude');
    ok(p.ch[1].peq.length === 2 && p.ch[1].gain === -6.5 && p.ch[0].peq.length === 0, nome + ': filtri e livello vanno solo sul canale scelto');
    ok(st.salvati === 1 && st.ridisegni === 1, nome + ': salvato, e la lista dei filtri si aggiorna subito');
  }
  console.log(bene + ' bene, ' + male + ' male'); process.exit(male ? 1 : 0);
})();
