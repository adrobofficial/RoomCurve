/* RoomCurve - verifica dopo la calibrazione: il microfono misura il punto 1 senza e con la correzione, e qui si legge il risultato.
   Risponde a tre domande: la correzione vera è arrivata a ogni cassa? il suono è migliorato? le casse sono ancora ai loro posti?
   Solo lettura e confronto: non cambia filtri, livelli o ritardi. */
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.RCVerifica = m; })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const T = (it, en, de) => ({ en, de })[root.RC_LANG] || it, med = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const rms = a => { const m = med(a); return Math.sqrt(med(a.map(v => (v - m) ** 2))); };
  function somiglia(a, b) { const x = med(a), y = med(b); let n = 0, p = 0, q = 0; a.forEach((v, i) => { n += (v - x) * (b[i] - y); p += (v - x) ** 2; q += (b[i] - y) ** 2; }); return p > 1e-9 && q > 1e-9 ? n / Math.sqrt(p * q) : 0; }
  // media su 1/n di ottava, abbastanza larga da non inseguire il rumore della misura
  function liscia(v, f, n) { const r = Math.pow(2, 1 / (2 * n)), o = new Array(v.length); let a = 0, b = 0, s = 0; for (let i = 0; i < v.length; i++) { while (b < v.length && f[b] <= f[i] * r) s += v[b++]; while (f[a] < f[i] / r) s -= v[a++]; o[i] = s / (b - a); } return o; }
  /* d: { grid, ch: { k: { prima, dopo, filtro, lo, hi, snr, misura } }, prima: voto, dopo: voto }
     filtro = quello che il banco fa davvero (dB), misura = la risposta della stessa cassa al punto 1 quando si è calibrato */
  function giudizio(d) {
    const G = d.grid, ks = Object.keys(d.ch).map(Number), out = { ch: {}, voto: d.prima != null && d.dopo != null ? [d.prima, d.dopo] : null }, zona = (lo, hi) => G.map((f, i) => f >= lo && f <= hi ? i : -1).filter(i => i >= 0), S = {};
    for (const k of ks) { const c = d.ch[k]; S[k] = { eff: liscia(c.dopo.map((v, i) => v - c.prima[i]), G, 6), fil: liscia(c.filtro, G, 6) }; }
    // si confronta dove il filtro lavora davvero (più mezza ottava per parte): su tutta la banda una correzione solo nei bassi sembrerebbe quasi niente
    const attiva = (z, fil) => { const m = [...z].map(i => fil[i]).sort((a, b) => a - b)[z.length >> 1] || 0, u = z.filter(i => Math.abs(fil[i] - m) > .3); if (u.length < 3) return z; const a = G[u[0]] / 1.41, b = G[u[u.length - 1]] * 1.41; return z.filter(i => G[i] >= a && G[i] <= b); };
    for (const k of ks) {
      const c = d.ch[k], ix = attiva(zona(c.lo, c.hi), S[k].fil), take = a => ix.map(i => a[i]), e = take(S[k].eff), f = take(S[k].fil), forza = rms(f), resto = rms(e.map((v, i) => v - f[i])), sim = somiglia(e, f), o = { scarto: Math.round(resto * 10) / 10, forza: Math.round(forza * 10) / 10 };
      // dove il filtro lavora di più: quanto doveva fare (calcolato) e quanto ha fatto davvero (misurato), tutti e due rispetto alla loro media
      { const mf = med(f), me = med(e); let q = 0; f.forEach((v, i) => { if (Math.abs(v - mf) > Math.abs(f[q] - mf)) q = i; }); if (ix.length) { o.f = Math.round(G[ix[q]]); o.cal = Math.round((f[q] - mf) * 10) / 10; o.mis = Math.round((e[q] - me) * 10) / 10; } }
      if (c.snr < 15) o.st = 'muta';
      else if (forza >= .8 && rms(e) < forza * .4 && sim < .6) o.st = 'manca';
      else if (forza < .5) o.st = resto < 1.5 ? 'piccola' : 'diversa';
      else if (resto <= Math.max(1, forza * .5) || sim > .85) o.st = 'ok';
      else { const j = ks.filter(x => x !== k && rms(take(S[x].fil)) >= .8).map(x => [somiglia(e, take(S[x].fil)), x]).sort((a, b) => b[0] - a[0])[0]; if (j && j[0] > .9 && sim < .6) { o.st = 'altra'; o.da = j[1]; } else o.st = rms(e) < forza * .4 ? 'manca' : 'diversa'; }
      out.ch[k] = o;
    }
    // casse scambiate dopo la misura: la stanza «prima» di una cassa assomiglia a quella misurata dell'altra, e viceversa
    const H = ks.filter(k => k !== 3 && d.ch[k].misura && d.ch[k].snr >= 15), dist = (a, b) => { const ix = zona(150, 8000), x = liscia(d.ch[a].prima, G, 3), y = liscia(d.ch[b].misura, G, 3); return rms(ix.map(i => x[i] - y[i])); };
    out.scambi = []; for (const a of H) for (const b of H) if (a < b) { const aa = dist(a, a), bb = dist(b, b), ab = dist(a, b), ba = dist(b, a); if (ab < 2 && ba < 2 && aa > 2 * ab && bb > 2 * ba && aa > 1.5 && bb > 1.5) out.scambi.push([a, b]); }
    const st = x => ks.filter(k => out.ch[k].st === x), bad = ['manca', 'altra', 'diversa', 'muta'].flatMap(st);
    out.peggio = !!out.voto && out.voto[1] < out.voto[0] - 1; out.arrivata = !bad.length; out.bad = bad;
    out.esito = out.scambi.length || st('altra').length ? 'canale' : st('muta').length ? 'muta' : st('manca').length ? 'manca' : out.peggio ? 'peggio' : st('diversa').length ? 'diversa' : 'bene';
    const buone = ks.filter(k => out.ch[k].st === 'ok' || out.ch[k].st === 'piccola'); out.scarto = buone.length ? Math.round(med(buone.map(k => out.ch[k].scarto)) * 10) / 10 : null;
    return out;
  }
  // un «microfono» che è un cavo virtuale o l'uscita del PC risentita da dentro: i numeri sarebbero perfetti ma non direbbero niente della stanza
  const finto = n => /virtual|cable\s*output|loop\s*back|stereo\s*mix|missaggio|what\s*u\s*hear|voicemeeter|blackhole|monitor of|\.monitor|fake|simula/i.test(n || '');
  const num = v => root.RC_LANG === 'en' ? String(v) : String(v).replace('.', ',');
  function frase(g, LBL) {
    const L = a => a.map(k => LBL[k]).join(', '), q = s => Object.keys(g.ch).map(Number).filter(k => g.ch[k].st === s);
    if (g.esito === 'canale') { const s = g.scambi[0], a = q('altra')[0]; return s ? T(`${LBL[s[0]]} e ${LBL[s[1]]} sembrano scambiate rispetto a quando hai misurato: controlla i cavi e le uscite.`, `${LBL[s[0]]} and ${LBL[s[1]]} seem swapped compared with when you measured: check the cables and the outputs.`, `${LBL[s[0]]} und ${LBL[s[1]]} scheinen gegenüber der Messung vertauscht: Prüfe Kabel und Ausgänge.`) : T(`Sulla cassa ${LBL[a]} arriva la correzione di ${LBL[g.ch[a].da]}: controlla l'ordine dei canali e delle uscite.`, `The correction of ${LBL[g.ch[a].da]} reaches the ${LBL[a]} speaker: check the order of the channels and the outputs.`, `Beim Lautsprecher ${LBL[a]} kommt die Korrektur von ${LBL[g.ch[a].da]} an: Prüfe die Reihenfolge der Kanäle und Ausgänge.`); }
    if (g.esito === 'muta') return T(`${L(q('muta'))}: il microfono non la sente bene. Controlla che sia accesa e alza un po' il volume.`, `${L(q('muta'))}: the microphone does not hear it well. Check that it is on and raise the volume a little.`, `${L(q('muta'))}: Das Mikrofon hört ihn nicht gut. Prüfe, ob er an ist, und stell etwas lauter.`);
    if (g.esito === 'manca') { const tutte = q('manca').length === Object.keys(g.ch).length, n = L(q('manca')); return T(`La correzione non arriva a ${n}: con e senza il suono è uguale. ${tutte ? 'Controlla che la musica passi dalla scheda virtuale.' : 'Guarda in Equalizzazione › Canali che i suoi filtri siano accesi, poi salva di nuovo la calibrazione.'}`, `The correction does not reach ${n}: the sound is the same with and without it. ${tutte ? 'Check that the music goes through the virtual card.' : 'Look in Equalisation › Channels that its filters are on, then save the calibration again.'}`, `Die Korrektur kommt bei ${n} nicht an: Mit und ohne klingt es gleich. ${tutte ? 'Prüfe, ob die Musik über die virtuelle Karte läuft.' : 'Schau unter Equalizer › Kanäle, ob die Filter an sind, und speichere die Kalibrierung noch einmal.'}`); }
    if (g.esito === 'peggio') return T(`La correzione arriva alle casse, ma al punto 1 il voto misurato scende da ${g.voto[0]} a ${g.voto[1]}: conviene tornare a quella di prima o rimisurare.`, `The correction reaches the speakers, but at point 1 the measured score drops from ${g.voto[0]} to ${g.voto[1]}: better go back to the previous one or measure again.`, `Die Korrektur kommt bei den Lautsprechern an, aber an Punkt 1 fällt die gemessene Note von ${g.voto[0]} auf ${g.voto[1]}: Besser zur vorigen zurück oder neu messen.`);
    if (g.esito === 'diversa') return T(`Su ${L(q('diversa'))} il microfono sente una correzione diversa da quella calcolata. Rifai la verifica in silenzio, con il microfono fermo al punto 1.`, `On ${L(q('diversa'))} the microphone hears a correction different from the calculated one. Repeat the check in silence, with the microphone still at point 1.`, `Bei ${L(q('diversa'))} hört das Mikrofon eine andere Korrektur als berechnet. Wiederhole die Prüfung in Ruhe, mit dem Mikrofon fest an Punkt 1.`);
    return T(`La correzione vera è arrivata a tutte le casse: il microfono sente quella calcolata${g.scarto != null ? `, con uno scarto medio di ${num(g.scarto)} dB` : ''}.`, `The real correction has reached all the speakers: the microphone hears the calculated one${g.scarto != null ? `, with an average difference of ${num(g.scarto)} dB` : ''}.`, `Die echte Korrektur ist bei allen Lautsprechern angekommen: Das Mikrofon hört die berechnete${g.scarto != null ? `, mit einer mittleren Abweichung von ${num(g.scarto)} dB` : ''}.`);
  }
  const parola = o => ({ ok: T('sì', 'yes', 'ja'), piccola: T('sì, è piccola', 'yes, it is small', 'ja, sie ist klein'), manca: T('no', 'no', 'nein'), altra: T('quella di un\'altra', 'that of another', 'die eines anderen'), diversa: T('diversa', 'different', 'anders'), muta: T('non si sente', 'not heard', 'nicht zu hören') })[o.st];
  return { giudizio, frase, parola, liscia, somiglia, finto };
});
