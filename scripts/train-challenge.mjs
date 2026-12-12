#!/usr/bin/env node
/** Offline challenge fitting; the game never imports this module. */
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {generateChallenge,CHALLENGE_SEED} from '../src/challenge.mjs';
import {encodeChallenge,CHALLENGE_FORMAT,CHALLENGE_FEATURES} from '../src/challenge-policy.mjs';
import {rng32,sha,teacherDistances,scoreRows} from './train.mjs';
export const CHALLENGE_SPLIT=Object.freeze({train:128,dev:32,test:64});
export const OPT_SEED=0x13bada55;
const ns=Object.keys(CHALLENGE_SPLIT);
export function rawWallKey(m){return m.width+'x'+m.height+':'+Array.from(m.walls).join('');}
export function symmetryWallKey(m){
  const W=m.width;if(W!==m.height)throw new TypeError('Square map required for D4 equivalence');
  const variants=[];
  for(let mirror=0;mirror<2;mirror++)for(let r=0;r<4;r++){
    const bits=Array(W*W);
    for(let p=0;p<bits.length;p++){
      let x=p%W,y=Math.floor(p/W);if(mirror)x=W-1-x;
      for(let i=0;i<r;i++)[x,y]=[W-1-y,x];
      bits[y*W+x]=m.walls[p];
    }
    variants.push(bits.join(''));
  }
  return W+'x'+W+':'+variants.sort()[0];
}
export function ids(m){const raw=rawWallKey(m);return {wallSha256:sha(raw),canonicalWallSha256:sha(symmetryWallKey(m)),taskSha256:sha(raw+':'+[m.start,m.cheese,m.exit].join(','))};}
export function getChallengeSplits(names=ns){
  if(names.some((x,i)=>x!==ns[i]))throw Error('Splits must be a prefix of train,dev,test');
  const seen=new Set([symmetryWallKey(generateChallenge(CHALLENGE_SEED))]),sets={},skipped={};
  for(const name of names){
    let i=0,dups=0;const rows=[];
    while(rows.length<CHALLENGE_SPLIT[name]){
      if(i>100000)throw Error('Exhausted unique challenge candidates');
      const seed='challenge-'+name+'-'+i++,maze=generateChallenge(seed),k=symmetryWallKey(maze);
      if(seen.has(k)){dups++;continue;}
      seen.add(k);rows.push({seed,maze,...ids(maze)});
    }
    sets[name]=rows;skipped[name]=dups;
  }
  return {sets,skipped};
}
export function challengeRows(records){
  const out=[];
  for(const {maze:m} of records)for(const target of [m.exit,m.cheese]){
    const d=teacherDistances(m,target),{features,next}=encodeChallenge(m,target);
    for(let p=0;p<d.length;p++){
      if(d[p]<=0)continue;const xs=[],opt=[];
      for(let a=0;a<4;a++){const q=next[p*4+a];if(q<0)continue;xs.push(features[q]);opt.push(d[q]===d[p]-1);}
      out.push({xs,opt});
    }
  }return out;
}
export function initialChallengeWeights(){
  const r=rng32(OPT_SEED);return CHALLENGE_FEATURES.map(()=>.02*(2*r()-1));
}
function grad(w,row,g){
  const {xs,opt}=row,logits=xs.map(x=>{let v=0;for(let j=0;j<w.length;j++)v+=w[j]*x[j];return v;});
  const mx=Math.max(...logits),e=logits.map(z=>Math.exp(z-mx));let total=0,ok=0;
  for(let a=0;a<e.length;a++){total+=e[a];if(opt[a])ok+=e[a];}
  for(let a=0;a<e.length;a++){const v=e[a]/total-(opt[a]?e[a]/ok:0);for(let k=0;k<w.length;k++)g[k]+=v*xs[a][k];}
}
export function fitChallenge(){
  // Deliberately generate no test data. Featured topology's key is excluded but
  // its actions, path distances and outcomes have no role in fitting/selection.
  const {sets,skipped}=getChallengeSplits(['train','dev']),tr=challengeRows(sets.train),dev=challengeRows(sets.dev);
  const w=Float64Array.from(initialChallengeWeights()),rng=rng32(OPT_SEED^0x3da29377);
  const m=new Float64Array(w.length),v=new Float64Array(w.length),order=tr.map((_,i)=>i);
  const batch=128,epochs=40,lr=.03,l2=.00003;let t=0,best=[],bestLoss=Infinity,bestEpoch=0;const history=[];
  for(let epoch=1;epoch<=epochs;epoch++){
    for(let i=order.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    for(let start=0;start<order.length;start+=batch){
      const n=Math.min(batch,order.length-start),g=new Float64Array(w.length);
      for(let j=0;j<n;j++)grad(w,tr[order[start+j]],g);
      t++;const ac=1-.9**t,bc=1-.999**t;
      for(let k=0;k<w.length;k++){const gg=g[k]/n+l2*w[k];m[k]=.9*m[k]+.1*gg;v[k]=.999*v[k]+.001*gg*gg;
        w[k]-=lr*(m[k]/ac)/(Math.sqrt(v[k]/bc)+1e-8);}
    }
    if(epoch%4===0){const res=scoreRows(w,dev);history.push({epoch,devOptimal:res.optimalActions,devTotal:res.states,devNLL:+res.meanLoss.toFixed(10)});
      if(res.meanLoss<bestLoss){bestLoss=res.meanLoss;best=Array.from(w,x=>+x.toFixed(10));bestEpoch=epoch;}}
  }
  return {format:CHALLENGE_FORMAT,gridSize:13,features:[...CHALLENGE_FEATURES],weights:best,
    training:{teacher:'offline BFS shortest-path imitation; negative log of probability mass on any optimal legal move',
      fitted:'11 shared linear readout weights on fixed multiscale graph diffusion and static features; goal selection and legal mask are rules',
      epochs,batchSize:batch,learningRate:lr,l2,optimizer:'Adam',seed:OPT_SEED,select:'lowest development NLL every four epochs; first minimum',
      selectedEpoch:bestEpoch,trainBoards:sets.train.length,devBoards:sets.dev.length,trainStates:tr.length,devStates:dev.length,skippedDuplicateD4:skipped,history}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const i=process.argv.indexOf('--out'),out=i<0?fileURLToPath(new URL('../assets/challenge-model.json',import.meta.url)):process.argv[i+1];
  if(!out)throw Error('Missing --out path');const x=fitChallenge(),s=JSON.stringify(x,null,2)+'\n';
  await writeFile(out,s);console.log('challenge sha256 '+sha(s)+'; selection '+JSON.stringify(x.training.history.find(r=>r.epoch===x.training.selectedEpoch)));
}
