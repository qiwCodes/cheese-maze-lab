import {test} from 'node:test';
import assert from 'node:assert/strict';
import {demoMaze, generateMaze, createState, step, legalActions} from '../src/maze.mjs';

test('demo exactly matches the shared room; copies do not share wall arrays', () => {
  const m = demoMaze(), chars = m.walls.map(w => w ? '#' : '.');
  chars[m.start]='S'; chars[m.cheese]='C'; chars[m.exit]='E';
  assert.deepEqual(Array.from({length: 7}, (_,i) => chars.slice(7*i,7*i+7).join('')),
    ['#######','#S...E#','#.###.#','#..C..#','#######','#######','#######']);
  m.walls[0] = 0;
  assert.equal(demoMaze().walls[0], 1);
});

test('fixed action order, no illegal moves, no wrap, pure state transitions', () => {
  const s = createState(demoMaze(), 'exit');
  assert.deepEqual(legalActions(s), [1,2]);
  for (const a of [0,3,4,-1,null,0.5,NaN]) assert.equal(step(s,a),s);
  const t = step(s,1);
  assert.deepEqual([s.position,t.position,t.steps], [8,9,1]);
  assert.throws(() => createState(s.maze,'invalid'));
  const open = {...s, maze: {...s.maze, walls: Array(49).fill(0)}, position: 0};
  assert.deepEqual(legalActions(open), [1,2]);
  assert.deepEqual(legalActions({...open,position: 6}), [2,3]);
});

test('exit-only in 4, cheese-then-exit in 8; crossing the exit too early is not a win', () => {
  const walk = (s, moves) => moves.reduce(step, s);
  const m = demoMaze(), e = walk(createState(m,'exit'),[1,1,1,1]);
  assert.deepEqual([e.done,e.steps,e.hasCheese], [true,4,false]);
  assert.deepEqual(legalActions(e),[]); assert.equal(step(e,2),e);
  const start = createState(m,'cheese'), earlyExit = walk(start,[1,1,1,1]);
  assert.deepEqual([earlyExit.position,earlyExit.done,earlyExit.hasCheese], [m.exit,false,false]);
  const pickup = walk(start,[2,2,1,1]);
  assert.deepEqual([pickup.position,pickup.hasCheese,pickup.done], [m.cheese,true,false]);
  const end = walk(pickup,[1,1,0,0]);
  assert.deepEqual([end.position,end.steps,end.done], [m.exit,8,true]);
});

test('seeded boards are reproducible, distinct, sealed, and all floor is connected', () => {
  const signatures = new Set();
  for (let seed=0; seed<300; seed++) {
    const m=generateMaze(seed);
    assert.equal(m.width,7); assert.equal(m.height,7); assert.equal(m.walls.length,49);
    assert.deepEqual(m,generateMaze(String(seed)));
    assert.equal(new Set([m.start,m.cheese,m.exit]).size,3);
    for(const p of [m.start,m.cheese,m.exit]) assert.equal(m.walls[p],0);
    const stack=[m.start], seen=new Set(stack);
    while(stack.length) {
      const position = stack.pop(), state = {...createState(m),position};
      for(const a of legalActions(state)) {
        const q = step(state,a).position;
        if(!seen.has(q)){seen.add(q);stack.push(q);}
      }
    }
    assert.equal(seen.size, m.walls.filter(v => v === 0).length);
    assert(m.walls.every((v,p) => ((p<7||p>=42||p%7===0||p%7===6) ? v === 1 : v===0||v===1)));
    signatures.add(JSON.stringify(m));
  }
  assert(signatures.size > 275);
});
