import {primeDiscover,primeClick,primeCode,indieDiscover,indieClaim,legacySubmit,legacyResult} from './extra-browser.ts';
import {BUILT_IN_EPIC_LABELS as labels,hasLabel} from './upstream/epicLabels.ts';
import {countEpicOwnedButtons,isCaptchaShown} from './upstream/helpers.ts';
import {readOrder,isStillFreeOrder,checkoutDocuments,isCheckoutPath,totalLabels,readTotalRow,parseOrderTotal} from './upstream/epicOrderTotal.ts';
import {readEpicPurchaseDone} from './upstream/epicPurchaseDone.ts';
import {addFreeLicenseInMainWorld} from './upstream/steamFreeLicense.ts';
import {parseSteamOwnedApps,STEAM_USERDATA_URL} from './upstream/steamOwnership.ts';
import {fetchGiveaway,claimGiveaway,GOG_STATUS_URL} from './upstream/gogGiveaway.ts';

const EPIC='https://store.epicgames.com',STEAM='https://store.steampowered.com',GOG='https://www.gog.com';
const text=(el:Element|null)=>el?.textContent?.replace(/\s+/g,' ').trim()??'';
function visible(el:Element){const v=el.ownerDocument.defaultView;return !!v&&el.getClientRects().length>0&&v.getComputedStyle(el).visibility!=='hidden'&&v.getComputedStyle(el).display!=='none'}
function gate(doc:Document){
 return /^just a moment/i.test(doc.title)||!!doc.querySelector('.cf_challenge_container,#challenge-form,#challenge-running,[data-testid="content-gate"]')||isCaptchaShown(doc)||Array.from(doc.querySelectorAll('iframe[src*="challenges.cloudflare.com"],iframe[src*="recaptcha"]')).some(visible);
}
function epicSlug(url:string){try{const u=new URL(url);return u.origin===EPIC?u.pathname.match(/\/(?:p)\/([a-zA-Z0-9_-]+)\/?$/)?.[1]??null:null}catch{return null}}
const buttons=()=>Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="purchase-cta-button"],button[class*="_sidebarBuyButton_"]')).filter(visible);
function epicState(expected:string){
 if(gate(document))return {kind:'manual',detail:'Verifica di sicurezza o gate Epic'};
 if(location.origin!==EPIC||epicSlug(location.href)!==epicSlug(expected)){
  if(/\/login|\/auth\/|\/id\//i.test(location.pathname))return {kind:'login',detail:'Login Epic richiesto'};
  return {kind:'unknown',detail:'Pagina prodotto non riconosciuta'};
 }
 const login=document.querySelector('egs-navigation')?.getAttribute('isloggedin');
 if(login==='false')return {kind:'login',detail:'Sessione Epic non autenticata'};
 if(login!=='true')return {kind:'unknown',detail:'Autenticazione Epic non verificata'};
 const all=buttons();const get=all.filter(b=>hasLabel(labels.get,text(b))&&!b.disabled);const owned=all.filter(b=>hasLabel(labels.owned,text(b)));
 if(get.length===1&&owned.length===0&&all.length===1)return {kind:'get',detail:''};
 if(owned.length===1&&get.length===0&&all.length===1)return {kind:'owned',detail:''};
 if(all.some(b=>hasLabel(labels.buyNow,text(b))))return {kind:'not-free',detail:'Pulsante di acquisto a pagamento'};
 return {kind:'unknown',detail:'Pulsanti Epic non univoci o non ancora caricati'};
}
function epicGet(expected:string){
 const s=epicState(expected);if(s.kind!=='get')return s;
 const b=buttons().find(x=>hasLabel(labels.get,text(x))&&!x.disabled);
 if(!b)return {kind:'unknown',detail:'Pulsante Get non disponibile'};
 b.click();return {kind:'clicked',detail:''};
}
function epicRoots(){
 const roots=[document];for(let i=0;i<roots.length&&i<12;i++)for(const frame of Array.from(roots[i].querySelectorAll('iframe'))){
  try{const d=frame.contentDocument;if(d&&d.location.origin===EPIC&&!roots.includes(d)&&visible(frame))roots.push(d)}catch{}
 }
 return roots;
}
function epicCheckout(expected:string,allowClick:boolean){
 if(location.origin!==EPIC)return /\/login|\/auth\/|\/id\//i.test(location.pathname)?{kind:'login',detail:'Login Epic richiesto'}:{kind:'unknown',detail:'Navigazione checkout non riconosciuta'};
 if(epicSlug(location.href)!==epicSlug(expected)&&!isCheckoutPath(location.pathname))return {kind:'unknown',detail:'Prodotto checkout non riconosciuto'};
 const roots=epicRoots();if(roots.some(gate))return {kind:'manual',detail:'Verifica di sicurezza o consenso manuale richiesto'};
 if(readEpicPurchaseDone(document,roots,0,labels))return {kind:'confirmation',detail:''};
 const checkout=isCheckoutPath(location.pathname)?[document,...checkoutDocuments(roots,document)]:checkoutDocuments(roots,document);
 if(!checkout.length)return {kind:'waiting',detail:'Checkout non ancora disponibile'};
 const r=readOrder(checkout,labels);
 if(r.kind==='notYet'&&(r.paidLabel!==null||r.paidTotal!==null))return {kind:'not-free',detail:'Checkout non gratuito'};
 if(r.kind!=='free'||!visible(r.button))return {kind:'waiting',detail:'Pulsante ordine gratuito non verificato'};
 // Stricter than the extension: require an explicit, readable total of exactly zero.
 const rows=checkout.flatMap(doc=>totalLabels(doc,labels.total).filter(visible).map(readTotalRow));
 if(rows.some(row=>row.total==='paid'))return {kind:'not-free',detail:'Totale maggiore di zero'};
 if(!rows.length||rows.some(row=>row.total!=='free'))return {kind:'waiting',detail:'Totale zero non verificato'};
 if(!allowClick)return {kind:'ready',detail:'Totale zero verificato'};
 if(!isStillFreeOrder(checkout,r.button,labels))return {kind:'waiting',detail:'Ordine cambiato'};
 r.button.click();return {kind:'submitted',detail:''};
}
function steamLogin(){if(location.origin!==STEAM)return false;const el=document.querySelector('#global_actions');return el?!!el.querySelector('#account_pulldown'):null}
function steamSearch(){
 if(location.origin!==STEAM||gate(document))throw Error('Ricerca Steam non disponibile');
 const container=document.querySelector('#search_result_container');if(!container)throw Error('Risultati Steam non riconosciuti');
 const games=[];for(const row of Array.from(container.querySelectorAll('a.search_result_row'))){
  // Adapted from steamGames.ts. Only explicit zero-price rows, never ordinary free-to-play listings.
  if(row.querySelector('[data-price-final]')?.getAttribute('data-price-final')!=='0')continue;
  const title=text(row.querySelector('span.title'));let u;try{u=new URL(row.getAttribute('href')||'',STEAM)}catch{continue}
  const id=u.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1];
  if(!id||u.origin!==STEAM||!title)continue;
  const img=row.querySelector('img')?.getAttribute('src')||null;
  games.push({id,title,url:STEAM+'/app/'+id+'/',end:null,photo:img?.startsWith('https://')?img:null});
 }
 return {offers:games,login:steamLogin()};
}
async function steamOwned(id:string){
 if(location.origin!==STEAM||steamLogin()!==true)return null;
 try{const r=await fetch(STEAM_USERDATA_URL,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok||r.redirected)return null;const owned=parseSteamOwnedApps(await r.json());return owned?owned.has(Number(id)):null}catch{return null}
}
async function steamClaim(id:string){
 if(gate(document)||/\/agecheck\//i.test(location.pathname))return {kind:'manual',detail:'Verifica Steam richiesta'};
 if(steamLogin()!==true)return {kind:'login',detail:'Login Steam richiesto'};
 if(location.origin!==STEAM||location.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1]!==id)return {kind:'unknown',detail:'Pagina Steam non riconosciuta'};
 const before=await steamOwned(id);if(before===true)return {kind:'owned',detail:''};if(before!==false)return {kind:'unknown',detail:'Libreria Steam non verificabile'};
 const candidates=[];for(const box of Array.from(document.querySelectorAll('div.game_area_purchase_game'))){
  if(text(box.querySelector('.discount_pct'))!=='-100%')continue;
  const final=box.querySelector('.discount_final_price');const amount=final?.getAttribute('data-price-final');
  if(!final||(amount!==null&&amount!==undefined?amount!=='0':parseOrderTotal(text(final))!=='free'&&!/^gratis$/i.test(text(final))))continue;
  const href=box.querySelector('div.btn_addtocart a')?.getAttribute('href')||'';
  const sub=href.match(/^javascript:\s*addToCart\(\s*(\d+)\s*\)\s*;?\s*$/i)?.[1];
  if(sub)candidates.push(Number(sub));
 }
 if(candidates.length!==1)return {kind:'not-free',detail:'Licenza gratuita univoca con prezzo zero non verificata'};
 const outcome=await addFreeLicenseInMainWorld(candidates[0]);
 return {kind:outcome==='sent'?'submitted':outcome==='signed-out'?'login':'unknown',detail:outcome==='sent'?'':'Steam: '+outcome};
}
async function gogStatus(){
 if(location.origin!==GOG)return {login:false,claimed:null};
 try{const r=await fetch(GOG_STATUS_URL,{credentials:'include',headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(r.status===401||r.status===403)return {login:false,claimed:null};
 if(r.status===404)return {login:null,claimed:null};
 if(!r.ok||r.redirected)return {login:null,claimed:null};
 const b=await r.json();return {login:typeof b?.isClaimed==='boolean'?true:null,claimed:typeof b?.isClaimed==='boolean'?b.isClaimed:null};
 }catch{return {login:null,claimed:null}}
}
function gogOffer(g:any){
 if(!g)return null;const u=new URL(g.link);if(u.origin!==GOG)return null;
 return {id:u.pathname.match(/^\/en\/game\/([a-zA-Z0-9_-]+)$/)?.[1]||g.title,title:g.title,url:g.link,end:g.endDate||null,photo:typeof g.img==='string'&&g.img.startsWith('https://')?g.img:null};
}
async function gogDiscover(){
 if(location.origin!==GOG||gate(document))throw Error('Pagina GOG non disponibile');
 const lookup=await fetchGiveaway();const o=gogOffer(lookup.game);const status=await gogStatus();
 return {offers:o?[o]:[],login:lookup.unauthorized?false:status.login};
}
async function gogClaim(expected:any){
 if(location.origin!==GOG||gate(document))return {kind:'manual',detail:'Accesso o verifica GOG richiesti'};
 const lookup=await fetchGiveaway();const actual=gogOffer(lookup.game);
 if(!actual||actual.id!==expected.id||actual.end!==expected.end||actual.title!==expected.title)return {kind:'unknown',detail:'Giveaway GOG cambiato'};
 const before=await gogStatus();if(before.login===false||lookup.unauthorized)return {kind:'login',detail:'Login GOG richiesto'};
 if(before.claimed===true)return {kind:'owned',detail:''};
 if(before.claimed!==false)return {kind:'unknown',detail:'Stato giveaway non verificato'};
 const outcome=await claimGiveaway();
 if(outcome==='unauthorized')return {kind:'login',detail:'Login GOG richiesto'};
 return {kind:outcome==='claimed'?'submitted':outcome==='already-claimed'?'already-reported':'unknown',detail:outcome};
}
async function gogConfirm(expected:any){
 const lookup=await fetchGiveaway();const actual=gogOffer(lookup.game);
 if(!actual||actual.id!==expected.id||actual.end!==expected.end||actual.title!==expected.title)return false;
 return (await gogStatus()).claimed===true;
}
async function sessionState(store:string){
 if(gate(document))return {state:'manual',detail:'Verifica di sicurezza richiesta'};
 if(store==='epic'){
  if(location.origin!==EPIC){if((location.hostname==='epicgames.com'||location.hostname.endsWith('.epicgames.com'))&&/\/login|\/auth\/|\/id\//i.test(location.pathname))return {state:'login',detail:'Autenticazione richiesta'};return {state:'unknown',detail:'Apri lo store Epic dopo il login'}}
  const value=document.querySelector('egs-navigation')?.getAttribute('isloggedin');
  return value==='true'?{state:'connected',detail:'Sessione verificata'}:value==='false'?{state:'login',detail:'Autenticazione richiesta'}:{state:'unknown',detail:'Sessione Epic non verificabile'};
 }
 if(store==='steam'){
  if(location.origin!==STEAM)return {state:'unknown',detail:'Apri lo store Steam dopo il login'};
  const v=steamLogin();return v===true?{state:'connected',detail:'Sessione verificata'}:v===false?{state:'login',detail:'Autenticazione richiesta'}:{state:'unknown',detail:'Sessione Steam non verificabile'};
 }
 if(store==='gog'){
  if(location.origin!==GOG)return {state:'unknown',detail:'Apri lo store GOG dopo il login'};
  const v=await gogStatus();if(v.login===true)return {state:'connected',detail:'Sessione verificata'};if(v.login===false)return {state:'login',detail:'Autenticazione richiesta'};
  // When there is no giveaway, check the account's owned-games endpoint instead.
  try{const r=await fetch('https://www.gog.com/user/data/games',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(6000)});if(r.status===401||r.status===403)return {state:'login',detail:'Autenticazione richiesta'};if(r.ok&&!r.redirected&&Array.isArray((await r.json())?.owned))return {state:'connected',detail:'Sessione verificata'}}catch{}
 }
 return {state:'unknown',detail:'Sessione non verificabile'};
}
(globalThis as any).GameClaimer={gogStatus,primeDiscover,primeClick,primeCode,indieDiscover,indieClaim,legacySubmit,legacyResult,sessionState,epicState,epicGet,epicCheckout,steamSearch,steamOwned,steamClaim,steamLogin,gogDiscover,gogClaim,gogConfirm};
