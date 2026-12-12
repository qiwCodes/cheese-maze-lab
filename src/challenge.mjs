// Original Growing Tree / partial-braid implementation. Method references:
// https://weblog.jamisbuck.org/2011/1/27/maze-generation-growing-tree-algorithm
// https://blog.jamisbuck.org/2014/06/09/bitter-roots-growing-tree.html
const width=13, height=13;
const rooms=Array.from({length:36},(_,i)=>(1+2*Math.floor(i/6))*width+1+2*(i%6));
const directions=[[0,-1],[1,0],[0,1],[-1,0]];
export const CHALLENGE_SEED='moss-134';

function seedRoll(seed){
  let word=2166136261;
  for(const char of String(seed))word=Math.imul(word^char.codePointAt(0),16777619)>>>0;
  return limit=>{
    word=(word+0x6d2b79f5)>>>0;
    let bits=Math.imul(word^(word>>>15),word|1);
    bits^=bits+Math.imul(bits^(bits>>>7),bits|61);
    return Math.floor(((bits^(bits>>>14))>>>0)/4294967296*limit);
  };
}
function neighbors(room){
  const x=room%width,y=Math.floor(room/width), adjacent=[];
  for(const [dx,dy] of directions){
    const xx=x+2*dx, yy=y+2*dy;
    if(xx>0&&xx<width-1&&yy>0&&yy<height-1)adjacent.push(yy*width+xx);
  }
  return adjacent;
}
const nearby=new Map(rooms.map(room=>[room,neighbors(room)]));

export function generateChallenge(seed=CHALLENGE_SEED){
  const roll=seedRoll(seed),walls=Array(width*height).fill(1),active=[rooms[roll(rooms.length)]];
  walls[active[0]]=0;
  while(active.length){
    const index=roll(4)<3?active.length-1:roll(active.length),room=active[index];
    const unvisited=nearby.get(room).filter(next=>walls[next]);
    if(!unvisited.length){active.splice(index,1);continue;}
    const next=unvisited[roll(unvisited.length)];
    walls[(room+next)/2]=walls[next]=0;active.push(next);
  }
  // Connect a dead end back to an existing corridor when possible. Each new
  // door connects two already reachable rooms, adding one independent loop.
  for(let count=0;count<3;count++){
    const degree=new Map(rooms.map(room=>[room,nearby.get(room).filter(next=>!walls[(room+next)/2]).length]));
    const doors=[],deadEndDoors=[];
    for(const room of rooms)for(const next of nearby.get(room)){
      const door=(room+next)/2;
      if(room>=next||!walls[door])continue;
      doors.push(door);
      if(degree.get(room)===1||degree.get(next)===1)deadEndDoors.push(door);
    }
    const choices=deadEndDoors.length?deadEndDoors:doors;
    walls[choices[roll(choices.length)]]=0;
  }
  const markers=[...rooms];
  for(let i=0;i<3;i++){const j=i+roll(markers.length-i);[markers[i],markers[j]]=[markers[j],markers[i]];}
  const [start,cheese,exit]=markers;
  return {width,height,walls,start,cheese,exit};
}

// For the board caption. The generator seals the border and connects all paths.
export function challengeTopology(maze){
  let floors=0,ends=0,junctions=0,degreeSum=0;
  for(let p=0;p<maze.walls.length;p++)if(maze.walls[p]===0){
    const degree=[-maze.width,1,maze.width,-1].filter(d=>maze.walls[p+d]===0).length;
    floors++;degreeSum+=degree;if(degree===1)ends++;if(degree>=3)junctions++;
  }
  return {ends,junctions,cycles:degreeSum/2-floors+1};
}
