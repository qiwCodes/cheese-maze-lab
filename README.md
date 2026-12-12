# Cheese Maze Lab

The cheese is six steps left. The shortest way to the exit starts right. Play both jobs in the 13 × 13 cellar, or start with the 7 × 7 demo and watch a trained mouse choose its first step.

![A cream mouse pauses at a fork in a mossy stone cellar. The upper passage leads to a mint-green door; the lower passage bends toward a glowing wedge of cheddar.](docs/cover.webp)

*Cover illustration (generated).*

## Play locally

From the repository root, run:

```sh
npm start
```

Open `http://127.0.0.1:4173/`. You need Node.js 20 or newer; there are no packages to install. The game runs locally without an API key or GPU.

The game starts in the small room. In the Thai room picker, **ด่านท้าทาย 13 × 13** opens the larger maze; `http://127.0.0.1:4173/?layout=challenge` goes straight to the featured seed, `moss-134`. **ด่านเล็ก 7 × 7** returns to the smaller layout.

Choose **หาทางออก** to head for the exit or **เก็บชีสก่อนออก** to collect the cheese first. Click the board and use the arrow keys or WASD, or tap the direction pad. Press **ให้ AI เดิน** to let the model take over. Switching goals puts the mouse back at its starting tile without changing the maze. To inspect one decision, open **คะแนนที่ AI ให้แต่ละทิศ** (scores by direction) and press **AI เดิน 1 ก้าว**. If the model fails to load, you can still move the mouse yourself.

## The 13 × 13 challenge

The generator grows corridors from 36 rooms, then opens three walls to give the mouse more than one way through. The featured seed, `moss-134`, still has five dead ends and nine junctions. [See the map, the shortest paths and Jamis Buck's design references](docs/challenge.md).

![Two real runs on the same 13 by 13 maze. On the left the cheese remains at the bottom and the exit counter reads 22. On the right the trail reaches into the cheese passage and the counter reads 34 with cheese.](docs/challenge.png)

*Actual gameplay on `moss-134`. Left: the trained mouse turns right and reaches the exit in 22 moves. Right: it turns left, collects the cheese on move 6, passes its starting tile again and reaches the same exit on move 34. Both match the shortest route for their goal.*

## The 7 × 7 demo

![Two game captures at the exit. On the left a dotted trail goes straight across and the cheese is untouched. On the right the trail loops through the lower passage and the cheese is gone. The counters read four and eight moves.](docs/gameplay.png)

*Actual gameplay. Left: the trained mouse reaches the exit in four moves. Right: it picks up the cheese on move four and reaches the same exit on move eight.*

Both routes are as short as the rules allow. [Trace them on paper](docs/design.md) or press **แสดงเส้นทางทั้งสอง** to see both on one board. This hand-built room is separate from the training and test sets.

## How the mouse chooses

The mouse sees the whole wall map. A written rule sets its target: the cheese if the job requires it and the mouse hasn't picked it up, otherwise the exit. Fixed layers spread a signal from that tile through open passages. The [7 × 7 policy](src/policy.mjs) and [13 × 13 policy](src/challenge-policy.mjs) each have 11 weights trained separately. The larger model lets the signal travel farther.

During training, breadth-first search (BFS) marks every legal step that shortens the remaining route by one. In the browser, the weights score neighboring tiles and the mouse takes the highest-scoring legal step. It never runs BFS or switches to a solver if it gets stuck.

## Results on unseen rooms

Each room size has its own test set: 64 boards, played once per goal. Each count below is out of 128 runs. The move limit is 98 on the small boards and 338 on the large ones.

| Controller | 7 × 7 finished | 7 × 7 shortest | 13 × 13 finished | 13 × 13 shortest |
| --- | ---: | ---: | ---: | ---: |
| Trained model | 128 | 128 | 128 | 128 |
| Same model before training | 6 | 6 | 0 | 0 |
| Random legal moves | 97 | 7 | 30 | 0 |
| Offline BFS reference | 128 | 128 | 128 | 128 |

The [7 × 7 experiment](docs/benchmark.json) used 64 training layouts and 16 for checkpoint selection. Identical wall patterns couldn't cross splits, but rotations and reflections counted as different. Switching goals changed the first move on 7 of its 64 test boards.

The [13 × 13 experiment](docs/challenge-benchmark.json) used 128 training layouts and 32 for selection. It excluded duplicate patterns even after rotations and reflections, and kept the featured room out of all three splits. Switching goals changed the first move on 22 of its 64 test boards. Although all 128 runs finished on a shortest route, the model picked a shortest step in **9,343 of 9,344** tested tile-and-target combinations. [See the move it missed](docs/challenge.md#where-the-model-gets-a-move-wrong). Neither experiment tests arbitrary mazes or transfer from one board size to the other.

## Reproduce the results

```sh
npm test
npm run train -- --out model.local.json
npm run evaluate -- --out benchmark.local.json
npm run train:challenge -- --out challenge-model.local.json
npm run evaluate:challenge -- --out challenge-benchmark.local.json
npm run build
```

The trainers write fresh checkpoints. Each evaluator reads its bundled model (`assets/model.json` or `assets/challenge-model.json`), not the `.local.json` copy. The `--out` flags leave the bundled weights and reports untouched. Node.js 24.24.0 reproduced the recorded files byte for byte. `build` writes the playable site to `dist/`. The gameplay captures came from Chrome for Testing 151.0.7922.34.

Made for Lets me dev. [How the game sprites were made](docs/sprite-sources.md) · [Snake Garden Lab](https://github.com/qiwCodes/snake-garden-lab)
