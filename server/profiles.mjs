import {lstatSync,realpathSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {stores} from './core.mjs';
function stat(path){try{return lstatSync(path)}catch(e){if(e.code==='ENOENT')return null;throw e}}
export function resetProfile(data,store){
 if(typeof store!=='string'||!Object.hasOwn(stores,store))throw Error('Unknown store');
 const root=resolve(realpathSync(data),'profiles'),info=stat(root);
 if(!info)return false;
 if(!info.isDirectory()||info.isSymbolicLink())throw Error('Invalid profiles directory');
 const target=join(root,store),entry=stat(target);
 if(!entry)return false;
 if(!entry.isDirectory()||entry.isSymbolicLink())throw Error('Invalid profile directory');
 // Chromium uses SingletonLock (a symlink) while its profile is in use.
 // Refuse rather than deleting a potentially live profile, even after an abnormal shutdown.
 if(stat(join(target,'SingletonLock')))throw Error('Profile locked');
 rmSync(target,{recursive:true,force:false});return true;
}
