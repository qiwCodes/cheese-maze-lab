# Reading the demo maze

The demo is deliberately small enough to check on paper. `M` marks the mouse's start, `C` the cheese, `E` the exit, `.` a floor tile and `#` a wall. Each successful step moves the mouse one tile up, right, down or left. A blocked move costs no step.

```text
#######
#M...E#
#.###.#
#..C..#
#######
#######
#######
```

- **Exit only:** right four times along the upper corridor. The mouse finishes without picking up the cheese.
- **Cheese, then exit:** down twice, right twice to pick up the cheese, right twice more, then up twice to the exit. Stepping onto the exit before collecting the cheese doesn't end this run.

These are the shortest possible routes for the two rules. A shortest-path check has to remember *both* the current tile and whether the mouse already has the cheese. On this board, the exit is four moves from the start. The cheese is four moves from the start and four more from the exit, so the required pickup makes eight. These counts describe the board even if a player or a learned model chooses a longer path.

The [game rules and demo layout](../src/maze.mjs) define movement. The [board tests](../test/maze.test.mjs) include arriving at the exit too early, picking up the cheese and finishing the two routes.

## How the trained policy picked the two paths

`activeTarget` implements the two jobs. The input is the full wall map and the active target; the mouse’s current tile identifies which neighbors to score. The fixed encoder starts with 1 on the target and 0 elsewhere. At each of 48 rounds, a floor tile averages its own previous value with those of its walkable neighbors. The readout uses features at 1, 2, 4, 8, 16, 24, 32 and 48 rounds, plus the target indicator, geometric proximity and number of open neighbors. The 11 shared readout weights are fitted; none of the averaging layers is trained. The scores are utilities, not calibrated probabilities.

The Node trainer uses BFS distances as labels. A legal move is optimal if it reduces distance to the active target by one, so two equally short options can both earn credit. After fitting with Adam, the trainer selects the checkpoint with the lowest development loss among checks every fourth epoch. The browser loads only the resulting weights and the inference code; it chooses the best-scoring legal direction, breaking ties in up, right, down, left order. BFS is neither a hidden fallback nor part of the browser bundle.

The [frozen evaluation](benchmark.json) reports both decisions and completed runs. The trained policy chose a shortest-path action for **2,220/2,220 held-out tile–target states**; the **128 rollouts** instead test whether repeated decisions finish each job from its starting tile. The two counts answer different questions and are not independent sets of maps.
