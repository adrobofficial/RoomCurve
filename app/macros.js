// Declarative scenes. Read only a fixed set of fields, including on import.
// Una scena richiama in un colpo banco, curva di ascolto, profilo, ingresso, volume massimo, muto e ritardo audio. Il volume non sale mai da solo.
const RCMacros = (() => {
  const CURVE=['saved','flat','music','harman','home'], EXTRA=['curve','inId','inName','volMax','mute','lip'];
  const num=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
  // i campi in più sono facoltativi: chi non c'è non si tocca. Uno sbagliato rende non valida la scena
  const EX={curve:v=>CURVE.includes(v),inId:v=>typeof v==='string'&&!!v&&v.length<=300,inName:v=>typeof v==='string'&&v.length<=160,
    volMax:v=>num(v,-40,12),mute:v=>typeof v==='boolean',lip:v=>num(v,0,500)};
  function scene(s) {
    if (!s || typeof s.name!=='string' || !s.name.trim() || s.name.length>48 ||
        typeof s.slot!=='string' || !s.slot || !['film','music','night'].includes(s.profile) ||
        typeof s.loud!=='boolean' || !Number.isFinite(s.balance) || Math.abs(s.balance)>6) return null;
    const o={name:s.name.trim(),slot:s.slot,profile:s.profile,loud:s.loud,balance:s.balance};
    for (const k of EXTRA) if (Object.hasOwn(s,k) && s[k]!=null) { if (!EX[k](s[k])) return null; o[k]=s[k]; }
    return o;
  }

  function bank(list) {
    const result=[];
    if (Array.isArray(list)) for (const value of list) {
      const s=scene(value);
      if (s && !result.some(x=>x.name===s.name)) result.push(s);
      if (result.length===16) break;
    }
    return result;
  }

  const fields=['name','slot','profile','balance','loud'];
  function validate(list,it) {
    if (!Array.isArray(list) || list.length>16) throw Error(it?'Lista di massimo 16 scene.':'Expected an array of up to 16 scenes.');
    const names=new Set();
    return list.map((item,i)=>{
      const prefix=(it?'Scena ':'Scene ')+(i+1)+' · ';
      if (!item || typeof item!=='object' || Array.isArray(item) ||
          Object.keys(item).some(k=>!fields.includes(k)&&!EXTRA.includes(k)) || !fields.every(k=>Object.hasOwn(item,k)))
        throw Error(prefix+(it?'Campo mancante o non consentito.':'Missing or forbidden field.'));
      const s=scene(item);
      if (!s || !s.slot.trim()) throw Error(prefix+(it?'Nome, banco, profilo, bilanciamento (±6 dB) o un altro valore non valido.':
        'Invalid name, slot, profile, balance (±6 dB) or another value.'));
      if (names.has(s.name)) throw Error(prefix+(it?'Nome duplicato.':'Duplicate name.'));
      names.add(s.name);
      return s;
    });
  }

  function bounded(raw,it) {
    if (typeof raw!=='string' || raw.length>16384 || new TextEncoder().encode(raw).length>16384)
      throw Error(it?'Limite JSON di 16 KB.':'JSON limit is 16 KB.');
    return raw;
  }
  function decode(raw,it) {
    bounded(raw,it);
    let data;
    try { data=JSON.parse(raw); } catch { throw Error(it?'JSON non valido.':'Invalid JSON.'); }
    return validate(data,it);
  }
  function encode(list,it) {
    return bounded(JSON.stringify(validate(list,it)),it);
  }

  function plan(value,ids,busy,linked) {
    const s=scene(value);
    if (!s || busy || !ids.includes(s.slot) || (linked && linked[s.profile]!==s.slot)) return null;
    const extra=Object.fromEntries(EXTRA.filter(k=>k in s).map(k=>[k,s[k]]));
    return {slot:s.slot,settings:{profile:s.profile,loud:s.loud,balance:s.balance},...(Object.keys(extra).length?{extra}:{})};
  }
  // lo stato di adesso corrisponde alla scena? (l'ingresso si confronta per codice, i campi assenti non contano)
  function same(value,now) {
    const s=scene(value); if (!s || !now) return false;
    return s.slot===now.slot&&s.profile===now.profile&&s.loud===now.loud&&Math.abs(s.balance-now.balance)<.05&&
      EXTRA.every(k=>k==='inName'||!(k in s)||s[k]===now[k]);
  }

  /* ---------- interfaccia ---------- */
  const L=()=>typeof window!=='undefined'&&window.RC_LANG||'it', T=(it,en,de)=>({en,de})[L()]||it;
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const PROF=()=>[['film','Film'],['music',T('Musica','Music','Musik')],['night',T('Notte','Night','Nacht')]];
  const CNM=()=>[['saved',T('Salvata','Saved','Gespeichert')],['flat',T('Piatta','Flat','Linear')],['music',T('Musica','Music','Musik')],['harman',T('Calda','Warm','Warm')],['home',T('Cinema','Cinema','Kino')]];
  const nome=(P,k)=>(P.find(x=>x[0]===k)||[0,'—'])[1], dbt=v=>(v>0?'+':'')+(L()==='en'?String(v):String(v).replace('.',','))+' dB';
  // che cosa richiama la scena, con ogni voce chiamata per nome: il banco e il profilo possono chiamarsi tutti e due «Musica» o «Film». Prima riga: da dove viene il suono; seconda: come suona
  const due=(s,api)=>{ const p=nome(PROF(),s.profile), c=s.curve&&nome(CNM(),s.curve);
    return [[api.label(s.slot),T('Profilo '+p,p+' profile','Profil '+p)],[...(c?[T('Curva '+c,c+' curve','Kurve '+c)]:[]),...(s.volMax!=null?[T('Volume massimo','Maximum volume','Max. Lautstärke')+' '+dbt(s.volMax)]:[]),...(s.lip!=null?[T('Ritardo','Delay','Verzögerung')+' '+s.lip+' ms']:[]),...(s.mute?[T('Muto','Mute','Stumm')]:[])]].map(r=>r.join(' · ')).filter(Boolean); };
  const breve=(s,api)=>due(s,api).join(' · ');
  const dice=(r,s)=>r&&r.ok?`${T('Scena','Scene','Szene')} «${s.name}»`+(r.note?'. '+r.note:''):r&&r.note||T('Scena non richiamata: controlla che il banco ci sia ancora e che non ci sia una misura o una prova in corso.','Scene not recalled: check that the bank is still there and that no measurement or trial is running.','Szene nicht abgerufen: Prüfe, ob es den Platz noch gibt und keine Messung oder Probe läuft.');

  // pagina Volume: una fila di pulsanti grandi, uno per scena, e «Salva scena»
  let apri=false;
  function barra(box,api) {
    const list=bank(api.read()), now=api.current(), h=`<h3>${T('Scene','Scenes','Szenen')}</h3><div class="scg">${list.map((s,i)=>`<button type="button" class="scb${same(s,now)?' act':''}" data-sc="${i}" aria-pressed="${same(s,now)}"><b>${esc(s.name)}</b>${due(s,api).map(r=>`<small>${esc(r)}</small>`).join('')}</button>`).join('')}${list.length<16?`<button type="button" class="scb piu" data-sc="nuova" aria-expanded="${apri}"><b>+ ${T('Salva scena','Save scene','Szene speichern')}</b><small>${T('com\'è adesso','as it is now','wie jetzt')}</small></button>`:''}</div>${apri?`<div class="scn"><label>${T('Nome','Name','Name')} <input maxlength="48" id="scNome" placeholder="${T('per esempio Film sera','for example Movie night','zum Beispiel Filmabend')}"></label><button type="button" data-sc="ok">${T('Salva','Save','Speichern')}</button><button type="button" data-sc="no">${T('Annulla','Cancel','Abbrechen')}</button><p class="note keep">${T('Ricorda','It remembers','Sie merkt sich')}: ${esc(now.slot?breve({...now,name:'x'},api):'—')}${now.inName?' · '+esc(now.inName):''}. ${T('Il volume non sale mai da solo.','The volume never rises by itself.','Die Lautstärke steigt nie von selbst.')}</p></div>`:''}`;
    if (box.__h===h) return; const scritto=box.querySelector('#scNome'), v=scritto&&scritto.value; box.__h=h; box.dataset.noI18n=''; box.innerHTML=h; if (v) box.querySelector('#scNome')&&(box.querySelector('#scNome').value=v);
    if (box.__on) return; box.__on=true;
    const salva=()=>{ const i=box.querySelector('#scNome'), s=scene({...api.current(),name:i.value}), l=bank(api.read());
      if (!s || l.some(x=>x.name===s.name)) { api.say(!api.current().slot?T('Prima salva una calibrazione in un banco.','Save a calibration in a bank first.','Speichere zuerst eine Kalibrierung auf einem Platz.'):T('Scrivi un nome che non c\'è già.','Write a name that is not used yet.','Schreib einen Namen, den es noch nicht gibt.')); i.focus(); return; }
      apri=false; api.write([...l,s]); barra(box,api); api.say(T('Scena salvata','Scene saved','Szene gespeichert')+': '+s.name); };
    box.addEventListener('click',async e=>{ const b=e.target.closest('[data-sc]'); if (!b) return; const k=b.dataset.sc;
      if (k==='nuova'||k==='no') { apri=k==='nuova'&&!apri; barra(box,api); const i=box.querySelector('#scNome'); if (i) i.focus(); return; }
      if (k==='ok') return salva();
      const s=bank(api.read())[+k]; if (s) { b.setAttribute('aria-busy','true'); let r; try { r=await api.recall(s); } finally { b.removeAttribute('aria-busy'); } api.say(dice(r,s)); barra(box,api); } });
    box.addEventListener('keydown',e=>{ if (e.target.id==='scNome'&&e.key==='Enter') { e.preventDefault(); salva(); } });
  }

  // Opzioni: qui si modificano, si eliminano e si copiano
  function mount(box,api) {
    const list=bank(api.read()), aperte=new Set([...box.querySelectorAll('details[open][data-n]')].map(d=>d.dataset.n)), it=L()!=='en', opt=(P,v)=>P.map(([k,n])=>`<option value="${esc(k)}"${String(k)===String(v)?' selected':''}>${esc(n)}</option>`).join('');
    const gia=['',T('non cambiare','leave as it is','nicht ändern')], campo=(n,h)=>`<label><span>${n}</span>${h}</label>`;
    const slot=api.slots(), dev=api.devices();
    box.dataset.noI18n=''; box.innerHTML=`${list.length?'':`<p class="note keep">${T('Le scene si salvano nella pagina Volume, con «Salva scena».','Scenes are saved on the Volume page, with “Save scene”.','Szenen speicherst du auf der Seite Lautstärke mit „Szene speichern“.')}</p>`}
      ${list.map((s,i)=>`<details class="scm" data-n="${esc(s.name)}"${aperte.has(s.name)?' open':''}><summary><b>${esc(s.name)}</b><small>${esc(breve(s,api))}</small></summary><div class="scf" data-i="${i}">
        ${campo(T('Nome','Name','Name'),`<input data-f="name" maxlength="48" value="${esc(s.name)}">`)}
        ${campo(T('Banco','Bank','Platz'),`<select data-f="slot">${opt([...slot,...(slot.some(x=>x[0]===s.slot)?[]:[[s.slot,T('non c\'è più','no longer there','nicht mehr da')]])],s.slot)}</select>`)}
        ${campo(T('Curva di ascolto','Listening curve','Hörkurve'),`<select data-f="curve">${opt([gia,...CNM()],s.curve||'')}</select>`)}
        ${campo(T('Profilo','Profile','Profil'),`<select data-f="profile">${opt(PROF(),s.profile)}</select>`)}
        ${campo(T('Ingresso','Input','Eingang'),`<select data-f="inId">${opt([gia,...dev,...(s.inId&&!dev.some(x=>x[0]===s.inId)?[[s.inId,(s.inName||'')+' · '+T('scollegato','disconnected','getrennt')]]:[])],s.inId||'')}</select>`)}
        ${campo(T('Volume massimo (dB)','Maximum volume (dB)','Maximale Lautstärke (dB)'),`<input type="number" data-f="volMax" min="-40" max="12" step="1" placeholder="—" value="${s.volMax??''}">`)}
        ${campo(T('Muto','Mute','Stumm'),`<select data-f="mute">${opt([gia,['1',T('acceso','on','an')],['0',T('spento','off','aus')]],s.mute==null?'':s.mute?'1':'0')}</select>`)}
        ${campo(T('Ritardo audio (ms)','Audio delay (ms)','Audioverzögerung (ms)'),`<input type="number" data-f="lip" min="0" max="500" step="1" placeholder="—" value="${s.lip??''}">`)}
        ${campo(T('Bilanciamento (dB)','Balance (dB)','Balance (dB)'),`<input type="number" data-f="balance" min="-6" max="6" step="0.1" value="${s.balance}">`)}
        ${campo(T('Volume basso più pieno','Fuller low volume','Volleres Leise'),`<input type="checkbox" data-f="loud"${s.loud?' checked':''}>`)}
        <div class="row"><button type="button" data-m="salva">${T('Salva','Save','Speichern')}</button><button type="button" data-m="via" class="warn">${T('Elimina','Delete','Löschen')}</button></div></div></details>`).join('')}
      <details class="scj"><summary>${T('Copia o carica la lista','Copy or load the list','Liste kopieren oder laden')} · JSON</summary><textarea aria-label="JSON" rows="4"></textarea>
        <div class="row"><button type="button" data-m="esporta">${T('Esporta','Export','Exportieren')}</button><button type="button" data-m="importa">${T('Importa e sostituisci','Import and replace','Importieren und ersetzen')}</button></div></details>
      <div class="note keep" role="status"></div>`;
    const di=t=>{ box.querySelector('[role=status]').textContent=t; }, json=box.querySelector('textarea');
    const salva=(l,t)=>{ api.write(l); mount(box,api); box.querySelector('[role=status]').textContent=t; };
    box.onclick=e=>{ const b=e.target.closest('[data-m]'); if (!b) return; const k=b.dataset.m, f=b.closest('.scf'), i=f?+f.dataset.i:-1, l=bank(api.read());
      if (k==='esporta') { try { json.value=encode(l,it); json.select(); di(''); } catch (x) { di(x.message); } return; }
      if (k==='importa') { let n; try { n=decode(json.value,it); } catch (x) { return di(x.message); } return salva(n,T('Importate','Imported','Importiert')+': '+n.length); }
      if (k==='via') { if (b.dataset.ok!=='1') { b.dataset.ok='1'; b.textContent=T('Conferma','Confirm','Bestätigen'); return; } return salva(l.filter((x,j)=>j!==i),T('Eliminata','Deleted','Gelöscht')); }
      const v=q=>f.querySelector(`[data-f="${q}"]`), n=q=>v(q).value.trim()===''?null:+v(q).value, d=dev.find(x=>x[0]===v('inId').value);
      const s=scene({name:v('name').value,slot:v('slot').value,profile:v('profile').value,balance:+v('balance').value,loud:v('loud').checked,curve:v('curve').value||null,inId:v('inId').value||null,inName:v('inId').value?(d?d[1]:l[i].inName):null,volMax:n('volMax'),mute:v('mute').value===''?null:v('mute').value==='1',lip:n('lip')});
      if (!s || l.some((x,j)=>j!==i&&x.name===s.name)) return di(T('Controlla il nome (unico, massimo 48 caratteri) e i numeri: volume da −40 a 12 dB, ritardo da 0 a 500 ms, bilanciamento da −6 a 6 dB.','Check the name (unique, 48 characters at most) and the numbers: volume from −40 to 12 dB, delay from 0 to 500 ms, balance from −6 to 6 dB.','Prüfe den Namen (einmalig, höchstens 48 Zeichen) und die Zahlen: Lautstärke −40 bis 12 dB, Verzögerung 0 bis 500 ms, Balance −6 bis 6 dB.'));
      salva(l.map((x,j)=>j===i?s:x),T('Salvata','Saved','Gespeichert')+': '+s.name); };
  }
  return {scene,bank,plan,same,encode,decode,mount,barra};
})();
if (typeof module!=='undefined') module.exports=RCMacros;
