const assert=require('node:assert/strict'),g=require('../miniprogram/utils/timeline');
const compact=g.segments();assert.equal(g.height(compact),568);assert.equal(g.toY(420,compact),12);assert.equal(g.toY(1440,compact),556);
for(const center of [420,600,960,1440]){const s=g.segments([],center);for(let m=420;m<=1440;m+=15)assert.ok(Math.abs(g.toMinute(g.toY(m,s),s)-m)<1e-7,'roundtrip '+center+' '+m);for(const fold of s.filter(s=>s.fold))assert.equal(g.toMinute(fold.y+fold.h/2,s,true),null);}
assert.equal(g.toMinute(11,compact,true),null);assert.equal(g.toMinute(557,compact,true),null);
assert.deepEqual(g.proposal('move',{startMin:600,durationMin:30},600,-500),{startMin:0,durationMin:30});
assert.deepEqual(g.proposal('move',{startMin:600,durationMin:30},600,2000),{startMin:1410,durationMin:30});
assert.deepEqual(g.proposal('resize-top',{startMin:600,durationMin:30},600,900),{startMin:615,durationMin:15});
assert.deepEqual(g.proposal('resize-bottom',{startMin:600,durationMin:30},600,-100),{startMin:600,durationMin:15});
const blocks=g.layout([{startMin:600,durationMin:15},{startMin:660,durationMin:30}],compact);assert.equal(blocks[0].height,8);assert.equal(blocks[1].height,16);assert.equal(blocks[0].hitHeight,24);assert.equal(blocks[1].hitHeight,24);
const early=g.segments([{startMin:60,durationMin:30}]);assert.equal(g.toMinute(12,early),60);
const adjacent=g.layout([{startMin:600,durationMin:15},{startMin:615,durationMin:15}],compact);assert.ok(adjacent[0].hitTop+adjacent[0].hitHeight<=adjacent[1].hitTop,'adjacent short blocks keep separate hit regions');
console.log('PASS geometry 07:00/24:00 bounds, early expansion, folded strict drops, inverse zoom mapping, 15-minute snapping, duration limits and 8/16px hit areas');
