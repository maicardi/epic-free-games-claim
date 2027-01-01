import {translate} from './i18n.mjs';
export const STORE_NAMES={epic:'Epic Games',steam:'Steam',gog:'GOG',prime:'Prime Gaming',indiegala:'IndieGala',legacy:'Legacy Games'};
export const STORE_DEFAULTS={epic:{enabled:true,auto:false},steam:{enabled:false,auto:false},gog:{enabled:false,auto:false},prime:{enabled:false,auto:false},indiegala:{enabled:false,auto:false},legacy:{enabled:false,auto:false}};
export function claimSettings(input,old=STORE_DEFAULTS){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Configurazione store non valida');
 const result={};for(const k of Object.keys(STORE_DEFAULTS)){const v=input[k]??{};if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Configurazione store non valida');for(const key of ['enabled','auto'])if(v[key]!==undefined&&typeof v[key]!=='boolean')throw Error('Valore store non valido');const enabled=v.enabled??old[k]?.enabled??STORE_DEFAULTS[k].enabled;result[k]={enabled,auto:enabled&&(v.auto??old[k]?.auto??false)};}return result;
}
export function normalizeEpicProduct(url){
 try{const u=new URL(url);if(u.origin!=='https://store.epicgames.com')return null;const m=u.pathname.match(/^\/(?:[a-z]{2}(?:-[a-zA-Z]{2,4})?\/)?p\/([a-zA-Z0-9_-]+)\/?$/);return m?'https://store.epicgames.com/en-US/p/'+m[1]+'?lang=en-US':null}catch{return null}
}
export function offerKey(store,o){return store+':offer:'+o.id+':'+(o.end||'unknown')}
export function confirmedMessage(store,o,lang='it'){const t=k=>translate(lang,k);return ['✅ '+STORE_NAMES[store]+' — '+t('Gioco riscattato'),o.title,t('Importo pagato: 0,00'),t('Aggiunto alla libreria.'),o.url||''].join('\n')}
export function result(state,detail=''){return {state,detail}}
