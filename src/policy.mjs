/**
 * Browser/Node inference only. The shared readout was fitted to an offline teacher.
 * At runtime the encoder applies fixed linear graph-convolution layers to the
 * one-hot target and full open-cell map: each cell averages its and its neighbours'
 * previous activations. No distance oracle, queue, search or route table is used.
 * A state selects the learned utility of its four adjacent cells (legal mask).
 */
export const GRAPH_DEPTHS = Object.freeze([1, 2, 4, 8, 16, 24, 32, 48]);
export const FEATURE_NAMES = Object.freeze(['onTarget','geometricProximity','openDegree',
  ...GRAPH_DEPTHS.map(k => 'logDiffusion' + k)]);
export const MODEL_TYPE = 'cheese-maze/graph-filter-ranker-v1';
const N = 49;
const DX=[0,1,0,-1], DY=[-1,0,1,0];
const OK = Number.isInteger;
function assertMaze(m) {
  if (!m || m.width!==7 || m.height!==7 || !m.walls || m.walls.length!==N ||
    !Array.from(m.walls).every(v=>v===0 || v===1 || typeof v==='boolean'))
    throw new TypeError('Expected a 7×7 binary wall grid');
  for(const key of ['start','cheese','exit']) if(!OK(m[key]) || m[key]<0 || m[key]>=N || m.walls[m[key]])
    throw new RangeError('Invalid passable maze marker: '+key);
}
export function activeTarget(state) {
  if (state.mode!=='exit' && state.mode!=='cheese') throw new TypeError('Invalid objective mode');
  return state.mode==='cheese' && !state.hasCheese ? state.maze.cheese : state.maze.exit;
}
// The same encoder is used for training and inference. Position is the readout site;
// no path-derived supervision enters these board features.
export function encodeBoard(maze, target) {
  assertMaze(maze);
  if (!OK(target) || target<0 || target>=N || maze.walls[target]) throw new RangeError('Invalid target');
  const next = new Int16Array(N*4).fill(-1), degree = new Uint8Array(N), features = Array.from({length:N},()=>new Float64Array(FEATURE_NAMES.length));
  const tx=target%7,ty=Math.floor(target/7);
  for(let i=0;i<N;i++) {
    if(maze.walls[i])continue;
    const x=i%7,y=Math.floor(i/7);
    for(let a=0;a<4;a++) {const xx=x+DX[a],yy=y+DY[a],j=yy*7+xx;
      if(xx>=0&&xx<7&&yy>=0&&yy<7&&!maze.walls[j]) {next[i*4+a]=j;degree[i]++;}}
    features[i][0]=+(i===target);
    features[i][1]=1-(Math.abs(x-tx)+Math.abs(y-ty))/12;
    features[i][2]=degree[i]/4;
  }
  let prev=new Float64Array(N),curr=new Float64Array(N);
  prev[target]=1;
  let level=0;
  for(let t=1;t<=GRAPH_DEPTHS.at(-1);t++) {
    for(let i=0;i<N;i++) {
      if(maze.walls[i])continue;
      let mass=prev[i];
      for(let a=0;a<4;a++){ const j=next[i*4+a]; if(j>=0) mass+=prev[j]; }
      curr[i]=mass/(1+degree[i]);
    }
    [prev,curr]=[curr,prev];
    if(t===GRAPH_DEPTHS[level]) {
      // Fixed feature scaling, retaining values at the far end of long corridors.
      for(let i=0;i<N;i++) if(!maze.walls[i]) features[i][3+level]=Math.log1p(prev[i]*1e16)/4;
      level++;
    }
  }
  return {next,features};
}
export function validateModel(m) {
  if(!m || m.format!==MODEL_TYPE || m.gridSize!==7 ||
    !Array.isArray(m.features) || m.features.length!==FEATURE_NAMES.length || m.features.some((x,i)=>x!==FEATURE_NAMES[i]) ||
    !Array.isArray(m.weights) || m.weights.length!==FEATURE_NAMES.length ||
    !m.weights.every(x=>Number.isFinite(x)&&Math.abs(x)<1e5)) throw new TypeError('Invalid or incompatible cheese-maze model');
  return Float64Array.from(m.weights);
}
export function createPolicy(model) {
  const w=validateModel(model), cache=new WeakMap();
  function field(maze,target) {
    let byTarget=cache.get(maze);
    if(!byTarget){ byTarget = new Map(); cache.set(maze,byTarget); }
    if(!byTarget.has(target)) {
      const {next,features}=encodeBoard(maze,target);
      const value = features.map(f=>f.reduce((v,x,i)=>v+x*w[i],0));
      byTarget.set(target,{next,value});
    }
    return byTarget.get(target);
  }
  function scores(s) {
    const out=[-Infinity,-Infinity,-Infinity,-Infinity];
    if(!s || !s.maze || !OK(s.position) || s.position<0 || s.position>=N) throw new TypeError('Invalid mouse state');
    if(s.done) return out;
    const {next,value}=field(s.maze,activeTarget(s));
    for(let a=0;a<4;a++) { const j=next[s.position*4+a]; if(j>=0) out[a]=value[j]; }
    return out;
  }
  return {scores,decide(s) {
    const v=scores(s); let best=null, high=-Infinity;
    for(let a=0;a<4;a++) if(v[a]>high){high=v[a];best=a;}
    return best;
  }};
}
export async function loadPolicy(url=new URL('../assets/model.json',import.meta.url)) {
  const res=await fetch(url);
  if(!res.ok) throw new Error('Could not load local policy model (HTTP '+res.status+')');
  return createPolicy(await res.json());
}
