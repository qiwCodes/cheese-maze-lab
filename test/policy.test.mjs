import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPolicy,loadPolicy,activeTarget,FEATURE_NAMES} from '../src/policy.mjs';
import {createState,demoMaze,generateMaze,legalActions,step} from '../src/maze.mjs';
import {getSplits,trainModel,sha,shortestForMode,fingerprint} from '../scripts/train.mjs';
import {episode} from '../scripts/evaluate.mjs';
const bytes=await readFile(new URL('../assets/model.json',import.meta.url));
const model=JSON.parse(bytes),digest=sha(bytes);
const report=JSON.parse(await readFile(new URL('../docs/benchmark.json',import.meta.url)));
test('load packaged, finite, declared weights; reject incompatible or malformed input',()=>{
  for(const bad of [null,{}, {...model,format:'v0'}, {...model,features:[...FEATURE_NAMES].reverse()},
    {...model,weights:[]},{...model,weights:[NaN,...model.weights.slice(1)]},{...model,gridSize:9}])
    assert.throws(()=>createPolicy(bad),/incompatible/);
  assert.equal(model.weights.length,11);const p=createPolicy(model);
  const m=demoMaze(),s=createState(m,'exit');const v=p.scores(s);
  assert.equal(v.length,4);
  for(let a=0;a<4;a++)if(legalActions(s).includes(a))assert.ok(Number.isFinite(v[a]));else assert.equal(v[a],-Infinity);
  assert.equal(p.decide({...s,done:true}),null);
  const walls=Array(49).fill(1);for(const i of [8,24,40])walls[i]=0;
  const isolated={width:7,height:7,walls,start:8,cheese:24,exit:40};
  assert.equal(p.decide(createState(isolated,'exit')),null);
});
test('objective-conditioned learned actions, pickup transition, and real 4/8 fixture',()=>{
  const m=demoMaze(),p=createPolicy(model);let a=createState(m,'exit'),b=createState(m,'cheese');
  assert.equal(activeTarget(a),m.exit);assert.equal(activeTarget(b),m.cheese);
  assert.equal(p.decide(a),1);assert.equal(p.decide(b),2);
  for(let i=0;i<4;i++) b=step(b,p.decide(b));
  assert.equal(b.position,m.cheese);assert.equal(b.hasCheese,true);assert.equal(activeTarget(b),m.exit);
  for(const [mode,count,route] of [['exit',4,'RRRR'],['cheese',8,'DDRRRRUU']]){
    const run=episode(m,mode,p);assert.ok(run.success);assert.equal(run.steps,count);assert.equal(run.actions,route);
    assert.equal(run.steps,shortestForMode(m,mode));assert.equal(report.fixture[mode].actions,run.actions);
  }
  // Same runtime code, no different fallback: head removed -> tie order -> cheese fails.
  const zero=createPolicy({...model,weights:model.weights.map(()=>0)});
  assert.equal(episode(m,'cheese',zero).success,false);
});
test('network loader requests packaged JSON and fails closed on server error/bad model',async t=>{
  let url,bad=false;const fetch=t.mock.method(globalThis,'fetch',async input=>{
    url=String(input);return bad?new Response('',{status:404}):Response.json(model);
  });
  const p=await loadPolicy();assert.ok(url.endsWith('/assets/model.json'));assert.equal(p.decide(createState(demoMaze())),1);
  bad=true;await assert.rejects(loadPolicy(),/HTTP 404/);
  fetch.mock.mockImplementation(async()=>Response.json({}));
  await assert.rejects(loadPolicy(),/incompatible/);
});
test('serialized checkpoint is byte-reproducible when trained twice from seed',()=>{
  const once=JSON.stringify(trainModel(),null,2)+'\n';
  const twice=JSON.stringify(trainModel(),null,2)+'\n';
  assert.equal(sha(once),digest);assert.equal(sha(twice),digest);assert.equal(report.modelSha256,digest);
});
test('frozen experiment has no wall-pattern leak or duplicate fixture; manifest is replayable',()=>{
  const {sets,skipped}=getSplits(),all=new Set([fingerprint(demoMaze())]);
  for(const name of ['train','dev','test']){
    assert.equal(sets[name].length,{train:64,dev:16,test:64}[name]);
    assert.deepEqual(sets[name].map(({seed,wallSha256,taskSha256})=>({seed,wallSha256,taskSha256})),report.seedManifest[name]);
    for(const {seed,maze} of sets[name]){const f=fingerprint(maze);assert.equal(f,fingerprint(generateMaze(seed)));assert.ok(!all.has(f));all.add(f);}
  }
  assert.deepEqual(skipped,report.protocol.duplicateSeedsSkipped);assert.equal(report.testEpisodes.length,128);
  // Regenerate every learned trajectory from the packaged weights, including any failures.
  const p=createPolicy(model);for(const e of report.testEpisodes){
    const run=episode(generateMaze(e.seed),e.mode,p);assert.equal(run.steps,e.learnedSteps);assert.equal(run.success,e.success);
  }
});
