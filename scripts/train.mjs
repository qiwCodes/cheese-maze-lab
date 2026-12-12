#!/usr/bin/env node
/** Offline-only BFS supervision and deterministic optimization. Not imported by the app. */
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {demoMaze,generateMaze} from '../src/maze.mjs';
import {encodeBoard,FEATURE_NAMES,MODEL_TYPE} from '../src/policy.mjs';

export const SPLIT=Object.freeze({train:[1001,64],dev:[100001,16],test:[200001,64]});
export const TRAIN_SEED=0xC0FFEE;
export const sha=s=>createHash('sha256').update(s).digest('hex');
export function fingerprint(m){return m.width+'x'+m.height+':'+Array.from(m.walls,v=>+!!v).join('');}
export function rng32(seed) {
  let x=seed>>>0;
  return ()=>{ x=(x+0x6d2b79f5)>>>0; let t=Math.imul(x^(x>>>15),x|1);t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296;};
}
// Raw wall-layout identity is stricter than matching full (walls,start,cheese,exit).
// Identical markers on two different wall patterns are not duplicates. D4 rotations
// and reflections are NOT collapsed. No path labels or policy outputs define splits.
export function getSplits(names=['train','dev','test']) {
  const seen=new Set([fingerprint(demoMaze())]),sets={},skipped={};
  for(const name of names) {
    const [start,n]=SPLIT[name]; const rows=[]; let seed=start,duplicates=0;
    while(rows.length<n) {
      if(seed-start>50000) throw Error('Not enough distinct wall layouts for '+name);
      const maze=generateMaze(seed), key=fingerprint(maze);
      if(seen.has(key))duplicates++;
      else {seen.add(key);rows.push({seed,maze,wallSha256:sha(key),taskSha256:sha(key+':'+[maze.start,maze.cheese,maze.exit].join(','))});}
      seed++;
    }
    sets[name]=rows;skipped[name]=duplicates;
  }
  return {sets,skipped};
}
const DIRS=[[0,-1],[1,0],[0,1],[-1,0]];
function neighbors(m,i) {
  const x=i%m.width,y=Math.floor(i/m.width);
  return DIRS.map(([dx,dy])=>{const xx=x+dx,yy=y+dy,p=yy*m.width+xx;return xx<0||xx>=m.width||yy<0||yy>=m.height||m.walls[p]?-1:p;});
}
export function teacherDistances(m,target) {
  const n=m.width*m.height,d=new Int16Array(n).fill(-1),q=[target];d[target]=0;
  for(let head=0;head<q.length;head++){
    const p=q[head];
    for(const j of neighbors(m,p)) if(j>=0&&d[j]<0){d[j]=d[p]+1;q.push(j);}
  }
  return d;
}
export function shortestForMode(m,mode) {
  const toExit=teacherDistances(m,m.exit);
  if(mode==='exit')return toExit[m.start];
  const a=teacherDistances(m,m.cheese)[m.start],b=toExit[m.cheese];
  return a<0||b<0 ? -1 : a+b;
}
export function makeRows(rows) {
  const out=[];
  for(const {maze:m} of rows)for(const target of [m.exit,m.cheese]){
    const d=teacherDistances(m,target),{next,features}=encodeBoard(m,target);
    for(let p=0;p<d.length;p++){
      if(d[p]<=0)continue;
      const xs=[],opt=[];
      for(let a=0;a<4;a++){const j=next[p*4+a];if(j<0)continue;xs.push(features[j]);opt.push(d[j]===d[p]-1);}
      out.push({xs,opt});
    }
  }
  return out;
}
function dot(w,x){let s=0;for(let i=0;i<w.length;i++)s+=w[i]*x[i];return s;}
function rowLoss(w,row,g) {
  const {xs,opt}=row,z=xs.map(x=>dot(w,x)); let best=0;
  for(let a=1;a<z.length;a++)if(z[a]>z[best])best=a;
  const e=z.map(v=>Math.exp(v-z[best]));
  let sum=0,good=0;
  for(let a=0;a<e.length;a++){sum+=e[a];if(opt[a])good+=e[a];}
  if(g)for(let a=0;a<e.length;a++){
    const dl=e[a]/sum-(opt[a]?e[a]/good:0),x=xs[a];
    for(let j=0;j<w.length;j++)g[j]+=dl*x[j];
  }
  return {loss:Math.log(sum/good),correct:Number(opt[best])};
}
export function scoreRows(w,rows){let loss=0,correct=0;for(const r of rows){const v=rowLoss(w,r);loss+=v.loss;correct+=v.correct;}return {states:rows.length,optimalActions:correct,meanLoss:loss/rows.length};}
function six(x){return Number(x.toFixed(8));}
export function trainModel(){
  // ONLY train and dev are generated here. Test and demo rollouts never choose a model.
  const {sets,skipped}=getSplits(['train','dev']),tr=makeRows(sets.train),dev=makeRows(sets.dev);
  const rng=rng32(TRAIN_SEED),w=Float64Array.from(FEATURE_NAMES,()=>.02*(2*rng()-1));
  const firstMoment=new Float64Array(w.length),secondMoment=new Float64Array(w.length),order=tr.map((_,i)=>i);
  const batchSize=64,epochs=48,lr=.035,lambda=.00005;
  let t=0,best,bestLoss=Infinity,selectedEpoch=0; const history=[];
  for(let epoch=1;epoch<=epochs;epoch++){
    for(let i=order.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    for(let start=0;start<order.length;start+=batchSize){
      const count=Math.min(batchSize,order.length-start),g=new Float64Array(w.length);
      for(let j=0;j<count;j++)rowLoss(w,tr[order[start+j]],g);
      t++;
      for(let k=0;k<w.length;k++){const gg=g[k]/count+lambda*w[k];
        firstMoment[k]=.9*firstMoment[k]+.1*gg;secondMoment[k]=.999*secondMoment[k]+.001*gg*gg;
        w[k]-=lr*(firstMoment[k]/(1-.9**t))/(Math.sqrt(secondMoment[k]/(1-.999**t))+1e-8);}
    }
    if(epoch%4===0){const d=scoreRows(w,dev);history.push({epoch,devLoss:six(d.meanLoss),optimal:d.optimalActions,total:d.states});
      if(d.meanLoss<bestLoss){bestLoss=d.meanLoss;best=Array.from(w,v=>Number(v.toFixed(10)));selectedEpoch=epoch;}}
  }
  return {format:MODEL_TYPE,gridSize:7,features:[...FEATURE_NAMES],weights:best,
    training:{teacher:'offline BFS; minimize negative log probability mass on any optimal legal move',
      encoding:'fixed 48-layer neighbor-average graph convolutions; one-hot active target, full walls, mouse position selects 4 candidate cells',
      fitted:'11 shared linear utility weights; objective flag and inventory select cheese or exit input, no learned subgoal selection',
      seed:TRAIN_SEED,epochs,batchSize,learningRate:lr,l2:lambda,optimizer:'Adam',select:'lowest development optimal-action NLL every 4 epochs; first minimum',
      selectedEpoch,trainBoards:sets.train.length,devBoards:sets.dev.length,trainStates:tr.length,devStates:dev.length,
      skippedDuplicateWallMasks:skipped,history}};
}
const isMain=process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href;
if(isMain) {
  const flag=process.argv.indexOf('--out');
  const out=flag<0?fileURLToPath(new URL('../assets/model.json',import.meta.url)):process.argv[flag+1];
  if(!out) throw TypeError('Missing path for --out');
  const model=trainModel(),text=JSON.stringify(model,null,2)+'\n';
  await writeFile(out,text); console.log('model sha256 '+sha(text)+'; train/dev '+model.training.trainStates+'/'+model.training.devStates+' states; selected epoch '+model.training.selectedEpoch);
}
