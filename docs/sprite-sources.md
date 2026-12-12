# Cellar sprite atlas

Original art prepared for the Cheese Maze Lab. The runtime asset is `assets/sprites.png`, a 240 × 24 straight-alpha RGBA PNG with ten 24 × 24 cells in a single row. Map collision and game state are independent of the artwork.

## Artwork and build

Three original images were produced with the host's native image-generation tool: a cream overhead mouse facing right with a short pink tail, a two-object sheet containing a mint cellar arch and a cheddar wedge, and quiet plum floor / moss-brick texture swatches. No stock or repository artwork was used. No mascot artwork, source repository code, or third-party program is embedded in this atlas.

The packaging approach follows [Agent Sprite Forge v0.7.0, pinned source](https://github.com/0x0funky/agent-sprite-forge/tree/7c9266a681eb78b0061fe3a497274b4576acf71a), especially its `generate2dsprite` and `generate2dmap` workflows: generate art at source scale, measure native alpha, isolate frames and terrain, register at a common center, reduce into explicit palette clusters, and inspect at game size on light and dark. The tools were used as workflow references; the third-party scripts were not installed or executed. Reduction and registration were performed independently. The other three mouse facings are lossless quarter-turns or a reflection of the same game-size master, rather than independently generated characters. Mouse facings are static, not walk animations.

## Integration

| Column | Sprite | Layer |
|---:|---|---|
| 0 | floor | Ground, opaque |
| 1 | floor_alt | Ground, opaque |
| 2 | wall | Ground, opaque |
| 3 | wall_alt | Ground, opaque |
| 4 | exit | Object, transparent |
| 5 | cheese | Object, transparent |
| 6 | mouse_right | Actor, transparent |
| 7 | mouse_left | Actor, transparent |
| 8 | mouse_up | Actor, transparent |
| 9 | mouse_down | Actor, transparent |

Use the rectangular source at `(index * 24, 0, 24, 24)`, centered on its world cell. Draw ground first, then any object, then the actor. Disable image smoothing; use whole-pixel nearest-neighbor scaling when possible. All six overlay cells have clear margins. No collider should be derived from the RGBA silhouette.

## Export checks

- 25 nontransparent colors; alpha is exclusively 0 or 255. Hidden RGB under transparent pixels is zero.
- Opaque tile footprint: 576 / 576 pixels for all four ground variants.
- Mouse footprint: 186 visible pixels in every facing. Identical center anchor, 22-pixel long axis, no frame spill.
- SHA-256: `b83f9626d387dc4037bbb400bde6ad8961c98e11b684468b73f99abb61efca9e`.
