/** 13×13 browser student. No trainer, BFS, path reconstruction or route table.
 * The fixed graph signal is a random-walk convolution at eight scales. Only
 * the eleven coefficients that rank available moves are learned. */
export const CHALLENGE_DEPTHS = Object.freeze([2,4,8,16,32,64,96,192]);
export const CHALLENGE_FEATURES = Object.freeze(['onTarget','geometricProximity','openDegree',...CHALLENGE_DEPTHS.map(k=>'logDiffusion'+k)]);
export const CHALLENGE_FORMAT='cheese-maze/13-diffusion-ranker-v1';
const W=13,N=W*W,D=[[0,-1],[1,0],[0,1],[-1,0]];
function checkBoard(m){
  if(!m||m.width!==W||m.height!==W||m.walls?.length!==N||!Array.from(m.walls).every(x=>x===0||x===1))
    throw new TypeError('Expected a binary 13×13 maze');
  for(const key of ['start','cheese','exit'])if(!Number.isInteger(m[key])||m[key]<0||m[key]>=N||m.walls[m[key]])
    throw new TypeError('Invalid challenge marker: '+key);
}
export function challengeTarget(s){
  if(s.mode!=='exit'&&s.mode!=='cheese')throw new TypeError('Unknown challenge objective');
  return s.mode==='cheese'&&!s.hasCheese?s.maze.cheese:s.maze.exit;
}
export function encodeChallenge(maze,target){
  checkBoard(maze);
  if(!Number.isInteger(target)||target<0||target>=N||maze.walls[target])throw new TypeError('Invalid challenge target');
  const open=[],next=new Int16Array(N*4).fill(-1),degree=new Uint8Array(N);
  const features=Array.from({length:N},()=>new Float64Array(CHALLENGE_FEATURES.length));
  const tx=target%W,ty=Math.floor(target/W);
  for(let i=0;i<N;i++){
    if(maze.walls[i])continue;open.push(i);
    const x=i%W,y=Math.floor(i/W);
    for(let a=0;a<4;a++){const xx=x+D[a][0],yy=y+D[a][1],j=yy*W+xx;
      if(xx>=0&&xx<W&&yy>=0&&yy<W&&!maze.walls[j]){next[i*4+a]=j;degree[i]++;}}
    features[i][0]=+(i===target);features[i][1]=1-(Math.abs(x-tx)+Math.abs(y-ty))/(2*W-2);features[i][2]=degree[i]/4;
  }
  let old=new Float64Array(N),cur=new Float64Array(N),layer=0;old[target]=1;
  for(let t=1;t<=CHALLENGE_DEPTHS.at(-1);t++){
    for(const i of open){let mass=old[i];for(let a=0;a<4;a++){const j=next[i*4+a];if(j>=0)mass+=old[j];}
      cur[i]=mass/(1+degree[i]);}
    [cur,old]=[old,cur];
    if(t===CHALLENGE_DEPTHS[layer]){
      for(const i of open)features[i][3+layer]=Math.log1p(1e40*old[i])/9;
      layer++;
    }
  }
  return {next,features};
}
export function createChallengePolicy(m){
  if(!m||m.format!==CHALLENGE_FORMAT||m.gridSize!==W||!Array.isArray(m.features)||m.features.length!==CHALLENGE_FEATURES.length||
    m.features.some((x,i)=>x!==CHALLENGE_FEATURES[i])||!Array.isArray(m.weights)||m.weights.length!==CHALLENGE_FEATURES.length||
    !m.weights.every(v=>Number.isFinite(v)&&Math.abs(v)<1e5))throw new TypeError('Invalid or incompatible challenge model');
  const weights=Float64Array.from(m.weights);
  // Only two target fields per immutable maze, shared across mouse positions.
  const perBoard=new WeakMap();
  function field(maze,target){
    let targets=perBoard.get(maze);if(!targets){targets=new Map();perBoard.set(maze,targets);}
    if(!targets.has(target)){const enc=encodeChallenge(maze,target);
      const value=enc.features.map(row=>row.reduce((s,x,i)=>s+x*weights[i],0));
      targets.set(target,{next:enc.next,value});}
    return targets.get(target);
  }
  function scores(s){
    if(!s||!s.maze||!Number.isInteger(s.position)||s.position<0||s.position>=N)throw new TypeError('Invalid challenge mouse state');
    const result=[-Infinity,-Infinity,-Infinity,-Infinity];if(s.done)return result;
    const {next,value}=field(s.maze,challengeTarget(s));
    for(let a=0;a<4;a++){const j=next[s.position*4+a];if(j>=0)result[a]=value[j];}
    return result;
  }
  return {scores,decide(s){const v=scores(s);let best=null;
    for(let a=0;a<4;a++)if(Number.isFinite(v[a])&&(best===null||v[a]>v[best]))best=a;
    return best;}};
}
export async function loadChallengePolicy(url=new URL('../assets/challenge-model.json',import.meta.url)){
  const res=await fetch(url);if(!res.ok)throw new Error('Could not load challenge policy (HTTP '+res.status+')');
  return createChallengePolicy(await res.json());
}
