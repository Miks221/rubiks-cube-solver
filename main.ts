// Rubik's Cube solver entry for make.fun bounty rubiks-cube-solver-01-run-20261129.
// From-scratch Kociemba two-phase solver (no external solver library):
//   phase 1 (IDA*) orients corners/edges and places slice edges (G1) using
//   twist + flip+slice + twist+slice pruning tables;
//   phase 2 (IDA*) solves within G1 using corner+slice and edge+slice tables.
// Deterministic: same input always produces the same output (node budgets,
// never the wall clock, bound the search). Node 22, no dependencies.
// Repo size limit 1 MiB; this file is the whole solver.
// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261129.
// From-scratch implementation of Herbert Kociemba's two-phase algorithm.
// Plain JavaScript (no TypeScript-only syntax) so it runs as main.ts under Node 22+.
// Deterministic: all search is budgeted by node counts, never by the wall clock.
//
// Cube model: cubie form cp/co (8 corners), ep/eo (12 edges), faces U R F D L B.
// Move number m = face*3 + power, power 0 = quarter turn, 1 = half, 2 = counter-quarter.
// Facelet order (Kociemba): U R F D L B, 9 facelets each, row by row.

// ---------------------------------------------------------------- cube model
const FACES = 'URFDLB';
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m) => (m % 3 === 1 ? m : m + (m % 3 === 0 ? 2 : -2)); // U<->U', U2 stays

function applyBasic(cp, co, ep, eo, b) {
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 8; i++) { const f = b.cp[i]; ncp[i] = cp[f]; nco[i] = (co[f] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = b.ep[i]; nep[i] = ep[f]; neo[i] = (eo[f] + b.eo[i]) % 2; }
  return [ncp, nco, nep, neo];
}
// Apply move m (0..17) to cubie arrays in place via fresh arrays; returns [cp,co,ep,eo].
function applyMove(cp, co, ep, eo, m) {
  const b = BASIC[(m / 3) | 0];
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) { const r = applyBasic(cp, co, ep, eo, b); cp = r[0]; co = r[1]; ep = r[2]; eo = r[3]; }
  return [cp, co, ep, eo];
}

// Facelet <-> cubie conversion (Kociemba order U,R,F,D,L,B).
const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function faceletsToCubie(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function cubieToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

function isSolvedCubie(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Inverse of a cubie (verified by unit test: c * inv(c) == identity).
function invertCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------- coordinates
// twist: base-3 digits of co[0..6]; flip: bits of eo[0..10];
// slice: combinadic index of the 4 slice-edge positions (edges 8..11) among 12;
// cpIdx: Lehmer code of cp; epIdx: Lehmer code of ep[0..7] (UD edges); spIdx: Lehmer of ep[8..11].
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (() => {
  const t = [];
  for (let n = 0; n <= 12; n++) { t[n] = []; for (let k = 0; k <= 4; k++) t[n][k] = (k === 0 || k === n) ? 1 : (k > n ? 0 : t[n - 1][k - 1] + t[n - 1][k]); }
  return t;
})();

function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function flipOf(eo) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; }
function sliceOf(ep) {
  let idx = 0, seen = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { idx += Cnk[11 - i][4 - seen]; seen++; if (seen === 4) break; }
  }
  return idx;
}
function permIndex(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; idx += c * FACT[n - 1 - i]; }
  return idx;
}
function coordsOf(c) {
  return {
    tw: twistOf(c.co), fl: flipOf(c.eo), sl: sliceOf(c.ep),
    cp: permIndex(c.cp, 8), ep: permIndex(c.ep.slice(0, 8), 8),
    sp: permIndex(c.ep.slice(8).map((e) => e - 8), 4),
  };
}

// Build a representative cubie from a single coordinate (other coordinates solved).
function cubieFromTwist(t) {
  const co = new Array(8).fill(0); let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co, ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
}
function cubieFromFlip(f) {
  const eo = new Array(12).fill(0); let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo };
}
function cubieFromSlice(s) {
  // Decode combinadic: choosing position i adds C(11-i, rem) (the combinations that
  // skip i come first), so s >= C(11-i, rem) means i IS chosen.
  const pos = []; let rem = 4;
  for (let i = 0; i < 12 && rem > 0; i++) {
    if (s >= Cnk[11 - i][rem]) { pos.push(i); s -= Cnk[11 - i][rem]; rem--; }
  }
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const ud = [0, 1, 2, 3, 4, 5, 6, 7], sl = [8, 9, 10, 11];
  let ui = 0, si = 0;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? sl[si++] : ud[ui++];
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
}
function permFromIndex(idx, n) {
  const p = [], avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (idx / f) | 0; idx -= q * f; p.push(avail.splice(q, 1)[0]); }
  return p;
}
function cubieFromCp(idx) {
  return { cp: permFromIndex(idx, 8), co: new Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: new Array(12).fill(0) };
}
function cubieFromEp(idx) {
  const ep = permFromIndex(idx, 8).concat([8, 9, 10, 11]);
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
}
function cubieFromSp(idx) {
  const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permFromIndex(idx, 4).map((e) => e + 8));
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
}

// ---------------------------------------------------------------- move tables
// Flat tables: table[coord * 18 + move] = new coord.
function buildMoveTable(size, fromCoord, readCoord, moves) {
  const tab = new Int32Array(size * 18);
  const ms = moves ?? [...Array(18).keys()];
  for (let v = 0; v < size; v++) {
    const c0 = fromCoord(v);
    for (const m of ms) {
      const r = applyMove(c0.cp.slice(), c0.co.slice(), c0.ep.slice(), c0.eo.slice(), m);
      tab[v * 18 + m] = readCoord({ cp: r[0], co: r[1], ep: r[2], eo: r[3] });
    }
  }
  return tab;
}

let TW_MOVE, FL_MOVE, SL_MOVE, CP_MOVE, EP_MOVE, SP_MOVE;
let TW_P, FL_P, SL_P, CP_P, EP_P, SP_P, FSL_P, TWSL_P, CPSP_P, EPSP_P;
let TABLES_READY = false;

function bfsPrune(size, moveTab, moves, goal) {
  const dist = new Int8Array(size).fill(-1);
  dist[goal] = 0;
  const q = [goal];
  for (let h = 0; h < q.length; h++) {
    const v = q[h], d = dist[v] + 1;
    for (const m of moves) {
      const w = moveTab[v * 18 + m];
      if (dist[w] === -1) { dist[w] = d; q.push(w); }
    }
  }
  return dist;
}
const ALL18 = [...Array(18).keys()];
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function initTables() {
  if (TABLES_READY) return;
  TW_MOVE = buildMoveTable(2187, cubieFromTwist, (c) => twistOf(c.co));
  FL_MOVE = buildMoveTable(2048, cubieFromFlip, (c) => flipOf(c.eo));
  SL_MOVE = buildMoveTable(495, cubieFromSlice, (c) => sliceOf(c.ep));
  CP_MOVE = buildMoveTable(40320, cubieFromCp, (c) => permIndex(c.cp, 8));
  // EP/SP coordinates are only defined inside G1 (slice edges in the slice).
  // Phase-2 moves never move a slice edge out of the slice, so the table entries
  // for P2MOVES are well-defined; other entries stay 0 and are never used.
  EP_MOVE = buildMoveTable(40320, cubieFromEp, (c) => permIndex(c.ep.slice(0, 8), 8), P2MOVES);
  SP_MOVE = buildMoveTable(24, cubieFromSp, (c) => permIndex(c.ep.slice(8).map((e) => e - 8), 4), P2MOVES);
  TW_P = bfsPrune(2187, TW_MOVE, ALL18, 0);
  FL_P = bfsPrune(2048, FL_MOVE, ALL18, 0);
  SL_P = bfsPrune(495, SL_MOVE, ALL18, 0);
  // Combined flip+slice pruning table (2048 x 495 = 1,013,760 states).
  // Much stronger than max(flip, slice) alone: flip and slice interact, so the
  // combined distance is typically 2-3 higher, which prunes the phase-1 tree
  // by orders of magnitude. Built by BFS over (flip, slice) using the two
  // move tables (index = flip * 495 + slice).
  FSL_P = (() => {
    const N = 2048 * 495;
    const dist = new Int8Array(N).fill(-1);
    dist[0] = 0;
    const q = [0];
    for (let h = 0; h < q.length; h++) {
      const v = q[h], d = dist[v] + 1;
      const fl = (v / 495) | 0, sl = v % 495;
      const fb = fl * 18, sb = sl * 18;
      for (let m = 0; m < 18; m++) {
        const w = FL_MOVE[fb + m] * 495 + SL_MOVE[sb + m];
        if (dist[w] === -1) { dist[w] = d; q.push(w); }
      }
    }
    return dist;
  })();
  // Combined twist+slice pruning table (2187 x 495 = 1,082,565 states).
  // Same idea as FSL_P: twist and slice interact, so the combined distance
  // is stronger than max(twist, slice) alone.
  TWSL_P = (() => {
    const N = 2187 * 495;
    const dist = new Int8Array(N).fill(-1);
    dist[0] = 0;
    const q = [0];
    for (let h = 0; h < q.length; h++) {
      const v = q[h], d = dist[v] + 1;
      const tw = (v / 495) | 0, sl = v % 495;
      const tb = tw * 18, sb = sl * 18;
      for (let m = 0; m < 18; m++) {
        const w = TW_MOVE[tb + m] * 495 + SL_MOVE[sb + m];
        if (dist[w] === -1) { dist[w] = d; q.push(w); }
      }
    }
    return dist;
  })();
  CP_P = bfsPrune(40320, CP_MOVE, P2MOVES, 0);  EP_P = bfsPrune(40320, EP_MOVE, P2MOVES, 0);
  SP_P = bfsPrune(24, SP_MOVE, P2MOVES, 0);
  // Combined phase-2 pruning tables: corner-perm + slice-perm and
  // UD-edge-perm + slice-perm (40320 x 24 = 967,680 states each).
  // Much stronger than max(cp, ep, sp) alone, so phase-2 searches find
  // solutions in far fewer nodes and bad endpoints are recognised cheaply.
  const buildCombined = (moveA, moveB) => {
    const N = 40320 * 24;
    const dist = new Int8Array(N).fill(-1);
    dist[0] = 0;
    const q = [0];
    for (let h = 0; h < q.length; h++) {
      const v = q[h], d = dist[v] + 1;
      const a = (v / 24) | 0, b = v % 24;
      const ab = a * 18, bb = b * 18;
      for (const m of P2MOVES) {
        const w = moveA[ab + m] * 24 + moveB[bb + m];
        if (dist[w] === -1) { dist[w] = d; q.push(w); }
      }
    }
    return dist;
  };
  CPSP_P = buildCombined(CP_MOVE, SP_MOVE);
  EPSP_P = buildCombined(EP_MOVE, SP_MOVE);
  TABLES_READY = true;
}

// ---------------------------------------------------------------- search
// Shared search state (single-threaded, reused across cubes).
const search = { nodes: 0, budget: 0, best: null, bestLen: 1e9 };
// Per-endpoint phase-2 node budget (tunable; see bench). A good endpoint solves
// in a few thousand nodes; a bad one must not drain the per-cube budget.
const P2_BUDGET = 20000;
const ENDPOINTS = 300;


// Diagnostics (accumulate across calls; reset by caller).
const stats = { phase1Nodes: 0, phase2Nodes: 0, phase2Calls: 0, phase2Solved: 0, phase1Goals: 0, maxDepth1: 0 };

// Phase 2: IDA* over (cp, ep, sp) with the 10 phase-2 moves.
// Returns move list (relative to the phase-1 endpoint) or null.
function phase2(cp, ep, sp, maxDepth, nodeBudget) {
  const startNodes = search.nodes;
  stats.phase2Calls++;
  const limit = () => startNodes + nodeBudget;
  const path = [];
  let found = null;
  function dfs(cp, ep, sp, depth, maxD, prevFace) {
    if (found) return true;
    if (++search.nodes > limit()) return false;
    const h = Math.max(CPSP_P[cp * 24 + sp], EPSP_P[ep * 24 + sp]);
    if (depth + h > maxD) return false;
    if (h === 0) { found = path.slice(); return true; }
    for (const m of P2MOVES) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      path.push(m);
      if (dfs(CP_MOVE[cp * 18 + m], EP_MOVE[ep * 18 + m], SP_MOVE[sp * 18 + m], depth + 1, maxD, face)) return true;
      path.pop();
      if (search.nodes > limit()) return false;
    }
    return false;
  }
  const h0 = Math.max(CPSP_P[cp * 24 + sp], EPSP_P[ep * 24 + sp]);
  for (let d = h0; d <= maxDepth; d++) {
    if (dfs(cp, ep, sp, 0, d, -1)) { stats.phase2Solved++; stats.phase2Nodes += search.nodes - startNodes; return found; }
    if (search.nodes > limit()) { stats.phase2Nodes += search.nodes - startNodes; return null; }
  }
  stats.phase2Nodes += search.nodes - startNodes;
  return null;
}

// Phase 1: IDA* over (twist, flip, slice). Collects phase-1 goals first
// (re-applying the phase-1 moves to the original cube to get the real G1
// state — the (cp, ep, sp) coordinates are only meaningful inside G1, so
// they are not tracked through the phase-1 search), then tries phase 2 on
// the most promising endpoints first, ranked by (phase-1 depth + phase-2
// heuristic). This spends the phase-2 budget where a short total is most
// likely instead of on whichever endpoint the DFS happened to reach first.
function phase1(orig, maxD1, maxD2, nodeBudget, endpoints) {
  const startNodes = search.nodes;
  const limit = () => startNodes + nodeBudget;
  const start = coordsOf(orig);
  let best = null, bestLen = 1e9;
  const goals = []; // {path, cp, ep, sp, depth, h2}
  const path = [];
  const h1 = (tw, fl, sl) => Math.max(FSL_P[fl * 495 + sl], TWSL_P[tw * 495 + sl]);
  const h2of = (cp, ep, sp) => Math.max(CPSP_P[cp * 24 + sp], EPSP_P[ep * 24 + sp]);

  function applyPath(cubie, moves) {
    let { cp, co, ep, eo } = { cp: cubie.cp.slice(), co: cubie.co.slice(), ep: cubie.ep.slice(), eo: cubie.eo.slice() };
    for (const m of moves) { const r = applyMove(cp, co, ep, eo, m); cp = r[0]; co = r[1]; ep = r[2]; eo = r[3]; }
    return { cp, co, ep, eo };
  }

  function dfs(tw, fl, sl, depth, maxD, prevFace) {
    if (goals.length >= endpoints || search.nodes > limit()) return;
    if (++search.nodes > limit()) return;
    const h = h1(tw, fl, sl);
    if (depth + h > maxD) return;
    if (h === 0) {
      const c2 = coordsOf(applyPath(orig, path));
      goals.push({ path: path.slice(), cp: c2.cp, ep: c2.ep, sp: c2.sp, depth, h2: h2of(c2.cp, c2.ep, c2.sp) });
      stats.phase1Goals++;
      return;
    }
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      // Skip a move on the face opposite the previous face when it would duplicate
      // the reverse order (U D... == D U...): only allow opposite-face pairs in one order.
      if (prevFace >= 0) {
        const pf = prevFace;
        const opp = (f) => (f + 3) % 6;
        if (opp(pf) === face && face < pf) continue;
      }
      path.push(m);
      dfs(TW_MOVE[tw * 18 + m], FL_MOVE[fl * 18 + m], SL_MOVE[sl * 18 + m], depth + 1, maxD, face);
      path.pop();
      if (goals.length >= endpoints || search.nodes > limit()) return;
    }
  }

  const h0 = h1(start.tw, start.fl, start.sl);
  for (let d = h0; d <= maxD1; d++) {
    stats.maxDepth1 = Math.max(stats.maxDepth1, d);
    dfs(start.tw, start.fl, start.sl, 0, d, -1);
    if (goals.length >= endpoints || search.nodes > limit()) break;
  }

  // Try phase 2 on the most promising endpoints first (smallest lower bound
  // on the total length). Skip any endpoint that cannot beat the best found.
  goals.sort((a, b) => (a.depth + a.h2) - (b.depth + b.h2) || a.depth - b.depth);
  for (const g of goals) {
    if (g.depth + g.h2 >= bestLen) continue; // cannot beat the best total
    const remaining = limit() - search.nodes;
    if (remaining <= 0) break;
    const p2 = phase2(g.cp, g.ep, g.sp, Math.min(maxD2, bestLen - g.depth - 1), Math.min(remaining, P2_BUDGET));
    if (p2) {
      const total = g.path.concat(p2);
      if (total.length < bestLen) { best = total; bestLen = total.length; }
    }
  }
  return best;
}

// Solve one cube (facelet string) -> move list (numbers) or null.
// Tries the cube and its inverse, each with a node budget.
function solveOne(facelets, nodeBudget) {
  const c = faceletsToCubie(facelets);
  if (!c) return null;
  let best = null, bestLen = 1e9;
  // Direct orientation.
  const r1 = phase1(c, 13, 18, nodeBudget, ENDPOINTS);
  if (r1 && r1.length < bestLen) { best = r1; bestLen = r1.length; }
  // Inverse cube: solve it, then invert the solution.
  const inv = invertCubie(c);
  const r2 = phase1(inv, 13, 18, nodeBudget, ENDPOINTS);
  if (r2) {
    const inv2 = r2.slice().reverse().map(invMove);
    if (inv2.length < bestLen) { best = inv2; bestLen = inv2.length; }
  }
  return best;
}

// Merge consecutive same-face moves (U U -> U2, U U' -> cancel, U2 U -> U').
function mergeMoves(moves) {
  const out = [];
  for (const m of moves) {
    const last = out[out.length - 1];
    if (last !== undefined && (last / 3 | 0) === (m / 3 | 0)) {
      const tot = (last % 3) + (m % 3) + 2; // quarter turns summed (power+1 each)
      out.pop();
      const rem = tot % 4;
      if (rem === 1) out.push(((m / 3) | 0) * 3 + 0);
      else if (rem === 2) out.push(((m / 3) | 0) * 3 + 1);
      else if (rem === 3) out.push(((m / 3) | 0) * 3 + 2);
    } else out.push(m);
  }
  return out;
}

// ---------------------------------------------------------------- entry I/O
// (The entry main.ts is this file's solver plus a small I/O wrapper; see entry/.)

// ---------------------------------------------------------------- entry I/O
// Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt.
// Env overrides (for local testing only): MAKEFUN_INPUT_DIR, MAKEFUN_OUTPUT_DIR.
import { mkdirSync as __mkdir, readdirSync as __readdir, readFileSync as __read, writeFileSync as __write } from 'node:fs';
import { join as __join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const NODE_BUDGET = 30000000; // per orientation (direct + inverse), ~5 s for 10 cubes

initTables();
for (const id of __readdir(INPUT_DIR).sort()) {
  const facelets = __read(__join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const moves = solveOne(facelets, NODE_BUDGET);
  const merged = moves ? mergeMoves(moves) : [];
  __mkdir(__join(OUTPUT_DIR, id), { recursive: true });
  __write(__join(OUTPUT_DIR, id, 'solution.txt'), merged.map(moveName).join(' ') + '\n');
}
