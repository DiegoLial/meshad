'use strict';

/**
 * Equilíbrio — grade 6×6 de ● e ○. Cada linha e coluna tem 3 de cada; nunca 3
 * iguais seguidos; pistas "=" (iguais) e "×" (diferentes) entre células vizinhas,
 * mais algumas células já preenchidas (travadas).
 *
 * Gerador determinístico: sorteia uma grade válida e retira pistas enquanto o
 * solucionador continuar achando uma única solução. Estado puro; sem I/O.
 *
 * Células: board[i] = 0 vazio | 1 ● | 2 ○. Pistas: { a, b, kind: '=' | 'x' } com a<b vizinhas.
 */

const { seedFor, makeRng } = require('./rng');
const { shuffle } = require('./puzzle-common');

const N = 6;
const PAR_MS = 90_000;
const KEEP_ITEMS = 18; // para de retirar pistas aqui: puzzle de 1–2 minutos
const MAX_UNDO = 500;

const rowOf = (i) => Math.floor(i / N);
const colOf = (i) => i % N;

/** Falha se `v` em `i` quebra "3 seguidos" ou a metade de linha/coluna. */
function placeable(g, i, v) {
  const r = rowOf(i);
  const c = colOf(i);
  g[i] = v;
  const line = (cells) => {
    const vals = cells.map((k) => g[k]);
    if (vals.filter((x) => x === v).length > N / 2) return false;
    for (let k = 0; k + 2 < N; k++) if (vals[k] && vals[k] === vals[k + 1] && vals[k] === vals[k + 2]) return false;
    return true;
  };
  const ok = line([...Array(N).keys()].map((k) => r * N + k)) && line([...Array(N).keys()].map((k) => k * N + c));
  g[i] = 0;
  return ok;
}

/** Quantas soluções cabem nas regras (para em `limit`). `givens`: Map índice→valor. */
function countSolutions(givens, clues, limit = 2) {
  const g = Array(N * N).fill(0);
  for (const [i, v] of givens) g[i] = v;
  const byCell = Array.from({ length: N * N }, () => []);
  for (const q of clues) byCell[q.b].push(q); // a<b: a pista fecha quando b é preenchida
  let found = 0;
  const go = (i) => {
    if (found >= limit) return;
    if (i === N * N) { found++; return; }
    if (g[i]) { // célula dada: só confere
      const v = g[i];
      g[i] = 0;
      const ok = placeable(g, i, v) && cluesOk(g, byCell[i], i, v);
      g[i] = v;
      if (ok) go(i + 1);
      return;
    }
    for (const v of [1, 2]) {
      if (!placeable(g, i, v) || !cluesOk(g, byCell[i], i, v)) continue;
      g[i] = v;
      go(i + 1);
      g[i] = 0;
    }
  };
  // 'givens' ficam fora da checagem de contagem até chegar a elas; validade final é checada ao fechar linha/coluna.
  go(0);
  return found;
}

function cluesOk(g, list, i, v) {
  for (const q of list) {
    const other = g[q.a];
    if (!other) continue;
    if ((q.kind === '=') !== (other === v)) return false;
  }
  return true;
}

/** Grade completa válida e sorteada. */
function randomGrid(rng) {
  const g = Array(N * N).fill(0);
  const go = (i) => {
    if (i === N * N) return true;
    for (const v of shuffle([1, 2], rng)) {
      if (!placeable(g, i, v)) continue;
      g[i] = v;
      if (go(i + 1)) return true;
      g[i] = 0;
    }
    return false;
  };
  return go(0) ? g : null;
}

/** Puzzle do dia: { solution, givens: [[i,v]...], clues: [{a,b,kind}] }, solução única. */
function generate(date) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const rng = makeRng(seedFor(`${date}#${attempt}`, 'equilibrio'));
    const sol = randomGrid(rng);
    if (!sol) continue;
    const clues = [];
    for (let i = 0; i < N * N; i++) {
      if (colOf(i) < N - 1) clues.push({ a: i, b: i + 1, kind: sol[i] === sol[i + 1] ? '=' : 'x' });
      if (rowOf(i) < N - 1) clues.push({ a: i, b: i + N, kind: sol[i] === sol[i + N] ? '=' : 'x' });
    }
    // Começa com TODAS as pistas + 1 célula (desfaz a simetria ●/○) e retira o que der.
    const first = rng.int(N * N);
    let givens = new Map([[first, sol[first]]]);
    let cur = clues.slice();
    if (countSolutions(givens, cur) !== 1) continue;
    const items = shuffle([...cur.map((q) => ({ q })), ...[...Array(N * N).keys()].filter((i) => i !== first).map((i) => ({ cell: i }))], rng);
    let total = cur.length + givens.size;
    for (const it of items) {
      if (total <= KEEP_ITEMS) break;
      if (it.q) {
        const next = cur.filter((q) => q !== it.q);
        if (countSolutions(givens, next) === 1) { cur = next; total--; }
      }
    }
    // Pistas ≈ KEEP_ITEMS: as células dadas só entram se ainda faltar unicidade (nunca falta: já é única).
    const solved = countSolutions(givens, cur);
    if (solved !== 1) continue;
    return { solution: sol, givens: [...givens].sort((x, y) => x[0] - y[0]), clues: cur.sort((x, y) => x.a - y.a || x.b - y.b) };
  }
  throw new Error('equilibrio: no unique puzzle');
}

function create(date) {
  const p = generate(date);
  const board = Array(N * N).fill(0);
  const locked = Array(N * N).fill(false);
  for (const [i, v] of p.givens) { board[i] = v; locked[i] = true; }
  return { n: N, solution: p.solution, clues: p.clues, board, locked, history: [], hints: 0, mistakes: 0, solved: false, hintCell: null };
}

/** Índices em erro: 3 seguidos, excesso na linha/coluna ou pista violada (só entre células preenchidas). */
function conflicts(s) {
  const bad = new Set();
  const { board } = s;
  const lines = [];
  for (let k = 0; k < N; k++) {
    lines.push([...Array(N).keys()].map((c) => k * N + c));
    lines.push([...Array(N).keys()].map((r) => r * N + k));
  }
  for (const line of lines) {
    for (const v of [1, 2]) {
      const mine = line.filter((i) => board[i] === v);
      if (mine.length > N / 2) mine.forEach((i) => bad.add(i));
    }
    for (let k = 0; k + 2 < N; k++) {
      const [a, b, c] = [line[k], line[k + 1], line[k + 2]];
      if (board[a] && board[a] === board[b] && board[a] === board[c]) { bad.add(a); bad.add(b); bad.add(c); }
    }
  }
  for (const q of s.clues) {
    if (board[q.a] && board[q.b] && (q.kind === '=') !== (board[q.a] === board[q.b])) { bad.add(q.a); bad.add(q.b); }
  }
  return bad;
}

/** Cicla ● → ○ → vazio (ou fixa `value`). Célula travada não muda. */
function setCell(s, x, y, value = null) {
  const i = y * N + x;
  if (s.solved || x < 0 || y < 0 || x >= N || y >= N || s.locked[i]) return false;
  const was = s.board[i];
  const next = value === null ? (was + 1) % 3 : value;
  if (next === was) return false;
  s.history.push({ i, was });
  if (s.history.length > MAX_UNDO) s.history.shift();
  s.board[i] = next;
  s.hintCell = null;
  if (next && conflicts(s).has(i)) s.mistakes++;
  s.solved = isSolved(s);
  return true;
}

function undo(s) {
  if (s.solved) return false;
  const h = s.history.pop();
  if (!h) return false;
  s.board[h.i] = h.was;
  return true;
}

function isSolved(s) {
  return s.board.every((v, i) => v === s.solution[i]);
}

/** Dica: corrige uma célula errada, senão preenche uma vazia. Devolve o índice. */
function hint(s) {
  if (s.solved) return null;
  let i = s.board.findIndex((v, k) => v && v !== s.solution[k]);
  if (i < 0) i = s.board.findIndex((v) => !v);
  if (i < 0) return null;
  s.history.push({ i, was: s.board[i] });
  s.board[i] = s.solution[i];
  s.hints++;
  s.hintCell = i;
  s.solved = isSolved(s);
  return i;
}

module.exports = { N, PAR_MS, generate, create, countSolutions, conflicts, setCell, undo, hint, isSolved };
