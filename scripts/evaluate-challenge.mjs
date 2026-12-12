#!/usr/bin/env node
/** Frozen evaluation only. None of these baselines or labels are loaded by the UI. */
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {generateChallenge,CHALLENGE_SEED,challengeTopology} from '../src/challenge.mjs';
import {createState,legalActions,step} from '../src/maze.mjs';
import {createChallengePolicy,challengeTarget} from '../src/challenge-policy.mjs';
import {CHALLENGE_SPLIT,OPT_SEED,ids,getChallengeSplits,challengeRows,initialChallengeWeights} from './train-challenge.mjs';
import {teacherDistances,shortestForMode,rng32,scoreRows,sha} from './train.mjs';
const modes=['exit','cheese'],names=['learned','bfsOracle','uniformLegalRandom','untrainedSameArchitecture'],root=new URL('../',import.meta.url);
export const CHALLENGE_CAP=338;
function getOracle(m){
  const maps=new Map([m.exit,m.cheese].map(t=>[t,teacherDistances(m,t)]));
  return {decide(s){const d=maps.get(challengeTarget(s));let best=null,low=Infinity;
    for(const a of legalActions(s)){const n=step(s,a).position;if(d[n]>=0&&d[n]<low){best=a;low=d[n];}}return best;}};
}
function getRandom(seed,mode){
  let hash=2166136261;for(const ch of seed+':'+mode+':uniform')hash=Math.imul(hash^ch.charCodeAt(0),16777619)>>>0;
  const rng=rng32(hash);return {decide(s){const choices=legalActions(s);return choices.length?choices[Math.floor(rng()*choices.length)]:null;}};
}
export function challengeEpisode(m,mode,p){
  let s=createState(m,mode),status='budget',firstCheeseStep=null,firstRepeatStep=null,actions='';
  const positions=[s.position],seen=new Set();
  while(!s.done&&s.steps<CHALLENGE_CAP){
    const k=s.position+':'+Number(s.hasCheese);if(firstRepeatStep===null&&seen.has(k))firstRepeatStep=s.steps;seen.add(k);
    const a=p.decide(s);if(a===null){status='no-action';break;}if(!legalActions(s).includes(a)){status='illegal-action';break;}
    const last=s;s=step(s,a);actions+='URDL'[a];positions.push(s.position);
    if(!last.hasCheese&&s.hasCheese)firstCheeseStep=s.steps;
  }
  const success=s.done&&s.position===m.exit&&(mode==='exit'||s.hasCheese);
  if(success)status='success';else if(s.done)status='terminal-without-objective';
  return {success,steps:s.steps,status,firstCheeseStep,firstRepeatStep,actions,positions};
}
const round=n=>Number(n.toFixed(9));
function summary(rows){
  const successes=rows.filter(x=>x.run.success),fails=rows.filter(x=>!x.run.success);
  return {episodes:rows.length,successes:successes.length,failures:fails.length,
    optimalLengthSuccesses:successes.filter(x=>x.run.steps===x.optimal).length,
    meanSuccessfulSteps:successes.length?round(successes.reduce((a,x)=>a+x.run.steps,0)/successes.length):null,
    meanExcessMovesOnSuccess:successes.length?round(successes.reduce((a,x)=>a+x.run.steps-x.optimal,0)/successes.length):null,
    failedCases:fails.map(({seed,mode,run})=>({seed,mode,termination:run.status,steps:run.steps,firstRepeatStep:run.firstRepeatStep}))};
}
function imitation(weights,records){
  const x=[],c=[];
  for(const row of records){const all=challengeRows([row]),n=(row.maze.walls.filter(v=>!v).length-1);
    if(all.length!==2*n)throw Error('Expected connected generator');x.push(...all.slice(0,n));c.push(...all.slice(n));}
  function metric(rows){const r=scoreRows(weights,rows);return {states:r.states,optimal:r.optimalActions,nonoptimal:r.states-r.optimalActions,optimalRate:round(r.optimalActions/r.states),meanOptimalMassNLL:round(r.meanLoss)};}
  return {all:metric([...x,...c]),exitTarget:metric(x),cheeseTarget:metric(c)};
}
export async function evaluateChallenge(){
  const bytes=await readFile(new URL('assets/challenge-model.json',root)),model=JSON.parse(bytes),p=createChallengePolicy(model);
  const initial=createChallengePolicy({...model,weights:initialChallengeWeights()}),{sets,skipped}=getChallengeSplits();
  const featuredMaze=generateChallenge(CHALLENGE_SEED),marked=new Set([ids(featuredMaze).canonicalWallSha256]);
  for(const records of Object.values(sets))for(const r of records){
    if(marked.has(r.canonicalWallSha256))throw Error('D4 leakage');marked.add(r.canonicalWallSha256);}
  const runs=Object.fromEntries(names.map(k=>[k,[]])),testEpisodes=[],testNonoptimalActions=[];let changed=0;
  for(const {seed,maze:m} of sets.test){
    const teacher=getOracle(m);
    if(p.decide(createState(m,'exit'))!==p.decide(createState(m,'cheese')))changed++;
    for(const mode of modes){
      const optimal=shortestForMode(m,mode);if(optimal<0)throw Error('Disconnected test maze');
      // Preserve exact dense-state counterexamples (not necessarily visited from the designated start).
      const base=createState(m,mode),target=challengeTarget(base),dist=teacherDistances(m,target);
      for(let position=0;position<dist.length;position++)if(dist[position]>0){
        const state={...base,position},legal=legalActions(state),selected=p.decide(state);
        const best=legal.filter(a=>dist[step(state,a).position]===dist[position]-1);
        if(!best.includes(selected)) { const raw=p.scores(state);testNonoptimalActions.push({seed,activeTarget:mode,position,targetCell:target,
          distanceToTarget:dist[position],selected:'URDL'[selected],optimal:best.map(a=>'URDL'[a]),legalScores:Object.fromEntries(legal.map(a=>['URDL'[a],round(raw[a])]))});}
      }
      const policies=[p,teacher,getRandom(seed,mode),initial],row={seed,mode,optimalSteps:optimal};
      for(let i=0;i<names.length;i++){const name=names[i],run=challengeEpisode(m,mode,policies[i]);
        if(name==='bfsOracle'&&(!run.success||run.steps!==optimal))throw Error('Oracle disagreement: '+seed);
        runs[name].push({seed,mode,optimal,run});row[name]={success:run.success,steps:run.steps,termination:run.status,firstCheeseStep:run.firstCheeseStep};}
      testEpisodes.push(row);
    }
  }
  const episodes={};for(const [k,rows] of Object.entries(runs))
    episodes[k]={all:summary(rows),exit:summary(rows.filter(x=>x.mode==='exit')),cheese:summary(rows.filter(x=>x.mode==='cheese'))};
  const featured={seed:CHALLENGE_SEED,markers:{start:featuredMaze.start,cheese:featuredMaze.cheese,exit:featuredMaze.exit},
    ...ids(featuredMaze),topology:challengeTopology(featuredMaze)};
  for(const mode of modes)featured[mode]={oracleSteps:shortestForMode(featuredMaze,mode),...challengeEpisode(featuredMaze,mode,p)};
  const seedManifest={};for(const [k,records] of Object.entries(sets))seedManifest[k]=records.map(({maze,...rest})=>rest);
  const sourceHashes={};for(const path of ['src/challenge.mjs','src/challenge-policy.mjs','scripts/train-challenge.mjs','scripts/evaluate-challenge.mjs','src/maze.mjs','scripts/train.mjs'])
    sourceHashes[path]=sha(await readFile(new URL(path,root)));
  return {schema:1,environment:process.version,modelSha256:sha(bytes),sourceHashes,
    scope:'13×13 synthetic Growing Tree mazes, 75% newest/25% random selection, three partial-braid edges. Results apply only to this generator and fixed split.',
    architecture:'11 fitted linear utility weights: on-target, geometric proximity, local open degree and 8 scales of fixed neighbor/self averaging. Given full wall layout, position, and active target. Target/inventory rule and legal mask are programmed; no runtime BFS or route lookup.',
    protocol:{split:CHALLENGE_SPLIT,candidateSeeds:'challenge-{train|dev|test}-i, i ascending from 0 within each split; train, then dev, then test',
      symmetryRule:'SHA256 of 13x13: then lexicographically smallest row-major ASCII wall bits over all 8 rotations/reflections, markers ignored. Exclude full symmetry class of featured seed and all previously allocated classes.',
      rawWallRule:'SHA256 of 13x13: + raw ASCII wall bits. Exact task appends :start,cheese,exit (decimal index markers) before hashing.',
      skippedDuplicateD4:skipped,sharedD4Classes:0,uniqueD4ClassesExcludingFeatured:marked.size-1,featuredUsedToFit:false,
      teacher:'BFS supervision offline; all shortest legal moves count equally as correct',optimizer:'Adam',initialSeed:OPT_SEED,
      select:model.training.select,selectedEpoch:model.training.selectedEpoch,episodeCap:CHALLENGE_CAP,
      controls:'Same starts, objective, cap for every policy. Uniform random draws one legal move per step with deterministic FNV1a seed of seed:mode:uniform. Untrained is the exact original initializer with the same encoder/mask. BFS is an offline ceiling.',
      errors:'Keep all cases; step-capped episodes fail rather than being discarded. Successful but longer trajectories are not counted as optimal. meanOptimalMassNLL is negative log probability assigned to the entire set of shortest legal actions.'},
    featured,actionImitation:Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,imitation(model.weights,v)])),
    pairedStarts:{testBoards:sets.test.length,changedFirstMoveWhenGoalChanged:changed},episodes,testEpisodes,testNonoptimalActions,seedManifest};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const i=process.argv.indexOf('--out'),out=i<0?fileURLToPath(new URL('../docs/challenge-benchmark.json',import.meta.url)):process.argv[i+1];
  if(!out)throw Error('Missing --out path');const r=await evaluateChallenge();
  await writeFile(out,JSON.stringify(r,null,2)+'\n');
  console.log(JSON.stringify({model:r.modelSha256,featured:[r.featured.exit.steps,r.featured.cheese.steps],test:r.actionImitation.test,
    episodes:Object.fromEntries(Object.entries(r.episodes).map(([id,v])=>[id,[v.all.successes,v.all.episodes,v.all.optimalLengthSuccesses]])),firstMoves:r.pairedStarts,skipped:r.protocol.skippedDuplicateD4},null,2));
}
