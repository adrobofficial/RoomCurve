/* RoomCurve - quali riquadri si vedono in una pagina, e «? Spiegazioni» che accende e spegne i testi di aiuto in tutte le pagine.
   I riquadri sono quelli di sempre: ognuno dice la sua parte con data-s="1", "2"… Nel menu a sinistra (fascia.js) ogni voce ha le sue schede:
   una scheda può mostrare una parte sola della pagina (Volume, Toni, Suono…); nelle altre pagine le parti stanno una sotto l'altra e si scorre. */
(function () {
  'use strict';
  // pagina -> contenitore dei riquadri
  const P = { 'sinottico': '#v-sinottico .syntabs', 'calibrazione:imp': '#calView > .ovg2', 'calibrazione:esp': '#calView > .ovg2', 'dsp': '#dspView .dspg', 'calibrazione:geo': '#calView .geot', 'rta': '#rtaView > .ovg', 'cassa': '#spkView .spkg', 'impostazioni': '#v-impostazioni > .ovg2' };
  const app = () => window.__app, D = () => app() && app().D, exp = () => !!D() && D().ui === 'expert';
  const page = () => { const h = location.hash.slice(1) || 'motore'; return h === 'calibrazione' ? 'calibrazione:' + ((D() || {}).calib || {}).step : h; };
  let busy = false;
  const why = () => !!(D() && D().why);
  // la parte da mostrare da sola, o 0 per tutte
  const sola = k => window.RCFascia ? window.RCFascia.parte(k) : 0;
  function apply() {
    if (busy || !D()) return; busy = true;
    try {
      document.body.classList.toggle('nowhy', exp() && !why());
      const k = page(), at = P[k] && document.querySelector(P[k]); if (!at) return;
      const ps = [...at.querySelectorAll('[data-s]')], c = window.__noTabs ? 0 : sola(k);
      at.classList.toggle('pila', !c && !/^(sinottico|impostazioni)$/.test(k)); for (const p of ps) { p.classList.toggle('xoff', !!c && +p.dataset.s !== c); if (p.parentElement === at) p.style.order = c || k === 'sinottico' ? '' : p.dataset.s; }
      // colonne o contenitori rimasti senza niente da mostrare
      for (const x of at.querySelectorAll(':scope > div:not([data-s])')) if (x.querySelector('[data-s]')) x.classList.toggle('xoff', !!c && ![...x.querySelectorAll('[data-s]')].some(p => +p.dataset.s === c));
      at.classList.toggle('xone', [...at.querySelectorAll('[data-s]:not(.xoff)')].filter(p => !p.hidden && p.childElementCount).length === 1);
    } finally { busy = false; }
  }
  // sotto a cosa si comincia a leggere: la fascia e la riga delle schede o del percorso, che stanno ferme
  const fermi = () => Math.max(0, ...['#fascia', '#sezioni', '#strada'].map(q => document.querySelector(q)).filter(e => e && !e.hidden && /fixed|sticky/.test(getComputedStyle(e).position)).map(e => e.getBoundingClientRect().bottom));
  // k = pagina, i = parte: la mostra se è una scheda, altrimenti ci arriva scorrendo
  function go(k, i) {
    D().tabs = D().tabs || {}; D().tabs[k] = i; app().save(); apply(); if (window.RCStrada) window.RCStrada.render(); window.dispatchEvent(new Event('resize'));
    const vai = () => { if (page() !== k || sola(k) || window.__noTabs) return; const at = document.querySelector(P[k]), e = at && [...at.querySelectorAll(`[data-s="${i}"]`)].find(p => p.offsetParent !== null); if (e) scrollTo({ top: i === 1 ? 0 : Math.max(0, e.getBoundingClientRect().top + scrollY - fermi() - 12), behavior: 'instant' }); }; vai(); setTimeout(vai, 160);
  }
  /* quando la pagina continua sotto: una linguetta, nel mezzo della barra in basso, dice che cosa c'è e ci porta. Compare solo se resta fuori vista un riquadro intero o buona parte */
  const sotto = document.createElement('button'); sotto.id = 'sotto'; sotto.hidden = true; sotto.dataset.noI18n = ''; let meta = null;
  function guardaSotto() {
    if (!document.body) return; if (!sotto.parentElement) document.body.append(sotto); const T = window.RC_tr || (s => s), b = document.getElementById('avanti'), h = b && !b.hidden ? b.offsetHeight : 0, giu = innerHeight - h, resto = document.documentElement.scrollHeight - innerHeight - scrollY;
    if (resto < 60 || document.querySelector('#modal:not([hidden]),#blocco:not([hidden])')) { sotto.hidden = true; return; }
    // il primo titolo che non si vede ancora: riquadri, sezioni da aprire
    meta = [...document.querySelectorAll('main .view.cur :is(.panel>h3,details.panel>summary,.panel h3)')].find(e => e.checkVisibility() && e.getBoundingClientRect().top > giu - 26) || null;
    const n = meta ? (meta.firstChild && meta.firstChild.nodeType === 3 ? meta.firstChild.textContent : meta.textContent).trim().replace(/\s+/g, ' ') : '', t = '\u25BE ' + (n ? T('Sotto') + ': ' + (n.length > 44 ? n.slice(0, 42) + '…' : n) : T('Continua sotto')); if (sotto.textContent !== t) sotto.textContent = t; sotto.style.setProperty('--sb', (h && innerWidth > 1000 ? Math.round((h - 30) / 2) : h + 10) + 'px'); sotto.hidden = false;
  }
  sotto.addEventListener('click', () => { const y = meta ? meta.getBoundingClientRect().top + scrollY - fermi() - 14 : scrollY + innerHeight * .7; scrollTo({ top: y, behavior: 'instant' }); guardaSotto(); });
  addEventListener('scroll', guardaSotto, { passive: true }); addEventListener('resize', guardaSotto); setInterval(guardaSotto, 400);
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-why]')) { D().why = !D().why; app().save(); apply(); app().renderStatus && app().renderStatus(); window.dispatchEvent(new Event('resize')); } });
  window.addEventListener('hashchange', () => setTimeout(apply, 0));
  document.addEventListener('DOMContentLoaded', () => { const mo = new MutationObserver(() => { if (!busy) apply(); }); for (const id of ['calView', 'dspView', 'rtaView', 'spkView']) { const e = document.getElementById(id); if (e) mo.observe(e, { childList: true }); } });
  window.RCSchede = { apply, why, go };
})();
