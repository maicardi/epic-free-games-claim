import http from 'node:http';
import {defaults,settings,publicSettings,offerMessage,sendTelegram} from './telegram.mjs';
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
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
let children=[],remote=null,busy=false,stopping=null,starting=false,shuttingDown=false;
async function terminate(p){if(p.exitCode!==null||p.signalCode!==null||!p.pid)return;await new Promise(resolve=>{let timer;const done=()=>{clearTimeout(timer);p.removeListener('exit',done);resolve()};p.once('exit',done);timer=setTimeout(()=>{p.kill('SIGKILL');},4000);p.kill('SIGTERM');});}
function stop(){if(stopping)return stopping;remote=null;const pending=children.splice(0).reverse();stopping=(async()=>{try{for(const p of pending)await terminate(p);}finally{stopping=null;}})();return stopping;}
function launch(bin,args){const p=spawn(bin,args,{stdio:['ignore','inherit','inherit']});children.push(p);p.on('error',err=>{console.error(bin,err);log('error',bin+': '+err.message);stop()});p.on('exit',(code,signal)=>{if(children.includes(p)){const message=bin+' exited: code='+code+' signal='+signal;console.error(message);log('error',message);stop()}});return p;}
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function start(store){
 if(remote||stopping||starting||shuttingDown)throw Error('Close the existing remote session first');
 starting=true;
 try {
 remote=store;const profile=data+'/profiles/'+store;mkdirSync(profile,{recursive:true,mode:0o700});
 launch('Xvfb',[':99','-screen','0','1280x800x24','-nolisten','tcp']);await delay(600);
 if(remote!==store)throw Error('Display failed');
 launch('x11vnc',['-display',':99','-localhost','-rfbport','5900','-forever','-shared','-nopw']);
 launch('websockify',['127.0.0.1:6081','127.0.0.1:5900']);
 launch('chromium',['--no-first-run','--disable-dev-shm-usage','--user-data-dir='+profile,'--start-maximized',stores[store]]);
 log('remote','Opened '+store);
 }catch(e){await stop();throw e}finally{starting=false}
}
async function scan(){
 if(busy||shuttingDown)return;busy=true;
 try{
 const r=await fetch('https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IT&allowCountries=IT',{signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('HTTP '+r.status);
 const offers=epicOffers(await r.json());
 db.exec('BEGIN');try{db.exec('DELETE FROM offers');for(const o of offers)db.prepare('INSERT INTO offers VALUES(?,?,?)').run(o.id,o.title,o.end);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 const s=telegram();if(s.enabled&&s.offers)for(const o of offers)enqueue('epic:offer:'+o.id+':'+o.end,'offers',offerMessage(o),o.photo);
 log('scan','Epic: '+offers.length+' active free offers (list only)');
 void flushNotifications();
 }catch(e){log('error','Epic scan: '+e.message)}finally{set('lastScan',Date.now());busy=false}
}
const status=()=>({version:'0.1.3',stores:Object.keys(stores),remote,busy,frequency:Number(get('frequency','6')),lastScan:Number(get('lastScan','0')),offers:db.prepare('SELECT * FROM offers').all(),events:db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 50').all()});
const notifyTimer=setInterval(()=>void flushNotifications(),60000);
const timer=setInterval(()=>{if(Date.now()-Number(get('lastScan','0'))>=Number(get('frequency','6'))*3600000)void scan()},30000);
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
 if(u.pathname==='/api/telegram/test'){await sendTelegram(telegram(),'✅ Game Auto Claimer — Notifica di prova');return json(res,{ok:true})}
 if(u.pathname==='/api/scan'){void scan();return json(res,{ok:true})}
 if(u.pathname==='/api/frequency'){set('frequency',normalizeFrequency(u.searchParams.get('hours')));return json(res,{ok:true})}
 if(u.pathname==='/api/remote/start'){const s=u.searchParams.get('store');if(!Object.hasOwn(stores,s))return json(res,{error:'Unknown store'},400);await start(s);return json(res,{ok:true})}
 if(u.pathname==='/api/remote/stop'){await stop();return json(res,{ok:true})}
 return json(res,{error:'Not found'},404);
 }
 if(req.method!=='GET')return json(res,{error:'Method not allowed'},405);
 if(u.pathname==='/api/telegram')return json(res,publicSettings(telegram()));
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
 if(req.url!=='/remote-ws'||!remote||!sameOrigin(req)||!authenticated(req.headers.authorization,password)){socket.destroy();return}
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
