/* RoomCurve - registro eventi: data e ora, che cosa è successo, codice, causa in parole semplici e il pulsante che porta alla soluzione.
   Mette insieme quello che c'era già: «Cosa ha fatto RoomCurve» (lavoro.js) e gli errori su disco (diario.js). Qui si legge soltanto.
   Niente dati privati: gli errori sono già ripuliti quando si scrivono, e qui non si salvano nomi di banchi, di scene o di file. */
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.RCEventi = m; })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const T = (it, en, de) => ({ en, de })[root.RC_LANG] || it, esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // codice -> causa e dove si sistema
  const C = {
    'RC-FILE-01': ['Il file non è di RoomCurve, o non è del tipo giusto per quel pulsante', 'The file is not from RoomCurve, or is not the right type for that button', 'Die Datei ist nicht von RoomCurve oder nicht vom richtigen Typ für diese Taste', 'mis'],
    'RC-FILE-02': ['Il file è fatto con una versione più nuova di RoomCurve', 'The file was made with a newer version of RoomCurve', 'Die Datei stammt aus einer neueren Version von RoomCurve', 'agg'],
    'RC-FILE-03': ['Il file ha canali che non esistono', 'The file has channels that do not exist', 'Die Datei enthält Kanäle, die es nicht gibt', 'mis'],
    'RC-FILE-04': ['Il file ha frequenze sbagliate', 'The file has wrong frequencies', 'Die Datei enthält falsche Frequenzen', 'mis'],
    'RC-FILE-05': ['Il file ha numeri impossibili', 'The file has impossible numbers', 'Die Datei enthält unmögliche Zahlen', 'mis'],
    'RC-FILE-06': ['Il file è troppo grande', 'The file is too large', 'Die Datei ist zu groß', 'mis'],
    'RC-FILE-07': ['Nel file mancano dei dati', 'Data is missing in the file', 'In der Datei fehlen Daten', 'mis'],
    'RC-FILE-08': ['Il file è tronco: la copia o lo scaricamento non è finito', 'The file is cut off: the copy or download did not finish', 'Die Datei ist abgeschnitten: Kopie oder Download wurde nicht beendet', 'mis'],
    'RC-FILE-09': ['Con i dati di quel file il calcolo non riesce', 'The calculation does not work with the data in that file', 'Mit den Daten dieser Datei gelingt die Berechnung nicht', 'mis'],
    'RC-FILE-10': ['Il file non si apre', 'The file does not open', 'Die Datei lässt sich nicht öffnen', 'mis'],
    'RC-CAL-01': ['Il calcolo della correzione si è fermato', 'The correction calculation stopped', 'Die Berechnung der Korrektur wurde abgebrochen', 'mis'],
    'RC-AGG-01': ['L\'aggiornamento non si è scaricato: internet o GitHub non risponde', 'The update was not downloaded: the internet or GitHub does not answer', 'Das Update wurde nicht geladen: Internet oder GitHub antwortet nicht', 'agg'],
    'RC-AGG-02': ['L\'aggiornamento non si è installato', 'The update was not installed', 'Das Update wurde nicht installiert', 'agg'],
    'RC-ESP-01': ['Il file non si è potuto scrivere: cartella protetta, disco pieno o REW chiuso', 'The file could not be written: protected folder, full disk or REW closed', 'Die Datei konnte nicht geschrieben werden: geschützter Ordner, volle Platte oder REW geschlossen', 'esp'],
    'RC-SAL-01': ['Il salvataggio non è riuscito: disco pieno o cartella protetta', 'Saving failed: full disk or protected folder', 'Speichern fehlgeschlagen: volle Platte oder geschützter Ordner', 'esp'],
    'RC-SAL-02': ['Il file delle impostazioni non si leggeva: ne è stata tenuta una copia', 'The settings file could not be read: a copy was kept', 'Die Einstellungsdatei war nicht lesbar: Eine Kopie wurde behalten', 'cfg'],
    'RC-SAL-03': ['Una copia di sicurezza non si è potuta scrivere', 'A safety copy could not be written', 'Eine Sicherheitskopie konnte nicht geschrieben werden', 'cfg'],
    'RC-MIS-01': ['La misura si è interrotta', 'The measurement was interrupted', 'Die Messung wurde unterbrochen', 'mis'],
    'RC-MIS-02': ['Il microfono non si apre: scollegato, occupato o senza permesso', 'The microphone does not open: disconnected, busy or without permission', 'Das Mikrofon lässt sich nicht öffnen: getrennt, belegt oder ohne Erlaubnis', 'mic'],
    'RC-MIS-03': ['La scheda ha perso dei campioni durante la misura', 'The card lost samples during the measurement', 'Die Karte hat bei der Messung Samples verloren', 'mis'],
    'RC-MIS-04': ['Il microfono sente troppo piano, o nella stanza c\'è troppo rumore', 'The microphone hears too quietly, or the room is too noisy', 'Das Mikrofon hört zu leise oder der Raum ist zu laut', 'vol'],
    'RC-MIS-05': ['Il suono era troppo forte e il microfono ha distorto', 'The sound was too loud and the microphone distorted', 'Der Ton war zu laut und das Mikrofon hat verzerrt', 'vol'],
    'RC-AUD-01': ['Il motore audio non è partito', 'The audio engine did not start', 'Die Audio-Engine ist nicht gestartet', 'out'],
    'RC-AUD-02': ['La scheda audio è occupata da un altro programma', 'The sound card is in use by another program', 'Die Soundkarte wird von einem anderen Programm benutzt', 'out'],
    'RC-AUD-03': ['La scheda audio non si trova: scollegata o spenta', 'The sound card cannot be found: disconnected or off', 'Die Soundkarte wurde nicht gefunden: getrennt oder aus', 'out'],
    'RC-AUD-04': ['La scheda non accetta quei canali o quella frequenza', 'The card does not accept those channels or that sample rate', 'Die Karte akzeptiert diese Kanäle oder diese Abtastrate nicht', 'out'],
    'RC-AUD-05': ['CamillaDSP si è fermato', 'CamillaDSP stopped', 'CamillaDSP hat angehalten', 'out'],
    'RC-SCH-01': ['Una schermata non si è disegnata', 'A screen was not drawn', 'Eine Seite wurde nicht gezeichnet', 'pack'],
    'RC-GEN-01': ['Errore del programma', 'Program error', 'Programmfehler', 'pack'], 'RC-GEN-02': ['Errore del programma', 'Program error', 'Programmfehler', 'pack'], 'RC-GEN-03': ['Errore del programma', 'Program error', 'Programmfehler', 'pack'],
    'RC-BLO-01': ['La finestra si è chiusa all\'improvviso', 'The window closed suddenly', 'Das Fenster wurde plötzlich geschlossen', 'pack'], 'RC-BLO-02': ['La finestra non rispondeva più', 'The window stopped responding', 'Das Fenster reagierte nicht mehr', 'pack'],
    'RC-BLO-03': ['Il programma si è chiuso mentre lavorava', 'The program closed while it was working', 'Das Programm wurde während der Arbeit geschlossen', 'pack'], 'RC-BLO-04': ['Un processo del programma si è fermato', 'A process of the program stopped', 'Ein Prozess des Programms wurde beendet', 'pack']
  };
  const DOVE = () => ({ out: T('Vai a Collega', 'Go to Connect', 'Zu Verbinden'), mic: T('Vai al microfono', 'Go to the microphone', 'Zum Mikrofon'), mis: T('Vai a Misura', 'Go to Measure', 'Zu Messen'), vol: T('Vai ai livelli', 'Go to the levels', 'Zu den Pegeln'), esp: T('Vai a Salva', 'Go to Save', 'Zu Speichern'), agg: T('Vai agli aggiornamenti', 'Go to the updates', 'Zu den Updates'), cfg: T('Vai a Configurazione', 'Go to Configuration', 'Zur Konfiguration'), pack: T('Salva pacchetto debug', 'Save debug package', 'Debug-Paket speichern') });
  const causa = cod => { const c = C[cod]; return c ? { t: T(c[0], c[1], c[2]), v: c[3] } : null; };
  /* fatti: [{d: ms, t, x}] da lavoro.js; errori: [{t: ISO, k, cod, cosa, msg}] da disco -> una lista sola, dal più recente, senza doppioni */
  function unisci(fatti, errori) {
    const E = (errori || []).filter(e => e && e.t).map(e => ({ d: Date.parse(e.t), k: e.k === 'blocco' ? 'blocco' : 'err', t: String(e.cosa || ''), cod: e.cod || 'RC-GEN-01', msg: String(e.msg || ''), e })).filter(e => Number.isFinite(e.d));
    const F = (fatti || []).filter(f => f && Number.isFinite(f.d)).map(f => { const no = /^Non riuscito/.test(f.t); return { d: f.d, k: no ? 'err' : 'ok', t: String(f.t), x: (f.x || []).map(String), ...(f.cod ? { cod: String(f.cod), k: 'err' } : {}) }; });
    // lo stesso errore scritto nei due registri, a pochi secondi: resta quello con il codice
    const L = E.concat(F.filter(f => f.k === 'ok' || !E.some(e => Math.abs(e.d - f.d) < 4000))).sort((a, b) => b.d - a.d), out = [];
    for (const r of L) { const p = out[out.length - 1]; if (p && p.k === r.k && p.t === r.t && p.cod === r.cod && p.d - r.d < 600000) { p.n = (p.n || 1) + 1; continue; } out.push(r); }
    return out;
  }
  let solo = false, tutti = false, righe = [], letti = [], ultimo = 0;
  const $ = s => root.document.querySelector(s), tr = x => (root.RC_tr || (y => y))(x);
  async function leggi() { try { const f = root.cabina && root.cabina.diarioLeggi; letti = f ? await f(80) || [] : []; } catch (e) { letti = []; } }
  const quando = d => { const lc = { en: 'en-GB', de: 'de-DE' }[root.RC_LANG] || 'it-IT', x = new Date(d); return x.toLocaleDateString(lc, { day: '2-digit', month: '2-digit' }) + ' ' + x.toLocaleTimeString(lc, { hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
  function pannello() {
    righe = unisci(root.RCLavoro ? root.RCLavoro.voci : [], letti); const L = righe.filter(r => !solo || r.k !== 'ok'), V = tutti ? L.slice(0, 200) : L.slice(0, 12), D = DOVE(), nE = righe.filter(r => r.k !== 'ok').length;
    return `<h3>${T('Registro eventi', 'Event log', 'Ereignisprotokoll')}</h3><div class="row evs"><button data-ev="tutti" class="${solo ? '' : 'act'}">${T('Tutto', 'Everything', 'Alles')}</button><button data-ev="errori" class="${solo ? 'act' : ''}">${T('Solo errori', 'Errors only', 'Nur Fehler')}${nE ? ` (${nE})` : ''}</button><span class="sp1"></span><button data-a="debug-copia"${nE ? '' : ' disabled'}>${T('Copia l\'ultimo errore', 'Copy the last error', 'Letzten Fehler kopieren')}</button><button data-a="debug-pack">${T('Salva il pacchetto debug', 'Save the debug package', 'Debug-Paket speichern')}</button><button data-ev="aiuto">${T('Apri Aiuto', 'Open Help', 'Hilfe öffnen')}</button></div>
     ${V.length ? `<div class="evt${tutti ? ' alto' : ''}"><table class="tst"><thead><tr><th>${T('Data e ora', 'Date and time', 'Datum und Uhrzeit')}</th><th>${T('Che cosa', 'What', 'Was')}</th><th>${T('Codice', 'Code', 'Code')}</th><th>${T('Causa', 'Cause', 'Ursache')}</th><th>${T('Soluzione', 'Solution', 'Lösung')}</th></tr></thead><tbody>${V.map((r, i) => { const c = r.cod && causa(r.cod), n = r.t.replace(/^Non riuscito: /, ''); return `<tr><td class="tc"><i class="pst${r.k === 'ok' ? ' ok' : ''}"></i>${quando(r.d)}</td><td>${r.k === 'ok' ? '' : `<b>${r.k === 'blocco' ? T('Blocco', 'Freeze', 'Absturz') : T('Errore', 'Error', 'Fehler')}</b>${n ? ' · ' : ''}`}${esc(tr(n))}${r.n ? ` <small>×${r.n}</small>` : ''}${r.x && r.x.length ? `<small class="evx">${r.x.map(x => esc(tr(x))).join(' · ')}</small>` : ''}</td><td class="tc">${r.cod ? esc(r.cod) : ''}</td><td>${c ? esc(c.t) : r.k === 'ok' ? '' : esc((r.x || [])[0] ? '' : r.msg || '')}</td><td>${c ? `<button class="sm" data-ev="vai" data-v="${c.v}" data-r="${righe.indexOf(r)}">${D[c.v]}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>${L.length > V.length || tutti ? `<div class="row"><button data-ev="piu">${tutti ? T('Mostra meno', 'Show less', 'Weniger zeigen') : T(`Mostra tutto (${L.length})`, `Show all (${L.length})`, `Alles zeigen (${L.length})`)}</button></div>` : ''}` : `<p class="note keep">${solo ? T('Nessun errore.', 'No errors.', 'Keine Fehler.') : T('Ancora niente: qui compare ogni misura, calcolo, salvataggio ed errore.', 'Nothing yet: every measurement, calculation, save and error appears here.', 'Noch nichts: Hier erscheint jede Messung, Berechnung, Speicherung und jeder Fehler.')}</p>`}`;
  }
  async function disegna() { const e = $('#evPan'); if (!e) return; if (Date.now() - ultimo > 1500) { ultimo = Date.now(); await leggi(); } const h = pannello(); if (e.__h !== h && e.isConnected) { e.__h = h; e.dataset.noI18n = ''; e.innerHTML = h; } }
  function vai(v, r) {
    const W = root.RCWz, F = root.RCFascia;
    if (v === 'pack') { root.RCDiario && root.RCDiario.salva(r && r.e); return; }
    if (v === 'agg' || v === 'cfg') { F.vai('impostazioni'); setTimeout(() => { const e = $(v === 'agg' ? '#sAutoUpd' : '[data-a="cfg-bk"]'), p = e && e.closest('.panel'); if (p) { p.scrollIntoView({ block: 'center' }); p.classList.add('trovato'); setTimeout(() => p.classList.remove('trovato'), 3500); } }, 250); return; }
    W.go(v);
  }
  if (root.document) root.document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#evPan [data-ev]'); if (!b) return; const k = b.dataset.ev;
    if (k === 'tutti' || k === 'errori') solo = k === 'errori'; else if (k === 'piu') tutti = !tutti; else if (k === 'aiuto') { const a = $('#bAiuto'); if (a && $('#aiuto').hidden) a.click(); return; } else if (k === 'vai') return vai(b.dataset.v, righe[+b.dataset.r]);
    disegna();
  });
  return { unisci, causa, C, disegna };
});
