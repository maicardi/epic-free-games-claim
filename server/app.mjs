import {resetProfile} from './profiles.mjs';
import {createSummary,summaryMessage} from './summary.mjs';
import {createTasks} from './task.mjs';
import {translate,language,detailText,languages} from './i18n.mjs';
import http from 'node:http';
import {defaults,settings,publicSettings,offerMessage,sendTelegram} from './telegram.mjs';
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync,rmSync,statfsSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {preparePage,discoverStore,claimers,verifySession,inspectOffer,redeemLegacy} from './claims.mjs';
import {STORE_NAMES,STORE_DEFAULTS,claimSettings,offerKey,confirmedMessage} from './claims-policy.mjs';
import {resolve,extname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {WebSocketServer,WebSocket} from 'ws';
import {authenticated,stores,normalizeFrequency,epicOffers} from './core.mjs';
const password=process.env.ADMIN_PASSWORD;
if(!password||password.length<16) throw Error('ADMIN_PASSWORD must be at least 16 characters');
const data=process.env.DATA_DIR||'/data';
mkdirSync(data,{recursive:true,mode:0o700});
const db=new DatabaseSync(data+'/state.db');
db.exec("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT,kind TEXT,message TEXT);CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY,title TEXT,end TEXT)");
const get=(k,d)=>db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value??d;
const set=(k,v)=>db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k,String(v));
const tasks=createTasks();
let cycleSummary=null;
const log=(k,m)=>db.prepare('INSERT INTO events(at,kind,message) VALUES(?,?,?)').run(new Date().toISOString(),k,m);
db.exec("CREATE TABLE IF NOT EXISTS notification_outbox (id TEXT PRIMARY KEY,kind TEXT NOT NULL,text TEXT NOT NULL,photo TEXT,sent INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS claim_history (store TEXT NOT NULL,offer_id TEXT NOT NULL,title TEXT NOT NULL,confirmed_at TEXT NOT NULL,PRIMARY KEY(store,offer_id))");
const telegram=()=>({...defaults,...JSON.parse(get('telegram','{}'))});
function enqueue(id,kind,text,photo=null){db.prepare('INSERT OR IGNORE INTO notification_outbox(id,kind,text,photo) VALUES(?,?,?,?)').run(id,kind,text,photo)}
let notifying=false;
async function flushNotifications(){
 if(notifying||shuttingDown)return;const s=telegram();if(!s.enabled)return;notifying=true;
 try{for(const n of db.prepare('SELECT * FROM notification_outbox WHERE sent=0 ORDER BY rowid LIMIT 20').all()){
 if(!s[n.kind]){db.prepare('UPDATE notification_outbox SET sent=2 WHERE id=?').run(n.id);continue}
 try{await sendTelegram(s,n.text,n.photo);db.prepare('UPDATE notification_outbox SET sent=1 WHERE id=?').run(n.id)}
 catch(e){log('error','Telegram: '+e.message);break}
 }}finally{notifying=false}
}
async function readJson(req){let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>8192)throw Error('Richiesta troppo grande')}return JSON.parse(body||'{}')}
db.exec("CREATE TABLE IF NOT EXISTS store_offers(store TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,end TEXT,url TEXT,photo TEXT,PRIMARY KEY(store,id));CREATE TABLE IF NOT EXISTS claim_states(store TEXT NOT NULL,offer_id TEXT NOT NULL,state TEXT NOT NULL,detail TEXT,updated_at TEXT NOT NULL,PRIMARY KEY(store,offer_id));CREATE TABLE IF NOT EXISTS store_health(store TEXT PRIMARY KEY,state TEXT NOT NULL,detail TEXT,updated_at TEXT NOT NULL)");
if(get('offersMigrated','0')==='0'){db.exec("INSERT OR IGNORE INTO store_offers(store,id,title,end) SELECT 'epic',id,title,end FROM offers");set('offersMigrated','1')}
db.exec("CREATE TABLE IF NOT EXISTS store_operations(store TEXT PRIMARY KEY,state TEXT NOT NULL,detail TEXT NOT NULL,updated_at TEXT NOT NULL)");
db.exec("CREATE TABLE IF NOT EXISTS activation_codes (id TEXT PRIMARY KEY,title TEXT NOT NULL,platform TEXT NOT NULL,code TEXT NOT NULL,url TEXT,state TEXT NOT NULL DEFAULT 'code',created_at TEXT NOT NULL)");
function operation(store,state,detail){db.prepare('INSERT OR REPLACE INTO store_operations VALUES(?,?,?,?)').run(store,state,detail,new Date().toISOString())}
const configuration=()=>claimSettings(JSON.parse(get('claimSettings','{}')),STORE_DEFAULTS);
db.exec("CREATE TABLE IF NOT EXISTS session_health(store TEXT PRIMARY KEY,state TEXT NOT NULL,detail TEXT,updated_at TEXT NOT NULL)");
db.exec("INSERT OR IGNORE INTO session_health SELECT store,state,detail,updated_at FROM store_health WHERE state IN ('connected','login','manual')");
function setSession(store,state,detail){if(state!=='connected')cycleSummary?.issue(store,state);tasks.line('task.session',{store:STORE_NAMES[store]||store,state},state==='connected'?'info':'warning');db.prepare('INSERT OR REPLACE INTO session_health VALUES(?,?,?,?)').run(store,state,detail,new Date().toISOString())}
let children=[],remote=null,busy=false,stopping=null,starting=false,shuttingDown=false,automation=false,stage='In attesa',browserProfile=null,browserProcess=null,browserAutomatic=false;
function exited(p){return !p?.pid||p.exitCode!==null||p.signalCode!==null}
async function waitExit(p,ms){if(exited(p))return true;return new Promise(resolve=>{let timer;const done=ok=>{clearTimeout(timer);p.removeListener('exit',onExit);resolve(ok)};const onExit=()=>done(true);p.once('exit',onExit);timer=setTimeout(()=>done(false),ms);if(exited(p))done(true)})}
async function terminate(p){if(exited(p))return;p.kill('SIGTERM');if(!await waitExit(p,4000)){p.kill('SIGKILL');await waitExit(p,2000)}}
async function gracefulBrowserClose(p,profile,auto){
 if(exited(p))return;
 if(!auto){
  // Request the normal Chromium Quit action through the local X display.
  try{
   const quit=spawn('xdotool',['key','--clearmodifiers','ctrl+shift+q'],{stdio:'ignore'});
   quit.on('error',()=>{});
   if(await waitExit(p,15000)){log('browser','Manual Chromium exited normally');return}
  }catch{}
  log('warning','Manual Chromium GUI quit unavailable; sending SIGTERM');
  if(!exited(p))p.kill('SIGTERM');
  if(await waitExit(p,15000)){log('browser','Manual Chromium exited after SIGTERM');return}
  log('warning','Manual Chromium forced shutdown');
  if(!exited(p))p.kill('SIGKILL');
  await waitExit(p,2000);return;
 }
 try{
  const [port,path]=readFileSync(profile+'/DevToolsActivePort','utf8').trim().split('\n');
  if(!/^\d+$/.test(port)||Number(port)>65535||!/^\/devtools\/browser\/[a-f0-9-]+$/i.test(path))throw Error('CDP not available');
  const ws=new WebSocket('ws://127.0.0.1:'+port+path);
  await new Promise(resolve=>{const timer=setTimeout(done,1500);function done(){clearTimeout(timer);ws.terminate();resolve()}ws.once('open',()=>ws.send(JSON.stringify({id:1,method:'Browser.close'})));ws.once('message',done);ws.once('error',done);ws.once('close',done)});
  if(await waitExit(p,10000)){console.info('Chromium closed normally');log('browser','Chromium closed normally');return}
 }catch{console.warn('Chromium graceful close unavailable')}
 console.warn('Chromium shutdown fallback');log('warning','Chromium shutdown fallback');await terminate(p);
}
function stop(){
 if(stopping)return stopping;
 const pending=children.splice(0).reverse(),p=browserProcess,profile=browserProfile,auto=browserAutomatic;
 browserProcess=null;browserProfile=null;browserAutomatic=false;remote=null;
 if(!pending.length)return Promise.resolve();
 stopping=(async()=>{try{if(p)await gracefulBrowserClose(p,profile,auto);for(const child of pending)if(child!==p)await terminate(child)}finally{stopping=null}})();return stopping;
}
function launch(bin,args){const p=spawn(bin,args,{stdio:['ignore','inherit','inherit']});children.push(p);p.on('error',err=>{console.error(bin,err);log('error',bin+': '+err.message);stop()});p.on('exit',(code,signal)=>{if(children.includes(p)){const message=bin+' exited: code='+code+' signal='+signal;console.error(message);log('error',message);stop()}});return p;}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function start(store,auto=false){
 if(remote||stopping||starting||shuttingDown)throw Error('Close the existing remote session first');
 starting=true;
 try {
 remote=store;const profile=data+'/profiles/'+store;mkdirSync(profile,{recursive:true,mode:0o700});
 launch('Xvfb',[':99','-screen','0','1280x800x24','-nolisten','tcp']);await delay(600);
 if(remote!==store)throw Error('Display failed');
 launch('x11vnc',['-display',':99','-localhost','-rfbport','5900','-forever','-shared','-nopw']);
 launch('websockify',['127.0.0.1:6081','127.0.0.1:5900']);
 const debugArgs=auto?['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0']:[];
 let shmBytes=0;try{const s=statfsSync('/dev/shm');shmBytes=s.bsize*s.bavail}catch{}
 const shmArgs=shmBytes>=128*1024*1024?[]:['--disable-dev-shm-usage'];
 log('browser',store+' · /dev/shm available: '+Math.round(shmBytes/1048576)+' MiB · '+(shmArgs.length?'temporary files':'shared memory'));
 rmSync(profile+'/DevToolsActivePort',{force:true});
 browserProfile=profile;browserAutomatic=auto;
 browserProcess=launch('chromium',['--no-first-run',...shmArgs,'--user-data-dir='+profile,'--start-maximized',...debugArgs,auto?'about:blank':stores[store]]);
 log('remote','Opened '+store+' ('+(auto?'automatic':'manual')+')');
 }catch(e){await stop();throw e}finally{starting=false}
}
async function connectProfile(store){
 if(!browserAutomatic||remote!==store)throw Error('CDP is only available in automatic sessions');
 const path=data+'/profiles/'+store+'/DevToolsActivePort';let port=null;
 for(let i=0;i<30&&remote===store&&!shuttingDown;i++){
  try{const first=readFileSync(path,'utf8').split('\n')[0];if(/^\d+$/.test(first)&&Number(first)>0&&Number(first)<=65535){port=Number(first);break}}catch{}
  await delay(500);
 }
 if(!port)throw Error('Chromium non disponibile');
 return chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:10000});
}
async function inspectSession(page,store,navigate=false){
 const r=await verifySession(page,store,navigate);
 setSession(store,r.state,r.detail);return r;
}
async function withStoreBrowser(store,work){
 if(remote||starting||stopping||shuttingDown)throw Error('Browser occupato da una sessione manuale');
 automation=true;let browser;tasks.line('task.browser.start',{store:STORE_NAMES[store]||store});
 try{
  await start(store,true);
  browser=await connectProfile(store);
  const context=browser.contexts()[0];if(!context)throw Error('Profilo browser non disponibile');
  const page=context.pages()[0]||await context.newPage();await preparePage(page);
  return await work(page);
 }finally{
  await stop();tasks.line('task.browser.stop',{store:STORE_NAMES[store]||store});
  if(browser)await browser.close().catch(()=>{});
  automation=false;
 }
}
function setHealth(store,state,detail){if(['error','warning','deferred','login','manual','unknown'].includes(state))cycleSummary?.issue(store,state);if(['error','warning','deferred'].includes(state))tasks.line('task.detail',{store:STORE_NAMES[store],detail},state==='error'?'error':'warning');
 if(['error','warning','deferred'].includes(state))operation(store,state,detail);
 if(['connected','login','manual'].includes(state))setSession(store,state,detail);
 db.prepare('INSERT OR REPLACE INTO store_health VALUES(?,?,?,?)').run(store,state,detail,new Date().toISOString());
}
function noticeIssue(store,state,detail){
 const s=telegram(),kind=state==='login'||state==='manual'?'login':'errors';
 if(s.enabled&&s[kind])enqueue(store+':issue:'+state+':'+new Date().toISOString().slice(0,10),kind,'⚠️ '+STORE_NAMES[store]+' — '+translate(s.language,kind==='login'?'Intervento richiesto':'Errori di riscatto')+'\n'+detailText(s.language,detail)+'\n'+translate(s.language,'Apri il pannello per verificare la sessione noVNC.'));
}
function saveOffers(store,offers){
 const unique=[...new Map(offers.filter(o=>o&&o.id&&o.title).map(o=>[String(o.id),{...o,id:String(o.id)}])).values()];
 db.exec('BEGIN');try{
 db.prepare('DELETE FROM store_offers WHERE store=?').run(store);
 for(const o of unique)db.prepare('INSERT INTO store_offers VALUES(?,?,?,?,?,?)').run(store,o.id,o.title,o.end??null,o.url??null,o.photo??null);
 
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 cycleSummary?.offers(store,unique.length);tasks.line('task.offers',{store:STORE_NAMES[store],n:unique.length});operation(store,'scan',unique.length+' offerte rilevate');log('scan',STORE_NAMES[store]+': '+unique.length+' offerte rilevate');return unique;
}
function recordObservation(store,o,r){
 const old=db.prepare('SELECT state FROM claim_states WHERE store=? AND offer_id=?').get(store,o.id);
 if(!(['claimed','code'].includes(old?.state)&&['owned','collected','unknown','available'].includes(r.state)))db.prepare('INSERT OR REPLACE INTO claim_states VALUES(?,?,?,?,?)').run(store,o.id,r.state,r.detail||'',new Date().toISOString());
 const state=db.prepare('SELECT state FROM claim_states WHERE store=? AND offer_id=?').get(store,o.id)?.state||r.state;
 cycleSummary?.observe(store,o.id,state);const s=telegram();if(s.enabled&&s.offers)enqueue(offerKey(store,o),'offers',offerMessage({...o,state},store,s.language),o.photo??null);
 return state;
}
async function inspectOffers(page,store,offers,login){
 const eligible=[];let blocked=null;
 for(const o of offers){
 if(shuttingDown)break;
 tasks.line('task.inspect',{title:o.title});
 let r;try{r=blocked|| (login===false?{state:'login'}:await inspectOffer(page,store,o))}catch{r={state:'unknown'}}
 if(store==='epic'&&['manual','login'].includes(r.state)&&!blocked){blocked=r;eligible.length=0;setHealth(store,r.state,r.detail||'Autenticazione richiesta');noticeIssue(store,r.state,r.detail||'Autenticazione richiesta')}
 const state=recordObservation(store,o,r);tasks.line('task.result',{title:o.title,state},['unknown','manual','login','not-free'].includes(state)?'warning':'info');
 if(state==='available'||(store==='indiegala'&&state==='unknown'&&login===true))eligible.push({...o,state});
 }
 return eligible;
}
function recordClaim(store,o,r){tasks.line('task.result',{title:o.title,state:r.state},['unknown','manual','login','not-free'].includes(r.state)?'warning':'info');
 const now=new Date().toISOString();
 db.exec('BEGIN');try{
  db.prepare('INSERT OR REPLACE INTO claim_states VALUES(?,?,?,?,?)').run(store,o.id,r.state,r.detail||'',now);
  if(r.state==='code'&&r.code&&r.platform){
 db.prepare("INSERT OR IGNORE INTO activation_codes(id,title,platform,code,url,state,created_at) VALUES(?,?,?,?,?,'code',?)").run(o.id,o.title,r.platform,r.code,r.redeemUrl??null,now);
 const s=telegram();if(s.enabled&&s.claimed)enqueue(store+':code:'+o.id,'claimed','🎟️ '+STORE_NAMES[store]+' — '+translate(s.language,'Codice ottenuto')+'\n'+o.title,o.photo??null);
 }
 if(r.state==='claimed'){
   const inserted=db.prepare('INSERT OR IGNORE INTO claim_history VALUES(?,?,?,?)').run(store,o.id,o.title,now);
   const s=telegram();if(inserted.changes&&s.enabled&&s.claimed)enqueue(store+':claimed:'+o.id,'claimed',confirmedMessage(store,o,s.language),o.photo??null);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 cycleSummary?.claim(store,o.id,r.state);operation(store,r.state,r.detail||'');
 log(r.state==='claimed'?'claimed':r.state==='owned'?'owned':'claim',STORE_NAMES[store]+' · '+o.title+' · '+r.state+(r.detail?' — '+r.detail:''));
}
async function runClaims(page,store,offers){
 for(const o of offers){
  if(shuttingDown||!configuration()[store].auto||!remote)break;
  if(store==='prime'&&db.prepare('SELECT id FROM activation_codes WHERE id=?').get(o.id))continue;
  if(o.end&&Date.parse(o.end)<=Date.now())continue;
  stage='Riscatto '+STORE_NAMES[store]+' · '+o.title;tasks.line('task.claim',{title:o.title});
  let r;try{r=await claimers[store](page,o)}catch{r={state:'unknown',detail:'Procedura interrotta o risposta non verificabile'}}
  recordClaim(store,o,r);
  if(r.state==='login'||r.state==='manual'){setHealth(store,r.state,r.detail);noticeIssue(store,r.state,r.detail);break}
  if(r.state==='unknown'){setHealth(store,'warning',r.detail);noticeIssue(store,'unknown',r.detail);break}
  if(r.state==='not-free'){setHealth(store,'warning',r.detail);noticeIssue(store,'not-free',r.detail)}
  else if(['claimed','owned','code','collected'].includes(r.state))setHealth(store,'connected','Sessione verificata');
 }
}
async function epicDiscovery(){
 const r=await fetch('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IT&allowCountries=IT',{signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('HTTP '+r.status);const body=await r.json();if(!Array.isArray(body?.data?.Catalog?.searchStore?.elements))throw Error('Risposta Epic non riconosciuta');
 return epicOffers(body);
}
function beginScan(doClaims=true,scheduled=false){if(busy||shuttingDown||remote||starting||stopping)return null;const id=tasks.start(doClaims?'claim':'scan');busy=true;void scan(doClaims,scheduled,id).catch(()=>{tasks.line('Errore',{},'error');tasks.finish(true);busy=false});return id}
async function scan(doClaims=true,scheduled=false,id=null){
 const config=configuration();cycleSummary=scheduled?createSummary():null;tasks.line('task.start');
 try{
  for(const store of Object.keys(config)){
   if(shuttingDown)break;
   if(!config[store].enabled)continue;
   cycleSummary?.start(store);stage='Controllo '+STORE_NAMES[store];tasks.line('task.store',{store:STORE_NAMES[store]});
   try{
    if(store==='epic'){
     const offers=saveOffers(store,await epicDiscovery());
     if(offers.length){
      if(remote||stopping||starting){setHealth(store,'deferred','Browser occupato: chiudere la sessione manuale');continue}
      await withStoreBrowser(store,async page=>{const r=await inspectSession(page,store,true);if(r.state!=='connected'){for(const o of offers){recordObservation(store,o,{state:r.state,detail:r.detail});tasks.line('task.result',{title:o.title,state:r.state},'warning')}if(['login','manual'].includes(r.state))noticeIssue(store,r.state,r.detail);return}const eligible=await inspectOffers(page,store,offers,true);if(doClaims&&config[store].auto)await runClaims(page,store,eligible)});
     }
    }else if(store==='legacy'){
     const offers=saveOffers(store,db.prepare("SELECT id,title,url,created_at FROM activation_codes WHERE platform='Legacy' AND state='code'").all());
     for(const o of offers)recordObservation(store,o,{state:'code'});
     if(doClaims&&config.legacy.auto&&offers.length&&get('legacyEmail','')){
       await withStoreBrowser(store,async page=>{for(const o of offers){if(shuttingDown||!configuration().legacy.auto)break;const row=db.prepare('SELECT * FROM activation_codes WHERE id=?').get(o.id);const r=await redeemLegacy(page,row,get('legacyEmail',''));recordClaim(store,o,r);if(r.state==='claimed')db.prepare("UPDATE activation_codes SET state='claimed' WHERE id=?").run(o.id)}});
     }
    }else{
     if(remote||stopping||starting){setHealth(store,'deferred','Browser occupato: chiudere la sessione manuale');continue}
     await withStoreBrowser(store,async page=>{
      const found=await discoverStore(page,store),offers=saveOffers(store,found.offers);
      if(found.login===true)setHealth(store,'connected','Sessione verificata');
      else if(found.login===false){setHealth(store,'login','Autenticazione richiesta');noticeIssue(store,'login','Autenticazione richiesta')}
      else {setHealth(store,'unknown','Sessione non verificata');await inspectSession(page,store,false)}
      const eligible=await inspectOffers(page,store,offers,found.login);
      if(doClaims&&config[store].auto&&found.login===true&&eligible.length)await runClaims(page,store,eligible);
     });
    }
   }catch(e){if(store==='epic'){for(const o of db.prepare("SELECT * FROM store_offers WHERE store='epic'").all())recordObservation(store,o,{state:'unknown'})}const detail=String(e?.message||'Errore store').replace(/https?:\/\/\S+/g,'[URL]').slice(0,180);setHealth(store,'error',detail);noticeIssue(store,'error',detail);log('error',STORE_NAMES[store]+': '+detail)}
   void flushNotifications();
  }
 }catch(e){tasks.line('Errore',{},'error');throw e}finally{set('lastScan',Date.now());busy=false;stage='Controllo completato';tasks.line('task.end');tasks.finish();const summary=cycleSummary;cycleSummary=null;if(summary&&id){try{const s=telegram();if(s.enabled&&s.summary){const task=tasks.get(id);const next=Number(get('lastScan','0'))+Number(get('frequency','6'))*3600000;enqueue('summary:'+id,'summary',summaryMessage(summary.snapshot(),task,next,s.language));}}catch{log('error','Telegram: summary generation failed')}}void flushNotifications()}
}
const status=()=>({version:'0.2.11',taskId:tasks.current(),stores:Object.keys(stores),remote,busy,automation,stage,frequency:Number(get('frequency','6')),lastScan:Number(get('lastScan','0')),config:configuration(),offers:db.prepare("SELECT o.*,c.state,c.detail FROM store_offers o LEFT JOIN claim_states c ON c.store=o.store AND c.offer_id=o.id ORDER BY o.store,o.title").all(),health:db.prepare('SELECT * FROM store_health').all(),operations:db.prepare('SELECT * FROM store_operations').all(),sessions:db.prepare('SELECT * FROM session_health').all(),telegramEnabled:telegram().enabled,codes:db.prepare('SELECT id,title,platform,state,created_at FROM activation_codes ORDER BY created_at DESC LIMIT 100').all(),history:db.prepare('SELECT * FROM claim_history ORDER BY confirmed_at DESC LIMIT 100').all(),events:db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 50').all()});
const notifyTimer=setInterval(()=>void flushNotifications(),60000);
const timer=setInterval(()=>{if(Date.now()-Number(get('lastScan','0')) >=Number(get('frequency','6'))*3600000)beginScan(true,true)},30000);
const json=(res,x,code=200)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(x))};
function sameOrigin(req){try{return new URL(req.headers.origin).host===req.headers.host}catch{return false}}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','SAMEORIGIN');
 if(req.url==='/healthz'){res.end('ok');return}
 if(!authenticated(req.headers.authorization,password)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="Game Claimer"'});res.end('Authentication required');return}
 try{
 const u=new URL(req.url,'http://localhost');
 if(req.method==='POST'){
 if(!sameOrigin(req))return json(res,{error:'Origin rejected'},403);
 if(u.pathname==='/api/telegram'){const next=settings(await readJson(req),telegram());set('telegram',JSON.stringify(next));return json(res,publicSettings(next))}
 if(u.pathname==='/api/telegram/test'){await sendTelegram(telegram(),'✅ Game Auto Claimer — '+translate(telegram().language,'Notifica di prova'));return json(res,{ok:true})}
 if(u.pathname==='/api/legacy-email'){const v=await readJson(req);const email=String(v.email??'').trim();if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(res,{error:'Email Legacy non valida'},400);set('legacyEmail',email);return json(res,{ok:true})}
 if(u.pathname==='/api/store-settings'){const next=claimSettings(await readJson(req),configuration());set('claimSettings',JSON.stringify(next));return json(res,next)}
 if(u.pathname==='/api/scan'){if(busy||remote||starting||stopping)return json(res,{error:'Chiudi la sessione browser prima del controllo'},409);const id=beginScan(u.searchParams.get('claim')==='1');return id?json(res,{ok:true,id}):json(res,{error:'Operazione in corso'},409)}
 if(u.pathname==='/api/frequency'){set('frequency',normalizeFrequency(u.searchParams.get('hours')));return json(res,{ok:true})}
 if(u.pathname==='/api/remote/start'){if(busy||automation)return json(res,{error:'Controllo in corso'},409);const s=u.searchParams.get('store');if(!Object.hasOwn(stores,s))return json(res,{error:'Unknown store'},400);await start(s);return json(res,{ok:true})}
 if(u.pathname==='/api/profile/reset'){
 const body=await readJson(req),store=body?.store;
 if(typeof store!=='string'||!Object.hasOwn(stores,store)||body.confirm!==store)return json(res,{error:'profile.invalid'},400);
 if(busy||remote||starting||stopping||automation||shuttingDown||children.length||browserProcess)return json(res,{error:'profile.busy'},409);
 busy=true;
 try{
  try{resetProfile(data,store)}catch(e){if(e.message==='Profile locked')return json(res,{error:'profile.locked'},409);log('error','Profile reset failed: '+store);return json(res,{error:'profile.failed'},500)}
  db.exec('BEGIN');try{
   db.prepare('DELETE FROM session_health WHERE store=?').run(store);
   db.prepare('DELETE FROM store_health WHERE store=?').run(store);
   operation(store,'unknown','profile.reset.done');
   log('profile','Profile reset: '+store);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
  return json(res,{ok:true})
 }finally{busy=false}
 }
 if(u.pathname==='/api/session/check'){
 const store=u.searchParams.get('store');if(store==='legacy'||!Object.hasOwn(STORE_NAMES,store))return json(res,{error:'Store non supportato'},400);
 if(busy||remote||starting||stopping)return json(res,{error:'Chiudi la sessione browser prima della verifica'},409);
 busy=true;stage='Verifica sessione '+STORE_NAMES[store];
 try{await withStoreBrowser(store,page=>inspectSession(page,store,true));return json(res,{ok:true})}finally{busy=false;stage='Verifica completata'}
 }
 if(u.pathname==='/api/remote/stop'){
 if(automation||busy||starting)return json(res,{error:'Operazione in corso'},409);
 const store=remote;busy=true;
 try{
 await stop();
 if(store&&store!=='legacy'&&Object.hasOwn(STORE_NAMES,store))setSession(store,'unknown','Sessione manuale chiusa; usare Verifica per controllare lo stato');
 }finally{busy=false;stage='Browser chiuso'}
 return json(res,{ok:true})
 }
 return json(res,{error:'Not found'},404);
 }
 if(req.method!=='GET')return json(res,{error:'Method not allowed'},405);
 if(u.pathname.startsWith('/locales/')){const m=u.pathname.match(/^\/locales\/([a-z]{2})\.json$/);if(!m||!languages.includes(m[1]))return json(res,{error:'Not found'},404);res.setHeader('Content-Type','application/json; charset=utf-8');res.end(readFileSync(new URL('./locales/'+m[1]+'.json',import.meta.url)));return}
 if(u.pathname==='/api/telegram')return json(res,publicSettings(telegram()));
 if(u.pathname==='/api/legacy-email')return json(res,{email:get('legacyEmail','')});
 if(u.pathname==='/api/code'){const code=db.prepare('SELECT code FROM activation_codes WHERE id=?').get(u.searchParams.get('id'));return json(res,code||{error:'Not found'},code?200:404)}
 if(u.pathname==='/api/store-settings')return json(res,configuration());
 if(u.pathname==='/api/task'){const task=tasks.get(u.searchParams.get('id'));return json(res,task||{error:'Not found'},task?200:404)}
 if(u.pathname==='/api/status')return json(res,status());
 if(u.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(readFileSync(new URL('./index.html',import.meta.url)));return}
 if(u.pathname.startsWith('/novnc/')){
 const root='/usr/share/novnc',path=resolve(root,'.'+decodeURIComponent(u.pathname.slice(6)));
 if(!path.startsWith(root+'/'))return json(res,{error:'Not found'},404);
 const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.woff':'font/woff'};
 res.setHeader('Content-Type',types[extname(path)]||'application/octet-stream');res.end(readFileSync(path));return
 }
 json(res,{error:'Not found'},404);
 }catch(e){if(!res.headersSent)json(res,{error:e.message},400);else res.end()}
});
const wss=new WebSocketServer({noServer:true,handleProtocols:p=>p.has('binary')?'binary':false});
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/remote-ws'||!remote||automation||!sameOrigin(req)||!authenticated(req.headers.authorization,password)){socket.destroy();return}
 wss.handleUpgrade(req,socket,head,client=>{
 const upstream=new WebSocket('ws://127.0.0.1:6081',['binary']);
 const queue=[];client.on('message',(d,b)=>{if(upstream.readyState===1)upstream.send(d,{binary:b});else if(queue.length<100)queue.push([d,b]);else client.close()});
 upstream.on('open',()=>{for(const [d,b] of queue)upstream.send(d,{binary:b});queue.length=0});
 upstream.on('message',(d,b)=>{if(client.readyState===1)client.send(d,{binary:b})});
 upstream.on('error',()=>client.close());upstream.on('close',()=>client.close());client.on('error',()=>upstream.close());client.on('close',()=>upstream.close());
 });
});
server.listen(Number(process.env.PORT||8080),'0.0.0.0');
async function shutdown(){if(shuttingDown)return;shuttingDown=true;clearInterval(timer);clearInterval(notifyTimer);server.close();await stop();process.exit(0)}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
