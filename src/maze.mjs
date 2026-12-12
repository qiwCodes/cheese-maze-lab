// Board coordinates are row-major. 0 = floor, 1 = wall. Actions: ↑ → ↓ ←.
const W = 7, H = 7;
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DEMO = ['#######', '#S...E#', '#.###.#', '#..C..#', '#######', '#######', '#######'];

export function demoMaze() {
  const text = DEMO.join('');
  return {width: W, height: H, walls: [...text].map(c => +(c === '#')), start: text.indexOf('S'), cheese: text.indexOf('C'), exit: text.indexOf('E')};
}

// Deterministic 32-bit PRNG, independent of Math.random and the clock.
function randomFor(seed) {
  const text = String(seed);
  let n = 2166136261;
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619) >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function generateMaze(seed) {
  const rng = randomFor(seed), walls = Array(W * H).fill(1);
  const rooms = [];
  for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) rooms.push(y * W + x);
  const start = rooms[Math.floor(rng() * rooms.length)];
  walls[start] = 0;
  const stack = [start];
  while (stack.length) {
    const p = stack[stack.length - 1], x = p % W, y = Math.floor(p / W);
    const choices = [];
    for (let a = 0; a < 4; a++) {
      const nx = x + 2 * DX[a], ny = y + 2 * DY[a], q = ny * W + nx;
      if (nx > 0 && nx < W - 1 && ny > 0 && ny < H - 1 && walls[q]) choices.push([q, p + DY[a] * W + DX[a]]);
    }
    if (!choices.length) { stack.pop(); continue; }
    const [q, bridge] = choices[Math.floor(rng() * choices.length)];
    walls[bridge] = walls[q] = 0;
    stack.push(q);
  }
  // Add either one or two doors between neighboring rooms, so runs can
  // have a genuine route choice, not only dead-end branches.
  const doors = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++)
    if ((x % 2 !== y % 2) && walls[y * W + x]) doors.push(y * W + x);
  shuffle(doors, rng);
  for (const door of doors.slice(0, 1 + Math.floor(rng() * 2))) walls[door] = 0;
  const rest = shuffle(rooms.filter(p => p !== start), rng);
  return {width: W, height: H, walls, start, exit: rest[0], cheese: rest[1]};
}

export function createState(maze, mode = 'exit') {
  if (mode !== 'exit' && mode !== 'cheese') throw new RangeError('Mode must be exit or cheese.');
  return {maze, position: maze.start, hasCheese: false, mode, steps: 0, done: false};
}

function destination(state, action) {
  if (!Number.isInteger(action) || action < 0 || action > 3) return -1;
  const {width, height, walls} = state.maze;
  const x = state.position % width + DX[action];
  const y = Math.floor(state.position / width) + DY[action];
  const p = y * width + x;
  return x < 0 || x >= width || y < 0 || y >= height || walls[p] !== 0 ? -1 : p;
}

export function legalActions(state) {
  if (state.done) return [];
  return [0, 1, 2, 3].filter(a => destination(state, a) !== -1);
}

export function step(state, action) {
  if (state.done) return state;
  const position = destination(state, action);
  if (position === -1) return state;
  const hasCheese = state.hasCheese || position === state.maze.cheese;
  return {...state, position, hasCheese, steps: state.steps + 1,
    done: position === state.maze.exit && (state.mode === 'exit' || hasCheese)};
}
