// Nonogram solver v2: exact line solving + belief-propagation agreement
// decimation + probing DFS endgame. Deterministic: fixed work budgets, no
// clock, no randomness. Solves every instance of a set in one run.
// Usage: MAKEFUN_INPUT_DIR=<dir> MAKEFUN_OUTPUT_DIR=<dir> node main.ts
// (defaults /input and /output). Each instance <id>/puzzle.txt holds
// "<width> <height>", then one clue line per row, then one per column;
// an empty clue is "0". Answer: <id>/solution.txt, '#' filled, '.' empty.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, F = 1, E = 2; // unknown, filled, empty

// ---------------------------------------------------------------------------
// Exact line solver (boolean forward/backward DP). Returns the forced cells
// (scratch array, valid until the next call) or null on contradiction.
// ---------------------------------------------------------------------------
const BS = { n: 0, k: 0 };
function bsc(n, k) {
  if (BS.n < n || BS.k < k) {
    BS.n = Math.max(n, BS.n); BS.k = Math.max(k, BS.k);
    const N = BS.n + 1, K = BS.k + 1;
    BS.pE = new Int32Array(N); BS.pF = new Int32Array(N);
    BS.fwd = new Uint8Array(K * N); BS.bwd = new Uint8Array(K * (N + 1));
    BS.cov = new Int32Array(N + 1); BS.out = new Int8Array(BS.n);
  }
  return BS;
}
function solveLineB(line, blocks) {
  const n = line.length, k = blocks.length, s = bsc(n, k);
  const { pE, pF, fwd, bwd, cov, out } = s;
  const N = n + 1;
  pE[0] = 0; pF[0] = 0;
  for (let i = 0; i < n; i++) { pE[i + 1] = pE[i] + (line[i] === E ? 1 : 0); pF[i + 1] = pF[i] + (line[i] === F ? 1 : 0); }
  for (let i = 0; i <= n; i++) fwd[i] = pF[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const b = blocks[j - 1];
    for (let i = 1; i <= n; i++) {
      let ok = line[i - 1] !== F && fwd[j * N + i - 1] ? 1 : 0;
      if (!ok) {
        const st = i - b;
        if (st >= 0 && pE[i] - pE[st] === 0) {
          if (j === 1) ok = fwd[st] ? 1 : 0;
          else ok = st >= 1 && line[st - 1] !== F && fwd[(j - 1) * N + st - 1] ? 1 : 0;
        }
      }
      fwd[j * N + i] = ok;
    }
  }
  if (!fwd[k * N + n]) return null;
  const M = n + 2;
  for (let i = 0; i <= n; i++) bwd[k * M + i] = pF[n] - pF[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const b = blocks[j];
    for (let i = n - 1; i >= 0; i--) {
      let ok = line[i] !== F && bwd[j * M + i + 1] ? 1 : 0;
      if (!ok) {
        const e = i + b;
        if (e <= n && pE[e] - pE[i] === 0) {
          if (j === k - 1) ok = bwd[k * M + e] ? 1 : 0;
          else ok = e < n && line[e] !== F && bwd[(j + 1) * M + e + 1] ? 1 : 0;
        }
      }
      bwd[j * M + i] = ok;
    }
  }
  cov.fill(0, 0, n + 1);
  for (let j = 0; j < k; j++) {
    const b = blocks[j];
    for (let st = 0; st + b <= n; st++) {
      if (pE[st + b] - pE[st] !== 0) continue;
      const left = j === 0 ? fwd[st] === 1 : st >= 1 && line[st - 1] !== F && fwd[j * N + st - 1] === 1;
      if (!left) continue;
      const e = st + b;
      const right = j === k - 1 ? bwd[k * M + e] === 1 : e < n && line[e] !== F && bwd[(j + 1) * M + e + 1] === 1;
      if (!right) continue;
      cov[st]++; cov[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += cov[c];
    const cf = run > 0;
    let ce = false;
    if (line[c] !== F) {
      for (let j = 0; j <= k; j++) {
        if (fwd[j * N + c] === 1 && bwd[j * M + c + 1] === 1) { ce = true; break; }
      }
    }
    if (!cf && !ce) return null;
    out[c] = cf && !ce ? F : !cf && ce ? E : U;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Weighted line DP for belief propagation. fw[i]/ew[i] are the weights of a
// cell being filled/empty (from the other dimension's messages, or 0/1 for
// fixed cells). Returns posterior marginals (scratch) or null if infeasible.
// Block weights use prefix products with an exact-zero count, falling back
// to a direct product when the prefix underflows.
// ---------------------------------------------------------------------------
const WS = { n: 0, k: 0 };
function wsc(n, k) {
  if (WS.n < n || WS.k < k) {
    WS.n = Math.max(n, WS.n); WS.k = Math.max(k, WS.k);
    const N = WS.n + 1, K = WS.k + 1;
    WS.lp = new Float64Array(N + 1); WS.pz = new Int32Array(N + 1);
    WS.Fw = new Float64Array(N * K); WS.Bw = new Float64Array((N + 1) * K);
    WS.cov = new Float64Array(N + 1); WS.out = new Float64Array(WS.n);
  }
  return WS;
}
function wLineDP(fw, ew, blocks) {
  const n = fw.length, k = blocks.length, W = k + 1, s = wsc(n, k);
  const { lp, pz, Fw, Bw, cov, out } = s;
  lp[0] = 1; pz[0] = 0;
  for (let i = 0; i < n; i++) {
    if (fw[i] === 0) { lp[i + 1] = lp[i]; pz[i + 1] = pz[i] + 1; }
    else { lp[i + 1] = lp[i] * fw[i]; pz[i + 1] = pz[i]; }
  }
  const blockW = (a, b) => {
    if (pz[b] - pz[a] > 0) return 0;
    const d = lp[b] / lp[a];
    if (d === d) return d; // not NaN: prefix products survived
    let p = 1; // underflowed: multiply the short block directly
    for (let c = a; c < b; c++) p *= fw[c];
    return p;
  };
  Fw[0] = 1;
  for (let j = 1; j <= k; j++) Fw[j] = 0; // zero blocks in zero cells: impossible
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      let v = Fw[(i - 1) * W + j] * ew[i - 1];
      if (j > 0) {
        const b = blocks[j - 1], st = i - b;
        if (st >= 0) {
          const bw = blockW(st, i);
          if (bw) {
            if (st === 0) { if (j === 1) v += bw; }
            else v += Fw[(st - 1) * W + j - 1] * ew[st - 1] * bw;
          }
        }
      }
      Fw[i * W + j] = v;
    }
  }
  const T = Fw[n * W + k];
  if (!T) return null;
  for (let j = 0; j < k; j++) Bw[n * W + j] = 0; // blocks left after the end: impossible
  Bw[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let v = Bw[(i + 1) * W + j] * ew[i];
      if (j < k) {
        const b = blocks[j], e = i + b;
        if (e <= n) {
          const bw = blockW(i, e);
          if (bw) {
            if (e === n) { if (j + 1 === k) v += bw; }
            else v += Bw[(e + 1) * W + j + 1] * ew[e] * bw;
          }
        }
      }
      Bw[i * W + j] = v;
    }
  }
  cov.fill(0, 0, n + 1);
  for (let j = 0; j < k; j++) {
    const b = blocks[j];
    for (let st = 0; st + b <= n; st++) {
      const e = st + b;
      const bw = blockW(st, e);
      if (!bw) continue;
      const pre = st === 0 ? (j === 0 ? 1 : 0) : Fw[(st - 1) * W + j] * ew[st - 1];
      if (!pre) continue;
      let suf = 0;
      if (e === n) suf = (j + 1 === k) ? 1 : 0;
      else suf = Bw[(e + 1) * W + j + 1] * ew[e];
      if (!suf) continue;
      const w = pre * bw * suf;
      cov[st] += w; cov[e] -= w;
    }
  }
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += cov[c];
    out[c] = run / T;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Propagation: exact line solving to a fixed point over dirty lines only.
// `seeds` are cells that changed since the grid was last at a fixed point
// (null = solve every line). Returns 'solved' | 'stuck' | 'bad'.
// ---------------------------------------------------------------------------
function propagate(W, H, rows, cols, grid, work, seeds) {
  const line = new Int8Array(Math.max(W, H));
  const dR = new Uint8Array(H), dC = new Uint8Array(W);
  if (!seeds) { dR.fill(1); dC.fill(1); }
  else for (const cell of seeds) { dR[(cell / W) | 0] = 1; dC[cell % W] = 1; }
  for (;;) {
    let changed = false, unknown = 0;
    for (let r = 0; r < H; r++) {
      if (!dR[r]) continue;
      dR[r] = 0;
      for (let c = 0; c < W; c++) line[c] = grid[r * W + c];
      work.n++;
      const f = solveLineB(line.subarray(0, W), rows[r]);
      if (!f) return 'bad';
      for (let c = 0; c < W; c++) {
        if (f[c] !== U && grid[r * W + c] === U) { grid[r * W + c] = f[c]; dC[c] = 1; changed = true; }
      }
    }
    for (let c = 0; c < W; c++) {
      if (!dC[c]) continue;
      dC[c] = 0;
      for (let r = 0; r < H; r++) line[r] = grid[r * W + c];
      work.n++;
      const f = solveLineB(line.subarray(0, H), cols[c]);
      if (!f) return 'bad';
      for (let r = 0; r < H; r++) {
        if (f[r] !== U && grid[r * W + c] === U) { grid[r * W + c] = f[r]; dR[r] = 1; changed = true; }
      }
    }
    for (let i = 0; i < W * H; i++) if (grid[i] === U) unknown++;
    if (!unknown) return 'solved';
    if (!changed) return 'stuck';
  }
}

// ---------------------------------------------------------------------------
// Belief propagation: loopy sum-product on the row/column factor graph.
// Messages are log-odds: mR (row factor -> cell) and mC (column factor ->
// cell), damped, fixed sweeps. Returns {mR, mC} or null if infeasible.
// ---------------------------------------------------------------------------
const clampLO = (x) => Math.max(-15, Math.min(15, x));
const sig = (x) => 1 / (1 + Math.exp(-x));
const logit = (p) => Math.log(p / (1 - p));
function runBP(W, H, rows, cols, grid, work, sweeps, damp) {
  const mR = new Float64Array(W * H), mC = new Float64Array(W * H);
  const fw = new Float64Array(Math.max(W, H)), ew = new Float64Array(Math.max(W, H));
  for (let sw = 0; sw < sweeps; sw++) {
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const g = grid[r * W + c];
        if (g === F) { fw[c] = 1; ew[c] = 0; }
        else if (g === E) { fw[c] = 0; ew[c] = 1; }
        else { const p = sig(clampLO(mC[c * H + r])); fw[c] = p; ew[c] = 1 - p; }
      }
      work.n++;
      const res = wLineDP(fw.subarray(0, W), ew.subarray(0, W), rows[r]);
      if (!res) return null;
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c] !== U) continue;
        const msg = clampLO(logit(Math.min(0.999999, Math.max(0.000001, res[c]))) - clampLO(mC[c * H + r]));
        const old = mR[r * W + c];
        mR[r * W + c] = old + damp * (msg - old);
      }
    }
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < H; r++) {
        const g = grid[r * W + c];
        if (g === F) { fw[r] = 1; ew[r] = 0; }
        else if (g === E) { fw[r] = 0; ew[r] = 1; }
        else { const p = sig(clampLO(mR[r * W + c])); fw[r] = p; ew[r] = 1 - p; }
      }
      work.n++;
      const res = wLineDP(fw.subarray(0, H), ew.subarray(0, H), cols[c]);
      if (!res) return null;
      for (let r = 0; r < H; r++) {
        if (grid[r * W + c] !== U) continue;
        const msg = clampLO(logit(Math.min(0.999999, Math.max(0.000001, res[r]))) - clampLO(mR[r * W + c]));
        const old = mC[c * H + r];
        mC[c * H + r] = old + damp * (msg - old);
      }
    }
  }
  return { mR, mC };
}

// ---------------------------------------------------------------------------
// Agreement decimation: fix a cell only when TWO independent BP runs (row
// projection AND column projection of each) all strongly agree on its value.
// Two replicas with different dynamics disagree exactly where one run's
// oscillation would otherwise fix a wrong cell. Returns the number of cells
// fixed, or -1 when a BP run is infeasible.
// ---------------------------------------------------------------------------
function decimate(W, H, rows, cols, grid, work, th, sweeps, damp) {
  const bp1 = runBP(W, H, rows, cols, grid, work, sweeps, damp);
  if (!bp1) return -1;
  const bp2 = runBP(W, H, rows, cols, grid, work, Math.max(20, (sweeps / 2) | 0), 0.5);
  if (!bp2) return -1;
  // Candidates: all four projections agree strongly. Fix only the BATCH
  // most extreme (by the weakest agreement), so one round never commits a
  // long tail of merely-good beliefs on stale messages.
  const cand = [];
  for (let i = 0; i < W * H; i++) {
    if (grid[i] !== U) continue;
    const c = (i % W) * H + ((i / W) | 0);
    const a1 = sig(bp1.mR[i]), b1 = sig(bp1.mC[c]);
    const a2 = sig(bp2.mR[i]), b2 = sig(bp2.mC[c]);
    if (a1 > th && b1 > th && a2 > th && b2 > th) cand.push([i, Math.min(a1, b1, a2, b2), F]);
    else if (a1 < 1 - th && b1 < 1 - th && a2 < 1 - th && b2 < 1 - th) cand.push([i, Math.min(1 - a1, 1 - b1, 1 - a2, 1 - b2), E]);
  }
  cand.sort((x, y) => y[1] - x[1]);
  let fixed = 0;
  for (const [i, , v] of cand) {
    if (fixed >= BATCH) break;
    grid[i] = v;
    fixed++;
  }
  return fixed;
}

// ---------------------------------------------------------------------------
// Probing: try every unknown cell both ways on copies; adopt a trial that
// solves, force the other value when one trial contradicts, and collect the
// cells both trials agree on. Returns 'solved' | 'bad' | 'progress' | 'none'.
// ---------------------------------------------------------------------------
function probeRound(W, H, rows, cols, grid, work) {
  const forced = new Map();
  for (let cell = 0; cell < W * H; cell++) {
    if (grid[cell] !== U) continue;
    if (work.n > work.limit || work.n > work.cap) break;
    const tF = grid.slice(); tF[cell] = F;
    const sF = propagate(W, H, rows, cols, tF, work, [cell]);
    if (sF === 'solved') { grid.set(tF); return 'solved'; }
    const tE = grid.slice(); tE[cell] = E;
    const sE = propagate(W, H, rows, cols, tE, work, [cell]);
    if (sE === 'solved') { grid.set(tE); return 'solved'; }
    if (sF === 'bad' && sE === 'bad') return 'bad';
    if (sF === 'bad') { forced.set(cell, E); continue; }
    if (sE === 'bad') { forced.set(cell, F); continue; }
    for (let i = 0; i < W * H; i++) {
      if (grid[i] === U && tF[i] !== U && tF[i] === tE[i]) forced.set(i, tF[i]);
    }
  }
  if (!forced.size) return 'none';
  const changed = [];
  for (const [cell, v] of forced) {
    if (grid[cell] === U) { grid[cell] = v; changed.push(cell); }
  }
  return changed.length ? 'progress' : 'none';
}

// Settle a grid: propagate, then probe until stuck/solved/bad. Probing is only
// worth it on a small remainder: on a big one almost no single-cell trial
// contradicts, so it just burns the budget.
function settle(W, H, rows, cols, grid, work) {
  for (;;) {
    const st = propagate(W, H, rows, cols, grid, work, null);
    if (st !== 'stuck') return st;
    let unk = 0; for (let i = 0; i < W * H; i++) if (grid[i] === U) unk++;
    if (unk > 600) return 'stuck';
    const p = probeRound(W, H, rows, cols, grid, work);
    if (p === 'solved' || p === 'bad') return p;
    if (p === 'none') return 'stuck';
  }
}

// First unknown cell of the line (row, then column) with the fewest unknowns.
function branchCell(W, H, grid) {
  let best = -1, bestN = 1e9;
  for (let r = 0; r < H; r++) {
    let n = 0, first = -1;
    for (let c = 0; c < W; c++) if (grid[r * W + c] === U) { n++; if (first < 0) first = r * W + c; }
    if (n > 0 && n < bestN) { bestN = n; best = first; }
  }
  for (let c = 0; c < W; c++) {
    let n = 0, first = -1;
    for (let r = 0; r < H; r++) if (grid[r * W + c] === U) { n++; if (first < 0) first = r * W + c; }
    if (n > 0 && n < bestN) { bestN = n; best = first; }
  }
  return best;
}

// Depth-first search over the settled remainder. Iterative, explicit stack.
// Stops when the shared work budget or the per-attempt cap is exceeded.
function dfs(W, H, rows, cols, grid, work, cap) {
  work.cap = cap;
  const stack = [{ grid: grid.slice(), next: 0 }];
  while (stack.length) {
    if (work.n > work.limit || work.n > cap) return null;
    const fr = stack[stack.length - 1];
    if (fr.next === 0) {
      const st = settle(W, H, rows, cols, fr.grid, work);
      if (st === 'solved') return fr.grid;
      if (st === 'bad') { stack.pop(); continue; }
      const cell = branchCell(W, H, fr.grid);
      if (cell < 0) { stack.pop(); continue; }
      fr.cell = cell;
    }
    if (fr.next >= 2) { stack.pop(); continue; }
    const v = fr.next === 0 ? F : E;
    fr.next++;
    const g = fr.grid.slice();
    g[fr.cell] = v;
    stack.push({ grid: g, next: 0 });
  }
  return null;
}

// ---------------------------------------------------------------------------
// Solve one puzzle: decimation rounds (snapshotted) then DFS on the stall.
// On contradiction, retry DFS from earlier snapshots.
// ---------------------------------------------------------------------------
const TH = 0.95, SWEEPS = 60, DAMP = 0.2, BATCH = 100000, MAX_ROUNDS = 12;
function solvePuzzle(W, H, rows, cols, work) {
  const grid = new Int8Array(W * H);
  const snaps = [];
  let bad = false;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const st = propagate(W, H, rows, cols, grid, work, null);
    if (st === 'solved') return grid;
    if (st === 'bad') { bad = true; break; }
    snaps.push(grid.slice());
    const fixed = decimate(W, H, rows, cols, grid, work, TH, SWEEPS, DAMP);
    if (fixed < 0) { bad = true; break; }
    if (fixed === 0) break; // stall: hand the remainder to DFS
    if (fixed < 50) break; // hard core: further rounds err more than they help
    if (work.n > work.limit) break;
  }
  // DFS from the latest snapshot backwards (skip the contradictory state).
  // At most 3 attempts, each capped, so one hard puzzle cannot eat the set.
  const starts = bad ? [...snaps].reverse() : [grid, ...[...snaps].reverse()];
  for (let ai = 0; ai < starts.length && ai < 2; ai++) {
    if (work.n > work.limit) break;
    const w0 = work.n;
    const r = dfs(W, H, rows, cols, starts[ai], work, work.n + 200000);
    if (r) return r;
    // A retry from an earlier snapshot only helps when the first attempt proved
    // the grid unsat quickly (a decimation error). If it burned the whole cap,
    // the remainder is just hard and the snapshot will fail the same way.
    if (work.n - w0 > 50000) break;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Driver: every instance of the set in one run, smallest first.
// ---------------------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const work = { n: 0, limit: 600000, cap: 1e18, glimit: 600000 }; // line-solve budget for the whole set
const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => {
  const raw = readFileSync(join(I, id, 'puzzle.txt'), 'utf8').trim().split('\n');
  const [W, H] = raw[0].split(' ').map(Number);
  const clue = (s) => s.trim() === '0' ? [] : s.trim().split(/\s+/).map(Number);
  const rows = raw.slice(1, 1 + H).map(clue), cols = raw.slice(1 + H, 1 + H + W).map(clue);
  return { id, W, H, rows, cols };
}).sort((a, b) => a.W * a.H - b.W * b.H);
for (const p of puzzles) {
  // Per-puzzle budget: one hard puzzle may not starve the rest of the set.
  work.limit = Math.min(work.glimit, work.n + 300000);
  const solved = solvePuzzle(p.W, p.H, p.rows, p.cols, work);
  const out = solved ?? new Int8Array(p.W * p.H);
  const lines = [];
  for (let r = 0; r < p.H; r++) {
    let s = '';
    for (let c = 0; c < p.W; c++) s += out[r * p.W + c] === F ? '#' : '.';
    lines.push(s);
  }
  mkdirSync(join(O, p.id), { recursive: true });
  writeFileSync(join(O, p.id, 'solution.txt'), lines.join('\n') + '\n');
}
