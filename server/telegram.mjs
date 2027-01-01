import {translate,language,languages} from './i18n.mjs';
export const defaults={enabled:false,token:'',chat:'',offers:true,claimed:true,errors:true,login:true,summary:true,language:'it'};
export function settings(input,old=defaults){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Configurazione non valida');
 const token=input.token===''||input.token===undefined?old.token:String(input.token).trim();
 const chat=String(input.chat??old.chat).trim();
 if(token&&!/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token))throw Error('Token Telegram non valido');
 if(chat&&!/^-?\d{1,20}$/.test(chat))throw Error('Chat ID numerico non valido');
 if(input.language!==undefined&&!languages.includes(input.language))throw Error('Lingua non supportata');
 const s={token,chat,language:language(input.language??old.language,'it')};for(const k of ['enabled','offers','claimed','errors','login','summary'])s[k]=input[k]===undefined?(old[k]??defaults[k]):input[k]===true;
 if(s.enabled&&(!token||!chat))throw Error('Token e Chat ID obbligatori');return s;
}
export function publicSettings(s){const {token,...rest}=s;return {...rest,hasToken:!!token}}
export function offerMessage(o,store='epic',lang='it'){const names={epic:'Epic Games',steam:'Steam',gog:'GOG',prime:'Prime Gaming',indiegala:'IndieGala',legacy:'Legacy Games'};const t=k=>translate(lang,k);return ['🎮 '+(names[store]||store)+' — '+t('Nuova offerta'),o.title,t('Prezzo: GRATIS'),...(o.state?[t('Stato')+': '+t(({owned:'Già posseduto',available:'Riscattabile',claimed:'Riscattato',collected:'Offerta Prime ottenuta',code:'Codice ottenuto',login:'Login richiesto',manual:'Intervento richiesto'})[o.state]||'Da verificare')]:[]),o.end?t('Scadenza: ')+new Date(o.end).toLocaleString(language(lang),{timeZone:process.env.TZ||'UTC'}):t('Scadenza: non comunicata'),o.url||''].join('\n').slice(0,4000)}
export async function sendTelegram(s,text,photo,fetcher=fetch){
 if(!s.token||!s.chat)throw Error('Telegram non configurato');
 async function send(method,body){let r;try{r=await fetcher('https://api.telegram.org/bot'+s.token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:s.chat,...body}),signal:AbortSignal.timeout(12000)});}catch{throw Error('Connessione Telegram non riuscita')}
 let d;try{d=await r.json()}catch{throw Error('Risposta Telegram non valida')}
 if(!r.ok||!d.ok)throw Error('Telegram HTTP '+r.status);return d;}
 if(photo&&text.length<=1024){try{return await send('sendPhoto',{photo,caption:text})}catch(e){if(e.message!=='Telegram HTTP 400')throw e}}
 return send('sendMessage',{text,link_preview_options:{is_disabled:true}});
}
