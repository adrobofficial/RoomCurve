// Blocco impostazioni con il PIN: impronta giusta, PIN mai salvato in chiaro, codice di recupero, dati rovinati = niente blocco. Uso: node test/blocco.js
const B = require('../app/blocco.js'), crypto = require('crypto'); let n = 0, no = 0; const ok = (c, m) => { n++; if (!c) { no++; console.log('  NO  ' + m); } };
for (const L of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) { const b = crypto.randomBytes(L); ok(Buffer.from(B.sha(b)).toString('hex') === crypto.createHash('sha256').update(b).digest('hex'), 'SHA-256 su ' + L + ' byte'); }
const c = B.crea('4821'), l = c.lock; ok(B.valido(l) && B.prova(l, '4821'), 'il PIN giusto apre'); ok(!B.prova(l, '4822') && !B.prova(l, '') && !B.prova(l, null) && !B.prova(l, '48210'), 'un PIN sbagliato non apre');
ok(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(c.codice) && B.prova(l, c.codice) && B.prova(l, ' ' + c.codice.toLowerCase().replace('-', ' ')) && !B.prova(l, 'AAAAA-AAAAA'), 'codice di recupero, anche scritto minuscolo o con lo spazio');
ok(B.recupero(l, c.codice) && B.recupero(l, c.codice.toLowerCase()) && !B.recupero(l, '4821') && !B.recupero(l, 'AAAAA-AAAAA') && !B.recupero(null, c.codice), 'si distingue il codice di recupero dal PIN');
// si cerca un PIN di 8 cifre: quattro cifre dentro un'impronta possono uscire per caso (1 volta su 500, successo il 30 dicembre)
{ const c8 = B.crea('48210937'), t = JSON.stringify(c8.lock); ok(!t.includes('48210937') && !t.includes(c8.codice) && !t.includes(c8.codice.replace('-', '')) && !Object.values(l).includes('4821'), 'nel file di configurazione non c\'è il PIN né il codice'); } ok(B.crea('4821').lock.pin !== l.pin, 'stesso PIN, impronta diversa ogni volta');
ok(['123', '123456789', 'abcd', '12a4', ''].every(p => B.crea(p) === null) && B.crea('00000000'), 'PIN da 4 a 8 cifre');
ok([null, {}, { v: 1 }, { ...l, pin: 'x' }, { ...l, sale: 3 }, { ...l, v: 2 }].every(x => !B.valido(x) && !B.prova(x, '4821')), 'blocco rovinato: non vale, nessuno resta chiuso fuori');
{ const t = Date.now(); B.prova(l, '0000'); const ms = Date.now() - t; ok(ms < 1500, 'la prova del PIN non blocca la finestra: ' + ms + ' ms'); }
console.log(`Blocco impostazioni: ${n - no}/${n} prove superate`); process.exit(no ? 1 : 0);
