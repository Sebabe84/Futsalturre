/* node formats.test.js */
'use strict';
const assert=require('node:assert/strict');
const {plan}=require('./formats.js');
const legacy=plan({teams:3,minutes:120,duration:9,gap:2,format:'final',start:600});
assert.deepEqual(legacy.games,Array.from({length:3},()=>[[1,2,'',''],[0,2,'',''],[0,1,'','']]).flat());
assert.deepEqual(legacy.groupTimes,[600,612,624,637,649,661,674,686,698]);
assert.deepEqual(legacy.knockout,[{key:'final',label:'Final',seeds:[1,2],time:711}]);
assert.equal(legacy.end,720);
assert.equal(plan({teams:3,minutes:120,duration:9,gap:2,format:'semis'}).ok,false);
assert.equal(plan({teams:4,minutes:52,duration:9,gap:2,format:'semis'}).minimumMinutes,53);
assert.equal(plan({teams:4,minutes:53,duration:9,gap:2,format:'semis'}).ok,true);
assert.deepEqual(plan({teams:4,minutes:120,duration:9,gap:2,format:'semis'}).knockout.map(x=>[x.key,x.seeds||x.sources]),[['s1',[1,4]],['s2',[2,3]],['final',['s1','s2']]]);
assert.equal(plan({teams:2,minutes:9,duration:9,gap:2,format:'league'}).games.length,1);
assert.equal(plan({teams:2,minutes:8,duration:9,gap:2,format:'league'}).ok,false);
assert.equal(plan({teams:4,minutes:120,duration:9,gap:2,format:'bad'}).ok,false);
assert.equal(plan({teams:4,minutes:Infinity,duration:9,gap:2,format:'league'}).ok,false);

let cases=0,valid=0;
for(let n=2;n<=32;n++) for(let minutes of [15,30,45,60,90,120,150,180,240,360,1440]) for(let d of [1,5,9,12,20,45,180]) for(let gap of [0,1,2,5,15,180]) for(const format of ['league','final','semis']){
  cases++;
  const p=plan({teams:n,minutes,duration:d,gap,format,start:1380});
  const unit=n%2?n:n/2, ko=format==='semis'?3:format==='final'?1:0;
  const min=(unit+ko)*d+(unit+ko-1)*gap;
  if(!p.ok){assert.ok(n<4&&format==='semis'||minutes<min);continue;}
  valid++;
  assert.equal(p.minimumMinutes,min);
  assert.equal(p.games.length%unit,0);
  assert.equal(p.knockout.length,ko);
  const c=Array(n).fill(0);
  for(const [a,b,x,y] of p.games){
    assert.ok(a!==b&&a>=0&&b>=0&&a<n&&b<n&&x===''&&y==='');
    c[a]++;c[b]++;
  }
  assert.ok(c.every(x=>x===p.matchesPerTeam));
  const times=[...p.groupTimes,...p.knockout.map(x=>x.time)];
  assert.equal(times[0],1380);
  assert.ok(times[times.length-1]+d<=1380+minutes);
  assert.ok(times.every((x,i)=>i===0||x-times[i-1]>=d+gap));
  if(times.length>1)assert.equal(times[times.length-1]+d,1380+minutes);
  assert.ok((p.games.length+unit+ko)*d+(p.games.length+unit+ko-1)*gap>minutes);
}
console.log('PASS',cases,'parameter combinations;',valid,'valid balanced schedules.');
