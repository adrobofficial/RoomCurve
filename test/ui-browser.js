'use strict';
// node test/ui-browser.js — RoomCurve comandato da un tablet: la finestra vera, il server vero e un browser grande come un iPad.
// Deve viaggiare solo quello che cambia, i tocchi devono arrivare tutti e la pagina deve restare uguale a quella del PC.
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright'), { createBrowserServer } = require('../app/browser-server.js'), { serve, fakeMeasurements } = require('./ui-comune.js');
const APP = path.join(__dirname, '../app');
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('  NO ', m); } };
const attendi = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const web = serve(fakeMeasurements());
  const br = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), pc = await br.newPage({ viewport: { width: 1366, height: 900 } });
  await pc.route(u => !u.href.startsWith('http://127.0.0.1'), r => r.fulfill({ status: 404, body: '' })); await pc.addInitScript(() => { try { localStorage.setItem('rc-lang', 'it'); window.__noWzBoot = true; } catch (e) {} });
  await pc.goto(`http://127.0.0.1:${web.address().port}/index.html#sinottico`); await pc.waitForFunction(() => window.RCBrowserControl && window.__app && document.querySelector('#nav button')); await attendi(1500);
  let foto = 0; const srv = createBrowserServer({ root: APP, key: 'prova-tablet', onAction: a => pc.evaluate(a => window.RCBrowserControl.apply(a), a), onWatch: on => pc.evaluate(on => window.RCBrowserControl.watch(on), on) });
  const ad = await srv.listen(0); await pc.exposeFunction('__snap', s => { foto++; srv.setSnapshot(s); }); await pc.evaluate(() => window.RCBrowserControl.start(s => window.__snap(s), true));
  await attendi(2500); ok(foto === 1, 'senza browser collegati il PC non fotografa la pagina: ' + foto);
  const cx = await br.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, locale: 'it-IT' }), ip = await cx.newPage(), errs = []; ip.on('pageerror', e => errs.push(e.message));
  const cdp = await cx.newCDPSession(ip); await cdp.send('Network.enable'); let by = 0; cdp.on('Network.loadingFinished', e => { by += e.encodedDataLength; });
  await ip.goto(`http://127.0.0.1:${ad.port}/?k=prova-tablet`); await ip.waitForSelector('#rcRoot #lato button'); await attendi(1500);
  const fogli = s => (fs.readFileSync(path.join(APP, s), 'utf8').match(/href="[a-z-]+\.css"/g) || []).sort().join(); ok(fogli('index.html') === fogli('remote.html'), 'gli stessi fogli grafici del programma');
  const uguale = async () => { await attendi(1500); const lista = (sel, me) => [...document.querySelector(sel).querySelectorAll('*')].map(e => e.closest('#remBox') && e.id !== 'remBox' ? '' : me && /^(SCRIPT|LINK|IFRAME|OBJECT|EMBED|BASE)$/.test(e.tagName) ? 'SPAN' : e.tagName === 'CANVAS' ? 'IMG' : e.tagName).filter(Boolean).join(); return await pc.evaluate(`(${lista})('body',1)`) === await ip.evaluate(`(${lista})('#rcRoot')`); };
  ok(await uguale(), 'appena aperta è uguale al PC');
  // livelli che si muovono: viaggia poco, e gli elementi della pagina restano gli stessi (prima si cancellava tutto a ogni giro, e un tocco poteva cadere nel vuoto)
  await ip.evaluate(() => { document.querySelector('#fVol').__segno = 1; }); by = 0;
  await pc.evaluate(() => { window.__mt = setInterval(() => { const e = document.querySelector('#fascia .met') || document.querySelector('#fascia'); e.style.opacity = (0.9 + Math.random() / 10).toFixed(3); }, 100); }); await attendi(4000);
  ok(by > 0 && by < 60000, 'quattro secondi di livelli: ' + Math.round(by / 1024) + ' KB'); ok(await ip.evaluate(() => document.querySelector('#fVol').__segno === 1), 'la pagina non si ridisegna da capo');
  let provate = 0; const voci = await ip.locator('#lato button').count(); ok(voci >= 6, 'voci del menu: ' + voci);
  for (let i = voci - 1; i >= 0; i--) { if (await pc.evaluate(i => { const b = document.querySelectorAll('#lato button')[i], h = location.hash; b.click(); const fermo = location.hash === h; location.hash = h; return fermo; }, i)) continue; await attendi(700); const h = await pc.evaluate(() => location.hash); await ip.locator('#lato button').nth(i).tap(); let v = false; for (let j = 0; j < 100 && !v; j++) { await attendi(30); const p = await pc.evaluate(() => location.hash); v = p !== h && await ip.evaluate(() => location.hash) === p; } provate++; ok(v, 'tocco sul menu ' + i); }
  ok(provate >= 4, 'pagine provate: ' + provate);
  ok(await uguale(), 'dopo aver girato tutte le pagine è ancora uguale al PC');
  const v0 = await pc.evaluate(() => window.__app.D.vol); await ip.evaluate(() => { const b = document.querySelector('#fascia [data-a="v-dn"]'); for (let i = 0; i < 4; i++) b.click(); }); await attendi(1500);
  const v1 = await pc.evaluate(() => window.__app.D.vol); ok(Math.abs(v0 - v1 - 4) < 0.01, 'quattro tocchi veloci sul volume contano quattro: ' + v0 + ' → ' + v1); ok(await ip.evaluate(() => document.querySelector('#fVol').textContent) === await pc.evaluate(() => document.querySelector('#fVol').textContent), 'il volume si legge uguale');
  // il pulsante toccato nel frattempo è diventato un altro: non si preme niente
  ok(await pc.evaluate(() => { const b = document.querySelector('#fascia [data-a="v-dn"]'); return window.RCBrowserControl.apply({ type: 'click', path: window.RCBrowserControl.pathOf(b), sig: 'BUTTON|altro' }) === false; }), 'un tocco su un pulsante cambiato non vale');
  // programma riavviato: il tablet riparte dalla pagina intera, senza mescolarla con quella di prima
  await pc.evaluate(() => { clearInterval(window.__mt); window.RCBrowserControl.stop(); window.RCBrowserControl.watch(true); window.RCBrowserControl.start(s => window.__snap(s), true); document.querySelector('#fascia').setAttribute('data-riavvio', '1'); }); await attendi(1200); ok(await uguale(), 'dopo il riavvio torna uguale'); ok(await ip.evaluate(() => document.querySelector('#fascia').dataset.riavvio === '1'), 'e segue le modifiche nuove');
  ok(!errs.length, 'nessun errore nel tablet: ' + errs[0]); await br.close(); await srv.close(); web.close();
  console.log(`RoomCurve dal tablet: ${n - bad}/${n} prove superate`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('NON RIUSCITA', e); process.exit(1); });
