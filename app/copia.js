/* RoomCurve - copia completa: banchi, misure, curve, ingressi e uscite, scene, opzioni e registro in un file solo.
   Ogni parte ha la sua impronta: prima di ripristinare si controlla tutto il file, e finché non è tutto buono non cambia niente.
   Prima si mette da parte com'è adesso; se qualcosa va storto a metà (anche il PC che si spegne) si torna da soli a com'era.
   Non si copiano: il PIN del blocco e il codice del controllo da browser, che restano quelli di questo PC. */
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.RCCopia = m; })(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  const V = 1, TIPO = 'roomcurve-copia', PRIMA = 'copia-prima.json', SEGNO = 'ripristino.json', ogg = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const UNICI = ['misure.json', 'misure-prima.json', 'cassa-fir.json', 'cassa-misure.json'], NOME = /^(?:fir|cal)-[^\\/:*?"<>|\x00-\x1f]{1,90}\.json$/, nomeOk = n => UNICI.includes(n) || NOME.test(n);
  // cose di questo PC, che non si copiano e non si ripristinano
  const MIE = ['lock', 'remote', 'seenVer', 'news', 'copiaPrima'];
  const B = () => root.RCBlocco || (typeof require === 'function' ? require('./blocco.js') : null), MIS = () => root.RCMisure || (typeof require === 'function' ? require('./leggi-misure.js') : null);
  async function impronta(s) { const b = new TextEncoder().encode(s), c = root.crypto && root.crypto.subtle; const h = c ? new Uint8Array(await c.digest('SHA-256', b)) : B().sha(b); return [...h].map(x => x.toString(16).padStart(2, '0')).join(''); }
  // i file che servono a una configurazione: i filtri e le misure di ogni banco, di ogni versione di prima, e quelli unici
  function servono(D) {
    const id = new Set(), P = D && D.dsp && Array.isArray(D.dsp.presets) ? D.dsp.presets : [], S = D && D.calib && Array.isArray(D.calib.slots) ? D.calib.slots : [], K = D && Array.isArray(D.backups) ? D.backups : [];
    for (const p of P) if (p && p.id) { id.add(p.id); if (p.slotCurve && p.slotCurve.key && p.slotCurve.key !== 'saved') id.add(p.id + '~' + p.slotCurve.key); } for (const s of S.concat(K)) if (s && s.id) id.add(s.id);
    return UNICI.concat([...id].flatMap(i => ['fir-' + i + '.json', 'cal-' + i + '.json'])).filter(nomeOk);
  }
  /* mette insieme il file. carica(nome) → testo o null */
  const vuoti = (P, F) => P.filter(p => p && p.useFir && !(Array.isArray(F[p.id]) && F[p.id].some(Boolean)));
  async function crea(D, carica, extra, passo) {
    const conf = JSON.parse(JSON.stringify(D)); for (const k of MIE) delete conf[k]; const config = JSON.stringify(conf), nomi = servono(D), dati = {}, impronte = { config: await impronta(config) }; let i = 0;
    for (const n of nomi) { if (passo) await passo(++i, nomi.length); const t = await carica(n); if (typeof t === 'string' && t) { dati[n] = t; impronte[n] = await impronta(t); } }
    // un banco che ha già perso i suoi filtri lo si scrive: la copia resta buona per tutto il resto
    const F = {}; for (const p of conf.dsp && Array.isArray(conf.dsp.presets) ? conf.dsp.presets : []) if (p && p.useFir) try { F[p.id] = JSON.parse(dati['fir-' + p.id + '.json'] || 'null'); } catch (e) {}
    const o = { type: TIPO, app: 'RoomCurve', v: V, senza: vuoti(conf.dsp && conf.dsp.presets || [], F).map(p => p.id), version: extra && extra.version || '', date: new Date().toISOString(), config, dati, registro: (extra && extra.registro || []).slice(0, 200), errori: (extra && extra.errori || []).slice(0, 80), aspetto: extra && extra.aspetto || {} };
    impronte.registro = await impronta(JSON.stringify([o.registro, o.errori, o.aspetto, o.senza])); o.impronte = impronte; o.tutto = await impronta(Object.keys(impronte).sort().map(k => k + '=' + impronte[k]).join('\n')); return JSON.stringify(o);
  }
  const parola = (n, conf) => { if (n === 'config') return 'impostazioni'; if (n === 'registro') return 'registro'; if (/^misure/.test(n)) return n === 'misure.json' ? 'misure' : 'misure di prima'; if (/^cassa/.test(n)) return 'correzione della cassa'; const id = n.replace(/^(?:fir|cal)-|\.json$/g, '').split('~')[0], S = conf && conf.calib && conf.calib.slots || [], i = S.findIndex(s => s && s.id === id); return (/^fir/.test(n) ? 'filtri' : 'misure') + (i >= 0 ? ' del banco ' + (i + 1) : ' di un banco'); };
  /* controllo completo, senza cambiare niente: torna {err} oppure {j, conf, cosa} */
  async function controlla(testo, info, passo) {
    const R = MIS(), C = R.COD, no = (c, d) => ({ err: R.errore(c, d) }); if (info && info.grande) return no(C.grande); const a = R.apri(testo, info); if (a.err) return a; const j = a.j;
    if (j.type !== TIPO) return ogg(j.dsp) && !j.type ? { vecchio: true } : no(C.tipo); if (!(Number.isFinite(j.v) && j.v >= 1)) return no(C.tipo); if (j.v > V) return no(C.nuovo);
    if (typeof j.config !== 'string' || !ogg(j.dati) || !ogg(j.impronte) || typeof j.tutto !== 'string') return no(C.manca, ['copia completa']);
    let conf = null; try { conf = JSON.parse(j.config); } catch (e) {} const dove = [], I = j.impronte, nomi = Object.keys(j.dati), tot = nomi.length + 3; let i = 0; const passa = () => passo && passo(++i, tot);
    // 1. impronte: ogni parte com'era quando è stata scritta, nessuna in meno e nessuna in più
    if (await impronta(Object.keys(I).sort().map(k => k + '=' + I[k]).join('\n')) !== j.tutto) dove.push('elenco delle parti'); passa();
    if (await impronta(j.config) !== I.config) dove.push('impostazioni'); passa(); if (await impronta(JSON.stringify([j.registro, j.errori, j.aspetto, j.senza])) !== I.registro) dove.push('registro'); passa();
    for (const n of new Set(nomi.concat(Object.keys(I).filter(k => k !== 'config' && k !== 'registro')))) { if (!nomeOk(n)) return no(C.tipo, [String(n).slice(0, 40)]); if (typeof j.dati[n] !== 'string' || await impronta(j.dati[n]) !== I[n]) dove.push(parola(n, conf)); passa(); }
    if (dove.length || !ogg(conf)) return no(C.tronco, [...new Set(dove.length ? dove : ['impostazioni'])]);
    // 2. il contenuto: impostazioni e filtri possibili, misure leggibili, nessun banco senza i suoi filtri
    const P = ogg(conf.dsp) && Array.isArray(conf.dsp.presets) ? conf.dsp.presets : [], F = {}; for (const n of nomi) if (/^fir-/.test(n)) { let f = null; try { f = JSON.parse(j.dati[n]); } catch (e) {} F[n.slice(4, -5)] = f === null ? 0 : f; }
    const e1 = R.esamina(j.config, { tipo: 'config', n: info && info.n }); if (e1.err) return { err: e1.err }; const e2 = R.esaminaFiltri(P, F); if (e2) return { err: e2 };
    const senza = vuoti(P, F).filter(p => !(Array.isArray(j.senza) && j.senza.includes(p.id))).map(p => 'filtri «' + String(p.name || p.id).slice(0, 40) + '»'); if (senza.length) return no(C.manca, senza);
    let punti = 0; if (j.dati['misure.json']) { let m = null; try { m = JSON.parse(j.dati['misure.json']); } catch (e) {} if (!ogg(m)) return no(C.manca, ['misure']); if (Array.isArray(m.positions) && m.positions.some(Boolean)) { const r = R.pulisci(m, info && info.n || 0); if (!r) return no(C.manca, ['misure']); punti = r.m.positions.filter(Boolean).length; } }
    const S = conf.calib && Array.isArray(conf.calib.slots) ? conf.calib.slots : [];
    return { j, conf, cosa: { version: String(j.version || ''), date: String(j.date || ''), layout: conf.dsp && conf.dsp.layout || '', banchi: S.map((s, k) => s && P.some(p => p && p.id === s.id) ? { n: k + 1, nome: String(s.name || '') } : null).filter(Boolean), punti, scene: Array.isArray(conf.macroScenes) ? conf.macroScenes.length : 0, curve: Array.isArray(conf.myCurves) ? conf.myCurves.length : 0, ingresso: String(conf.eng && conf.eng.inName || ''), uscita: String(conf.eng && conf.eng.outName || '') } };
  }
  // impostazioni da usare dopo il ripristino: quelle del file, ma le cose di questo PC restano sue e il volume non sale mai
  function fondi(ora, conf, o) {
    const n = JSON.parse(JSON.stringify(conf)); for (const k of MIE) { delete n[k]; if (ora && ora[k] !== undefined) n[k] = ora[k]; }
    if (o && o.schede === false && ora) for (const k of ['eng', 'cam']) { if (ora[k] !== undefined) n[k] = ora[k]; else delete n[k]; }
    if (ora && Number.isFinite(ora.vol)) { n.vol = Number.isFinite(n.vol) ? Math.min(n.vol, ora.vol) : ora.vol; const p = n.dsp && Array.isArray(n.dsp.presets) && n.dsp.presets.find(q => q && q.id === n.dsp.cur); if (p && p.listen && Number.isFinite(p.listen.vol)) p.listen.vol = Math.min(p.listen.vol, n.vol); } return n;
  }
  /* scrive tutto e rilegge. io: {carica, salva, config}. Se qualcosa non torna, false: chi chiama rimette com'era */
  async function scrivi(j, conf, io, passo) {
    const nomi = Object.keys(j.dati).filter(nomeOk), via = UNICI.filter(n => !nomi.includes(n)); let i = 0;
    for (const n of nomi) { if (passo) await passo(++i, nomi.length); if (!await io.salva(n, j.dati[n]) || await io.carica(n) !== j.dati[n]) return false; }
    for (const n of via) if (!await io.salva(n, '')) return false; return !!await io.config(JSON.stringify(conf, null, 1));
  }
  /* ripristino con ritorno automatico: mette da parte com'è adesso, segna «in corso», scrive, rilegge, toglie il segno */
  async function ripristina(D, j, conf, io, o, passo) {
    const prima = await crea(D, io.carica, o && o.extra); if (!await io.salva(PRIMA, prima) || await io.carica(PRIMA) !== prima) return { ok: false, intatto: true };
    if (!await io.salva(SEGNO, JSON.stringify({ d: Date.now(), stato: 'in corso' }))) return { ok: false, intatto: true };
    const nuova = fondi(D, conf, o); nuova.copiaPrima = Date.now(); let ok = false; try { ok = await scrivi(j, nuova, io, passo); } catch (e) { ok = false; }
    if (ok) { await io.salva(SEGNO, ''); return { ok: true, conf: nuova }; }
    const r = await indietro(D, io); return { ok: false, intatto: !!r };
  }
  async function indietro(D, io) { const t = await io.carica(PRIMA); if (!t) return null; const c = await controlla(t, {}); if (c.err || !c.j) return null; const conf = fondi(D, c.conf, {}); if (Number.isFinite(c.conf.vol)) conf.vol = D && Number.isFinite(D.vol) ? Math.min(c.conf.vol, D.vol) : c.conf.vol; if (!await scrivi(c.j, conf, io)) return null; await io.salva(SEGNO, ''); return conf; }
  const ultimaSenza = t => { try { return JSON.parse(t).senza || []; } catch (e) { return []; } };
  // all'avvio: un ripristino rimasto a metà si annulla da solo. Torna le impostazioni da usare
  async function ripresa(raw, io) { let s = null; try { const t = await io.carica(SEGNO); s = t ? JSON.parse(t) : null; } catch (e) {} if (!s || s.stato !== 'in corso') return { raw }; const c = await indietro(raw, io); if (!c) { await io.salva(SEGNO, ''); return { raw, fallito: true }; } return { raw: c, tornato: true }; }
  return { crea, ultimaSenza, controlla, ripristina, indietro, ripresa, fondi, servono, impronta, nomeOk, PRIMA, SEGNO, TIPO, MIE };
});
