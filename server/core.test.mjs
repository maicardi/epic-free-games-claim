import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticated,normalizeFrequency,epicOffers} from './core.mjs';
test('authentication rejects missing and invalid credentials',()=>{assert.equal(authenticated(undefined,'secret'),false);assert.equal(authenticated('Basic '+Buffer.from('admin:wrong').toString('base64'),'secret'),false);assert.equal(authenticated('Basic '+Buffer.from('admin:secret').toString('base64'),'secret'),true)});
test('frequency validates',()=>{assert.equal(normalizeFrequency('6'),6);assert.throws(()=>normalizeFrequency(0))});
test('only active zero-price epic promotions',()=>{const p={discountSetting:{discountPercentage:0},startDate:'2026-01-01',endDate:'2028-01-01'};const e={id:'a',title:'Game',promotions:{promotionalOffers:[{promotionalOffers:[p]}]},price:{totalPrice:{discountPrice:0}}};assert.equal(epicOffers({data:{Catalog:{searchStore:{elements:[e,{...e,id:'b',price:{totalPrice:{discountPrice:1}}}]}}}},Date.parse('2027-01-01')).length,1)});
