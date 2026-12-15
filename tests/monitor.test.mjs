import test from 'node:test';
import assert from 'node:assert/strict';
import {monitor} from '../netlify/lib/monitor.mjs';
const a={sport:'Tennis',date:'2026-11-13',odd:2,stake:1,match:'A – B',market:'A',won:true,prob:.6,mkt:.5};
test('Rendements, doublon signalé sans suppression et repli',()=>{
 const r=monitor([a,{...a,date:'2026-11-14',won:false,stake:3}]);
 assert.equal(r.flags.length,1);assert.equal(r.all.roi,-50);assert.equal(r.all.flat,0);assert.equal(r.all.drop,3);assert.equal(r.all.brier,.26);assert.equal(r.all.market,.25);
});
test('Version prospective isolée des anciennes lignes et des cotes manquantes',()=>{
 const x={...a,sport:'NBA',version:'v1',single:true,beforeStart:true,realPrice:true};
 const m=monitor([a,x,{...x,realPrice:false},{...x,beforeStart:false},{...a,odd:null}]);
 assert.equal(m.segments.length,2);assert.equal(m.versions[0].n,1);assert.equal(m.invalid,1);assert.equal(m.unversioned,1);
 assert.equal(monitor([]).all.roi,null)
});
