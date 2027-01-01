import {build} from 'esbuild';
await build({entryPoints:['browser-entry.ts'],bundle:true,format:'iife',platform:'browser',target:'chrome120',outfile:'browser-bundle.js',logLevel:'info'});
