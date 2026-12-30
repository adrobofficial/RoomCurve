// Offline regression of the real slot-target controller, with only I/O mocked.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const src = fs.readFileSync(require('node:path').join(__dirname, '../app/app.js'), 'utf8');
const section = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const summary = { scoreBefore: 45, scoreAfter: 83 };
const ch = gain => ({ gain, peq: [{ f: 100, g: gain, q: 1 }], delay: 0, inv: false });
(async () => {
  const p = { id: 'slot', name: 'Test', ch: [ch(-1)], useFir: true,
    calib: { date: '2026-01-01', target: 'music', eqLevel: 1, summary: { scoreBefore: 40, scoreAfter: 72 },
      measured: { score: 76, before: 40 } } };
  const legacy = { ch: { 0: ch(-4) }, eqLevel: 2, rest: { bassMimo: true } };
  p.slotCurve = { date: p.calib.date, layout: '5.1', key: 'saved', variants: { harman: legacy } };
  let calc = 0, applies = 0, writes = 0;
  const badge = {};
  const ctx = {
    D: { dsp: { layout: '5.1' } }, E: { measuring: false, testSig: false },
    slotTargets: ['saved', 'flat', 'music', 'harman', 'home'], targetPending: null,
    slotTargetAvailable: () => !ctx.targetPending, curPreset: () => p,
    window: { RCLavoro: { mostra() {}, async paint() {}, esito() {} },
      __slotCurveCalc() { calc++; return { v: { ch: { 0: ch(9) }, summary, eqLevel: 9 }, fir: [], orig: {} }; } },
    X: { async loadBlob() { return JSON.stringify({ date: p.calib.date, M: { layout: '5.1' }, c: {} }); },
      async saveBlob() { writes++; } }, FIRS: {}, b64f: () => '', save() {},
    renderStatus() {}, renderShell() {}, ev() {}, toast() {}, curView: () => 'volume',
    async applyDSP() { applies++; }, volumeText: (_, en) => en, $: () => badge, esc: x => x, calNm: x => x
  };
  vm.createContext(ctx);
  vm.runInContext(section('function slotVerificationMatches(', '// sotto «Audio fermo»') +
    section('function renderSum()', '/* ---------- guida passo passo'), ctx);
  assert.equal(ctx.slotReport(p).measured, null, 'ambiguous legacy verification must not be attributed');
  await ctx.selectSlotTarget(p, 'harman');
  assert.equal(ctx.slotReport(p).summary, summary);
  assert.equal(p.ch[0].gain, -4, 'legacy DSP is not replaced with newly solved filters');
  assert.equal(p.calib.eqLevel, 2);
  assert.equal(writes, 0, 'do not overwrite a legacy FIR blob');
  assert.equal(applies, 1);
  const before = JSON.stringify(p.ch);
  delete p.slotCurve.summaries.harman;
  await ctx.selectSlotTarget(p, 'harman');
  assert.equal(calc, 2);
  assert.equal(applies, 1, 'reselect only backfills metadata');
  assert.equal(JSON.stringify(p.ch), before);
  assert.equal(ctx.slotReport(p).summary, summary);
  p.calib.measured = { score: 91, before: 43, targetKey: 'harman' };
  ctx.renderSum(); assert.match(badge.innerHTML, /<b>91<\/b>/);
  p.calib.measured.sim = 1;
  ctx.renderSum(); assert.match(badge.innerHTML, /<b>83<\/b>/);
  delete p.calib.measured.sim;
  await ctx.selectSlotTarget(p, 'saved');
  assert.equal(ctx.slotReport(p).measured, null);
  assert.equal(ctx.slotReport(p).summary.scoreAfter, 72);
  assert.equal(p.ch[0].gain, -1);
  ctx.renderSum(); assert.match(badge.innerHTML, /<b>72<\/b>/);
  p.slotCurve.date = 'old';
  await ctx.selectSlotTarget(p, 'harman');
  assert.equal(p.slotCurve.key, 'saved', 'stale bank must not switch targets');
  assert.equal(calc, 2);
  console.log('Slot score sync: all offline regression checks passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
