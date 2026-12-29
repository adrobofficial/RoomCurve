// RoomCurve - prova nella finestra: in inglese e in tedesco non resta nessuna parola italiana, in italiano nessuna inglese.
// Le parole di ogni lingua si ricavano dai dizionari del programma e dai manuali: un testo nuovo senza traduzione si vede qui. Uso: node test/ui-lingue.js [en,de,it]
const fs = require('fs'), path = require('path'), vm = require('vm'), { chromium } = require('playwright'), { fakeMeasurements, serve, APP } = require('./ui-comune.js');
let fail = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fail++; console.log('  NO  ' + m); } };
/* ---------- dizionari ---------- */
function carica(lang) {
  const w = { navigator: { language: lang }, cabina: { lang }, localStorage: { getItem() { return lang; }, setItem() {} }, document: { documentElement: {}, readyState: 'loading', addEventListener() {} }, location: {}, NodeFilter: {}, MutationObserver: class { observe() {} } }; w.window = w; const c = vm.createContext(w);
  for (const f of ['i18n-de', 'i18n-extra', 'i18n-strada']) vm.runInContext(fs.readFileSync(path.join(APP, f + '.js'), 'utf8'), c);
  vm.runInContext(fs.readFileSync(path.join(APP, 'i18n.js'), 'utf8').replace('window.RC_tr=tr;', 'window.RC_tr=tr;window.__D=D;'), c); return w;
}
const EN = carica('en'), DE = carica('de'), K = Object.keys(EN.__D), man = f => fs.readFileSync(path.join(APP, '..', 'manuale', f), 'utf8');
const parole = s => (String(s).replace(/<[^>]*>/g, ' ').toLowerCase().match(/\p{L}+(?:'\p{L}+)?/gu) || []).flatMap(x => x.split("'")).filter(x => x.length > 1);
const conta = L => { const m = new Map(); for (const s of L) for (const t of parole(s)) m.set(t, (m.get(t) || 0) + 1); return m; };
const I = conta([...K, man('it.html')]), E = conta([...K.map(k => EN.__D[k]), man('en.html')]), D = conta(K.map(k => DE.__D[k]));
const solo = (a, b, no) => w => { const x = a.get(w) || 0, y = b.get(w) || 0; return x > 0 && y <= x * .06 && y < 4 && !no.has(w); }, S = s => new Set(s.split(' '));
const NOMI = 'roomcurve windows cable output input vb audio usb umik italiano english deutsch lingua sprache virtual';
const fuori = { en: solo(I, E, S(NOMI)), de: solo(I, D, S(NOMI + ' solo ctrl')), it: solo(E, I, S(NOMI + ' des mic language')) };
// ogni chiave inglese ha il suo tedesco: senza, in tedesco comparirebbe l'inglese
const sorgenti = fs.readdirSync(APP).filter(f => /\.(js|html)$/.test(f) && !/^(i18n|aiuto-manuale|voci)/.test(f)).map(f => { let s = fs.readFileSync(path.join(APP, f), 'utf8'); if (f === 'app.js') { const i = s.indexOf('const NEWS='); s = s.slice(0, i) + s.slice(s.indexOf('\n};', i)); } return s; }).join('\n').replace(/\\'/g, "'").replace(/\s+/g, ' ');
const usata = k => { const p = k.split('{}').map(x => x.trim()).filter(x => x.length > 3).sort((a, b) => b.length - a.length)[0]; return !!p && sorgenti.includes(p); };
{ const G = DE.RC_I18N_DE, L = K.filter(k => typeof G[k] !== 'string' && EN.__D[k] !== k && usata(k) && typeof G[k.trim()] !== 'string'); ok(!L.length, 'senza tedesco: ' + L.slice(0, 8).join(' | ')); }
{ const L = K.filter(k => usata(k) && parole(EN.__D[k]).filter(fuori.en).length); ok(!L.length, 'inglese con parole italiane: ' + L.slice(0, 5).map(k => EN.__D[k].slice(0, 90)).join(' | ')); }
/* ---------- schermate ---------- */
const DEV = [{ id: 'v', name: 'CABLE Input (VB-Audio Virtual Cable)', ch: 8, rate: 48000, isDefault: true }, { id: 'h', name: 'USB Audio 7.1', ch: 8, rate: 48000 }];
(async () => {
  const srv = serve(fakeMeasurements()), base = `http://127.0.0.1:${srv.address().port}/index.html`, arg = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  const br = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: arg } : { args: arg });
  for (const lang of (process.argv[2] || 'en,de,it').split(',')) {
    const pg = await br.newPage({ viewport: { width: 1920, height: 1080 } }), errs = []; pg.on('pageerror', e => errs.push(String(e.stack)));
    const cfg = { ui: 'expert', why: true, seenUi: true, news: '99.0.0', seenVer: '99.0.0', vol: -25, eng: { on: true, in: 'v', inName: DEV[0].name, out: 'h', outName: DEV[1].name, mode: 'exclusive', modeSet: true }, dsp: { layout: '5.1' }, calib: { mics: [{ deviceId: 'x', label: 'Umik-1', pts: [[20, 0], [20000, 0]] }], step: 'fil', arr: 'chair', bm: { on: true, xover: 90 }, seen: { imp: true } } };
    await pg.addInitScript(o => { localStorage.setItem('rc-lang', o.lang); window.__noWzBoot = true; window.__disk = { cfg: JSON.stringify(o.cfg) }; }, { cfg, lang }); await pg.goto(base); await pg.waitForTimeout(1500);
    await pg.evaluate(d => { window.__on.engine({ ev: 'devices', render: d, asio: [] }); document.getElementById('modal').hidden = true; }, DEV);
    await pg.evaluate(() => { location.hash = '#calibrazione'; window.__calGo('fil'); }); await pg.waitForFunction(() => document.querySelector('[data-c="abset"],[data-c="try"],.wzab,.votom,.resn'), null, { timeout: 60000 }).catch(() => {}); await pg.waitForTimeout(1500);
    await pg.evaluate(() => { window.__calGo('esp'); }); await pg.waitForTimeout(1200); await pg.click('[data-c="toslot"][data-i="0"]').catch(() => {}); await pg.waitForTimeout(3500);
    const visti = new Map(), leggi = async dove => { for (const t of await pg.evaluate(() => {
      const o = new Set(), put = t => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (/\p{L}{2}/u.test(t)) o.add(t); }, w = document.createTreeWalker(document.body, 4); let x;
      while ((x = w.nextNode())) { const p = x.parentElement; if (p && !/^(SCRIPT|STYLE)$/.test(p.tagName) && (p.checkVisibility() || p.tagName === 'OPTION')) put(x.nodeValue); }
      for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]')) if (e.checkVisibility()) for (const a of ['title', 'aria-label', 'placeholder']) put(e.getAttribute(a)); return [...o]; })) if (!visti.has(t)) visti.set(t, dove); };
    const apri = () => pg.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelectorAll('main .view.cur details').forEach(d => { d.open = true; }); });
    const V = ['sinottico:1', 'sinottico:2', 'sinottico:3', 'sinottico:4', 'sinottico:5', 'dsp:1', 'dsp:2', 'dsp:3', 'incroci', 'cassa', 'imp:1', 'imp:2', 'dis', 'rta', 'altro', 'impostazioni'].map(v => [v, `window.RCFascia.vai('${v}')`])
      .concat(['out', 'mic', 'vol', 'mis', 'fil', 'esp'].map(v => [v, `window.RCWz.go('${v}')`]), [2, 3].map(i => ['esp ' + i, `window.RCWz.go('esp');window.__espVai(${i})`]), [['dettagli', "window.__app.D.calib.det={s:1,x:1};window.RCWz.go('fil')"]]);
    for (const [nome, js] of V) {
      await pg.evaluate(js).catch(() => {}); await pg.waitForTimeout(700); await apri(); await pg.waitForTimeout(250); await leggi(nome);
      // le schede e i riquadri che si aprono dentro la pagina
      const Q = await pg.evaluate(() => [...document.querySelectorAll('main .view.cur :is(.ftabs,.acctabs,.wzdtabs,.filg) button')].filter(e => e.checkVisibility()).length);
      for (let i = 0; i < Math.min(Q, 14); i++) { await pg.evaluate(i => { const b = [...document.querySelectorAll('main .view.cur :is(.ftabs,.acctabs,.wzdtabs,.filg) button')].filter(e => e.checkVisibility())[i]; if (b && !b.disabled) b.click(); }, i); await pg.waitForTimeout(220); await apri(); await leggi(nome); }
    }
    // Ascolta con l'audio acceso: prima e dopo, e ogni tipo di correzione
    await pg.evaluate(() => { const A = window.__app; A.E.running = true; A.E.ready = true; A.E.st = { running: true, rate: 48000, input: { name: 'CABLE Input', ch: 8, rate: 48000 }, output: { name: 'USB Audio 7.1', ch: 8, rate: 48000, mode: 'exclusive' } }; A.D.why = true; window.__apriScelta(); }); await pg.waitForTimeout(900); await leggi('ascolta');
    for (const v of ['0', '1']) { await pg.click(`[data-c="abset"][data-v="${v}"]`); await pg.waitForTimeout(1200); await leggi('ascolta ' + v); }
    for (const k of ['peq', 'mix', 'fir']) { await pg.click(`#tipoCor [data-v="${k}"]`); await pg.waitForTimeout(2500); await leggi('ascolta ' + k); }
    ok([...visti.values()].filter(d => /^ascolta/.test(d)).length > 3, lang + ': Ascolta letta con l\'audio acceso');
    const male = [...visti].map(([t, d]) => [t, d, [...new Set(parole(t).filter(fuori[lang]))]]).filter(x => x[2].length);
    ok(visti.size > 500, lang + ': lette ' + visti.size + ' scritte'); ok(!male.length, lang + ': ' + male.length + ' scritte con parole di un\'altra lingua\n' + male.slice(0, 20).map(x => '        ' + x[1] + ' [' + x[2] + '] ' + x[0].slice(0, 160)).join('\n'));
    if (lang === 'en') { const L = [...visti.keys()].filter(t => /\d,\d{1,2} ?(dB|ms|cm|kHz)\b/.test(t)); ok(!L.length, 'inglese con la virgola nei decimali: ' + L.slice(0, 4).join(' | ')); }
    ok(!errs.length, lang + ': nessun errore ' + errs[0]); console.log(lang + ': ' + visti.size + ' scritte lette'); await pg.close();
  }
  await br.close(); srv.close(); console.log(`Lingue: ${n - fail}/${n} prove superate`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); process.exit(1); });
