import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateChallenge,CHALLENGE_SEED} from '../src/challenge.mjs';
import {createState,demoMaze,legalActions,step} from '../src/maze.mjs';
import {loadChallengePolicy,createChallengePolicy,challengeTarget} from '../src/challenge-policy.mjs';
import {fitChallenge,getChallengeSplits,symmetryWallKey,initialChallengeWeights} from '../scripts/train-challenge.mjs';
import {challengeEpisode} from '../scripts/evaluate-challenge.mjs';
import {sha,shortestForMode,teacherDistances} from '../scripts/train.mjs';
const read=n=>readFile(new URL('../'+n,import.meta.url),'utf8');
const bytes=await read('assets/challenge-model.json'),model=JSON.parse(bytes),report=JSON.parse(await read('docs/challenge-benchmark.json'));
test('13×13 masked utilities, terminal/stuck handling and strict model/maze compatibility',async()=>{
  const p=createChallengePolicy(model),m=generateChallenge(),s=createState(m,'exit');
  for(const a of [0,1,2,3])if(legalActions(s).includes(a))assert.ok(Number.isFinite(p.scores(s)[a]));else assert.equal(p.scores(s)[a],-Infinity);
  assert.equal(p.scores(s).length,4);assert.equal(p.decide({...s,done:true}),null);
  const walls=Array(169).fill(1);for(const i of [14,42,154])walls[i]=0;
  assert.equal(p.decide(createState({width:13,height:13,walls,start:14,cheese:42,exit:154})),null);
  assert.throws(()=>p.scores(createState(demoMaze())),/13×13/);
  for(const bad of [null,JSON.parse(await read('assets/model.json')),{...model,weights:[]},{...model,weights:[NaN,...model.weights.slice(1)]},
    {...model,features:[...model.features].reverse()}])assert.throws(()=>createChallengePolicy(bad),/incompatible/);
});
test('actual measured featured actions and goal switch without a route table',()=>{
  const m=generateChallenge(CHALLENGE_SEED),p=createChallengePolicy(model);
  for(const [mode,first,steps] of [['exit',1,22],['cheese',3,34]]){
    const base=createState(m,mode),run=challengeEpisode(m,mode,p);
    assert.equal(p.decide(base),first);assert.equal(run.steps,steps);assert.ok(run.success);assert.equal(steps,shortestForMode(m,mode));
    assert.deepEqual(run.positions,report.featured[mode].positions);assert.equal(run.actions,report.featured[mode].actions);
    assert.equal(run.firstCheeseStep,mode==='cheese'?6:null);
  }
  let s=createState(m,'cheese');assert.equal(challengeTarget(s),m.cheese);
  for(let i=0;i<6;i++)s=step(s,p.decide(s));assert.equal(s.position,m.cheese);assert.equal(challengeTarget(s),m.exit);
  const untrained=createChallengePolicy({...model,weights:initialChallengeWeights()});
  assert.ok(['exit','cheese'].some(mode=>!challengeEpisode(m,mode,untrained).success));
});
test('challenge loader uses its own local file and fails closed on missing/malformed weights',async t=>{
  let url,code=200;const fetch=t.mock.method(globalThis,'fetch',async input=>{url=String(input);return code===200?Response.json(model):new Response('',{status:code});});
  const p=await loadChallengePolicy();assert.ok(url.endsWith('/assets/challenge-model.json'));assert.equal(p.decide(createState(generateChallenge(),'cheese')),3);
  code=404;await assert.rejects(loadChallengePolicy(),/HTTP 404/);fetch.mock.mockImplementation(async()=>Response.json({}));await assert.rejects(loadChallengePolicy(),/incompatible/);
});
test('D4 canonicalization identifies rotations and reflections, and all 224 splits exclude featured geometry',()=>{
  const m=generateChallenge(),k=symmetryWallKey(m);let rows=Array.from({length:13},(_,i)=>m.walls.slice(13*i,13*i+13));
  for(let rot=0;rot<4;rot++){
    for(const form of [rows,rows.map(row=>[...row].reverse())])assert.equal(symmetryWallKey({...m,walls:form.flat()}),k);
    rows=Array.from({length:13},(_,y)=>Array.from({length:13},(_,x)=>rows[12-x][y]));
  }
  const {sets,skipped}=getChallengeSplits(),all=new Set([k]);assert.deepEqual(skipped,report.protocol.skippedDuplicateD4);
  for(const [name,records] of Object.entries(sets)){
    assert.equal(records.length,{train:128,dev:32,test:64}[name]);
    assert.deepEqual(records.map(({maze,...rest})=>rest),report.seedManifest[name]);
    for(const e of records){const key=symmetryWallKey(e.maze);assert.ok(!all.has(key));all.add(key);}
  }
  assert.equal(all.size,225);
});
test('fixed data reproduces the exact shipped 11 weights and model bytes',()=>{
  assert.equal(model.weights.length,11);
  assert.equal(sha(JSON.stringify(fitChallenge(),null,2)+'\n'),sha(bytes));assert.equal(sha(bytes),report.modelSha256);
});
test('all measured test episodes and any individual nonoptimal decisions replay from frozen weights',()=>{
  const p=createChallengePolicy(model);
  assert.equal(report.testEpisodes.length,128);
  for(const e of report.testEpisodes){const learned=challengeEpisode(generateChallenge(e.seed),e.mode,p);
    assert.equal(learned.success,e.learned.success);assert.equal(learned.steps,e.learned.steps);assert.equal(learned.status,e.learned.termination);}
  assert.equal(report.testNonoptimalActions.length,report.actionImitation.test.all.nonoptimal);
  for(const e of report.testNonoptimalActions){
    const m=generateChallenge(e.seed),s={...createState(m,e.activeTarget),position:e.position},d=teacherDistances(m,challengeTarget(s));
    const a=p.decide(s);assert.equal('URDL'[a],e.selected);assert.notEqual(d[step(s,a).position],d[e.position]-1);
  }
});
