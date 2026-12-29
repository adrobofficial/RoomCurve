/* RoomCurve - rapporto della calibrazione in PDF: impianto, misura, voto prima e dopo, livelli, ritardi, incroci, bassi, grafici, verifica e avvisi.
   Il PDF si scrive qui, senza altri programmi: solo testo e linee, caratteri di serie, niente immagini. Così è uguale dal PC e dal browser del telefono.
   Si legge soltanto il banco in uso: non si calcola e non si cambia niente dell'audio. Ogni numero dice se è calcolato o misurato. */
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.RCRapporto = m; })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  /* ---------- scrittore PDF ---------- */
  const W0 = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500'.split(',').map(Number),
    W1 = '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556'.split(',').map(Number);
  const CP = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 }, CAMBIO = { '→': '>', '−': '-', '≥': '>=', '≤': '<=', '‹': '<', '›': '>', '\u00a0': ' ', '\u202f': ' ', '✓': '', '⚠': '', '½': '1/2' };
  // testo → codici WinAnsi; quello che il carattere di serie non ha diventa «?»
  function codici(s) { const o = []; for (const c0 of String(s == null ? '' : s).replace(/<[^>]*>/g, '')) for (const c of c0 in CAMBIO ? CAMBIO[c0] : c0) { const n = c.codePointAt(0); o.push(c in CP ? CP[c] : n >= 32 && n < 127 || n >= 160 && n < 256 ? n : n < 32 ? 32 : 63); } return o; }
  const larga = (s, pt, b) => codici(s).reduce((a, n) => a + ((b ? W1 : W0)[n - 32] || 556), 0) * pt / 1000;
  const f2 = v => { const s = (Math.round(v * 100) / 100).toString(); return s === '-0' ? '0' : s; };
  function Pdf(titolo) {
    const pagine = []; let op = null; const P = {
      L: 595, H: 842, pagina() { op = []; pagine.push(op); return P; }, get n() { return pagine.length; }, su(i) { op = pagine[i]; },
      testo(x, y, s, pt, o) { o = o || {}; const w = o.a ? larga(s, pt, o.b) : 0; op.push(`BT /F${o.b ? 2 : 1} ${pt} Tf ${o.c || '0.13 0.14 0.15'} rg ${f2(o.a === 'd' ? x - w : o.a === 'c' ? x - w / 2 : x)} ${f2(P.H - y)} Td (${codici(s).map(n => n === 40 || n === 41 || n === 92 ? '\\' + String.fromCharCode(n) : n < 127 ? String.fromCharCode(n) : '\\' + n.toString(8).padStart(3, '0')).join('')}) Tj ET`); },
      linea(x1, y1, x2, y2, c, w, tr) { op.push(`${c || '0.8 0.81 0.82'} RG ${w || .5} w [${tr || ''}] 0 d ${f2(x1)} ${f2(P.H - y1)} m ${f2(x2)} ${f2(P.H - y2)} l S`); },
      riq(x, y, w, h, fondo, bordo) { op.push(`${fondo ? fondo + ' rg ' : ''}${bordo ? bordo + ' RG .5 w [] 0 d ' : ''}${f2(x)} ${f2(P.H - y - h)} ${f2(w)} ${f2(h)} re ${fondo && bordo ? 'B' : fondo ? 'f' : 'S'}`); },
      curva(pts, c, w, tr, dentro) { if (pts.length < 2) return; op.push(`q ${dentro.map((v, i) => f2(i === 1 ? P.H - v - dentro[3] : v)).join(' ')} re W n ${c} RG ${w} w [${tr || ''}] 0 d 1 j ` + pts.map(([x, y], i) => `${f2(x)} ${f2(P.H - y)} ${i ? 'l' : 'm'}`).join(' ') + ' S Q'); },
      // righe di testo che stanno in una larghezza
      righe(s, pt, w, b) { const out = []; let r = ''; for (const p of String(s).split(/\s+/)) { const t = r ? r + ' ' + p : p; if (r && larga(t, pt, b) > w) { out.push(r); r = p; } else r = t; } if (r) out.push(r); return out; },
      taglia(s, pt, w, b) { s = String(s); if (larga(s, pt, b) <= w) return s; while (s.length > 1 && larga(s + '…', pt, b) > w) s = s.slice(0, -1); return s.trim() + '…'; },
      scrivi() {
        const o = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pagine.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] /Count ${pagine.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
          `<< /Title (${codici(titolo).filter(n => n < 127 && n !== 40 && n !== 41 && n !== 92).map(n => String.fromCharCode(n)).join('')}) /Producer (RoomCurve) >>`];
        for (const p of pagine) { const s = p.join('\n'); o.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${P.L} ${P.H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${o.length + 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`); }
        let t = '%PDF-1.4\n'; const pos = []; o.forEach((x, i) => { pos.push(t.length); t += `${i + 1} 0 obj\n${x}\nendobj\n`; }); const x0 = t.length;
        return t + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${o.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${x0}\n%%EOF\n`; } };
    return P;
  }

  /* ---------- impaginazione ---------- */
  const C = { t: '0.13 0.14 0.15', m: '0.42 0.44 0.46', l: '0.8 0.81 0.82', a: '0.13 0.38 0.44', f: '0.945 0.95 0.955', p: '0.6 0.62 0.64', o: '0.1 0.1 0.1', v: '0.72 0.42 0.1' };
  function componi(d) {
    const T = (it, en, de) => ({ en, de })[d.lang] || it, P = Pdf('RoomCurve - ' + T('Rapporto della calibrazione', 'Calibration report', 'Kalibrierungsbericht')), X0 = 42, X1 = 553, LAR = X1 - X0; let y = 0;
    const nuova = () => { P.pagina(); y = 46; }, posto = h => { if (y + h > 792) nuova(); }, titolo = s => { posto(46); y += 10; P.testo(X0, y + 10, s, 11.5, { b: 1, c: C.a }); P.linea(X0, y + 16, X1, y + 16, C.a, .8); y += 28; };
    const due = R => { const n = Math.ceil(R.length / 2), w = LAR / 2 - 8; for (let i = 0; i < n; i++) { posto(16); for (const j of [0, 1]) { const r = R[i + j * n]; if (!r) continue; const x = X0 + j * (LAR / 2 + 8); P.testo(x, y, r[0], 9, { c: C.m }); P.testo(x + w, y, P.taglia(r[1], 9, w - larga(r[0], 9) - 12, 1), 9, { b: 1, a: 'd' }); P.linea(x, y + 5, x + w, y + 5); } y += 16; } y += 4; };
    const tabella = (teste, R, larghe) => { const tot = larghe.reduce((a, b) => a + b, 0), xs = []; let x = X0; for (const l of larghe) { xs.push(x); x += l / tot * LAR; } const riga = (L, o) => { L.forEach((s, i) => P.testo(xs[i] + 4, y, P.taglia(s, 8.5, (xs[i + 1] || X1) - xs[i] - 7, o && o.b), 8.5, { ...(o || {}), ...(i === 0 ? { b: 1 } : {}) })); }; posto(20 + 15 * Math.min(R.length, 8)); P.riq(X0, y - 10, LAR, 15, C.f); riga(teste, { c: C.m }); y += 16; for (const r of R) { if (y + 15 > 792) { nuova(); P.riq(X0, y - 10, LAR, 15, C.f); riga(teste, { c: C.m }); y += 16; } riga(r); P.linea(X0, y + 4.5, X1, y + 4.5); y += 15; } y += 4; };
    const nota = (s, c) => { for (const r of P.righe(s, 8.5, LAR)) { posto(12); P.testo(X0, y, r, 8.5, { c: c || C.m }); y += 11.5; } y += 3; };
    // testata
    nuova(); P.testo(X0, y + 6, 'RoomCurve', 19, { b: 1 }); P.testo(X1, y + 6, T('Rapporto della calibrazione', 'Calibration report', 'Kalibrierungsbericht'), 13, { a: 'd', c: C.m }); y += 26; P.linea(X0, y - 8, X1, y - 8, C.t, 1); P.testo(X0, y + 6, P.taglia(d.banco, 11, LAR - 200, 1), 11, { b: 1 }); P.testo(X1, y + 6, d.data, 9, { a: 'd', c: C.m }); y += 18;
    // voto
    if (d.voto) { posto(74); P.riq(X0, y, LAR, 62, C.f); const v = d.voto, bl = (x, n, t, s) => { P.testo(x, y + 34, n, 25, { b: 1, c: s || C.t, a: 'c' }); P.testo(x, y + 50, t, 8.5, { c: C.m, a: 'c' }); }; bl(X0 + 60, v.b == null ? '—' : String(v.b), T('voto prima', 'score before', 'Note vorher')); bl(X0 + 150, v.a == null ? '—' : String(v.a), T('voto dopo', 'score after', 'Note nachher'), C.a); P.testo(X0 + 105, y + 32, '>', 14, { c: C.m, a: 'c' }); let yy = y + 17; for (const s of v.righe) for (const r of P.righe(s, 9, LAR - 230)) { if (yy > y + 58) break; P.testo(X0 + 215, yy, r, 9); yy += 12.5; } y += 76; }
    titolo(T('Impianto', 'System', 'Anlage')); due(d.impianto);
    titolo(T('Misura', 'Measurement', 'Messung')); due(d.misura);
    titolo(T('Casse: livelli, ritardi e incroci', 'Speakers: levels, delays and crossovers', 'Lautsprecher: Pegel, Verzögerungen und Übergänge')); tabella([T('Canale', 'Channel', 'Kanal'), T('Cassa', 'Speaker', 'Lautsprecher'), T('Uscita', 'Output', 'Ausgang'), T('Livello', 'Level', 'Pegel'), T('Ritardo', 'Delay', 'Verzög.'), T('Incrocio', 'Crossover', 'Übergang'), T('Alza al massimo', 'Largest boost', 'Max. Anhebung'), T('Taglia al massimo', 'Largest cut', 'Max. Absenkung')], d.casse, [38, 82, 56, 48, 52, 52, 82, 84]);
    if (d.bassi.length) { titolo(T('Bassi', 'Bass', 'Bass')); due(d.bassi); }
    if (d.grafici.length) {
      posto(240); titolo(T('Prima e dopo, cassa per cassa', 'Before and after, speaker by speaker', 'Vorher und nachher, Lautsprecher für Lautsprecher')); nota(T('Medie dei punti misurati. «Dopo» è calcolato: misura più filtri del banco. Dove c\'è la verifica, la linea arancione è misurata.', 'Averages of the measured points. “After” is calculated: measurement plus the bank\'s filters. Where there is a verification, the orange line is measured.', 'Mittel der gemessenen Punkte. «Nachher» ist berechnet: Messung plus Filter des Platzes. Wo es eine Prüfung gibt, ist die orange Linie gemessen.'));
      posto(12); let x = X0; for (const [n, c, t] of [[T('Prima', 'Before', 'Vorher'), C.p], [T('Dopo', 'After', 'Nachher'), C.a], [T('Obiettivo', 'Target', 'Ziel'), C.o, '2 2'], ...(d.grafici.some(g => g.v) ? [[T('Verifica', 'Verification', 'Prüfung'), C.v]] : [])]) { P.linea(x, y - 3, x + 18, y - 3, c, 1.6, t); P.testo(x + 23, y, n, 8.5, { c: C.m }); x += 32 + larga(n, 8.5) + 14; } y += 8;
      // stessa scala per tutte le casse: così i grafici si confrontano a occhio
      const cima = Math.max(...d.grafici.flatMap(g => [g.i, g.o, g.v].filter(Boolean).map(a => Math.max(...g.G.map((f, i) => f >= 25 && f <= 16000 ? a[i] : -99)))) ) > 10 ? 20 : 10, gw = LAR / 2 - 8, gh = 118; d.grafici.forEach((g, i) => { const j = i % 2; if (!j) posto(gh + 26); grafico(P, X0 + j * (LAR / 2 + 8), y, gw, gh, g, cima); if (j || i === d.grafici.length - 1) y += gh + 26; });
    }
    if (d.verifica) { titolo(T('Verifica con il microfono', 'Verification with the microphone', 'Prüfung mit dem Mikrofon')); nota(d.verifica.frase, C.t); if (d.verifica.righe.length) due(d.verifica.righe); }
    titolo(T('Avvisi', 'Warnings', 'Hinweise')); if (!d.avvisi.length) nota(d.senzaAvvisi); for (const a of d.avvisi) { const R = P.righe(a, 9, LAR - 14); posto(12 * R.length + 4); P.riq(X0, y - 6, 4, 4, C.v); for (const r of R) { P.testo(X0 + 12, y, r, 9); y += 12; } y += 3; }
    for (let i = 0; i < P.n; i++) { P.su(i); P.linea(X0, 806, X1, 806); P.testo(X0, 818, `RoomCurve ${d.versione} · roomcurve.app`, 8, { c: C.m }); P.testo(X1, 818, `${i + 1} / ${P.n}`, 8, { c: C.m, a: 'd' }); }
    return P.scrivi();
  }
  // un grafico piccolo: 20 Hz - 20 kHz, 10 dB per riga
  function grafico(P, x, y, w, h, g, hi) {
    P.testo(x, y + 9, g.nome, 9, { b: 1 }); if (g.dice) P.testo(x + w, y + 9, P.taglia(g.dice, 8, w - larga(g.nome, 9, 1) - 10), 8, { a: 'd', c: C.m }); const gx = x + 20, gy = y + 15, gw = w - 20, gh = h - 13, F = g.G, lo = hi - 40;
    const X = f => gx + gw * Math.log10(f / 20) / 3, Y = v => gy + gh * (hi - v) / (hi - lo), D = [gx, gy, gw, gh]; P.riq(gx, gy, gw, gh, '1 1 1', C.l); for (let v = lo; v <= hi; v += 10) { if (v > lo && v < hi) P.linea(gx, Y(v), gx + gw, Y(v), v === 0 ? '0.62 0.64 0.66' : '0.89 0.9 0.91'); P.testo(gx - 3, Y(v) + 2.5, String(v), 6.5, { a: 'd', c: C.m }); }
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) { P.linea(X(f), gy, X(f), gy + gh, '0.89 0.9 0.91'); if (![200, 2000].includes(f)) P.testo(X(f), gy + gh + 8, f >= 1000 ? f / 1000 + 'k' : String(f), 6.5, { a: 'c', c: C.m }); } if (g.lim && g.lim < 20000) P.linea(X(g.lim), gy, X(g.lim), gy + gh, C.m, .6, '1 2');
    const c = a => F.map((f, i) => [X(f), Y(a[i])]).filter((p, i) => F[i] >= 20 && F[i] <= 20000); if (g.t) P.curva(c(g.t), C.o, .7, '2 2', D); if (g.i) P.curva(c(g.i), C.p, .9, '', D); if (g.o) P.curva(c(g.o), C.a, 1.3, '', D); if (g.v) P.curva(c(g.v), C.v, .9, '', D);
  }
  return { componi, Pdf, larga, codici };
});
