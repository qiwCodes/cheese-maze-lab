# Cheese Maze Lab

On the demo board, four moves right take the mouse to the cellar door. Tell it to bring the cheese and its first move is down. Play the same maze both ways, or watch a small trained model choose each step.

![A cream mouse pauses at a fork in a mossy stone cellar. The upper passage leads to a mint-green door; the lower passage bends toward a glowing wedge of cheddar.](docs/cover.webp)

*Cover illustration (generated).*

## Play the demo

From the repository root, run:

```sh
npm start
```

Open `http://127.0.0.1:4173/`. You need Node.js 20 or newer; there are no packages to install. The game runs locally without an API key or GPU.

The controls are in Thai. Choose **หาทางออก** to head for the exit or **เก็บชีสก่อนออก** to collect the cheese first. Click the board and use the arrow keys or WASD, or tap the direction pad. Press **ให้ AI เดิน** to let the model take over. Switching goals puts the mouse back at its starting tile without changing the maze. To inspect one decision, open **คะแนนที่ AI ให้แต่ละทิศ** (scores by direction) and press **AI เดิน 1 ก้าว**.

## The same maze, two finishes

![Two game captures at the exit. On the left a dotted trail goes straight across and the cheese is untouched. On the right the trail loops through the lower passage and the cheese is gone. The counters read four and eight moves.](docs/gameplay.png)

*Actual gameplay. Left: the trained mouse reaches the exit in four moves. Right: it picks up the cheese on move four and reaches the same exit on move eight.*

Both routes are as short as the rules allow. [Trace them on paper](docs/design.md) or press **แสดงเส้นทางทั้งสอง** to see both on one board. This hand-built room is separate from the training and test sets.

## How the mouse chooses

The model can see all the walls on the 7 × 7 board. A written rule sets its target: the cheese if the job requires it and the mouse hasn't picked it up, otherwise the exit. A fixed part of the model spreads a signal from that tile through the open passages.

During training, breadth-first search (BFS) marks each move that shortens the remaining route by one. From those examples the [trainer](scripts/train.mjs) fits 11 weights. In the browser, the [policy](src/policy.mjs) uses those weights to score neighboring tiles and takes the highest-scoring legal step. It never calls BFS for a route or a rescue if it gets stuck.

## Results on unseen rooms

The model trained on 64 generated layouts. A separate set of 16 determined which checkpoint to keep. The test used 64 more layouts, each played once per goal: 128 runs on 64 boards.

| Controller | Finished within 98 moves | Finished on a shortest route |
| --- | ---: | ---: |
| Trained model | 128/128 | 128/128 |
| Same model before training | 6/128 | 6/128 |
| Random legal moves | 97/128 | 7/128 |
| Offline BFS reference | 128/128 | 128/128 |

A new goal changed the model's first move on 7 of the 64 test boards. Two jobs can share a corridor before their routes diverge. No train, validation or test layouts shared an identical wall pattern, but rotations and reflections counted as different. These results cover this generator's rooms, not arbitrary mazes. [Seeds, per-run results and checkpoint details](docs/benchmark.json).

## Reproduce the results

```sh
npm test
npm run train -- --out model.local.json
npm run evaluate -- --out benchmark.local.json
npm run build
```

`train` writes a fresh checkpoint. `evaluate` always reads `assets/model.json`, not `model.local.json`. The `--out` flags keep the bundled checkpoint and `docs/benchmark.json` intact; without the flags the commands overwrite them. Node.js 24.24.0 reproduced both files byte for byte. The build writes the playable site to `dist/`. The gameplay captures above came from Chrome for Testing 151.0.7922.34.

Made for Lets me dev. [How the game sprites were made](docs/sprite-sources.md) · [Snake Garden Lab](https://github.com/qiwCodes/snake-garden-lab)
