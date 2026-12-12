#!/usr/bin/env node
/** Frozen, read-only benchmark of the packaged checkpoint. BFS and random baselines
 * live in Node tooling only. No test result is passed back to model fitting. */
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createState,demoMaze,legalActions,step} from '../src/maze.mjs';
import {activeTarget,createPolicy,FEATURE_NAMES} from '../src/policy.mjs';
import {SPLIT,TRAIN_SEED,getSplits,rng32,teacherDistances,shortestForMode,makeRows,scoreRows,sha,fingerprint} from './train.mjs';

export const MOVE_CAP=98;
const modes=['exit','cheese'];
const dirNames=['U','R','D','L'];
const tidy=n=>Number(n.toFixed(8));
const root=new URL('../',import.meta.url);
function makeTeacher(m){
  const ds=new Map([m.exit,m.cheese].map(t=>[t,teacherDistances(m,t)]));
  return {decide(s){const d=ds.get(activeTarget(s));let best=null,low=Infinity;
    for(const a of legalActions(s)){const j=step(s,a).position;if(d[j]>=0 && d[j]<low){best=a;low=d[j];}}return best;}};
}
function makeRandom(seed,mode){const rng=rng32(((seed>>>0)^(mode==='exit'?0x1b873593:0x85ebca6b))>>>0);
 return {decide(s){const a=legalActions(s);return a.length?a[Math.floor(rng()*a.length)]:null;}};}
export function episode(maze,mode,policy) {
  let s=createState(maze,mode),reason='budget',cycleAt=null,firstCheeseStep=null;const names=[],positions=[s.position],seen=new Set();
  while(!s.done && s.steps<MOVE_CAP){
    const key=s.position+':'+Number(s.hasCheese);
    if(seen.has(key)&&cycleAt===null)cycleAt=s.steps;seen.add(key);
    const a=policy.decide(s);if(a===null){reason='no-action';break;}
    if(!legalActions(s).includes(a)){reason='illegal-action';break;}
    const prev=s;s=step(s,a);names.push(dirNames[a]);positions.push(s.position);
    if(!prev.hasCheese&&s.hasCheese)firstCheeseStep=s.steps;
  }
  const won=s.done && s.position===maze.exit && (mode==='exit'||s.hasCheese);
  if(won)reason='success';else if(s.done)reason='terminal-without-objective';
  return {success:won,steps:s.steps,reason,firstCheeseStep,firstRepeatedStateStep:cycleAt,actions:names.join(''),positions};
}
function summarize(entries){
  const success=entries.filter(e=>e.run.success),failed=entries.filter(e=>!e.run.success);
  const mean=xs=>xs.length?tidy(xs.reduce((a,b)=>a+b,0)/xs.length):null;
  return {episodes:entries.length,successes:success.length,failures:failed.length,optimalLengthSuccesses:success.filter(e=>e.run.steps===e.optimum).length,
    meanSuccessfulSteps:mean(success.map(x=>x.run.steps)),meanExcessMovesOnSuccess:mean(success.map(e=>e.run.steps-e.optimum)),
    meanStretchOnSuccess:mean(success.map(e=>e.run.steps/e.optimum)),
    failedCases:failed.map(e=>({seed:e.seed,mode:e.mode,reason:e.run.reason,steps:e.run.steps,firstRepeatedStateStep:e.run.firstRepeatedStateStep}))};
}
export async function benchmark(){
  const buf=await readFile(new URL('assets/model.json',root)),model=JSON.parse(buf),p=createPolicy(model);
  const ur=rng32(TRAIN_SEED);const initial=createPolicy({...model,weights:FEATURE_NAMES.map(()=>.02*(2*ur()-1))});
  const {sets,skipped}=getSplits();
  const unique=new Set();
  for(const n of ['train','dev','test'])for(const m of sets[n]){if(unique.has(m.wallSha256))throw Error('Split overlap');unique.add(m.wallSha256);}
  const runs={learned:[],bfsOracle:[],uniformLegalRandom:[],untrainedSameArchitecture:[]};let different=0;
  for(const {seed,maze} of sets.test){
    const bfs=makeTeacher(maze);
    if(p.decide(createState(maze,'exit'))!==p.decide(createState(maze,'cheese')))different++;
    for(const mode of modes){
      const optimum=shortestForMode(maze,mode);
      if(optimum<0)throw Error('Unreachable generated test maze '+seed);
      for(const [method,policy] of [['learned',p],['bfsOracle',bfs],['uniformLegalRandom',makeRandom(seed,mode)],['untrainedSameArchitecture',initial]]){
        const run=episode(maze,mode,policy);
        if(method==='bfsOracle'&&(!run.success||run.steps!==optimum))throw Error('Oracle/report disagreement: '+seed);
        runs[method].push({seed,mode,optimum,run});
      }
    }
  }
  const metrics={};for(const [id,entries] of Object.entries(runs))metrics[id]={all:summarize(entries),exit:summarize(entries.filter(e=>e.mode==='exit')),cheese:summarize(entries.filter(e=>e.mode==='cheese'))};
  const manifest={};for(const [name,rows] of Object.entries(sets))manifest[name]=rows.map(({seed,wallSha256,taskSha256})=>({seed,wallSha256,taskSha256}));
  const acc={};for(const [id,rows] of Object.entries(sets)){const s=scoreRows(model.weights,makeRows(rows));acc[id]={states:s.states,optimal:s.optimalActions,optimalRate:tidy(s.optimalActions/s.states),optimalMassNLL:tidy(s.meanLoss)};}
  const d=demoMaze(),fixture={wallSha256:sha(fingerprint(d)),start:d.start,cheese:d.cheese,exit:d.exit};
  for(const mode of modes){fixture[mode]={oracleSteps:shortestForMode(d,mode),...episode(d,mode,p)};}
  const sourceHashes={};for(const f of ['src/maze.mjs','src/policy.mjs','scripts/train.mjs','scripts/evaluate.mjs'])sourceHashes[f]=sha(await readFile(new URL(f,root)));
  return {schema:1,runWith:process.version,modelSha256:sha(buf),sourceHashes,
    scope:'Simulation only. The model sees the full 7×7 wall map, mouse position, and active target. A legal-action mask is enforced before selection. No real-world data.',
    student:'Fixed multiscale graph-convolution encoder; 11 fitted action-ranking weights. Node BFS is an offline teacher and optimal baseline, not browser inference. Target selection from mode and inventory is a written rule.',
    protocol:{checkpoint:model.training.select,chosenEpoch:model.training.selectedEpoch,trainRandomSeed:TRAIN_SEED,
      allocations:SPLIT,selection:'Ascend integer seeds from each start, train then dev then test. Reject exact wall patterns already used across or within splits; fixture excluded. Wall rotations/reflections are NOT identified as duplicates.',
      predefinedAdjustment:'Requested initial draft 128/32/128 exceeded even the combinatorial ceiling of 286 layouts of this generator (12 possible room links, 2 or 3 closed). Reduced before model fitting or looking at test results.',
      overlapRule:'SHA-256 of width + x + height + : + row-major walls joined as 0 or 1. Exact-task hash appends :start,cheese,exit (decimal row-major indices).',
      duplicateSeedsSkipped:skipped,sharedWallMasks:0,uniqueWallMasksAcrossSplits:unique.size,heldOutBoards:sets.test.length,
      episodesPerBoard:2,moveBudget:MOVE_CAP,tieRule:'First maximal legal score in U,R,D,L order.',
      random:'One finite rollout per board/mode, uniform over legal actions, seeded mulberry32(boardSeed XOR 0x1b873593 for exit or XOR 0x85ebca6b for cheese). Keep all failures; same move budget.',
      untrained:'Same fixed graph encoder and actual deterministic initial random weights before optimization. Never used to select the fitted checkpoint.',
      actionMetric:'For each free cell other than the active target, for each of the two targets, any legal action reducing BFS distance is a correct action; multiple shortest actions are accepted.'},
    fixture,pairedStarts:{count:sets.test.length,changedFirstDecisionWhenObjectiveChanged:different},
    actionImitation:acc,episodes:metrics,
    testEpisodes:runs.learned.map(x=>({seed:x.seed,mode:x.mode,optimalSteps:x.optimum,learnedSteps:x.run.steps,success:x.run.success,termination:x.run.reason,firstCheeseStep:x.run.firstCheeseStep})),
    seedManifest:manifest};
}
const isMain=process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href;
if(isMain){
  const i=process.argv.indexOf('--out'),out=i<0?fileURLToPath(new URL('docs/benchmark.json',root)):process.argv[i+1];
  if(!out)throw TypeError('Missing path for --out');
  const r=await benchmark(); await writeFile(out,JSON.stringify(r,null,2)+'\n');
  console.log(JSON.stringify({model:r.modelSha256,split:r.protocol.allocations,duplicates:r.protocol.duplicateSeedsSkipped,
    fixture:Object.fromEntries(modes.map(m=>[m,[r.fixture[m].steps,r.fixture[m].actions]])),
    generalization:r.actionImitation.test,firstMoveChange:r.pairedStarts,
    episodes:Object.fromEntries(Object.entries(r.episodes).map(([k,v])=>[k,[v.all.successes,v.all.episodes,v.all.optimalLengthSuccesses]]))},null,2));
}
