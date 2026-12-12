# The 13 × 13 cellar

On `moss-134`, the mouse starts six steps to the right of the cheese. Up, left and right are all legal from the start. Only one of them starts a shortest route for each job. Every shortest path to the exit starts **right** and takes 22 moves. Every shortest path that picks up the cheese starts **left**: six moves to the cheese, then 28 to the exit. That's 34 moves, including a return through the starting tile.

```text
#############
#...#....E#.#
###.#.#####.#
#...#.......#
#.#.#.#####.#
#.#.#.......#
#.#.###.#####
#.#.#.#.....#
#.#.#.#####.#
#...#.....#.#
###.#.###.#.#
#..C.....M..#
#############
```

`M` is the start, `C` the cheese, `E` the exit. These are distances on the map, independent of how the mouse plays. We picked this featured seed for its geometry before looking at model results.

## How the passages are carved

The [generator](../src/challenge.mjs) starts with 36 rooms in a six-by-six lattice. It keeps a list of rooms it can grow from. On each iteration it takes the newest room with probability 75%, otherwise a random room on the list. It opens a wall into an unvisited neighbor, or drops the room from the list if none remain. Choosing the newest room tends to extend a corridor; choosing an earlier room can start a branch elsewhere. Jamis Buck explains this choice in [Maze Generation: Growing Tree algorithm](https://weblog.jamisbuck.org/2011/1/27/maze-generation-growing-tree-algorithm).

At that point there are 35 passages and one path between any two rooms without retracing a step. The game cuts three more passages between rooms that are already connected, favoring walls at dead ends. These openings let the mouse circle around some walls without removing every wrong turn. Buck describes the idea of connecting a dead end back to a passage in [Bitter Roots, Growing Tree](https://blog.jamisbuck.org/2014/06/09/bitter-roots-growing-tree.html). The seeded generator, three-opening rule and game layout here are our own implementation.

On `moss-134`, the 36 room centers and 38 passage tiles make 74 walkable tiles. There are 76 links between adjacent tiles, five dead ends and nine three-way junctions. The connected floor has three independent loops (76 minus 74 plus one). Other seeds can put the forks, cheese and exit elsewhere.

## What the large model learns

The [13 × 13 policy](../src/challenge-policy.mjs) starts a signal at the active target and repeatedly averages each open tile's value with those of its open neighbors. It samples the signal after 2, 4, 8, 16, 32, 64, 96 and 192 rounds. The older [7 × 7 encoder](design.md) stops at 48. Each model fits its own 11 weights: eight for the signal measurements and three for the target flag, geometric proximity and count of open neighbors. Choosing the target and masking walls are game rules; neither rule is learned.

The [challenge trainer](../scripts/train-challenge.mjs) fitted the weights on 128 generated layouts and selected the checkpoint on 32 validation layouts. The [evaluator](../scripts/evaluate-challenge.mjs) then ran both jobs on 64 different layouts. It treats a wall map and every rotated or mirrored copy as the same layout, ignoring marker placement. No such layout crossed a split; none matched the featured map. The fitted checkpoint, its original untrained weights, uniform random legal moves and the offline BFS reference all got the same starting positions and a 338-move limit.

## Where the model gets a move wrong

The trained policy finished all 128 held-out runs on a shortest route. Inspecting every floor tile except the target for each of the two targets gives 9,344 separate action checks. Of those, 9,343 chose a shortest step. The exception is `challenge-test-20`: with cheese still the target and the mouse at row 3, column 12 (cell 37, counted from zero across the grid), the model ranks down above up. Only up shortens the route. The cheese run from that maze's designated start never visits that state.

The [full benchmark](challenge-benchmark.json) records that error, all 128 paired-goal outcomes, each wall-map hash and the seed lists. The two outcomes from one board are two jobs on the same layout, not independent mazes.
