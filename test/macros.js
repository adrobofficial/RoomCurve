const assert = require('node:assert/strict');
const api = require('../app/macros.js');
const s={slot:'a',name:' Cinema ',profile:'film',balance:-2,loud:false,vol:10,command:'ignore'};
assert.deepEqual(api.bank(null),[]);
assert.equal(api.bank(Array.from({length:30},(_,i)=>({...s,name:String(i)}))).length,16);
assert.equal(api.scene(s).name,'Cinema');
assert.deepEqual(api.plan(s,['a'],false,null),{slot:'a',settings:{profile:'film',balance:-2,loud:false}});
assert.equal(api.plan(s,[],false,null),null);
assert.equal(api.plan(s,['a'],true,null),null);
assert.equal(api.plan(s,['a'],false,{film:'b'}),null);
assert.ok(api.plan(s,['a'],false,{film:'a'}));
assert.equal(api.scene({...s,balance:7}),null);
assert.equal(api.scene({...s,profile:'unknown'}),null);
assert.equal(api.scene({...s,name:' '}),null);
assert.ok(!('command' in api.scene(s)));
assert.equal(api.bank([s,{...s,name:'Cinema'}]).length,1);
assert.equal(api.scene({...s,name:'a'.repeat(49)}),null);
assert.equal(api.scene({...s,name:'a'.repeat(48)}).name.length,48);
assert.deepEqual(Object.keys(api.scene(s)).sort(),['balance','loud','name','profile','slot']);
assert.equal(api.scene({...s,balance:NaN}),null);

// Simulate a slot restoring different listening settings, with no engine or IPC.
const source=require('node:fs').readFileSync(require.resolve('../app/app.js'),'utf8');
const preset=source.slice(source.indexOf('function setPreset('),source.indexOf('\n//',source.indexOf('function setPreset(')));
for (const mute of [true,false]) {
  const D={vol:-18,mute,calib:{},dsp:{cur:'b',presets:[{id:'a'}]}};
  const noop=()=>{};
  const context={D,AP:{},syncListen:noop,syncCalChoice:noop,curPreset:()=>D.dsp.presets[0],
    restoreListen:()=>Object.assign(D,{vol:-4,mute:!mute}),vmax:()=>0,restoreCalChoice:noop,
    save:noop,applyDSP:noop,applyVol:noop,ev:noop,profSeen:''};
  const setPreset=require('node:vm').runInNewContext('('+preset+')',context);
  const action=api.plan(s,['a'],false,null);
  setPreset(action.slot,'macro',true,action.settings);
  assert.deepEqual([D.vol,D.mute,D.dsp.cur,D.balance,D.profile,D.loud],[-18,mute,'a',-2,'film',false]);
}
const valid=api.scene(s), json=api.encode([valid]);
assert.deepEqual(api.decode(json),[valid]);
for (const key of ['__proto__','constructor','prototype','command','vol','volume']) {
  const extra=JSON.stringify([{...valid,[key]:{polluted:true}}]);
  assert.throws(()=>api.decode(extra),/forbidden/);
  assert.throws(()=>api.encode(JSON.parse(extra)),/forbidden/);
}
assert.equal({}.polluted,undefined);
assert.throws(()=>api.decode('[{"\\u005f_proto__":{}}]'),/forbidden/);
assert.throws(()=>api.decode('['),/Invalid JSON/);
assert.throws(()=>api.decode('{}'),/array/);
assert.throws(()=>api.decode(JSON.stringify([valid,valid])),/Duplicate/);
assert.throws(()=>api.decode(JSON.stringify(Array(17).fill(valid))),/16 scenes/);
for (const change of [{balance:-6.01},{loud:0},{slot:' '},{profile:'unknown'},{name:''},{name:'x'.repeat(49)}])
  assert.throws(()=>api.decode(JSON.stringify([valid,{...valid,...change}])),/Scene 2/);
assert.throws(()=>api.encode([Object.create(valid)]),/Missing/);
assert.deepEqual(api.decode(json.padEnd(16384)),[valid]);
assert.throws(()=>api.decode(json.padEnd(16385)),/16 KB/);
const large={...valid,slot:'音'.repeat(5500)};
assert.throws(()=>api.encode([large]),/16 KB/);
assert.throws(()=>api.decode(JSON.stringify([large])),/16 KB/);
const sixteen=Array.from({length:16},(_,i)=>({...valid,name:String(i),balance:i%2?6:-6}));
assert.deepEqual(api.decode(api.encode(sixteen)),sixteen);
// 3.23.0: la scena ricorda anche curva, ingresso, volume massimo, muto e ritardo audio. Quello che manca non si tocca, il volume non si salva mai
{ const f={...api.scene(s),curve:'home',inId:'{x}',inName:'CABLE Input',volMax:-6,mute:true,lip:120};
  assert.deepEqual(api.scene({...f,vol:3}),f);
  assert.deepEqual(api.plan(f,['a'],false,null).extra,{curve:'home',inId:'{x}',inName:'CABLE Input',volMax:-6,mute:true,lip:120});
  assert.deepEqual(api.decode(api.encode([f])),[f]);
  for (const bad of [{curve:'x'},{volMax:13},{volMax:-41},{volMax:NaN},{lip:-1},{lip:501},{mute:1},{inId:5},{inId:'x'.repeat(301)}]) assert.equal(api.scene({...f,...bad}),null,JSON.stringify(bad));
  assert.ok(api.same(f,{...f,name:'altro'})&&!api.same(f,{...f,lip:0})&&api.same(api.scene(s),f)&&!api.same(f,{...f,slot:'b'})); }
// app.js: richiamare una scena non alza mai il volume, e chi toglie il muto o cambia ingresso fa salire il suono piano
{ const cut=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
  const code=cut('async function richiama(s){','\nfunction renderScene');
  const go=async(D,sc,devs)=>{ const fatto=[],p=D.dsp.presets, ctx={D,E:{devs:devs||[],running:true},TRIAL:null,RCMacros:api,Number,Math,RAMP:0,X:{},savedSlots:()=>p.map((x,i)=>({p:x,i})),camMode:()=>false,volumeText:x=>x,
      setPreset:(id,w,k,set)=>{D.dsp.cur=id;Object.assign(D,set);D.vol=Math.min(D.vol,D.volMax);fatto.push('banco')},vmax:()=>D.volMax,syncListen(){},save(){},applyVol(){},curPreset:()=>p.find(x=>x.id===D.dsp.cur),slotTargetAvailable:()=>true,
      selectSlotTarget:async(q,k)=>{q.slotCurve={key:k};fatto.push('curva '+k)},renderDevs(){},startEngine(){fatto.push('riavvio')},rampa(){fatto.push('piano')},renderLip(){},renderStatus(){}};
    const vm=require('node:vm');vm.createContext(ctx);vm.runInContext(code+';this.f=richiama',ctx);return{r:await ctx.f(sc),fatto}; };
  const base=()=>({vol:-20,volMax:6,mute:false,lip:0,eng:{in:'uno',inName:'Uno'},dsp:{cur:'b',presets:[{id:'a'},{id:'b'}]}}), sc={...api.scene(s),curve:'home',volMax:0,mute:false,lip:80,inId:'due',inName:'Due'};
  module.exports=(async()=>{
    let D=base(),x=await go(D,sc,[{id:'due',name:'Due'}]);
    assert.deepEqual([x.r.ok,D.vol,D.volMax,D.lip,D.dsp.cur,D.eng.in,D.mute],[true,-20,0,80,'a','due',false]);assert.deepEqual(x.fatto,['banco','curva home','riavvio','piano']);
    D=base();D.vol=4;x=await go(D,{...sc,volMax:-10,inId:undefined},[]);assert.equal(D.vol,-10,'il volume scende al massimo della scena');assert.ok(!x.fatto.includes('piano'));
    D=base();D.vol=-30;x=await go(D,{...sc,volMax:12,inId:undefined},[]);assert.equal(D.vol,-30,'un massimo più alto non alza il volume');
    D=base();D.mute=true;x=await go(D,{...sc,inId:undefined},[]);assert.ok(!D.mute&&x.fatto.includes('piano'),'togliendo il muto il suono sale piano');
    D=base();D.mute=true;x=await go(D,{...api.scene(s)},[]);assert.ok(D.mute&&!x.fatto.includes('piano'),'una scena senza muto lo lascia com\'è');
    D=base();x=await go(D,sc,[]);assert.ok(x.r.ok&&/non è collegato/.test(x.r.note)&&D.eng.in==='uno','ingresso scollegato: resta quello di prima e lo dice');
    D=base();x=await go(D,{...sc,slot:'z'},[]);assert.ok(!x.r.ok&&D.volMax===6&&D.lip===0&&!x.fatto.length,'banco che non c\'è: non cambia niente');
  })().catch(e=>{console.error(e);process.exit(1)}); }
