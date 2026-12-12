import {demoMaze, generateMaze, legalActions, createState, step} from './maze.mjs';
import {generateChallenge,CHALLENGE_SEED,challengeTopology} from './challenge.mjs';

const $ = id => document.getElementById(id);
const board = $('board'), ctx = board.getContext('2d'), tile = 48;
const dirNames = ['ขึ้น','ขวา','ลง','ซ้าย'], arrows = ['↑','→','↓','←'];
const keys = {ArrowUp:0,ArrowRight:1,ArrowDown:2,ArrowLeft:3,w:0,d:1,s:2,a:3};
const params = new URLSearchParams(location.search);
let seed = (params.get('seed') || '').slice(0,32);
let layout=params.get('layout')==='challenge'?'challenge':'small';
function currentMaze(){return layout==='challenge'?generateChallenge(seed||CHALLENGE_SEED):seed?generateMaze(seed):demoMaze();}
let maze=currentMaze();
let topology=layout==='challenge'?challengeTopology(maze):null;
const policyRequests=new Map();let policyTicket=0;
let state = createState(maze,params.get('goal') === 'cheese' ? 'cheese' : 'exit');
let policy = null, policyError = false, atlas = null;
let moves = [], trail = [state.position], facing = 2, saved = {}, routes = null;
let timer = null, playing = '', replayTape = [], replayIndex = 0, visited = new Set(), aiTicks = 0;
const sprite = new Image();
sprite.onload = () => { if (sprite.naturalWidth >= 240 && sprite.naturalHeight >= 24) {atlas=sprite; draw();} };
sprite.src = new URL('../assets/sprites.png',import.meta.url).href;
$('seed').value = seed || (layout==='challenge'?CHALLENGE_SEED:'');

// Reuse the same operable controls, labels and listeners on narrow screens:
// the goal sits above the maze and both ways to move sit directly below it.
const narrow = matchMedia('(max-width: 759px)');
const layoutItems = [
  ['.objectives','compact-goals'], ['.actions','compact-drive'], ['.dpad','compact-drive'],
  ['.goal-info','compact-notes'], ['.model-line','compact-notes'],
  ['.controls .sub-actions','compact-notes'], ['#status','compact-notes'],
].map(([selector,id]) => {
  const node=document.querySelector(selector), anchor=document.createComment('control position');
  node.before(anchor);return {node,anchor,compact:$(id)};
});
function arrangeControls(){
  for(const {node,anchor,compact} of layoutItems){if(narrow.matches)compact.append(node);else anchor.after(node);}
  document.documentElement.classList.toggle('compact-game',narrow.matches);
}
arrangeControls();narrow.addEventListener('change',arrangeControls);

const scoreNodes = dirNames.map((label, a) => {
  const el = document.createElement('div'); el.className = 'score';
  const name = document.createElement('span');name.textContent = arrows[a] + ' ' + label;
  const num = document.createElement('b'); num.className='score-num';
  const note = document.createElement('small');el.append(name,num,note);$('scores').append(el);
  return {el,num,note};
});
function msg(text){ $('status').textContent = text; }
function stop(){ if(timer !== null) clearInterval(timer); timer=null;playing=''; }
function remember(){ if(moves.length) saved[state.mode]=[...moves]; }
function resetState(mode=state.mode) {
  state=createState(maze,mode);moves=[];trail=[state.position];facing=2;
}
function syncUrl(){
  try {
    const url=new URL(location.href);
    if(layout==='challenge')url.searchParams.set('layout','challenge');else url.searchParams.delete('layout');
    if(seed)url.searchParams.set('seed',seed);else url.searchParams.delete('seed');
    if(state.mode==='cheese')url.searchParams.set('goal','cheese');else url.searchParams.delete('goal');
    history.replaceState(null,'',url);
  } catch { /* A read-only static embedding still plays normally. */ }
}
function newBoard(newSeed){
  stop();seed=newSeed.trim().slice(0,32);maze=currentMaze();topology=layout==='challenge'?challengeTopology(maze):null;
  saved={};routes=null;resetState();$('seed').value=seed||(layout==='challenge'?CHALLENGE_SEED:'');syncUrl();
  msg(seed?'เปิดห้องรหัส '+seed+' แล้ว':layout==='challenge'?'เปิดด่านท้าทายแล้ว':'กลับห้องตัวอย่างแล้ว');
  render();
}
function setLayout(next){
  if(next===layout)return;
  layout=next;policy=null;policyError=false;newBoard(seed);loadLayoutPolicy();
}
function setMode(mode){
  if(state.mode===mode)return;
  stop();remember();resetState(mode);syncUrl();
  msg(mode==='cheese'?'เริ่มที่เดิม คราวนี้แวะเก็บชีสก่อน':'เริ่มที่เดิม คราวนี้ไปที่ประตู');render();
}
function failPolicy(){
  stop(); policy=null;policyError=true;routes=null;
  msg('แตะลูกศรบนจอหรือกดปุ่มลูกศรเพื่อเดินเอง');
}
function actionFromPolicy(s){
  const a=policy.decide(s);
  if (!s.done && !legalActions(s).includes(a)) throw Error('Policy chose no legal action');
  return a;
}
function move(a,source='manual'){
  const next=step(state,a);
  if(next===state){
    if(source==='manual')msg(state.done?'จบรอบแล้ว กดปุ่มกลับจุดเริ่มเพื่อเล่นอีกครั้ง':'ติดผนัง ลองเดินทางอื่น');
    return false;
  }
  const picked=!state.hasCheese && next.hasCheese;
  state=next;facing=a;moves.push(a);trail.push(state.position);
  if(source!=='replay')remember();
  if(state.done){stop();msg((source==='replay'?'จบการดูซ้ำ · ':'')+(state.mode==='cheese'?'เก็บชีสแล้วถึงประตู':'ถึงประตูแล้ว')+' · '+state.steps+' ก้าว');}
  else if(picked)msg('ได้ชีสแล้ว เอาไปที่ประตูกัน');
  else if(state.mode==='cheese'&&state.position===maze.exit)msg('ถึงประตูแล้ว แต่ยังต้องเก็บชีสก่อนออก');
  else if(source==='manual')msg('เดิน'+dirNames[a]+' · '+state.steps+' ก้าว');
  else if(source==='ai'&&playing!=='ai')msg('AI เดิน'+dirNames[a]+' · '+state.steps+' ก้าว');
  return true;
}
function manual(a){stop();move(a);render();}
function aiMove(){
  try {
    if(!policy||state.done)return;
    const k=state.position+':'+state.hasCheese;
    if(playing==='ai'&&(visited.has(k)||++aiTicks>runLimit())){stop();msg('AI เดินวนเลยหยุดตรงนี้ ลองเดินต่อเองได้');return;}
    visited.add(k);move(actionFromPolicy(state),'ai');
  } catch {failPolicy();}
}
function runAI(){
  if(playing){stop();msg('หยุดชั่วคราวแล้ว');render();return;}
  if(!policy)return;
  if(state.done){remember();resetState();}
  visited=new Set();aiTicks=0;playing='ai';msg('AI กำลังเดิน');
  aiMove();render();
  if(playing)timer=setInterval(()=>{aiMove();render();},310);
}
function runReplay(){
  const tape=moves.length ? [...moves] : [...(saved[state.mode]||[])];
  if(!tape.length)return;
  stop();remember();resetState();replayTape=tape;replayIndex=0;playing='replay';
  msg('กำลังดูรอบล่าสุดซ้ำ หนูจะเดินตามทางเดิม');render();
  timer=setInterval(()=>{
    move(replayTape[replayIndex++],'replay');
    if(replayIndex===replayTape.length&&!state.done){stop();msg('ดูซ้ำครบแล้ว · '+state.steps+' ก้าว ยังไม่ถึงเป้า');}
    render();
  },255);
}
function runLimit(){return layout==='challenge'?2*maze.width*maze.height:100;}
function simulate(mode){
  let s=createState(maze,mode);const path=[s.position], seen=new Set();
  while(!s.done&&s.steps<runLimit()){
    const k=s.position+':'+s.hasCheese;if(seen.has(k))break;
    seen.add(k);s=step(s,actionFromPolicy(s));path.push(s.position);
  }
  return {path,done:s.done,steps:s.steps};
}
function compare(){
  if(!policy)return;
  try{
    if(routes) {routes=null;msg('ซ่อนเส้นทางแล้ว');}
    else {routes={exit:simulate('exit'),cheese:simulate('cheese')};msg('ตอนนี้บนกระดานมีเส้นทางของ AI ทั้งสองรอบ');}
  }catch{failPolicy();}
  render();
}

function pixel(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
function art(col,x,y){if(!atlas)return false;ctx.drawImage(atlas,col*24,0,24,24,x,y,tile,tile);return true;}
function ground(i){
  const x=i%maze.width*tile,y=Math.floor(i/maze.width)*tile,n=(i*17+Math.floor(i/maze.width)*maze.width)%13,wall=maze.walls[i];
  if(art(wall ? ((n<4)?3:2) : ((n<4)?1:0),x,y))return;
  if(wall){
    pixel(x,y,48,48,'#24342e');pixel(x+1,y+2,46,43,n%2?'#415344':'#354b3c');pixel(x+1,y+3,46,4,'#5b7051');
    pixel(x+1,y+24,46,3,'#293d33');pixel(x+23,y+5,3,18,'#304234');pixel(x+10,y+28,3,16,'#293c32');
    if(n<6){pixel(x+3+n,y+5,14,3,'#738154');pixel(x+6+n,y+8,5,5,'#5e764e');}
    if(n%3===0){pixel(x+34,y+32,4,3,'#5a634b');pixel(x+39,y+36,2,2,'#849061');}
  }else{
    pixel(x,y,48,48,'#473d30');pixel(x+2,y+2,44,44,n%2?'#64503a':'#5c4d38');
    pixel(x+4,y+4,38,1,'#776347');pixel(x+7+n,y+23+n,3,2,'#806e4f');
    if(n%2===0)pixel(x+31,y+34-n,5,2,'#4d4433');
  }
}
function fallbackObject(kind,x,y){
  if(kind===4){pixel(x+8,y+9,32,34,'#234c42');pixel(x+12,y+5,24,5,'#b8e7bf');pixel(x+8,y+10,5,33,'#92d2ad');pixel(x+35,y+10,5,33,'#92d2ad');pixel(x+13,y+13,22,27,'#18342e');pixel(x+21,y+27,10,3,'#c4ffdd');pixel(x+27,y+24,3,9,'#c4ffdd');}
  else if(kind===5){pixel(x+8,y+25,31,13,'#f0ac53');pixel(x+13,y+20,21,9,'#ffd07a');pixel(x+19,y+15,13,7,'#ffe7a3');pixel(x+16,y+29,4,4,'#9c623b');pixel(x+30,y+24,3,3,'#a77440');}
  else {
    const flip=(kind===7);ctx.save();if(flip){ctx.translate(x+48,y);ctx.scale(-1,1);x=0;y=0;}
    pixel(x+4,y+30,11,3,'#e5a6a0');pixel(x+5,y+27,3,3,'#e5a6a0');pixel(x+13,y+22,22,14,'#b9a99b');pixel(x+17,y+18,16,14,'#e7ddd0');pixel(x+27,y+21,11,9,'#e7ddd0');pixel(x+22,y+13,7,9,'#dda9ac');pixel(x+24,y+15,3,4,'#a96978');pixel(x+33,y+22,3,3,'#25322d');pixel(x+38,y+26,3,3,'#e6a59a');pixel(x+18,y+35,5,2,'#ceb6a0');ctx.restore();
  }
}
function object(kind,p){const x=p%maze.width*tile,y=Math.floor(p/maze.width)*tile;if(!art(kind,x,y))fallbackObject(kind,x,y);}
function line(points,color,offset,dash,width){
  if(points.length<2)return;
  ctx.save();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineJoin='round';ctx.lineCap='round';ctx.setLineDash(dash);ctx.beginPath();
  points.forEach((p,i)=>{const x=(p%maze.width+.5)*tile+offset,y=(Math.floor(p/maze.width)+.5)*tile+offset;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
  ctx.stroke();ctx.restore();
}
function draw(){
  if(!ctx)return;
  if(board.width!==maze.width*tile||board.height!==maze.height*tile){board.width=maze.width*tile;board.height=maze.height*tile;}
  ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,board.width,board.height);
  maze.walls.forEach((_,i)=>ground(i));
  if(routes){line(routes.exit.path,'#10251b',-5,[],7);line(routes.exit.path,'#a3f5d4',-5,[],4);line(routes.cheese.path,'#3a281d',5,[],7);line(routes.cheese.path,'#ffd081',5,[7,5],4);}
  else line(trail,'#b9e6ce',0,[2,7],3);
  object(4,maze.exit);
  if(!state.hasCheese)object(5,maze.cheese);
  object([8,6,9,7][facing],state.position);
}

function render(){
  const legal=legalActions(state),isChallenge=layout==='challenge';
  $('layout-small').setAttribute('aria-pressed',String(!isChallenge));$('layout-challenge').setAttribute('aria-pressed',String(isChallenge));
  $('board-title').textContent=isChallenge?'อุโมงค์มอสชั้นลึก':'ห้องใต้ดินมอส';
  $('grid-size').textContent=maze.width+' × '+maze.height;
  $('topology').hidden=!isChallenge;
  if(topology)$('topology').textContent='ทางแยก '+topology.junctions+' จุด · ทางตัน '+topology.ends+' จุด · วงวนอิสระ '+topology.cycles+' วง';
  $('demo').textContent=isChallenge?'กลับด่านท้าทายหลัก':'กลับห้องตัวอย่าง';
  board.textContent='กระดานเขาวงกต '+maze.width+' × '+maze.height;
  board.setAttribute('aria-label',board.textContent+' ใช้ปุ่มลูกศรหรือ W A S D เพื่อเดิน');
  $('mode-exit').setAttribute('aria-pressed',String(state.mode==='exit'));
  $('mode-cheese').setAttribute('aria-pressed',String(state.mode==='cheese'));
  $('goal-info').textContent=state.mode==='exit'?'ถึงประตูก็จบรอบ ไม่ต้องเก็บชีส':'เอาชีสไปที่ประตูถึงจะจบรอบ';
  $('board-kind').textContent=seed||isChallenge?'รหัสห้อง: '+(seed||CHALLENGE_SEED):'ห้องตัวอย่าง';
  $('step-count').textContent=state.steps+' ก้าว'+(state.hasCheese?' · มีชีส':'');
  $('board-alt').textContent='หนูอยู่แถว '+(Math.floor(state.position/maze.width)+1)+' คอลัมน์ '+(state.position%maze.width+1)+' · '+(state.hasCheese?'มีชีส':'ยังไม่มีชีส')+' · '+(state.done?'ถึงเป้าหมายแล้ว':'ทิศที่เดินได้: '+legal.map(a=>dirNames[a]).join(', '));
  const ascii=maze.walls.map((w,p)=>p===state.position?'M':p===maze.exit?'E':p===maze.cheese&&!state.hasCheese?'C':p===maze.start?'S':w?'#':'.').join('');
  $('ascii').textContent=Array.from({length:maze.height},(_,y)=>ascii.slice(y*maze.width,(y+1)*maze.width)).join('\n');
  let scores=null;
  if(policy&&!state.done){try{scores=policy.scores(state);if(!scores||scores.length!==4||legal.some(a=>!Number.isFinite(scores[a])))throw Error();}catch{failPolicy();}}
  scoreNodes.forEach(({el,num,note},a)=>{const open=legal.includes(a);num.textContent=open&&scores&&Number.isFinite(scores[a])?Number(scores[a]).toFixed(3):'—';
    note.textContent=state.done?'จบรอบ':!open?'ผนัง':scores?'เดินได้':'ไม่มีคะแนน';el.classList.toggle('allowed',open);});
  const modelText=policy?'โมเดลที่ฝึกแล้วพร้อมเดิน':policyError?'โมเดลไม่พร้อม · ยังเล่นเองได้':'กำลังโหลดโมเดล…';
  if($('model-status').textContent!==modelText)$('model-status').textContent=modelText;
  $('model-light').className=policy?'ready':policyError?'error':'';
  $('play').disabled=!policy&&!playing;
  $('play').textContent=playing?'Ⅱ  หยุดชั่วคราว':state.done?'▶  ให้ AI เดินอีกรอบ':'▶  ให้ AI เดิน';
  $('ai-step').disabled=!policy||!!playing||state.done;
  $('replay').disabled=!!playing||(!moves.length&&!saved[state.mode]?.length);
  $('compare').disabled=!policy;$('compare').setAttribute('aria-pressed',String(!!routes));
  $('compare').textContent=routes?'ซ่อนเส้นทาง':'แสดงเส้นทางทั้งสอง';$('route-key').hidden=!routes;
  if(routes){for(const [id,key,txt] of [['route-a','exit','A · หาทางออก'],['route-b','cheese','B · เก็บชีสก่อนออก']]){
    const r=routes[key];$(id).textContent=txt+' · '+r.steps+' ก้าว · '+(r.done?'ถึงประตู':'ยังไม่จบรอบ');}}
  draw();
}
$('layout-small').onclick=()=>setLayout('small');$('layout-challenge').onclick=()=>setLayout('challenge');
$('mode-exit').onclick=()=>setMode('exit');$('mode-cheese').onclick=()=>setMode('cheese');
$('play').onclick=runAI;$('replay').onclick=runReplay;$('compare').onclick=compare;
$('ai-step').onclick=()=>{stop();visited=new Set();aiMove();render();};
$('reset').onclick=()=>{stop();remember();resetState();msg('หนูกลับจุดเริ่มแล้ว');render();};
document.querySelectorAll('[data-a]').forEach(btn=>btn.onclick=()=>manual(Number(btn.dataset.a)));
$('seed-form').onsubmit=e=>{e.preventDefault();if(!$('seed').value.trim()){msg('ใส่รหัสห้อง เช่น 42 หรือกดสุ่มห้อง');$('seed').focus();return;}newBoard($('seed').value);};
$('demo').onclick=()=>newBoard('');
$('random').onclick=()=>{const n=crypto.getRandomValues(new Uint32Array(1))[0];newBoard(String(n));};
document.addEventListener('keydown',e=>{
  const t=e.target, key=e.key.length===1?e.key.toLowerCase():e.key;
  if(e.altKey||e.ctrlKey||e.metaKey||!(key in keys)||t.closest?.('input,textarea,select,summary,[contenteditable=true]'))return;
  if(!(t===document.body||t.id==='game'||t.closest?.('.workspace')))return;
  e.preventDefault();manual(keys[key]);
});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){stop();msg('หยุดเดินไว้ตอนที่คุณเปลี่ยนแท็บ');render();}});
board.onclick=()=>board.focus();
async function loadLayoutPolicy(){
  const wanted=layout,ticket=++policyTicket;
  let request=policyRequests.get(wanted);
  if(!request){
    request=wanted==='challenge' ? import('./challenge-policy.mjs').then(m=>m.loadChallengePolicy())
      : import('./policy.mjs').then(m=>m.loadPolicy());
    policyRequests.set(wanted,request);
  }
  try{
    const loaded=await request;
    if(typeof loaded?.scores!=='function'||typeof loaded?.decide!=='function')throw Error('Invalid model');
    if(ticket!==policyTicket)return;
    policy=loaded;policyError=false;
  }catch{
    if(policyRequests.get(wanted)===request)policyRequests.delete(wanted);
    if(ticket!==policyTicket)return;
    failPolicy();
  }
  render();
}
render();loadLayoutPolicy();
