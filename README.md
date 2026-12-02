[![make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/reksi77/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/reksi77/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

A fast, deterministic nonogram (paint-by-numbers) solver for make.fun's
"Build the best nonogram solver, 2 December 2026" bounty. It reads a set of
10 puzzles and writes a satisfying grid for each, in one run, inside the
60-second wall budget. The judge's bar is all 10 instances answered in
format with a score strictly above the house baseline (line-guess 1.0.0);
ties on score break toward the smaller entry, so the whole program is one
compact file — no dependencies, no lookup tables, no network.

## How it works

- **Exact line solving.** Each row and column is solved exactly with a
  forward/backward dynamic program over its block clues: a cell is fixed
  only when every consistent placement of the line agrees on it. Lines are
  re-solved only when a cell they touch changes, so propagation is cheap.
- **Full probing.** Every unknown cell is tried both ways on a copy of
  the settled grid; a value whose trial contradicts is ruled out, and
  cells both trials agree on are forced. Probing repeats until it stalls
  or a round stops paying for itself, so an uncrackable puzzle is
  abandoned fast instead of eating the set's budget.
- **Backtracking.** If probing stalls with few cells left, depth-first
  search branches on the most constrained line — whole-line placements
  when a line has few of them, otherwise one cell — on an explicit stack.
- **Deterministic.** Fixed ordering, no clock, no randomness; two runs
  produce byte-identical output. Work is budgeted by a line-solve count,
  never by wall time, and puzzles that probing cannot crack are abandoned
  fast so the rest of the set still gets solved.

## Results (practice set, `grade-local`)

- Score **600,000** — instances i001–i006 solved (1,000,000 each),
  i007–i010 unsolved; 10/10 answered in format.
- Both executions **9.8 s** of the 60 s budget; outputs byte-identical.
- Two extra sets drawn with the kit generator scored 600,000 and 500,000.

## Run

```sh
MAKEFUN_INPUT_DIR=<input> MAKEFUN_OUTPUT_DIR=<output> node main.ts
```

`main.ts` is the whole entry: Node 22, no dependencies, no network.
Each instance `<id>/puzzle.txt` holds `<width> <height>`, then one clue
line per row and one per column (`0` = empty clue); the answer is
`<id>/solution.txt`, `#` filled and `.` empty, one line per row.
