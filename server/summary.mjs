import {translate,language} from './i18n.mjs';
export function createSummary(){
 const stores=new Map();
 function row(store){if(!stores.has(store))stores.set(store,{store,offers:null,observations:new Map(),claims:new Map(),issues:new Set()});return stores.get(store)}
 return {start(store){row(store)},offers(store,n){row(store).offers=n},observe(store,id,state){row(store).observations.set(id,state)},claim(store,id,state){row(store).claims.set(id,state)},issue(store,state){row(store).issues.add(state)},snapshot(){return [...stores.values()].map(r=>({store:r.store,offers:r.offers,observations:[...r.observations.values()],claims:[...r.claims.values()],issues:[...r.issues]}))}};
}
export function summaryMessage(rows,task,next,lang='it'){
 const t=(k,vars={})=>translate(lang,k,vars);
 const date=v=>new Date(v).toLocaleString(language(lang),{timeZone:process.env.TZ||'UTC'});
 const names={epic:'Epic Games',steam:'Steam',gog:'GOG',prime:'Prime Gaming',indiegala:'IndieGala',legacy:'Legacy Games'};
 const labels={owned:'Già posseduto',collected:'Offerta Prime ottenuta',available:'Riscattabile',claimed:'Riscattato',code:'Codice ottenuto',login:'Login richiesto',manual:'Intervento richiesto',unknown:'Da verificare','not-free':'Prezzo non verificato',error:'Errore',warning:'Attenzione',deferred:'In attesa'};
 const count=(arr,s)=>arr.filter(v=>v===s).length;
 const totals={offers:0,claimed:0,code:0};
 const lines=['🎮 Game Auto Claimer — '+t('summary.title'),date(task.ended),t(task.state==='error'?'task.error':task.state==='warning'?'task.warning':'task.done'),''];
 for(const r of rows){
 const issues=new Set([...r.issues,...r.observations,...r.claims].filter(s=>['login','manual','unknown','not-free','error','warning','deferred'].includes(s)));
 const parts=[r.offers===null?t('summary.unavailable'):t('{n} offerte rilevate',{n:r.offers})];
 for(const s of ['owned','collected','claimed','code']){const n=count(r.observations,s);if(n)parts.push(t(labels[s])+': '+n)}
 for(const s of ['claimed','code','collected','owned']){const n=count(r.claims,s);if(n)parts.push(t('summary.new')+' '+t(labels[s])+': '+n)}
 if(issues.size)parts.push([...issues].map(s=>t(labels[s])).join(', '));
 lines.push((issues.size?'⚠️ ':'✅ ')+(names[r.store]||r.store)+' — '+parts.join(' · '));
 totals.offers+=r.offers??0;totals.claimed+=count(r.claims,'claimed');totals.code+=count(r.claims,'code');
 }
 if(!rows.length)lines.push(t('summary.empty'));
 const seconds=Math.max(0,Math.round((Date.parse(task.ended)-Date.parse(task.started))/1000));
 lines.push('',t('summary.total'),t('Offerte attive')+': '+totals.offers,t('summary.claims')+': '+totals.claimed,t('summary.codes')+': '+totals.code,t('summary.duration')+': '+Math.floor(seconds/60)+'m '+seconds%60+'s',t('summary.next')+': '+date(next));
 return lines.join('\n');
}
