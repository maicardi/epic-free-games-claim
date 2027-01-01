import {createHash,timingSafeEqual} from 'node:crypto';
export const stores = {
 epic:'https://store.epicgames.com/', steam:'https://store.steampowered.com/',
 gog:'https://www.gog.com/', indiegala:'https://freebies.indiegala.com/',
 prime:'https://luna.amazon.com/claims/home', legacy:'https://legacygames.com/',
 microsoft:'https://account.microsoft.com/', fab:'https://www.fab.com/'
};
export function authenticated(header,password){
 const expected=Buffer.from('admin:'+password);
 if(typeof header!=='string'||!header.startsWith('Basic ')) return false;
 const received=Buffer.from(header.slice(6),'base64');
 const hash=x=>createHash('sha256').update(x).digest();
 return timingSafeEqual(hash(received),hash(expected));
}
export function normalizeFrequency(v){const n=Number(v); if(![1,6,12,24].includes(n)) throw Error('Invalid frequency');return n;}
export function epicOffers(body,now=Date.now()){
 return (body?.data?.Catalog?.searchStore?.elements??[]).flatMap(e=>{
 const active=(e.promotions?.promotionalOffers??[]).flatMap(p=>p.promotionalOffers??[]).find(p=>p.discountSetting?.discountPercentage===0&&Date.parse(p.startDate)<=now&&Date.parse(p.endDate)>now);
 if(!active||e.price?.totalPrice?.discountPrice!==0||!e.id)return [];
 // Adapted from upstream resolveEpicSlug: prefer catalog and offer mappings, then legacy product slug.
 const slug=[...(e.catalogNs?.mappings??[]).map(m=>m?.pageSlug),...(e.offerMappings??[]).map(m=>m?.pageSlug),e.productSlug,e.urlSlug].filter(v=>typeof v==='string').map(v=>v.trim().replace(/^\/+|\/+$/g,'').split('/')[0]).find(v=>/^[a-zA-Z0-9_-]+$/.test(v));
 const url=typeof slug==='string'&&/^[a-zA-Z0-9_-]+$/.test(slug)?'https://store.epicgames.com/it/p/'+slug:'https://store.epicgames.com/it/free-games';
 const image=e.keyImages?.find(i=>['OfferImageWide','DieselStoreFrontWide','Thumbnail'].includes(i.type))?.url;
 return [{id:e.id,title:String(e.title??e.id),end:active.endDate,url,photo:typeof image==='string'&&image.startsWith('https://')?image:null}];
 });
}
