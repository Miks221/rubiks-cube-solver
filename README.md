# Rubik's Cube Solver — make.fun bounty entry

From-scratch Kociemba two-phase solver for the
`rubiks-cube-solver-01-run-20261129` bounty. No external solver library is
used or wrapped: the cube model, coordinates, move tables, symmetry reduction
and both search phases are implemented in this single file.

## Run

```
node /bot/main.ts
```

Reads `/input/<id>/cube.txt` (one 54-letter facelet string per cube),
writes `/output/<id>/solution.txt` (move string, half-turn metric).
Node 22, no dependencies. Deterministic: the search is bounded by counted
search steps, never by the wall clock, so the same input always yields the
same output.

## Method

- **Cube model:** cubie representation (corner/edge permutation +
  orientation), Kociemba facelet order (U, R, F, D, L, B).
- **G1 sandwich:** every candidate is `head + middle + tail`, with the
  middle in G1 = \<U, D, R2, L2, F2, B2\>. The six views are the cube and
  its inverse on each of the three axes.
- **Phase 1:** exact distance to G1 via a symmetry-reduced flip-slice
  table (cosets within 7 moves stored, within 8 as a bitmap). Tails are
  enumerated by coset from that table; the other two axes prune heads.
- **Phase 2:** IDA\* inside G1 with a depth cap.
- **Plan:** the ten cubes of a run share one budget of counted search
  steps, weighed by how long a step takes. Every cube gets all splits
  with |head| + |tail| ≤ 11; the rest of the budget goes to levels 12
  to 14 for the cubes whose best solution is still long, in the order of
  moves gained per step measured on random scrambles. The budget bounds
  the run time whatever the cubes are.

## Verified results

Practice set (kit scorer, 10 cubes, par 14–16):

| cube | moves | points |
|------|-------|--------|
| i001 | 16 | 812.5 |
| i002 | 17 | 822.8 |
| i003 | 16 | 812.5 |
| i004 | 15 | 896.9 |
| i005 | 17 | 908.7 |
| i006 | 16 | 812.5 |
| i007 | 16 | 812.5 |
| i008 | 17 | 822.8 |
| i009 | 18 | 832.1 |
| i010 | 17 | 822.8 |

**Score: 835,615 / 1,000,000** (10/10 answered, two executions byte for
byte the same under the kit's `grade-local`). House baseline (make.fun
two-phase 1.0.0) on the same set: **564,967**.

On six further 10-cube sets drawn with the kit's generator the mean score
is **829,892** (lowest 788,055, highest 856,914). A set takes 5 to 8 s on
one laptop x86 core under Node 22.23 (limit 60 s), tables included.

## Files

- `main.ts` — the whole solver + entry I/O.
- `README.md` — this file.
- `LICENSE` — MIT.
