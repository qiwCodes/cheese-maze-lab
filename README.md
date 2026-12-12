# Cheese Maze Lab

The exit is four moves to the right. Ask the mouse to bring the cheese home, though, and its first move is **down**. This pixel-art browser game lets you play both jobs yourself, then give the same board to a small trained model.

![Actual gameplay in the moss cellar: a mouse in the lower passage, a wedge of cheese, and two routes to a mint-green door. The Thai control panel has Goal B selected.](docs/gameplay.png)

*Two moves into the cheese run. The solid mint line shows the model’s exit-only route; the dashed amber line shows its route with the cheese. Both traces come from the game.*

## Play locally

Use **Node.js 20 or newer**. No `npm install`, GPU or API key is needed.

```sh
npm start
```

Open `http://127.0.0.1:4173/`. The controls are in Thai:

1. Pick **หาทางออก** (exit only) or **เก็บชีสก่อนออก** (cheese first). Click the board and use the arrow keys or WASD, or tap the direction pad.
2. Press **ให้ AI เดิน** to watch the model, or **AI เดิน 1 ก้าว** to see one move. Changing the goal returns the mouse to the same starting tile.
3. Press **แสดงเส้นทางทั้งสอง** to overlay both runs. Try a new seed, or open **โมเดลมองก้าวนี้ยังไง** to inspect the four action scores.

## One maze, two jobs

| Goal on the demo board | Shortest possible | Bundled model |
| --- | ---: | ---: |
| Reach the exit; the cheese is optional | 4 moves | 4 moves |
| Pick up the cheese, then reach the exit | 8 moves | 8 moves |

The upper passage goes straight to the door. The lower passage reaches the cheese on move four and the door on move eight. You can [trace both routes on paper](docs/design.md). This board is a demonstration, separate from training and testing.

## What the mouse learns

The game tells the model which tile to aim for. In cheese mode that tile is the cheese until pickup, then the exit. The model sees the **whole 7 × 7 map**. A fixed encoder spreads a signal from the target along open passages; training fits **11 weights** that turn these features into a score for each neighboring tile.

During training, breadth-first search (BFS) labels every move that gets one step closer by a shortest path. During play, the browser uses the saved weights, rules out walls and takes the highest-scoring legal move. It does not run BFS or switch to a solver if the model gets stuck. The pickup rule and encoder are supplied, not learned. See [the policy](src/policy.mjs) and [the offline trainer](scripts/train.mjs).

## How did it do on other rooms?

The checkpoint was trained on **64 layouts**, selected on **16 validation layouts**, and tested on **64 held-out layouts**. Each test layout was played twice, once per goal. The 128 runs below share those 64 boards; they are not 128 different mazes.

| Controller | Finished within 98 moves | Finished on a shortest route |
| --- | ---: | ---: |
| Trained policy | 128/128 | 128/128 |
| Same encoder, weights before training | 6/128 | 6/128 |
| Uniform random legal move | 97/128 | 7/128 |
| Offline BFS reference | 128/128 | 128/128 |

Changing the goal changed the model’s **first move on 7 of the 64 boards**. The demo makes the fork obvious; in other rooms, the two jobs often start down the same corridor. No exact wall layout crossed a split, but rotations and reflections were not merged. These results apply to this small maze generator, not to arbitrary maps. [Seed lists, per-run results and checkpoint details](docs/benchmark.json).

## Reproduce the experiment

Run from the repository root. These commands leave the bundled weights and report unchanged:

```sh
npm test
npm run train -- --out model.local.json
npm run evaluate -- --out benchmark.local.json
npm run build
```

Training reproduces the bundled checkpoint. `evaluate` always reads `assets/model.json`, not `model.local.json`. Without `--out`, those commands rewrite `assets/model.json` and `docs/benchmark.json`, respectively. The bundled measurements were reproduced with Node.js **24.24.0**; the report records the Node version. `build` copies the playable site to `dist/`. The demo was also exercised in Chrome for Testing **151.0.7922.34**.

Made for **Lets me dev**. The mouse, cheese and cellar tiles are original; [sprite provenance and workflow](docs/sprite-sources.md). For another playable experiment, see [Snake Garden Lab](https://github.com/qiwCodes/snake-garden-lab).
