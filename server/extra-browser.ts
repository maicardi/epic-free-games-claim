import {fetchPrimeLookup} from './upstream/primeGamingApi.ts';
import {primeOfferKey,findGetGameButton,extractRedeemCode} from './upstream/primeGamingGiveaway.ts';
import {findLegacyRedeemUrl,findLegacyRedeemForm,fillLegacyRedeemForm,readLegacyRedeemResult,normalizeEmail} from './upstream/legacyGamesRedeem.ts';
import {claimFreebie} from './upstream/indieGalaClaim.ts';
const lunaHosts=new Set(['luna.amazon.com','luna.amazon.fr','luna.amazon.de','luna.amazon.co.uk','luna.amazon.it','luna.amazon.es','luna.amazon.ca','luna.amazon.nl','luna.amazon.com.be','luna.amazon.pl','luna.amazon.se']);
function luna(){return location.protocol==='https:'&&lunaHosts.has(location.hostname)}
const free='https://freebies.indiegala.com';
export async function primeDiscover(){
 if(!luna())throw Error('Prime: pagina non riconosciuta');
 const r=await fetchPrimeLookup(fetch,location.origin);
 if(r.status==='no-prime')return {offers:[],login:true};
 return {login:r.status==='ok',offers:r.offers.filter(o=>o.isLive).flatMap(o=>{
 const id=primeOfferKey(o.game.link);if(!id)return [];
 const url=location.origin+'/claims/'+id;
 return [{id,title:o.game.title,url,end:o.game.endDate||null,photo:o.game.img?.startsWith('https://')?o.game.img:null,platform:o.externalPlatform,state:o.isClaimed===true?'collected':o.isClaimed===false&&o.canClaim===true&&!o.needsAccountLink?'available':r.status==='signed-out'?'login':o.needsAccountLink?'manual':'unknown'}]
 })};
}
export function primeClick(id:string){
 if(!luna()||primeOfferKey(location.href)!==id)return false;
 const b=findGetGameButton(document);if(!b||b.disabled||!b.getClientRects().length)return false;
 b.click();return true
}
export function primeCode(id:string,platform:string){
 if(!luna()||primeOfferKey(location.href)!==id||!location.pathname.endsWith('/details'))return null;
 const code=extractRedeemCode(document);if(!code)return null;
 return {code,url:platform==='Legacy'?findLegacyRedeemUrl(document,location.href):null}
}
export function indieDiscover(){
 if(location.origin!==free)throw Error('IndieGala: pagina non riconosciuta');
 const user=document.querySelector('.header-top-user');const login=user? !user.querySelector('.header-top-notlogged'):null;
 const offers=[];for(const c of document.querySelectorAll('.products-col-inner')){
 const href=c.querySelector('a.fit-click')?.getAttribute('href')||'';const title=c.querySelector('.product-title')?.textContent?.trim();const img=c.querySelector('img')?.getAttribute('data-img-src')||'';
 const id=img.match(/\/imgs\/devs\/freebies\/products\/([0-9a-f-]{36})\//i)?.[1];let u;try{u=new URL(href,free)}catch{continue}
 if(!id||!title||u.origin!==free||!/^\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname))continue;
 offers.push({id,title,url:u.href,end:null,photo:img.startsWith('https://')?img:null,state:login===false?'login':'unknown'});
 }return {offers,login}
}
export async function indieClaim(o:any){
 if(location.origin!==free||new URL(o.url).pathname.replace(/\/$/,'')!==location.pathname.replace(/\/$/,''))return {kind:'unknown'};
 const token=document.querySelector('input[name="csrfmiddlewaretoken"]')?.getAttribute('value');
 const id=document.documentElement.outerHTML.match(/\/imgs\/devs\/freebies\/products\/([0-9a-f-]{36})\//i)?.[1];
 if(!token||id!==o.id)return {kind:'unknown'};
 const outcome=await claimFreebie(id,location.pathname.replace(/^\/+|\/+$/g,''),token);
 return {kind:outcome==='claimed'?'claimed':outcome==='already-claimed'?'owned':['signed-out','unauthorized'].includes(outcome)?'login':'unknown'}
}
export function legacySubmit(o:any,email:string){
 if(location.origin!=='https://promo.legacygames.com'||location.pathname!==new URL(o.url).pathname||!normalizeEmail(email))return false;
 const f=findLegacyRedeemForm(document);if(!f)return false;
 const action=new URL(f.form.action,location.href);if(action.origin!==location.origin)return false;
 fillLegacyRedeemForm(f,o.code,email);if(!f.form.checkValidity())return false;f.form.requestSubmit();return true
}
export function legacyResult(o:any){
 if(!['https://promo.legacygames.com','https://legacygames.com','https://www.legacygames.com'].includes(location.origin))return 'unconfirmed';
 const slug=new URL(o.url).pathname.match(/^\/([^/]+)-luna\/?$/)?.[1];if(!slug||!location.pathname.replace(/\/$/,'').endsWith('-'+slug))return 'unconfirmed';
 return readLegacyRedeemResult(location.href,document).result
}
