/* RoomCurve - prova delle casse una alla volta: rumore rosa o voce, livello e ritardo di ogni cassa, e la domanda «suona dal posto giusto?».
   Dalle risposte dice se due cavi sono scambiati, se una cassa è sull'uscita sbagliata o se un canale non si sente.
   Il suono lo fa app.js (test); qui ci sono la tabella, le risposte e la spiegazione. Non tocca filtri, livelli o ritardi. */
(function (root, make) { const m = make(root); if (typeof module === 'object' && module.exports) module.exports = m; else root.RCProva = m; })(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const T = (it, en, de) => ({ en, de })[root.RC_LANG] || it, A = () => root.__app, $ = s => root.document.querySelector(s);
  const NOMI = () => [T('Sinistro', 'Left', 'Links'), T('Destro', 'Right', 'Rechts'), T('Centrale', 'Centre', 'Center'), 'Subwoofer', T('Surround sinistro', 'Left surround', 'Surround links'), T('Surround destro', 'Right surround', 'Surround rechts'), T('Posteriore sinistro', 'Left rear', 'Hinten links'), T('Posteriore destro', 'Right rear', 'Hinten rechts')];
  /* risposte: { canale: { v: 'ok' | 'altra' | 'muta', da: cassa da cui si è sentito } } -> elenco di problemi, i più utili per primi */
  function esito(R, chs) {
    const out = [], visti = new Set(), altra = k => R[k] && R[k].v === 'altra' && R[k].da != null && R[k].da !== k ? +R[k].da : null;
    for (const k of chs) { const b = altra(k); if (b == null || visti.has(k)) continue; if (altra(b) === k) { visti.add(k); visti.add(b); out.push({ t: 'scambiate', a: k, b }); } }
    for (const k of chs) { const b = altra(k); if (b == null || visti.has(k)) continue; visti.add(k); out.push({ t: 'uscita', a: k, b }); }
    for (const k of chs) if (R[k] && R[k].v === 'muta') out.push({ t: 'muta', a: k });
    const fatte = chs.filter(k => R[k]).length; return { L: out, fatte, tot: chs.length, tutte: fatte === chs.length, bene: fatte === chs.length && !out.length };
  }
  const dati = () => { const D = A().D; D.prova = D.prova && D.prova.r ? D.prova : { r: {}, voce: false }; return D.prova; };
  let muto = null, tAsk = 0;
  /* voce: Ogg Opus dentro voci.js, caricato la prima volta che serve. Il subwoofer usa sempre il rumore: una voce non la suona */
  const buf = new Map(); let attesa = null;
  function carica() { return root.RCVoci ? Promise.resolve() : attesa = attesa || new Promise((ok, no) => { const s = root.document.createElement('script'); s.src = 'voci.js'; s.onload = ok; s.onerror = () => { attesa = null; no(new Error('voci')); }; root.document.head.append(s); }); }
  async function voce(ctx, k) {
    if (!dati().voce || k === 3 || k > 7) return null; const l = root.RCVoci && root.RCVoci[root.RC_LANG] ? root.RC_LANG : root.RC_LANG === 'en' || root.RC_LANG === 'de' ? root.RC_LANG : 'it', id = l + k + '@' + ctx.sampleRate;
    if (buf.has(id)) return buf.get(id);
    try { await carica(); const b = Uint8Array.from(atob(root.RCVoci[l][k]), c => c.charCodeAt(0)), a = await ctx.decodeAudioData(b.buffer), d = a.getChannelData(0);
      // stessa forza del rumore rosa (-20 dBFS), senza mai superare -6 dBFS di picco
      let s = 0, n = 0, p = 0; for (const v of d) { if (Math.abs(v) > .01) { s += v * v; n++; } p = Math.max(p, Math.abs(v)); } const g = Math.min(.1 / Math.sqrt(s / Math.max(1, n)), .5 / Math.max(1e-6, p)); for (let i = 0; i < d.length; i++) d[i] *= g; buf.set(id, a); return a;
    } catch (e) { A().toast(T('La voce non si apre: uso il rumore rosa', 'The voice does not open: using pink noise', 'Die Stimme lässt sich nicht öffnen: Ich nehme rosa Rauschen')); return null; }
  }
  const n1 = (v, u) => { const s = (Math.round(v * 10) / 10).toFixed(1); return (u && v > .04 ? '+' : '') + (root.RC_LANG === 'en' ? s : s.replace('.', ',')); }, n2 = v => { const s = (+v || 0).toFixed(2); return root.RC_LANG === 'en' ? s : s.replace('.', ','); };
  function frase(x) {
    const N = NOMI(), a = N[x.a], b = x.b != null ? N[x.b] : '';
    if (x.t === 'scambiate') return T(`${a} e ${b} sono scambiati: inverti i due cavi, oppure le due uscite.`, `${a} and ${b} are swapped: swap the two cables, or the two outputs.`, `${a} und ${b} sind vertauscht: Tausche die zwei Kabel oder die zwei Ausgänge.`);
    if (x.t === 'uscita') return T(`Il canale ${a} suona dalla cassa ${b}: quella cassa è collegata all'uscita sbagliata.`, `The ${a} channel plays from the ${b} speaker: that speaker is connected to the wrong output.`, `Der Kanal ${a} spielt aus dem Lautsprecher ${b}: Dieser Lautsprecher hängt am falschen Ausgang.`);
    return T(`${a} non si sente: controlla che l'amplificatore sia acceso, il cavo e che il canale non sia in muto.`, `${a} cannot be heard: check that the amplifier is on, the cable, and that the channel is not muted.`, `${a} ist nicht zu hören: Prüfe, ob der Verstärker an ist, das Kabel und ob der Kanal nicht stumm ist.`);
  }
  function disegna() {
    const e = $('#pcBox'), a = A(); if (!e || !a || !a.D) return; const D = a.D, P = dati(), chs = a.chList(), N = NOMI(), p = a.curPreset(), cal = !!(p && p.calib), asio = (D.eng.mode || '') === 'asio' && !a.camMode(), mp = asio ? a.asioMapNow() : null, su = a.testCh ? a.testCh() : -1, E = esito(P.r, chs), giro = a.testCyc && a.testCyc();
    const h = `<div class="row pcs"><span>${T('Suono', 'Sound', 'Klang')}</span><button data-pc="rumore" class="${P.voce ? '' : 'act'}">${T('Rumore rosa', 'Pink noise', 'Rosa Rauschen')}</button><button data-pc="voce" class="${P.voce ? 'act' : ''}">${T('Voce', 'Voice', 'Stimme')}</button><button data-a="tcyc" id="bCyc" class="${giro ? 'act' : ''}">${T('Giro automatico', 'Automatic round', 'Automatische Runde')}</button><button data-a="tstop">${T('Ferma', 'Stop', 'Stopp')}</button>${E.fatte ? `<button data-pc="azzera">${T('Ricomincia', 'Start again', 'Neu anfangen')}</button>` : ''}</div>
     <table class="tst pct"><thead><tr><th>${T('Canale', 'Channel', 'Kanal')}</th><th>${T('Cassa', 'Speaker', 'Lautsprecher')}</th><th>${T('Uscita', 'Output', 'Ausgang')}</th><th>${T('Livello', 'Level', 'Pegel')}</th><th>${T('Ritardo', 'Delay', 'Verzögerung')}</th><th>${T('Adesso', 'Now', 'Jetzt')}</th><th></th><th>${T('La senti dal posto giusto?', 'Does it play from the right place?', 'Spielt er an der richtigen Stelle?')}</th></tr></thead><tbody id="tBtns">${chs.map(k => { const r = P.r[k] || {}, c = cal && p.ch[k], o = mp ? mp[k] : k;
        return `<tr class="${k === su ? 'sel' : ''}"><td><i class="pst${r.v === 'ok' ? ' ok' : r.v ? '' : ' no'}"></i><b>${a.LBL[k]}</b></td><td>${N[k]}</td><td>${o < 0 ? '—' : +o + 1}</td><td>${c ? n1(+c.gain || 0, 1) + ' dB' : '—'}</td><td>${c ? n2(c.delay) + ' ms' : '—'}</td><td class="tc" data-pl="${k}">—</td><td><button class="sm${k === su ? ' act' : ''}" data-a="tch" data-i="${k}">${k === su ? T('Ferma', 'Stop', 'Stopp') : T('Senti', 'Listen', 'Hören')}</button></td>
         <td class="pcr"><button class="sm${r.v === 'ok' ? ' act' : ''}" data-pc="ok" data-k="${k}">${T('Sì', 'Yes', 'Ja')}</button><button class="sm${r.v === 'altra' ? ' act' : ''}" data-pc="altra" data-k="${k}">${T('Da un\'altra', 'From another', 'Aus einem anderen')}</button><button class="sm${r.v === 'muta' ? ' act' : ''}" data-pc="muta" data-k="${k}">${T('Non si sente', 'Not heard', 'Nicht zu hören')}</button>${r.v === 'altra' ? `<select data-pcda="${k}" aria-label="${T('Da quale cassa', 'From which speaker', 'Aus welchem Lautsprecher')}"><option value="">${T('da quale?', 'which one?', 'welcher?')}</option>${chs.filter(x => x !== k).map(x => `<option value="${x}"${+r.da === x && r.da != null ? ' selected' : ''}>${N[x]}</option>`).join('')}</select>` : ''}</td></tr>`; }).join('')}</tbody></table>
     <div class="pce" role="status">${muto != null ? `<p class="bad">${T(`Da RoomCurve non esce niente sul canale ${a.LBL[muto]}: guarda che non sia in muto in Equalizzazione › Canali e che il volume non sia a zero.`, `Nothing leaves RoomCurve on channel ${a.LBL[muto]}: check that it is not muted in Equalisation › Channels and that the volume is not at zero.`, `Auf Kanal ${a.LBL[muto]} kommt nichts aus RoomCurve: Prüfe, ob er unter Equalizer › Kanäle stumm ist und ob die Lautstärke nicht auf null steht.`)}</p>` : ''}${E.L.map((x, i) => `<p class="bad">${frase(x)}${x.t === 'muta' ? '' : asio && x.t === 'scambiate' ? ` <button class="sm" data-pc="scambia" data-i="${i}">${T('Scambia le due uscite', 'Swap the two outputs', 'Die zwei Ausgänge tauschen')}</button>` : asio ? ` <button class="sm" data-pc="uscite">${T('Apri le uscite', 'Open the outputs', 'Ausgänge öffnen')}</button>` : ''}</p>`).join('')}${E.L.length && cal ? `<p class="note keep">${T('Dopo aver sistemato i cavi rifai la misura: quella di prima è stata fatta con le casse al posto sbagliato.', 'After fixing the cables measure again: the previous measurement was made with the speakers in the wrong place.', 'Miss nach dem Umstecken neu: Die vorige Messung wurde mit falsch angeschlossenen Lautsprechern gemacht.')}</p>` : ''}${E.bene ? `<p class="pcok"><i class="pst ok"></i>${T('Tutte le casse suonano dal posto giusto.', 'All the speakers play from the right place.', 'Alle Lautsprecher spielen an der richtigen Stelle.')}</p>` : E.fatte && !E.L.length ? `<p class="note keep">${T(`Fatte ${E.fatte} su ${E.tot}.`, `${E.fatte} of ${E.tot} done.`, `${E.fatte} von ${E.tot} fertig.`)}</p>` : ''}</div>`;
    if (e.__h !== h) { const f = root.document.activeElement, q = f && e.contains(f) ? [...f.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${x.value}"]`).join('') : ''; e.__h = h; e.dataset.noI18n = ''; e.innerHTML = h; if (q) { const g = e.querySelector(q); if (g) g.focus(); } }
  }
  // livello vero in uscita mentre suona; se dopo un secondo e mezzo dal programma non esce niente, lo dice
  function misura(m) {
    const k = A() && A().testCh ? A().testCh() : -1; if (k < 0 || !m || !m.outp) { tAsk = 0; return; } const v = m.outp[k] || 0, e = root.document.querySelector(`[data-pl="${k}"]`); if (e) e.textContent = v > 1e-5 ? n1(20 * Math.log10(v)) + ' dB' : '—';
    if (v > 1e-4) { tAsk = 0; if (muto === k) { muto = null; disegna(); } } else if (!tAsk) tAsk = Date.now(); else if (Date.now() - tAsk > 1500 && muto !== k) { muto = k; disegna(); }
  }
  // aperta: i cursori dei livelli si abbassano (cornice.css) e il riquadro si porta tutto in vista, con l'ultima cassa e le frasi sotto
  function vista() {
    const p = $('#testPanel'); if (!p) return; root.document.body.classList.toggle('prova', p.open && !p.hidden); if (!p.open) return;
    root.requestAnimationFrame(() => { const r = p.getBoundingClientRect(), g = $('#avanti'), giu = root.innerHeight - (g && !g.hidden ? g.offsetHeight : 0) - 8, su = Math.max(0, ...['#fascia', '#strada'].map(q => $(q)).filter(e => e && !e.hidden && /fixed|sticky/.test(root.getComputedStyle(e).position)).map(e => e.getBoundingClientRect().bottom)) + 8; if (r.bottom > giu) root.scrollBy(0, Math.min(r.bottom - giu, r.top - su)); });
  }
  if (root.document) {
    root.document.addEventListener('toggle', e => { if (e.target.id === 'testPanel') vista(); }, true);
    root.document.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('#pcBox [data-pc]'); if (!b) return; const a = A(), P = dati(), q = b.dataset.pc, k = +b.dataset.k;
      if (q === 'rumore' || q === 'voce') { P.voce = q === 'voce'; const su = a.testCh(); a.save(); if (su >= 0) a.test(su, true, 1); }
      else if (q === 'azzera') { P.r = {}; muto = null; a.save(); }
      else if (q === 'uscite') { root.RCWz.go('out'); setTimeout(() => { const d = $('#asioMapMore'); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } }, 400); return; }
      else if (q === 'scambia') { const x = esito(P.r, a.chList()).L[+b.dataset.i]; if (x) { a.swapOut(x.a, x.b); delete P.r[x.a]; delete P.r[x.b]; a.save(); a.toast(T('Uscite scambiate: riprova le due casse', 'Outputs swapped: try the two speakers again', 'Ausgänge getauscht: Prüfe die zwei Lautsprecher noch einmal')); } }
      else { P.r[k] = { v: q, t: Date.now() }; P.data = new Date().toISOString(); a.save(); // risposta data: si passa alla cassa dopo
        if (q !== 'altra' && a.testCh() === k && !a.testCyc()) { const L = a.chList(), n = L.slice(L.indexOf(k) + 1).find(x => !P.r[x]); if (n != null) a.test(n, true, 1); else a.stopTest(); } }
      disegna();
    });
    root.document.addEventListener('change', e => { const s = e.target; if (!s.dataset || s.dataset.pcda == null) return; const P = dati(), k = +s.dataset.pcda; P.r[k] = { v: 'altra', da: s.value === '' ? null : +s.value, t: Date.now() }; P.data = new Date().toISOString(); A().save(); disegna(); });
  }
  return { esito, frase, voce, disegna, misura };
});
