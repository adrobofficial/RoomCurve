/* Specchio vivo dell'interfaccia desktop per il controllo completo da browser.
   Attivo solo quando l'utente accende l'opzione in Opzioni. Non tocca motore o calcoli:
   fotografa il DOM già disegnato e rimanda clic/campi agli stessi elementi desktop. */
(function () {
  'use strict';
  let send = null, observer = null, timer = null, last = '', lastStato = '', prima = null, ultimo = 0, fermo = false, visto = false;

  function pathOf(el) {
    const p = [];
    while (el && el !== document.body) {
      const parent = el.parentElement;
      if (!parent) return null;
      p.unshift(Array.prototype.indexOf.call(parent.children, el));
      el = parent;
    }
    return el === document.body ? p : null;
  }
  // chi è l'elemento toccato: se nel frattempo al suo posto ce n'è un altro, il tocco non vale
  const firma = el => [el.tagName, el.id, ...['a', 'c', 'go', 'v', 'i', 'k'].map(k => (el.dataset && el.dataset[k]) || '')].join('|').slice(0, 200);
  function byPath(p) {
    let el = document.body;
    for (const i of p || []) {
      if (!el || !el.children || !el.children[i]) return null;
      el = el.children[i];
    }
    return el;
  }
  // I grafici viaggiano a parte, e solo quando cambiano: nella pagina resta un segnaposto con il loro numero
  const IDS = new WeakMap(), IMG = new Map(); let nImg = 0;
  function disegno(el) {
    let id = IDS.get(el); if (!id) IDS.set(el, id = ++nImg);
    const now = performance.now(), old = IMG.get(id);
    // quelli nascosti restano com'erano; gli altri al massimo ogni 0,6 s, che su un tablet basta
    if ((old && !el.offsetParent) || (old && now - old.t < 600)) return id;
    let src = ''; if (el.offsetParent && el.width && el.height) { try { src = el.toDataURL('image/webp', 0.92); } catch (e) {} }
    if (!old || old.src !== src) IMG.set(id, { src, t: now, nuovo: true }); else old.t = now;
    return id;
  }
  function copia() {
    const clone = document.body.cloneNode(true), vivi = [];
    const originals = [document.body, ...document.body.querySelectorAll('*')];
    const copies = [clone, ...clone.querySelectorAll('*')];
    originals.forEach((el, i) => {
      const c = copies[i];
      if (!c) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
        if (el.type === 'file') c.removeAttribute('value');
        else c.setAttribute('value', el.value == null ? '' : String(el.value));
        if (el.checked) c.setAttribute('checked', ''); else c.removeAttribute('checked');
        if (el.tagName === 'TEXTAREA') c.textContent = el.value || '';
      }
      if (el.tagName === 'OPTION') {
        if (el.selected) c.setAttribute('selected', ''); else c.removeAttribute('selected');
      }
      if (el.tagName === 'CANVAS') {
        const img = document.createElement('img');
        for (const a of c.attributes) img.setAttribute(a.name, a.value);
        const id = disegno(el); vivi.push(id);
        img.setAttribute('data-rc-canvas', String(id));
        img.setAttribute('alt', el.getAttribute('aria-label') || '');
        if (el.clientWidth) img.style.width = el.clientWidth + 'px';
        if (el.clientHeight) img.style.height = el.clientHeight + 'px';
        c.replaceWith(img);
      }
    });
    clone.querySelectorAll('script,iframe,object,embed,link,base').forEach(el => { const ph = document.createElement('span'); ph.hidden = true; el.replaceWith(ph); }); // segnaposto: i percorsi clic restano allineati
    clone.querySelectorAll('a[href^="javascript:"]').forEach(el => el.removeAttribute('href'));
    const rem = clone.querySelector('#remBox');
    if (rem) rem.innerHTML = '<span class="good">Controllo da browser attivo.</span>';
    clone.normalize();
    return { clone, vivi };
  }
  /* Che cosa cambia tra due copie della pagina, dall'alto in basso. I percorsi contano tutti i nodi della pagina nuova:
     ['a', percorso, {attributo: valore|null}]  ['t', percorso, testo]  ['s', percorso, da, quanti via, html nuovo] */
  const markup = nodes => { const d = document.createElement('div'); for (const n of nodes) d.appendChild(n.cloneNode(true)); return d.innerHTML; };
  function differenze(a, b, path, ops) {
    if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) ops.push(['t', path, b.nodeValue]); return; }
    if (path.length) { let m = null; for (const x of b.attributes) if (a.getAttribute(x.name) !== x.value) (m = m || {})[x.name] = x.value; for (const x of a.attributes) if (!b.hasAttribute(x.name)) (m = m || {})[x.name] = null; if (m) ops.push(['a', path, m]); }
    const A = Array.from(a.childNodes), B = Array.from(b.childNodes), pari = (x, y) => x.nodeType === y.nodeType && x.nodeName === y.nodeName && (x.nodeType !== 1 || x.id === y.id);
    let p = 0, q = 0; while (p < A.length && p < B.length && pari(A[p], B[p])) p++;
    if (p < A.length || p < B.length) { while (q < A.length - p && q < B.length - p && pari(A[A.length - 1 - q], B[B.length - 1 - q])) q++; ops.push(['s', path, p, A.length - p - q, markup(B.slice(p, B.length - q))]); }
    for (let i = 0; i < p; i++) differenze(A[i], B[i], [...path, i], ops);
    for (let i = q; i > 0; i--) differenze(A[A.length - i], B[B.length - i], [...path, B.length - i], ops);
  }
  function snapshot() {
    if (!send || fermo) return;
    ultimo = performance.now();
    const { clone, vivi } = copia(), html = clone.innerHTML, img = {};
    for (const id of vivi) { const x = IMG.get(id); if (x && x.nuovo) { img[id] = x.src; x.nuovo = false; } }
    const stato = document.body.className + '|' + document.documentElement.className + '|' + location.hash;
    if (html === last && stato === lastStato && !Object.keys(img).length) return;
    let ops = null;
    if (prima) { ops = []; if (html !== last) differenze(prima, clone, [], ops); if (JSON.stringify(ops).length > html.length * 0.6) ops = null; }
    last = html; lastStato = stato; prima = clone;
    for (const id of IMG.keys()) if (!vivi.includes(id)) IMG.delete(id);
    send({
      html, ops, img, vivi,
      bodyClass: document.body.className,
      htmlClass: document.documentElement.className,
      lang: document.documentElement.lang || 'it',
      hash: location.hash,
      title: document.title || 'RoomCurve'
    });
  }
  // subito dopo un tocco si risponde in fretta; da soli (livelli, grafici) al massimo 4 volte al secondo
  function schedule(e, presto) {
    if (!send || fermo || (timer && presto !== true)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; snapshot(); }, presto === true ? 25 : Math.max(60, 250 - (performance.now() - ultimo)));
  }
  // nessun browser collegato: il PC non fotografa niente e non perde tempo
  function watch(on) { visto = !!on; fermo = !on; if (on) { clearTimeout(timer); timer = null; snapshot(); } }
  function start(sendSnapshot, soloSeGuardato) {
    stop();
    send = sendSnapshot;
    observer = new MutationObserver(() => schedule());
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    window.addEventListener('hashchange', schedule);
    // Livelli, grafici e canvas cambiano senza mutazioni DOM: aggiornamento leggero periodico.
    start.tick = setInterval(schedule, 900);
    snapshot();
    if (soloSeGuardato && !visto) fermo = true;   // un tablet già aperto può collegarsi prima di qui
  }
  function stop() {
    send = null; last = ''; lastStato = ''; prima = null; fermo = false; IMG.clear();
    if (observer) observer.disconnect();
    observer = null;
    if (timer) clearTimeout(timer);
    timer = null;
    if (start.tick) clearInterval(start.tick);
    start.tick = null;
    document.removeEventListener('input', schedule, true);
    document.removeEventListener('change', schedule, true);
    window.removeEventListener('hashchange', schedule);
  }
  function apply(action) {
    if (!action) return false;
    try {
      if (action.type === 'hash') {
        if (/^#[a-z0-9_-]*$/i.test(action.hash || '')) location.hash = action.hash;
        return true;
      }
      const el = byPath(action.path);
      if (!el || (action.sig && action.sig !== firma(el))) return false;   // intanto la pagina è cambiata: meglio niente che il pulsante sbagliato
      if (action.type === 'click') {
        if (el.disabled) return false;
        el.click();
        return true;
      }
      if (action.type === 'input' || action.type === 'change') {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'file') {
          if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!action.checked;
          else el.value = action.value == null ? '' : String(action.value);
        }
        el.dispatchEvent(new Event(action.type, { bubbles: true, cancelable: true }));
        return true;
      }
      if (action.type === 'pointer') {
        const r = el.getBoundingClientRect();
        const type = action.phase === 'down' ? 'pointerdown' : action.phase === 'up' ? 'pointerup' : 'pointermove';
        const opts = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
          clientX: r.left + (action.rx || 0) * r.width, clientY: r.top + (action.ry || 0) * r.height,
          button: 0, buttons: action.buttons || 0 };
        el.dispatchEvent(new PointerEvent(type, opts));
        el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), opts));
        return true;
      }
      if (action.type === 'keydown') {
        el.dispatchEvent(new KeyboardEvent('keydown', {
          key: action.key || '', code: action.code || '', bubbles: true, cancelable: true,
          ctrlKey: !!action.ctrlKey, metaKey: !!action.metaKey, altKey: !!action.altKey, shiftKey: !!action.shiftKey
        }));
        return true;
      }
      return false;
    } finally {
      schedule(null, true);
    }
  }
  window.RCBrowserControl = { start, stop, apply, snapshot, watch, pathOf, firma, differenze };
})();
