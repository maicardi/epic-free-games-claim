import {readFileSync} from 'node:fs';
import {normalizeEpicProduct,result} from './claims-policy.mjs';
const source=readFileSync(new URL('./browser-bundle.js',import.meta.url),'utf8');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const STEAM_SEARCH='https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1';
const GOG_HOME='https://www.gog.com/en/';
export async function preparePage(page){page.setDefaultTimeout(15000);await page.addInitScript({content:source});await page.evaluate(source)}
async function nav(page,url){await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000})}
async function invoke(page,name,...args){let timer;try{return await Promise.race([page.evaluate(({name,args})=>globalThis.GameClaimer[name](...args),{name,args}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout operazione store')),45000)})])}finally{clearTimeout(timer)}}
async function poll(fn,done,ms=20000){const end=Date.now()+ms;let v;do{try{v=await fn();if(done(v))return v}catch{}await delay(1000)}while(Date.now()<end);return v}
const finishKinds=new Set(['owned','login','manual','not-free']);
const convert=s=>result(s?.kind||'unknown',s?.detail||'Risultato non verificato');
export async function verifySession(page,store,navigate=false){
 const homes={epic:'https://store.epicgames.com/en-US/',steam:'https://store.steampowered.com/',gog:GOG_HOME,prime:'https://luna.amazon.com/claims/home',indiegala:'https://freebies.indiegala.com/'};
 if(!Object.hasOwn(homes,store))return {state:'unknown',detail:'Store non supportato'};
 if(navigate)await nav(page,homes[store]);
 if(store==='prime'||store==='indiegala'){try{const v=await invoke(page,store==='prime'?'primeDiscover':'indieDiscover');return {state:v.login===true?'connected':v.login===false?'login':'unknown',detail:v.login===true?'Sessione verificata':v.login===false?'Autenticazione richiesta':'Sessione non verificabile'}}catch{return result('unknown','Sessione non verificabile')}}
 const v=await poll(()=>invoke(page,'sessionState',store),v=>v&&v.state!=='unknown',navigate?18000:4000);
 return v??{state:'unknown',detail:'Sessione non verificabile'};
}
export async function discoverStore(page,store){
 if(store==='steam'){await nav(page,STEAM_SEARCH);const v=await poll(()=>invoke(page,'steamSearch'),v=>!!v,20000);if(!v)throw Error('Ricerca Steam non verificata');return v}
 if(store==='gog'){await nav(page,GOG_HOME);return invoke(page,'gogDiscover')}
 if(store==='prime'){await nav(page,'https://luna.amazon.com/claims/home');return invoke(page,'primeDiscover')}
 if(store==='indiegala'){await nav(page,'https://freebies.indiegala.com/');return invoke(page,'indieDiscover')}
 throw Error('Store non supportato');
}
export async function claimEpic(page,o){
 const url=normalizeEpicProduct(o.url);if(!url||!o.end||Date.parse(o.end)<=Date.now())return result('not-free','Offerta non attiva o URL prodotto non verificato');
 await nav(page,url);
 const initial=await poll(()=>invoke(page,'epicState',url),v=>v&&['get','owned','login','manual','not-free'].includes(v.kind),40000);
 if(initial?.kind!=='get')return convert(initial);
 const start=await invoke(page,'epicGet',url);if(start.kind!=='clicked')return convert(start);
 let submitted=false;let last;
 const deadline=Date.now()+120000;
 while(Date.now()<deadline){
  try{last=await invoke(page,'epicCheckout',url,false)}catch{await delay(1000);continue}
  if(last.kind==='ready'&&!submitted){submitted=true;try{last=await invoke(page,'epicCheckout',url,true)}catch{await delay(1000);continue}}
  if(finishKinds.has(last.kind)&&last.kind!=='owned')return convert(last);
  if(last.kind==='confirmation')break;
  await delay(1000);
 }
 // No success from the button disappearing or an HTTP response. Reopen the exact product and verify ownership.
 await nav(page,url);
 const after=await poll(()=>invoke(page,'epicState',url),v=>v&&['owned','login','manual','not-free'].includes(v.kind),35000);
 if(after?.kind==='owned')return result('claimed','Libreria Epic verificata');
 if(after?.kind==='login'||after?.kind==='manual')return convert(after);
 return result('unknown',last?.detail||'Riscatto Epic non confermato dalla libreria');
}
export async function claimSteam(page,o){
 if(!/^\d+$/.test(o.id))return result('unknown','ID Steam non valido');
 await nav(page,'https://store.steampowered.com/app/'+o.id+'/');
 await delay(1200);
 const start=await invoke(page,'steamClaim',o.id);
 if(start.kind!=='submitted')return convert(start);
 const after=await poll(()=>invoke(page,'steamOwned',o.id),v=>v===true,30000);
 return after===true?result('claimed','App presente nella libreria Steam'):result('unknown','Licenza inviata, proprietà non confermata');
}
export async function claimGog(page,o){
 if(o.end&&Date.parse(o.end)<=Date.now())return result('not-free','Giveaway scaduto');
 await nav(page,GOG_HOME);
 const start=await invoke(page,'gogClaim',o);
 if(start.kind!=='submitted'&&start.kind!=='already-reported')return convert(start);
 const after=await poll(()=>invoke(page,'gogConfirm',o),v=>v===true,30000);
 if(after!==true)return result('unknown','Giveaway GOG non confermato');
 return start.kind==='already-reported'?result('owned','Giveaway già riscattato'):result('claimed','Stato giveaway GOG verificato');
}
export const claimers={epic:claimEpic,steam:claimSteam,gog:claimGog};

export async function inspectOffer(page,store,o){
 if(store==='epic'){
 const url=normalizeEpicProduct(o.url);if(!url)return result('unknown','Risultato non verificato');
 await nav(page,url);const v=await poll(()=>invoke(page,'epicState',url),v=>v&&['get','owned','login','manual','not-free'].includes(v.kind),25000);
 return v?.kind==='get'?result('available'):convert(v);
 }
 if(store==='steam'){
 if(!/^\d+$/.test(o.id))return result('unknown');
 await nav(page,'https://store.steampowered.com/app/'+o.id+'/');
 const login=await poll(()=>invoke(page,'steamLogin'),v=>v===true,7000);
 if(login!==true)return result(login===false?'login':'unknown');
 const owned=await invoke(page,'steamOwned',o.id);return result(owned===true?'owned':owned===false?'available':'unknown');
 }
 if(store==='gog'){
 await nav(page,GOG_HOME);const current=await invoke(page,'gogDiscover');
 if(current.login===false)return result('login');
 const found=current.offers.find(x=>x.id===o.id&&x.end===o.end);if(!found||current.login!==true)return result('unknown');
 const status=await invoke(page,'gogStatus');return result(status.claimed===true?'owned':status.claimed===false&&status.login===true?'available':'unknown');
 }
 return result(o.state||'unknown');
}
export async function claimPrime(page,o){
 if(o.state!=='available'||!['AmazonGames','GOG','Legacy','Windows','Epic'].includes(o.platform))return result('manual','Intervento richiesto');
 const u=new URL(o.url);if(u.protocol!=='https:'||!/^luna\.amazon\.(com|it|fr|de|co\.uk|es|ca|nl|com\.be|pl|se)$/.test(u.hostname)||u.pathname!=='/claims/'+o.id)return result('unknown');
 await nav(page,u.href);const before=await invoke(page,'primeDiscover').catch(()=>null);
 if(!before||before.login!==true)return result('login');
 const match=before.offers.find(x=>x.id===o.id&&x.platform===o.platform);
 if(!match||match.state!=='available')return result(match?.state||'unknown');
 if(!await invoke(page,'primeClick',o.id))return result('manual','Intervento richiesto');
 if(['GOG','Legacy','Windows'].includes(o.platform)){
 const code=await poll(()=>invoke(page,'primeCode',o.id,o.platform),v=>!!v?.code,25000);
 if(code)return {...result('code','Codice ottenuto'),code:code.code,redeemUrl:code.url,platform:o.platform};
 return result('unknown','Risultato non verificato');
 }
 await nav(page,u.origin+'/claims/home');const after=await invoke(page,'primeDiscover').catch(()=>null);
 const confirmed=after?.offers.find(x=>x.id===o.id&&x.state==='collected');
 return result(confirmed?(o.platform==='AmazonGames'?'claimed':'collected'):'unknown',confirmed?'Offerta Prime ottenuta':'Risultato non verificato');
}
export async function claimIndie(page,o){
 await nav(page,o.url);const v=await invoke(page,'indieClaim',o);return convert(v);
}
export async function redeemLegacy(page,o,email){
 if(!email||!o.code||!o.url)return result('manual','Email Legacy necessaria');
 const u=new URL(o.url);if(u.origin!=='https://promo.legacygames.com'||!/^\/[a-zA-Z0-9_-]+-luna\/?$/.test(u.pathname))return result('unknown');
 await nav(page,u.href);const submitted=await invoke(page,'legacySubmit',o,email).catch(()=>false);
 if(!submitted)return result('unknown');
 const r=await poll(()=>invoke(page,'legacyResult',o),v=>v==='redeemed',20000);
 return result(r==='redeemed'?'claimed':'unknown',r==='redeemed'?'Codice Legacy riscattato':'Risultato non verificato')
}
claimers.prime=claimPrime;claimers.indiegala=claimIndie;
