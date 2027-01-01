import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resetProfile} from './profiles.mjs';
function fixture(t){const root=mkdtempSync(join(tmpdir(),'claimer-reset-'));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'profiles','epic'),{recursive:true});mkdirSync(join(root,'profiles','steam'));writeFileSync(join(root,'profiles','epic','Cookies'),'epic');writeFileSync(join(root,'profiles','steam','Cookies'),'steam');writeFileSync(join(root,'state.db'),'data');return root}
test('reset deletes only selected profile and is idempotent',t=>{const r=fixture(t);assert.equal(resetProfile(r,'epic'),true);assert.equal(existsSync(join(r,'profiles','epic')),false);assert.equal(readFileSync(join(r,'profiles','steam','Cookies'),'utf8'),'steam');assert.equal(readFileSync(join(r,'state.db'),'utf8'),'data');assert.equal(resetProfile(r,'epic'),false)});
test('reject invalid store names and locked profiles',t=>{const r=fixture(t);for(const s of ['../','__proto__','constructor','epic/../steam',null])assert.throws(()=>resetProfile(r,s));symlinkSync('host-123',join(r,'profiles','epic','SingletonLock'));assert.throws(()=>resetProfile(r,'epic'),/locked/);assert.ok(existsSync(join(r,'profiles','epic','Cookies')))});
test('reject symlinked profile and root',t=>{const r=fixture(t);symlinkSync(join(r,'profiles','steam'),join(r,'profiles','prime'));assert.throws(()=>resetProfile(r,'prime'),/Invalid profile/);assert.ok(existsSync(join(r,'profiles','steam','Cookies')));const other=join(r,'other');mkdirSync(other);symlinkSync(join(r,'profiles'),join(other,'profiles'));assert.throws(()=>resetProfile(other,'epic'),/Invalid profiles/)});
