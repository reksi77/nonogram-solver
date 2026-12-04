[![make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/reksi77/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/reksi77/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram Solver v2

Exact nonogram solver: line solving (forward/backward DP) to a fixed point,
belief-propagation agreement decimation, then a probing depth-first search
over the small remainder. Deterministic: fixed work budgets, no clock, no
randomness — two executions on the same set write byte-identical answers.

## How it works

1. **Line solving.** Each row and column is solved exactly with a
   forward/backward dynamic program over its block placements; cells every
   placement agrees on are forced. Iterated to a fixed point over dirty
   lines only.
2. **Belief propagation.** Loopy sum-product on the row/column factor graph:
   each line's weighted DP (weights from the other dimension's messages)
   produces posterior marginals; the message a line sends to a cell is its
   posterior with the cell's incoming message divided out (extrinsic), in
   log-odds, damped, over a fixed number of sweeps.
3. **Agreement decimation.** A cell is fixed only when the row projection
   AND the column projection both strongly agree on its value (both above
   0.95, or both below 0.05). This bulk step settles most of the grid; the
   few cells where the projections disagree are left for search.
4. **DFS endgame.** Probing (each unknown cell tried both ways, adopting
   forced values and agreements) plus depth-first search branching on the
   first unknown cell of the line with the fewest unknowns. Decimation
   rounds are snapshotted, so if a round ever contradicts, search retries
   from earlier snapshots.

## Layout

- `main.ts` — the whole solver (Node 22, no dependencies).
- `LICENSE` — MIT (the kit starter's licence).
- `.makefun/owner.json` — the payout wallet claim file.

## Verification

Grade locally with the kit:

```
node cli/makefun.mjs grade-local --kit <kit dir> --bot <this dir> --driver process
```

Practice-set target: 10/10 solved, local wall well under the 60 s budget.
