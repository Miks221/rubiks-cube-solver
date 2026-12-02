// Rubik's Cube solver entry for make.fun bounty rubiks-cube-solver-01-run-20261129.
// From-scratch implementation of Herbert Kociemba's two-phase algorithm, no solver library.
// Plain JavaScript (no TypeScript-only syntax), Node 22, no dependencies.
//
// G1 = <U, D, R2, L2, F2, B2>. The search looks for solutions of the shape
//     head (any moves)  +  middle (G1 moves)  +  tail (any moves)
// level by level in |head| + |tail|, on all three axes, for the cube and for its inverse.
// A tail is tried by putting its moves in front of the cube; what is left is the classic
// two-phase problem, head = phase 1, middle = phase 2. The tails are not listed move by move
// but by the coset they belong to, straight from the table, and only where the cube they make
// is close enough to G1 for the head.
// Phase 1 is pruned by the exact distance to G1: a symmetry-reduced table knows every coset
// within 7 moves of G1 and a bitmap every coset within 8, so the cost of a head length is the
// number of move sequences 8 moves short of it. The other two axes prune too: the moves that
// are left must also bring the cube into the G1 of each of them.
// The cubes of a run share one budget of search steps, spent where a shorter solution is
// likeliest (see the plan above solveAll).
//
// Deterministic: the work is bounded by counted search steps, never by the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Cubie form: cp/co (8 corners), ep/eo (12 edges). Faces U R F D L B.
// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
// Move m = face * 3 + power (0 quarter turn, 1 half turn, 2 counter-quarter turn).
// Facelets in Kociemba's order: U R F D L B, nine each, row by row.
const FACES = 'URFDLB';
const cubie = (cp, co, ep, eo) => ({ cp, co, ep, eo });
const identity = () => cubie([0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const BASIC = [
  cubie([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // U
  cubie([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // R
  cubie([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]), // F
  cubie([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // D
  cubie([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // L
  cubie([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]), // B
];

// o = a * b (first a, then b); o must not be a or b. Corner orientations 3..5 mark a mirrored
// cube (only the symmetries below use them).
function mulCorners(a, b, o) {
  for (let i = 0; i < 8; i++) {
    const j = b.cp[i], oa = a.co[j], ob = b.co[i];
    let r;
    if (oa < 3) { r = oa + ob; if (ob < 3) { if (r >= 3) r -= 3; } else if (r >= 6) r -= 3; }
    else { r = oa - ob; if (ob < 3) { if (r < 3) r += 3; } else if (r < 0) r += 3; }
    o.cp[i] = a.cp[j]; o.co[i] = r;
  }
  return o;
}
function mulEdges(a, b, o) {
  for (let i = 0; i < 12; i++) { const j = b.ep[i]; o.ep[i] = a.ep[j]; o.eo[i] = a.eo[j] ^ b.eo[i]; }
  return o;
}
const mulInto = (a, b, o) => mulEdges(a, b, mulCorners(a, b, o));
const mul = (a, b) => mulInto(a, b, identity());
function inverse(c) {
  const o = identity();
  for (let i = 0; i < 8; i++) { o.cp[c.cp[i]] = i; o.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { o.ep[c.ep[i]] = i; o.eo[c.ep[i]] = c.eo[i]; }
  return o;
}
const sameCubie = (a, b) => a.cp.join() === b.cp.join() && a.co.join() === b.co.join() && a.ep.join() === b.ep.join() && a.eo.join() === b.eo.join();

const MOVES = [];
for (let f = 0; f < 6; f++) { MOVES.push(BASIC[f], mul(BASIC[f], BASIC[f]), mul(mul(BASIC[f], BASIC[f]), BASIC[f])); }
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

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

// Facelet string -> cubie, or null when the string is not a cube that can be solved.
function faceletsToCubie(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = identity();
  const seenC = new Set(), seenE = new Set();
  let twist = 0, flip = 0;
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const name = s[CORNER_FACELET[i][ori]] + s[CORNER_FACELET[i][(ori + 1) % 3]] + s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.indexOf(name);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori; twist += ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.indexOf(a + b), o = 0;
    if (j < 0) { j = EDGE_COLOR.indexOf(b + a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o; flip += o;
  }
  if (twist % 3 !== 0 || flip % 2 !== 0 || permParity(c.cp) !== permParity(c.ep)) return null;
  return c;
}
function permParity(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) s ^= 1;
  return s;
}

// ---------------------------------------------------------------- coordinates
// twist: co[0..6] base 3. flip: eo[0..10] base 2.
// ss ("sorted slice"): where the four slice edges FR FL BL BR sit (combination, 0..494) * 24
//   + the order they sit in (0..23). ss / 24 is the phase-1 slice coordinate; inside G1 ss < 24
//   and it is the permutation of the slice edges.
// cp: corner permutation. ep8: permutation of the eight U/D edges (defined inside G1).
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = new Int32Array(12 * 5); // CNK[n * 5 + k] = n choose k
for (let n = 0; n < 12; n++) for (let k = 0; k < 5; k++) CNK[n * 5 + k] = k === 0 ? 1 : n === 0 ? 0 : CNK[(n - 1) * 5 + k - 1] + (k < n ? CNK[(n - 1) * 5 + k] : 0);

function permIndex(p, n, at = 0) {
  let idx = 0;
  for (let i = 0; i < n; i++) { let c = 0; const v = p[at + i]; for (let j = i + 1; j < n; j++) if (p[at + j] < v) c++; idx += c * FACT[n - 1 - i]; }
  return idx;
}
function permFromIndex(idx, n) {
  const p = [], avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i], q = (idx / f) | 0; idx -= q * f; p.push(avail.splice(q, 1)[0]); }
  return p;
}
// The coordinate readers take the bare arrays, so they also read the typed arrays of the search.
const twistOf = (co) => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; };
const flipOf = (eo) => { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; };
const SS_TMP = [0, 0, 0, 0];
const ssOf = (ep, at = 0) => {
  let a = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[at + i] >= 8) { a += CNK[(11 - i) * 5 + 4 - k]; SS_TMP[k++] = ep[at + i]; }
  return a * 24 + permIndex(SS_TMP, 4);
};
const setTwist = (c, t) => { let s = 0; for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; s += c.co[i]; t = (t / 3) | 0; } c.co[7] = (3 - (s % 3)) % 3; };
const setFlip = (c, f) => { let s = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = f & 1; s += c.eo[i]; f >>= 1; } c.eo[11] = s & 1; };
const setSS = (c, ss) => {
  let a = (ss / 24) | 0, rem = 4, u = 0;
  const order = permFromIndex(ss % 24, 4);
  for (let i = 0; i < 12; i++) {
    const n = CNK[(11 - i) * 5 + rem];
    if (rem > 0 && a >= n) { a -= n; c.ep[i] = 8 + order[4 - rem]; rem--; } else c.ep[i] = u++;
  }
};
const setCp = (c, v) => { c.cp = permFromIndex(v, 8); };
const setEp8 = (c, v) => { c.ep = permFromIndex(v, 8).concat([8, 9, 10, 11]); };

// ---------------------------------------------------------------- tables
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_SS = 11880, N_PERM = 40320;
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2
const G1_FACE = G1_MOVES.map((m) => (m / 3) | 0);
const MOVE_CP = MOVES.map((m) => Uint8Array.from(m.cp)), MOVE_CO = MOVES.map((m) => Uint8Array.from(m.co));
const MOVE_EP = MOVES.map((m) => Uint8Array.from(m.ep)), MOVE_EO = MOVES.map((m) => Uint8Array.from(m.eo));

let TW_MOVE, FL_MOVE, SL_MOVE, SS_MOVE, CP_MOVE; // [coord * 18 + move]; SL is the slice coordinate, ss / 24
let CP2, EP2, SP2;                      // phase 2: [coord * 10 + index into G1_MOVES]
let CPSP, EPSP;                         // phase-2 distance lower bounds: [perm * 24 + slice perm]

function buildMoveTable(n, set, get, corners) {
  const t = new Uint16Array(n * 18), step = corners ? mulCorners : mulEdges;
  const a = identity(), b = identity();
  for (let v = 0; v < n; v++) {
    const c0 = identity();
    set(c0, v);
    for (let f = 0; f < 6; f++) {
      let c = c0;
      for (let p = 0; p < 3; p++) { const o = p === 1 ? b : a; step(c, BASIC[f], o); t[v * 18 + f * 3 + p] = get(o); c = o; }
    }
  }
  return t;
}

// Breadth-first distances over (perm, slice perm) with the ten phase-2 moves.
function buildPhase2Table(permMove) {
  const n = N_PERM * 24, t = new Uint8Array(n).fill(255), q = new Int32Array(n);
  t[0] = 0;
  let tail = 1;
  for (let h = 0; h < tail; h++) {
    const v = q[h], d = t[v] + 1, a = ((v / 24) | 0) * 10, b = (v % 24) * 10;
    for (let k = 0; k < 10; k++) {
      const w = permMove[a + k] * 24 + SP2[b + k];
      if (t[w] === 255) { t[w] = d; q[tail++] = w; }
    }
  }
  return t;
}

// Exact phase-1 distance (moves to G1) of the cosets near G1.
// A coset is (twist, flip, slice): 2187 * 2048 * 495 of them, 13.2 million within 7 moves of
// G1 and 138 million within 8. The 16 symmetries that keep the U-D axis (rotations about it,
// the half turn about F-B, the left-right mirror) map G1 to itself, so symmetric cosets share
// a distance: (flip, slice) is reduced to one of 64,430 classes and the twist is carried along
// by the same symmetry. A coset is then key = class * 2187 + twist, and
//   P1_ENTRY   holds twist and distance of the 0.83 million keys within 7 moves, class after
//              class and sorted by twist; P1_START[class] is where a class starts. At two
//              bytes a key the table is small enough for the processor's cache,
//   P1_DOWN    the moves that bring such a key one step closer (filled in when first asked for),
//   P1_BITS    one bit per key: within 8 moves or not,
//   CLASS_DIST the least distance among the keys of a class (9: none within 8 moves),
//   P1_KEYS    the keys within 7 moves, by distance and sorted within a distance; P1_LEVEL[d]
//              is where distance d starts.
// The search walks in these terms: a coset c is (class, twist, s) with S_s * c * S_s^-1 = the
// class's representative with that twist. A move m of c is the move SYM_MOVE[s * 18 + m] of the
// representative, FS_MOVE[class * 18 + move] = class' * 16 + s' is where that takes it, the
// twist follows by TW_MOVE and TW_CONJ, and the new s is SYM_MUL[s' * 16 + s].
let FS_CLASS, FS_RAW, FS_MOVE, TW_CONJ, SYM_MOVE, SYM_INV, SYM_MUL, P1_START, P1_ENTRY, P1_DOWN, P1_BITS, CLASS_DIST, P1_KEYS;
const P1_LEVEL = new Int32Array(9);

// The place in P1_ENTRY of a coset within 7 moves of G1 (its distance is P1_ENTRY[slot] & 7),
// else -1.
function slotOf(cls, tw) {
  const lo = P1_START[cls], n = P1_START[cls + 1] - lo;
  if (n === 0) return -1;
  // The twists of a class are spread evenly enough to guess the place and walk the rest.
  const want = tw << 3, end = lo + n;
  let i = lo + ((tw * n * (1 / N_TWIST)) | 0);
  if (P1_ENTRY[i] < want) { for (i++; i < end && P1_ENTRY[i] < want; i++); if (i === end) return -1; }
  else while (i > lo && P1_ENTRY[i - 1] >= want) i--;
  return P1_ENTRY[i] >>> 3 === tw ? i : -1;
}
// Bit m of the result: move m of the representative brings the coset of this slot, which is
// of class cls, one move closer to G1. Bit 18 marks the entry as computed.
function p1Down(slot, cls) {
  let mask = P1_DOWN[slot];
  if (mask !== 0) return mask;
  const e = P1_ENTRY[slot], d1 = (e & 7) - 1, cb = cls * 18, tb = (e >>> 3) * 18;
  mask = 1 << 18;
  for (let m = 0; m < 18; m++) {
    const c = FS_MOVE[cb + m], cls2 = c >>> 4;
    if (CLASS_DIST[cls2] > d1) continue;
    const s = slotOf(cls2, TW_CONJ[(TW_MOVE[tb + m] << 4) | (c & 15)]);
    if (s >= 0 && (P1_ENTRY[s] & 7) === d1) mask |= 1 << m;
  }
  return (P1_DOWN[slot] = mask);
}

function buildPhase1Table() {
  // The 16 symmetries, generated from three of them.
  const S_F2 = cubie([5, 4, 7, 6, 1, 0, 3, 2], [0, 0, 0, 0, 0, 0, 0, 0], [6, 5, 4, 7, 2, 1, 0, 3, 9, 8, 11, 10], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const S_U4 = cubie([3, 0, 1, 2, 7, 4, 5, 6], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10], [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
  const S_LR2 = cubie([1, 0, 3, 2, 5, 4, 7, 6], [3, 3, 3, 3, 3, 3, 3, 3], [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const sym = [identity()];
  for (let i = 0; i < sym.length; i++) {
    for (const g of [S_F2, S_U4, S_LR2]) { const c = mul(sym[i], g); if (!sym.some((s) => sameCubie(s, c))) sym.push(c); }
  }
  const id = identity();
  const symInv = sym.map((s) => sym.find((t) => sameCubie(mul(s, t), id)));
  SYM_INV = Uint8Array.from(symInv, (s) => sym.indexOf(s));
  SYM_MUL = new Uint8Array(256);
  for (let s = 0; s < 16; s++) for (let t = 0; t < 16; t++) { const c = mul(sym[s], sym[t]); SYM_MUL[s * 16 + t] = sym.findIndex((x) => sameCubie(x, c)); }

  // SYM_MOVE[s * 18 + m]: the move S_s * m * S_s^-1.
  SYM_MOVE = new Uint8Array(16 * 18);
  for (let s = 0; s < 16; s++) {
    for (let m = 0; m < 18; m++) { const c = mul(mul(sym[s], MOVES[m]), symInv[s]); SYM_MOVE[s * 18 + m] = MOVES.findIndex((x) => sameCubie(x, c)); }
  }

  // TW_CONJ[twist * 16 + s]: the twist of S_s * c * S_s^-1.
  TW_CONJ = new Uint16Array(N_TWIST * 16);
  const a = identity(), b = identity();
  for (let t = 0; t < N_TWIST; t++) {
    const c = identity();
    setTwist(c, t);
    for (let s = 0; s < 16; s++) TW_CONJ[t * 16 + s] = twistOf(mulCorners(mulCorners(sym[s], c, a), symInv[s], b).co);
  }

  // FS_CLASS[flip * 495 + slice] = class * 16 + s, where S_s * c * S_s^-1 is the class's
  // representative; fixed[class] lists the symmetries that leave the representative in place.
  // FS_RAW[class * 16 + s] is the way back: S_s^-1 * representative * S_s (s = 0: itself).
  const nRaw = N_FLIP * N_SLICE;
  FS_CLASS = new Uint32Array(nRaw).fill(0xffffffff);
  FS_RAW = new Int32Array(65536 * 16);
  const fixed = new Uint16Array(65536);
  let classes = 0;
  for (let raw = 0; raw < nRaw; raw++) {
    if (FS_CLASS[raw] !== 0xffffffff) continue;
    const c = identity();
    setSS(c, (raw % N_SLICE) * 24);
    setFlip(c, (raw / N_SLICE) | 0);
    for (let s = 0; s < 16; s++) {
      const r = mulEdges(mulEdges(symInv[s], c, a), sym[s], b);
      const raw2 = flipOf(r.eo) * N_SLICE + ((ssOf(r.ep) / 24) | 0);
      if (FS_CLASS[raw2] === 0xffffffff) FS_CLASS[raw2] = classes * 16 + s;
      FS_RAW[classes * 16 + s] = raw2;
      if (raw2 === raw) fixed[classes] |= 1 << s;
    }
    classes++;
  }
  FS_MOVE = new Uint32Array(classes * 18);
  for (let cls = 0; cls < classes; cls++) {
    const raw = FS_RAW[cls * 16], fb = ((raw / N_SLICE) | 0) * 18, sb = (raw % N_SLICE) * 18;
    for (let m = 0; m < 18; m++) FS_MOVE[cls * 18 + m] = FS_CLASS[FL_MOVE[fb + m] * N_SLICE + SL_MOVE[sb + m]];
  }

  // Breadth-first from G1 over the keys, eight levels; the bitmap is the set of keys seen.
  P1_BITS = new Uint8Array((classes * N_TWIST + 7) >>> 3);
  CLASS_DIST = new Uint8Array(classes).fill(9);
  const queue = (P1_KEYS = new Int32Array(1 << 20));
  let head = 0, tail = 1, levelEnd = 1;
  P1_BITS[0] = 1; CLASS_DIST[0] = 0;
  for (let d = 1; d <= 8; d++) {
    P1_LEVEL[d] = levelEnd;
    for (; head < levelEnd; head++) {
      const key = queue[head], cb = ((key / N_TWIST) | 0) * 18, tb = (key % N_TWIST) * 18;
      for (let m = 0; m < 18; m++) {
        const cs = FS_MOVE[cb + m];
        const cls = cs >>> 4, base = cls * N_TWIST, tw = TW_CONJ[(TW_MOVE[tb + m] << 4) | (cs & 15)];
        // A representative that a symmetry leaves in place stands for several twists at once.
        for (let s = 0, f = fixed[cls]; f !== 0; s++, f >>>= 1) {
          if ((f & 1) === 0) continue;
          const k = base + (s === 0 ? tw : TW_CONJ[(tw << 4) | s]);
          if ((P1_BITS[k >>> 3] >>> (k & 7)) & 1) continue;
          P1_BITS[k >>> 3] |= 1 << (k & 7);
          if (CLASS_DIST[cls] > d) CLASS_DIST[cls] = d;
          if (d < 8) queue[tail++] = k;
        }
      }
    }
    levelEnd = tail;
  }
  // The keys within 7 moves, in key order, make P1_ENTRY.
  const n = tail, all = new Int32Array(n);
  for (let d = 0; d < 8; d++) for (let i = P1_LEVEL[d]; i < P1_LEVEL[d + 1]; i++) all[i] = queue[i] * 8 + d;
  all.sort();
  P1_START = new Uint32Array(classes + 1); P1_ENTRY = new Uint16Array(n); P1_DOWN = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const key = all[i] >>> 3, cls = (key / N_TWIST) | 0;
    P1_ENTRY[i] = ((key - cls * N_TWIST) << 3) | (all[i] & 7);
    P1_START[cls + 1] = i + 1;
  }
  for (let c = 1; c <= classes; c++) if (P1_START[c] < P1_START[c - 1]) P1_START[c] = P1_START[c - 1];
  for (let d = 0; d < 8; d++) queue.subarray(P1_LEVEL[d], P1_LEVEL[d + 1]).sort();
}

function initTables() {
  TW_MOVE = buildMoveTable(N_TWIST, setTwist, (c) => twistOf(c.co), true);
  FL_MOVE = buildMoveTable(N_FLIP, setFlip, (c) => flipOf(c.eo), false);
  SS_MOVE = buildMoveTable(N_SS, setSS, (c) => ssOf(c.ep), false);
  SL_MOVE = new Uint16Array(N_SLICE * 18);
  for (let v = 0; v < N_SLICE; v++) for (let m = 0; m < 18; m++) SL_MOVE[v * 18 + m] = (SS_MOVE[v * 24 * 18 + m] / 24) | 0;
  CP_MOVE = buildMoveTable(N_PERM, setCp, (c) => permIndex(c.cp, 8), true);
  const epMove = buildMoveTable(N_PERM, setEp8, (c) => permIndex(c.ep, 8), false); // only its G1 columns mean anything
  CP2 = new Uint16Array(N_PERM * 10); EP2 = new Uint16Array(N_PERM * 10); SP2 = new Uint8Array(24 * 10);
  for (let k = 0; k < 10; k++) {
    const m = G1_MOVES[k];
    for (let v = 0; v < N_PERM; v++) { CP2[v * 10 + k] = CP_MOVE[v * 18 + m]; EP2[v * 10 + k] = epMove[v * 18 + m]; }
    for (let v = 0; v < 24; v++) SP2[v * 10 + k] = SS_MOVE[v * 18 + m];
  }
  CPSP = buildPhase2Table(CP2);
  EPSP = buildPhase2Table(EP2);
  buildPhase1Table();
}

// ---------------------------------------------------------------- search
const P2_DEPTH = 10;       // longest middle tried
const MAX_TAIL = 7;        // longest tail: the table knows the cosets up to 7 moves from G1
const NONE = 99, NO_FACE = -9;
const INV_MOVE = Uint8Array.from({ length: 18 }, (_, m) => m - (m % 3) + 2 - (m % 3));

const path = new Int32Array(64);                     // head, then middle
const tailStack = new Uint8Array(MAX_TAIL);          // the tail, last move first
const edgesA = new Uint8Array(12), edgesB = new Uint8Array(12);
const vCp = [], vCo = [], vEp = [], vEo = [];        // the cube with 0, 1, 2, ... tail moves in front
for (let k = 0; k <= MAX_TAIL; k++) { vCp.push(new Uint8Array(8)); vCo.push(new Uint8Array(8)); vEp.push(new Uint8Array(12)); vEo.push(new Uint8Array(12)); }
// The roots of a head search: the cubes that the tails of one coset make of the view. They
// share their phase-1 coordinates, so one head search serves them all.
let nRoots = 0, rootCorners = new Uint8Array(64 * 8), rootEp = new Uint8Array(64 * 12), rootTail = new Uint8Array(64 * MAX_TAIL), rootAxes = new Int32Array(64 * 6);
let rootsIndexed = false, rootCp = new Int32Array(64), rootSs = new Int32Array(64); // cp and ss of the roots, made when first needed
let phiTw = null, phiFl = null, phiSl = null;        // the view's coset map, see makePhi
let best = NONE, bestView = -1, bestMoves = null;    // best solution so far, in its view's frame
let viewIndex = -1, tail = 0;
let p2Limit = P2_DEPTH, firstOnly = false;
let work = 0, workLimit = Infinity, stop = false;    // search steps, and where the split must stop
let spent = 0, budget = Infinity;                    // the steps weighed by STEP_COST, and their limit
// How long a step takes goes with the length of the head (measured): a short head has many
// cheap steps over the tails, a head of 8 or 9 many table lookups per step.
const STEP_COST = [1, 1, 1, 1, 1, 1, 1, 2, 5, 6, 4, 4, 4, 4, 4];

// Phase 2: is there a middle of exactly r more moves? h(cp, ep, sp) <= r holds on entry.
function phase2(cp, ep, sp, r, depth, last, joint) {
  if (r === 0) return true;
  work++;
  const r1 = r - 1, cb = cp * 10, eb = ep * 10, sb = sp * 10;
  for (let k = 0; k < 10; k++) {
    const face = G1_FACE[k];
    // Never the same face twice; of two opposite faces only one order (both at the joint,
    // where the head has fixed the order already).
    if (face === last || (!joint && face + 3 === last)) continue;
    const sp2 = SP2[sb + k], cp2 = CP2[cb + k];
    if (CPSP[cp2 * 24 + sp2] > r1) continue;
    const ep2 = EP2[eb + k];
    if (EPSP[ep2 * 24 + sp2] > r1) continue;
    path[depth] = G1_MOVES[k];
    if (phase2(cp2, ep2, sp2, r1, depth + 1, face, false)) return true;
  }
  return false;
}

// path[0..d1) is a head that takes every root into G1. For each root: is the middle that
// finishes it short enough to beat the best solution?
function endpoint(d1) {
  let limit = best - 1 - d1 - tail;
  if (limit < 0) { stop = true; return; }
  if (limit > p2Limit) limit = p2Limit;
  const last = d1 > 0 ? (path[d1 - 1] / 3) | 0 : NO_FACE;
  work += nRoots;
  if (!rootsIndexed) {
    for (let k = 0; k < nRoots; k++) { rootCp[k] = permIndex(rootCorners, 8, k * 8); rootSs[k] = ssOf(rootEp, k * 12); }
    rootsIndexed = true;
  }
  for (let k = 0; k < nRoots; k++) {
    let cp = rootCp[k], sp = rootSs[k];
    for (let i = 0; i < d1; i++) { const m = path[i]; cp = CP_MOVE[cp * 18 + m]; sp = SS_MOVE[sp * 18 + m]; }
    const hc = CPSP[cp * 24 + sp];
    if (hc > limit) continue;
    let a = edgesA, b = edgesB;
    for (let j = 0, o = k * 12; j < 12; j++) a[j] = rootEp[o + j];
    for (let i = 0; i < d1; i++) {
      const p = MOVE_EP[path[i]];
      for (let j = 0; j < 12; j++) b[j] = a[p[j]];
      const t = a; a = b; b = t;
    }
    const ep = permIndex(a, 8), he = EPSP[ep * 24 + sp];
    if (he > limit) continue;
    for (let r = hc > he ? hc : he; r <= limit; r++) {
      if (!phase2(cp, ep, sp, r, d1, last, true)) continue;
      best = d1 + r + tail; bestView = viewIndex; bestMoves = Array.from(path.subarray(0, d1 + r));
      for (let i = tail - 1, o = k * MAX_TAIL; i >= 0; i--) bestMoves.push(rootTail[o + i]);
      if (firstOnly || r === 0) { stop = true; return; }
      limit = r - 1;
      break;
    }
  }
}

// Can a root still beat the best solution after the first `depth` moves of the head? It has
// `reach` moves left to get solved, so along each of the other two axes its coset must be
// within `reach` moves of that axis's G1; the table tells for reach <= 8.
function alive(depth, reach) {
  work += nRoots;
  for (let k = 0; k < nRoots; k++) {
    let ok = true;
    for (let j = 0, o = k * 6; j < 2 && ok; j++, o += 3) {
      const moveOf = AXIS_MOVE[j];
      let tw = rootAxes[o], fl = rootAxes[o + 1], sl = rootAxes[o + 2];
      for (let i = 0; i < depth; i++) { const m = moveOf[path[i]]; tw = TW_MOVE[tw * 18 + m]; fl = FL_MOVE[fl * 18 + m]; sl = SL_MOVE[sl * 18 + m]; }
      const cs = FS_CLASS[fl * N_SLICE + sl], cls = cs >>> 4;
      if (CLASS_DIST[cls] > reach) { ok = false; break; }
      tw = TW_CONJ[(tw << 4) | (cs & 15)];
      if (reach === 8) { const key = cls * N_TWIST + tw; ok = ((P1_BITS[key >>> 3] >>> (key & 7)) & 1) === 1; }
      else { const slot = slotOf(cls, tw); ok = slot >= 0 && (P1_ENTRY[slot] & 7) <= reach; }
    }
    if (ok) return true;
  }
  return false;
}

// Phase 1 lists every head of exactly r more moves that ends in G1 and whose last move is not
// a G1 move (a head ending on one is a shorter head followed by a middle). The coset on the
// way is (cls, tw, sym), see the table. Three stages:
// far: r >= 9, nothing is known about the coset.
function far(cls, tw, sym, r, depth, last) {
  if ((work += 8) > workLimit) { stop = true; return; }
  const r1 = r - 1, cb = cls * 18, tb = tw * 18, sm = sym * 18;
  for (let f = 0; f < 6; f++) {
    if (f === last || f + 3 === last) continue;
    for (let m = f * 3, end = m + 3; m < end; m++) {
      const n = SYM_MOVE[sm + m], c = FS_MOVE[cb + n], s2 = c & 15, cls2 = c >>> 4, tw2 = TW_CONJ[(TW_MOVE[tb + n] << 4) | s2];
      path[depth] = m;
      if (r1 > 8) far(cls2, tw2, SYM_MUL[(s2 << 4) | sym], r1, depth + 1, f);
      else {
        const key = cls2 * N_TWIST + tw2;
        if ((P1_BITS[key >>> 3] >>> (key & 7)) & 1) mid(cls2, tw2, SYM_MUL[(s2 << 4) | sym], depth + 1, f);
      }
      if (stop) return;
    }
  }
}
// mid: r = 8 and the coset is within 8 moves of G1.
function mid(cls, tw, sym, depth, last) {
  work += 8;
  const cb = cls * 18, tb = tw * 18, sm = sym * 18;
  for (let f = 0; f < 6; f++) {
    if (f === last || f + 3 === last) continue;
    for (let m = f * 3, end = m + 3; m < end; m++) {
      const n = SYM_MOVE[sm + m], c = FS_MOVE[cb + n], s2 = c & 15, cls2 = c >>> 4, tw2 = TW_CONJ[(TW_MOVE[tb + n] << 4) | s2];
      const slot = slotOf(cls2, tw2);
      if (slot < 0) continue;
      path[depth] = m;
      near(cls2, tw2, SYM_MUL[(s2 << 4) | sym], 7, depth + 1, f, slot);
      if (stop) return;
    }
  }
}
// near: r <= 7 and the coset is within r moves of G1; slot is its table entry.
function near(cls, tw, sym, r, depth, last, slot) {
  work++;
  const reach = best - 1 - tail - depth;
  if (reach <= 8 && !alive(depth, reach)) return;
  const r1 = r - 1, cb = cls * 18, tb = tw * 18, sm = sym * 18;
  if ((P1_ENTRY[slot] & 7) === r) {
    // No move to spare: follow exactly the moves that come one step closer.
    const down = p1Down(slot, cls);
    for (let f = 0; f < 6; f++) {
      if (f === last || f + 3 === last) continue;
      for (let m = f * 3, end = m + 3; m < end; m++) {
        const n = SYM_MOVE[sm + m];
        if (((down >>> n) & 1) === 0) continue;
        path[depth] = m;
        if (r1 === 0) endpoint(depth + 1);
        else {
          const c = FS_MOVE[cb + n], s2 = c & 15, cls2 = c >>> 4, tw2 = TW_CONJ[(TW_MOVE[tb + n] << 4) | s2];
          near(cls2, tw2, SYM_MUL[(s2 << 4) | sym], r1, depth + 1, f, slotOf(cls2, tw2));
        }
        if (stop) return;
      }
    }
  } else if (r1 > 0) {
    for (let f = 0; f < 6; f++) {
      if (f === last || f + 3 === last) continue;
      for (let m = f * 3, end = m + 3; m < end; m++) {
        const n = SYM_MOVE[sm + m], c = FS_MOVE[cb + n], s2 = c & 15, cls2 = c >>> 4, tw2 = TW_CONJ[(TW_MOVE[tb + n] << 4) | s2];
        if (CLASS_DIST[cls2] > r1) continue;
        const slot2 = slotOf(cls2, tw2);
        if (slot2 < 0 || (P1_ENTRY[slot2] & 7) > r1) continue;
        path[depth] = m;
        near(cls2, tw2, SYM_MUL[(s2 << 4) | sym], r1, depth + 1, f, slot2);
        if (stop) return;
      }
    }
  }
}

// All heads of exactly b moves for the roots, whose coset is (cls, tw, sym).
function searchHeads(cls, tw, sym, b) {
  const key = cls * N_TWIST + tw;
  if (b > 8) far(cls, tw, sym, b, 0, NO_FACE);
  else if (b === 8) { if ((P1_BITS[key >>> 3] >>> (key & 7)) & 1) mid(cls, tw, sym, 0, NO_FACE); }
  else {
    const slot = slotOf(cls, tw);
    if (slot < 0 || (P1_ENTRY[slot] & 7) > b) return;
    if (b === 0) endpoint(0); else near(cls, tw, sym, b, 0, NO_FACE, slot);
  }
}

// Tails. A tail of a moves is tried by putting its moves in front of the view. The coset of the
// cube this makes depends only on the coset x of the tail itself (the tail done on a solved
// cube): it is phi(x), and phi works on twist, flip and slice separately (makePhi). So instead
// of all tails of a moves, the search goes through the cosets x that are a moves from G1, which
// the table lists, and looks at the tails of x only where phi(x) is close enough to G1 for the
// head. The tails of x are the shortest ways from G1 to x; tails() walks them backwards from x,
// r moves to go, the cube with the moves so far in front at level k, and adds a root for each.
function tails(cls, tw, sym, r, k, last) {
  const cp = vCp[k], co = vCo[k], ep = vEp[k], eo = vEo[k];
  if (r === 0) {
    if (nRoots === rootCp.length) {
      const grow = (old) => { const a = new old.constructor(old.length * 2); a.set(old); return a; };
      rootCp = grow(rootCp); rootSs = grow(rootSs); rootCorners = grow(rootCorners); rootEp = grow(rootEp); rootTail = grow(rootTail); rootAxes = grow(rootAxes);
    }
    rootCorners.set(cp, nRoots * 8); rootEp.set(ep, nRoots * 12); rootTail.set(tailStack, nRoots * MAX_TAIL);
    // Twist, flip and slice of the root as seen along the other two axes (R^-1 * root * R).
    for (let j = 0, o = nRoots * 6; j < 2; j++) {
      const rcp = ROT_CP[j], rco = ROT_CO[j], rep = ROT_EP[j], reo = ROT_EO[j], ico = ROT_INV_CO[j], iep = ROT_INV_EP[j], ieo = ROT_INV_EO[j];
      let t = 0, f = 0, a = 0, n = 0;
      for (let i = 0; i < 7; i++) { const p = rcp[i]; t = t * 3 + (ico[cp[p]] + co[p] + rco[i]) % 3; }
      for (let i = 0; i < 11; i++) { const p = rep[i]; f = f * 2 + (ieo[ep[p]] ^ eo[p] ^ reo[i]); }
      for (let i = 0; i < 12; i++) if (iep[ep[rep[i]]] >= 8) a += CNK[(11 - i) * 5 + 4 - n++];
      rootAxes[o++] = t; rootAxes[o++] = f; rootAxes[o++] = a;
    }
    nRoots++;
    return;
  }
  const down = p1Down(slotOf(cls, tw), cls), cb = cls * 18, tb = tw * 18, sm = sym * 18;
  const cp2 = vCp[k + 1], co2 = vCo[k + 1], ep2 = vEp[k + 1], eo2 = vEo[k + 1];
  for (let f = 0; f < 6; f++) {
    if (f === last || f + 3 === last) continue;
    for (let m = f * 3, end = m + 3; m < end; m++) {
      const n = SYM_MOVE[sm + m];
      if (((down >>> n) & 1) === 0) continue;
      // The walk goes from x towards G1 by m, so the tail has m undone at this place.
      const u = INV_MOVE[m], mcp = MOVE_CP[u], mco = MOVE_CO[u], mep = MOVE_EP[u], meo = MOVE_EO[u];
      for (let i = 0; i < 8; i++) { const j = cp[i], o = mco[j] + co[i]; cp2[i] = mcp[j]; co2[i] = o < 3 ? o : o - 3; }
      for (let i = 0; i < 12; i++) { const j = ep[i]; ep2[i] = mep[j]; eo2[i] = meo[j] ^ eo[i]; }
      tailStack[k] = u;
      const c = FS_MOVE[cb + n], s2 = c & 15;
      tails(c >>> 4, TW_CONJ[(TW_MOVE[tb + n] << 4) | s2], SYM_MUL[(s2 << 4) | sym], r - 1, k + 1, f);
    }
  }
}

// Every solution of the view with a head of exactly b moves and a tail of exactly a moves.
function searchSplit(a, b) {
  tail = a; stop = false;
  for (let q = P1_LEVEL[a], end = P1_LEVEL[a + 1], q2; q < end; q = q2) {
    // The keys of one class follow each other. Each key stands for the cosets S_s^-1 * key * S_s,
    // one for every s that its class member is filed under in FS_CLASS.
    const cls = (P1_KEYS[q] / N_TWIST) | 0, base = cls * N_TWIST;
    for (q2 = q + 1; q2 < end && P1_KEYS[q2] - base < N_TWIST; q2++);
    for (let s = 0; s < 16; s++) {
      const raw = FS_RAW[(cls << 4) | s];
      if ((FS_CLASS[raw] & 15) !== s) continue;
      // x = (twist, raw) in plain coordinates, phi(x) = y, and y's own class and symmetry.
      const c = FS_CLASS[phiFl[(raw / N_SLICE) | 0] * N_SLICE + phiSl[raw % N_SLICE]], ycls = c >>> 4, ysym = c & 15, ybase = ycls * N_TWIST, si = SYM_INV[s];
      work++;
      if (b <= 8 && CLASS_DIST[ycls] > b) continue; // no coset of y's class is close enough
      for (let p = q; p < q2; p++) {
        if (++work > workLimit) { stop = true; return; }
        const xtw = P1_KEYS[p] - base, ytw = TW_CONJ[(phiTw[TW_CONJ[(xtw << 4) | si]] << 4) | ysym], key = ybase + ytw;
        if (b < 8) { const slot = slotOf(ycls, ytw); if (slot < 0 || (P1_ENTRY[slot] & 7) > b) continue; }
        else if (b === 8 && ((P1_BITS[key >>> 3] >>> (key & 7)) & 1) === 0) continue;
        nRoots = 0; rootsIndexed = false;
        tails(cls, xtw, s, a, 0, NO_FACE);
        searchHeads(ycls, ytw, ysym, b);
        if (stop) return;
      }
    }
  }
}

// Every solution with |head| + |tail| = t and the tail of aFrom..aTo moves, at most as long as
// the head: the longer tails are the heads of the inverse cube, which is among the views (and
// with head and tail alike, the inverse views repeat the others).
function searchLevel(t, aFrom, aTo) {
  for (let a = aFrom; a <= aTo && 2 * a <= t; a++) {
    for (let v = 0; v < (2 * a === t ? 3 : 6); v++) {
      if (t >= best || spent > budget) return;
      setView(v);
      const from = work, cost = STEP_COST[t - a];
      workLimit = work + (budget - spent) / cost;
      searchSplit(a, t - a);
      spent += (work - from) * cost;
    }
  }
}

// The six views: the cube and its inverse, each turned so that a different axis is the U-D axis.
// A view is R^-1 * c * R for a rotation R of the whole cube about the URF-DBL diagonal; a move
// of face f on the view is a move of face FACE_OF_VIEW[axis][f] on the cube.
const ROTATIONS = (() => {
  const r = cubie([0, 4, 5, 1, 3, 7, 6, 2], [1, 2, 1, 2, 2, 1, 2, 1], [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1]);
  return [identity(), r, mul(r, r)];
})();
const FACE_OF_VIEW = ROTATIONS.map((r) => {
  const inv = inverse(r), faceOfView = [];
  for (let f = 0; f < 6; f++) {
    const c = mul(mul(inv, BASIC[f]), r);
    faceOfView[BASIC.findIndex((b) => sameCubie(b, c))] = f;
  }
  return faceOfView;
});
// For alive(): the other two axes of a view. AXIS_MOVE[j][m] is move m as that axis sees it.
const AXIS_MOVE = [1, 2].map((j) => Uint8Array.from({ length: 18 }, (_, m) => FACE_OF_VIEW[j].indexOf((m / 3) | 0) * 3 + (m % 3)));
const ROT_CP = [1, 2].map((j) => Uint8Array.from(ROTATIONS[j].cp)), ROT_CO = [1, 2].map((j) => Uint8Array.from(ROTATIONS[j].co));
const ROT_EP = [1, 2].map((j) => Uint8Array.from(ROTATIONS[j].ep)), ROT_EO = [1, 2].map((j) => Uint8Array.from(ROTATIONS[j].eo));
const ROT_INV_CO = [1, 2].map((j) => Uint8Array.from(inverse(ROTATIONS[j]).co));
const ROT_INV_EP = [1, 2].map((j) => Uint8Array.from(inverse(ROTATIONS[j]).ep)), ROT_INV_EO = [1, 2].map((j) => Uint8Array.from(inverse(ROTATIONS[j]).eo));

// phi of the view c: where the twist, the flip and the slice coordinate of a tail s go when
// the tail is put in front of c, that is the coordinates of s * c.
function makePhi(c) {
  const tw = new Uint16Array(N_TWIST), fl = new Uint16Array(N_FLIP), sl = new Uint16Array(N_SLICE), s = identity();
  for (let v = 0; v < N_TWIST; v++) {
    setTwist(s, v);
    let t = 0;
    for (let i = 0; i < 7; i++) t = t * 3 + (s.co[c.cp[i]] + c.co[i]) % 3;
    tw[v] = t;
  }
  for (let v = 0; v < N_FLIP; v++) {
    setFlip(s, v);
    let f = 0;
    for (let i = 0; i < 11; i++) f = f * 2 + (s.eo[c.ep[i]] ^ c.eo[i]);
    fl[v] = f;
  }
  for (let v = 0; v < N_SLICE; v++) {
    setSS(s, v * 24);
    let a = 0, k = 0;
    for (let i = 0; i < 12; i++) if (s.ep[c.ep[i]] >= 8) a += CNK[(11 - i) * 5 + 4 - k++];
    sl[v] = a;
  }
  return [tw, fl, sl];
}
function makeViews(c) {
  const list = [];
  for (const base of [c, inverse(c)]) {
    for (const r of ROTATIONS) { const v = mul(mul(inverse(r), base), r); v.phi = makePhi(v); list.push(v); }
  }
  return list;
}
let views = null; // of the cube in work
function setView(index) {
  const v = views[index];
  viewIndex = index;
  vCp[0].set(v.cp); vCo[0].set(v.co); vEp[0].set(v.ep); vEo[0].set(v.eo);
  phiTw = v.phi[0]; phiFl = v.phi[1]; phiSl = v.phi[2];
}

// A solution found in a view, as moves on the cube itself.
function fromView(moves, index) {
  const faceOfView = FACE_OF_VIEW[index % 3];
  const out = moves.map((m) => faceOfView[(m / 3) | 0] * 3 + (m % 3));
  return index < 3 ? out : out.reverse().map((m) => m - (m % 3) + 2 - (m % 3));
}

// Merge turns of one face that meet, also across a turn of the opposite face (U D U = U2 D).
function simplify(moves) {
  for (;;) {
    const out = [];
    for (const m of moves) {
      const f = (m / 3) | 0;
      let i = out.length - 1;
      if (i >= 0 && ((out[i] / 3) | 0) % 3 === f % 3 && ((out[i] / 3) | 0) !== f) i--;
      if (i >= 0 && ((out[i] / 3) | 0) === f) {
        const turns = ((out[i] % 3) + (m % 3) + 2) % 4;
        if (turns === 0) out.splice(i, 1); else out[i] = f * 3 + turns - 1;
      } else out.push(m);
    }
    if (out.length === moves.length) return out;
    moves = out;
  }
}

function isSolution(c, moves) {
  for (const m of moves) c = mul(c, MOVES[m]);
  return sameCubie(c, identity());
}

// The plan for a set of cubes. Work is counted in search steps (never the clock), so a run
// always does the same: WORK weighed steps for the whole set, shared over rounds
// [t, aFrom, aTo, minBest]: the splits with |head| + |tail| = t and a tail of aFrom..aTo
// moves, for the cubes whose best solution has minBest moves or more, longest first; a cube
// leaves the round once it is shorter. Levels 0 to 11 are quick and go to every cube. A level
// costs about 13 times the one before and can only give a solution of t moves plus a middle,
// so what a later split is worth depends on how long the cube's best still is: the rounds
// from level 12 on are in the order of moves gained per step, measured on random scrambles
// (level 12 gained nothing on a solution of 16 moves or fewer).
const WORK = 4.8e8;
const ROUNDS = [];
for (let t = 0; t < 12; t++) ROUNDS.push([t, 0, MAX_TAIL, 0]);
ROUNDS.push(
  [12, 0, 6, 18],
  [13, 2, 3, 19], [13, 5, 5, 19], [13, 1, 1, 19], [13, 4, 4, 19], [13, 0, 0, 19],
  [12, 0, 6, 17],
  [13, 6, 6, 19],
  [13, 1, 5, 18], [13, 0, 0, 18], [13, 6, 6, 18],
  [14, 4, 5, 19], [14, 1, 1, 19],
  // what is left of the budget on an easy set
  [14, 4, 5, 18], [14, 1, 1, 18], [13, 0, 6, 17], [14, 2, 3, 18], [14, 6, 6, 18], [14, 0, 0, 18],
);

// Facelet strings -> for each the shortest solution found (move numbers), null for an illegal cube.
function solveAll(list) {
  const cubes = list.map((facelets) => {
    const c = faceletsToCubie(facelets);
    return c && { c, views: makeViews(c), best: NONE, bestView: -1, bestMoves: null, done: new Int32Array(16) };
  });
  p2Limit = P2_DEPTH; firstOnly = false;
  const run = (q, t, aFrom, aTo, minBest) => {
    views = q.views; best = q.best; bestView = q.bestView; bestMoves = q.bestMoves;
    for (let a = aFrom; a <= aTo && best >= minBest && spent <= budget; a++) {
      if ((q.done[t] >> a) & 1) continue;
      searchLevel(t, a, a);
      if (spent <= budget) q.done[t] |= 1 << a;
    }
    q.best = best; q.bestView = bestView; q.bestMoves = bestMoves;
  };
  budget = spent + WORK;
  for (const [t, aFrom, aTo, minBest] of ROUNDS) {
    const order = cubes.filter((q) => q && q.best >= minBest).sort((p, q) => q.best - p.best);
    for (const q of order) run(q, t, aFrom, aTo, minBest);
  }
  return cubes.map((q) => {
    if (!q) return null;
    let moves = q.bestMoves && simplify(fromView(q.bestMoves, q.bestView));
    if (!moves || !isSolution(q.c, moves)) {
      // Not reached by a scramble of this bounty. Any cube is at most 12 moves from G1 and any
      // cube of G1 at most 18 moves from solved, so this plain first-solution search always ends.
      views = q.views; best = NONE; p2Limit = 18; firstOnly = true; workLimit = Infinity;
      setView(0);
      for (let b = 0; b <= 12 && best === NONE; b++) searchSplit(0, b);
      p2Limit = P2_DEPTH; firstOnly = false;
      moves = fromView(bestMoves, 0);
    }
    return moves;
  });
}
const solve = (facelets) => solveAll([facelets])[0];

// ---------------------------------------------------------------- entry
// Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt. The two variables below are
// the kit's convention for a local run on the practice set; the grader sets neither.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
const ids = readdirSync(INPUT_DIR).sort();
const solutions = solveAll(ids.map((id) => readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim()));
ids.forEach((id, i) => {
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), (solutions[i] ?? []).map(moveName).join(' ') + '\n');
});
