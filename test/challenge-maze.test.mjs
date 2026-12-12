import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {generateChallenge,CHALLENGE_SEED,challengeTopology} from '../src/challenge.mjs';
import {createState,legalActions,step,demoMaze} from '../src/maze.mjs';

// Independent geometry check; the browser policy never imports this search.
function distances(m,start){
  const dist=new Map([[start,0]]), queue=[start];
  for(const p of queue){
    for(const d of [-m.width,1,m.width,-1]){
      const q=p+d;if(m.walls[q]!==0||dist.has(q))continue;
      dist.set(q,dist.get(p)+1);queue.push(q);
    }
  }
  return dist;
}
test('a 6×6 room tree gains exactly three loops, stays sealed and connected, and repeats by seed',()=>{
  const distinct=new Set();
  for(let seed=0;seed<200;seed++){
    const m=generateChallenge(seed);assert.deepEqual(m,generateChallenge(String(seed)));assert.equal(m.width,13);assert.equal(m.height,13);assert.equal(m.walls.length,169);
    assert.equal(new Set([m.start,m.cheese,m.exit]).size,3);
    const degree=[];for(let p=0;p<169;p++){
      const x=p%13,y=Math.floor(p/13),wall=m.walls[p];assert(wall===0||wall===1);
      if(x===0||y===0||x===12||y===12)assert.equal(wall,1);
      if(x%2&&y%2)assert.equal(wall,0);
      if(!wall)degree.push([-13,1,13,-1].filter(d=>!m.walls[p+d]).length);
    }
    assert.equal(degree.length,74);assert.equal(degree.reduce((n,d)=>n+d,0)/2,76);
    assert.deepEqual(challengeTopology(m),{ends:degree.filter(d=>d===1).length,junctions:degree.filter(d=>d>=3).length,cycles:3});
    const seen=distances(m,m.start);assert.equal(seen.size,74);assert(seen.has(m.cheese)&&seen.has(m.exit));distinct.add(m.walls.join(''));
  }
  assert.equal(distinct.size,200);
});
test('featured room is pinned by topology and distance before learned evaluation',()=>{
  assert.equal(CHALLENGE_SEED,'moss-134');const m=generateChallenge();assert.deepEqual(m,generateChallenge(CHALLENGE_SEED));
  assert.equal(createHash('sha256').update(Uint8Array.from(m.walls)).digest('hex'),'90eac2b38788e8223c0c6ed679a7af5cd6fa4da392186351967c7beb77e97e56');
  assert.deepEqual([m.start,m.cheese,m.exit],[152,146,22]);assert.deepEqual(challengeTopology(m),{ends:5,junctions:9,cycles:3});
  const exit=distances(m,m.exit),cheese=distances(m,m.cheese);assert.deepEqual([exit.get(m.start),cheese.get(m.start),exit.get(m.cheese)],[22,6,28]);
  for(const [mode,directions,expected] of [['exit',exit,[1]],['cheese',cheese,[3]]]){
    const s=createState(m,mode);assert.deepEqual(legalActions(s).filter(a=>directions.get(step(s,a).position)===directions.get(s.position)-1),expected);
  }
});
test('challenge follows the same pickup and exit rules; demo stays 7×7',()=>{
  const m=generateChallenge();let s=createState(m,'cheese');
  const walkTo=target=>{const d=distances(m,target);while(s.position!==target){const a=legalActions(s).find(a=>d.get(step(s,a).position)===d.get(s.position)-1);assert.notEqual(a,undefined);s=step(s,a);}};
  walkTo(m.exit);assert.equal(s.done,false);assert.equal(s.hasCheese,false);walkTo(m.cheese);assert(s.hasCheese&&!s.done);walkTo(m.exit);assert(s.done);assert.deepEqual(legalActions(s),[]);
  const demo=demoMaze();assert.deepEqual([demo.width,demo.height,demo.start,demo.cheese,demo.exit],[7,7,8,24,12]);
});
