# Rubik's Cube Solver — make.fun bounty entry

From-scratch Kociemba two-phase solver for the
`rubiks-cube-solver-01-run-20261129` bounty. No external solver library is
used or wrapped: the cube model, coordinates, move/pruning tables and both
search phases are implemented here, in this single file.

## Run

```
node /bot/main.ts
```

Reads `/input/<id>/cube.txt` (one 54-letter facelet string per cube),
writes `/output/<id>/solution.txt` (move string, half-turn metric).
Node 22, no dependencies. Deterministic: the search is bounded by node
counts, never by the wall clock, so the same input always yields the same
output.

## Method

- **Cube model:** cubie representation (corner/edge permutation +
  orientation), Kociemba facelet order (U, R, F, D, L, B).
- **Phase 1 (IDA\*):** reaches the G1 subgroup (corners/edges oriented,
  slice edges in the slice). Heuristic is the max of two combined pruning
  tables — flip+slice (2048×495) and twist+slice (2187×495) — built by BFS
  at startup. Phase-1 goals are collected (up to 300 per orientation),
  ranked by (phase-1 depth + phase-2 heuristic), and phase 2 is tried on
  the most promising first.
- **Phase 2 (IDA\*):** solves within G1 using the 10 phase-2 moves
  (U, D quarter/half turns; R, F, L, B half turns). Heuristic is the max
  of two combined tables — corner-perm+slice-perm and
  UD-edge-perm+slice-perm (40320×24 each).
- **Both orientations:** the cube and its inverse are solved and the
  shorter result kept; consecutive same-face moves are merged.
- **Budgets:** 30,000,000 nodes per orientation, 20,000 nodes per
  phase-2 endpoint. Whole set of 10 cubes solves in ~6 s on 1 CPU
  (limit is 60 s).

## Verified results (kit scorer, Node 22.18.0)

Practice set (10 cubes, par 14–16):

| cube | moves | points |
|------|-------|--------|
| i001 | 16 | 812.5 |
| i002 | 21 | 608.2 |
| i003 | 18 | 684.0 |
| i004 | 21 | 555.6 |
| i005 | 20 | 712.0 |
| i006 | 20 | 592.0 |
| i007 | 21 | 555.6 |
| i008 | 19 | 698.6 |
| i009 | 21 | 664.4 |
| i010 | 21 | 608.2 |

**Score: 649,090 / 1,000,000** (10/10 answered, gate passed).
House baseline (make.fun two-phase 1.0.0) on the same set: **564,967**.
This entry beats the baseline by 84,123 points.

On 20 independently drawn random 16–18-move scrambles (same generator
rules), the same entry scored **712,215** (average 18.8 moves, 20/20
solved), so the practice-set figure is not a fluke of that one draw.

## Files

- `main.ts` — the whole solver + entry I/O (22 KB).
- `README.md` — this file.
- `LICENSE` — MIT.
