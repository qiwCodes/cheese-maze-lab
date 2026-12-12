# Reading the demo maze

`M` marks the mouse's start, `C` the cheese, `E` the exit, `.` a floor tile and `#` a wall. Each move goes one tile up, right, down or left. Bumping a wall doesn't count as a move.

```text
#######
#M...E#
#.###.#
#..C..#
#######
#######
#######
```

For the exit alone, move right four times along the upper corridor. For cheese first, move down twice, right twice to pick up the cheese, right twice more, then up twice to the exit. Walking onto the exit before collecting the cheese doesn't end that run.

The cheese is four moves from the start and four from the exit. Adding those distances gives eight moves for the cheese job, even before you load a model. The [board tests](../test/maze.test.mjs) check the pickup and both finishes against the [game rules](../src/maze.mjs).

## What is fixed and what is trained?

The `activeTarget` rule chooses the cheese or the exit. The [encoder](../src/policy.mjs) starts with a 1 on that tile and a 0 everywhere else. Each floor tile averages its previous value with those of its open neighbors. The encoder repeats this 48 times and keeps features from rounds 1, 2, 4, 8, 16, 24, 32 and 48. The target flag, geometric proximity and number of open neighbors bring the total to 11 features per tile.

The [trainer](../scripts/train.mjs) fits one weight per feature. All directions share the same weights; the averaging rounds never change. BFS supplies the labels: any legal step that cuts the distance to the target by one is correct. The trainer uses Adam to fit the weights, checks development loss every four epochs and keeps the checkpoint with the lowest loss.

At play time the mouse's position determines which neighboring tiles to score. The scores rank moves; they aren't probabilities. Ties go to the first legal move in up, right, down, left order. BFS stays in the offline tools.

## What the benchmark counts

In the [frozen test](benchmark.json), the trained model chose a shortest-path step in all 2,220 tested combinations of tile and target. The 128 full runs ask a different question: do those decisions take the mouse from its starting tile to the required finish? Both counts come from the same 64 held-out boards.
