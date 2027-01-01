import {readFileSync} from 'node:fs';
export const languages=['it','en','fr','de','es','pt'];
const dictionaries=Object.fromEntries(languages.map(l=>[l,JSON.parse(readFileSync(new URL('./locales/'+l+'.json',import.meta.url),'utf8'))]));
export function language(value,fallback='en'){return languages.includes(value)?value:fallback}
export function translate(lang,key,vars={}){const d=dictionaries[language(lang)];return (d[key]??dictionaries.en[key]??key).replace(/\{(\w+)\}/g,(m,k)=>Object.hasOwn(vars,k)?String(vars[k]):m)}
export function detailText(lang,value){const s=String(value??'');if(!s)return s;const count=s.match(/^(\d+) offerte rilevate$/);if(count)return translate(lang,'{n} offerte rilevate',{n:count[1]});return translate(lang,s)}
