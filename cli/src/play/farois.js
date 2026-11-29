'use strict';

/**
 * Faróis — grade N×N (6–8) dividida em N regiões coloridas. Acenda um farol por
 * linha, por coluna e por região, sem dois faróis vizinhos (nem na diagonal).
 *
 * Gerador determinístico (seed = data): sorteia a solução, cresce as regiões a
 * partir dela e só aceita o tabuleiro se o solucionador achar EXATAMENTE uma
 * solução. Estado puro; sem relógio, sem I/O.
 *
 * Células: board[i] = 0 vazio | 1 farol. Índice i = linha*n + coluna.
 */

const { seedFor, makeRng } = require('./rng');
const { shuffle } = require('./puzzle-common');

const SIZES = [6, 7, 8];
const PAR_MS = { 6: 60_000, 7: 90_000, 8: 120_000 };
const MAX_UNDO = 500;

/** Quantas soluções o tabuleiro tem (para em `limit`). */
function countSolutions(n, regions, limit = 2) {
  const colUsed = Array(n).fill(false);
  const regUsed = Array(n).fill(false);
  const cols = Array(n).fill(-1);
  let found = 0;
  const go = (r) => {
    if (found >= limit) return;
    if (r === n) { found++; return; }
    for (let c = 0; c < n; c++) {
      if (colUsed[c] || regUsed[regions[r * n + c]]) continue;
      if (r > 0 && Math.abs(cols[r - 1] - c) <= 1) continue;
      colUsed[c] = true; regUsed[regions[r * n + c]] = true; cols[r] = c;
      go(r + 1);
      colUsed[c] = false; regUsed[regions[r * n + c]] = false; cols[r] = -1;
    }
  };
  go(0);
  return found;
}

/** Solução como lista de colunas por linha (a primeira achada), ou null. */
function solve(n, regions) {
  const colUsed = Array(n).fill(false);
  const regUsed = Array(n).fill(false);
  const cols = Array(n).fill(-1);
  const go = (r) => {
    if (r === n) return true;
    for (let c = 0; c < n; c++) {
      if (colUsed[c] || regUsed[regions[r * n + c]]) continue;
      if (r > 0 && Math.abs(cols[r - 1] - c) <= 1) continue;
      colUsed[c] = true; regUsed[regions[r * n + c]] = true; cols[r] = c;
      if (go(r + 1)) return true;
      colUsed[c] = false; regUsed[regions[r * n + c]] = false; cols[r] = -1;
    }
    return false;
  };
  return go(0) ? cols.slice() : null;
}

function randomPlacement(n, rng) {
  const cols = [];
  const used = Array(n).fill(false);
  const go = (r) => {
    if (r === n) return true;
    const order = shuffle([...Array(n).keys()], rng);
    for (const c of order) {
      if (used[c] || (r > 0 && Math.abs(cols[r - 1] - c) <= 1)) continue;
      used[c] = true; cols.push(c);
      if (go(r + 1)) return true;
      used[c] = false; cols.pop();
    }
    return false;
  };
  return go(0) ? cols : null;
}

/** Cresce N regiões conexas a partir das N células-semente, até cobrir a grade. */
function growRegions(n, cols, rng) {
  const reg = Array(n * n).fill(-1);
  const frontier = [];
  cols.forEach((c, r) => { reg[r * n + c] = r; frontier.push(r * n + c); });
  let left = n * n - n;
  while (left > 0) {
    const pick = frontier[rng.int(frontier.length)];
    const x = pick % n;
    const y = Math.floor(pick / n);
    const nb = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && reg[b * n + a] === -1);
    if (!nb.length) { frontier.splice(frontier.indexOf(pick), 1); if (!frontier.length) break; continue; }
    const [a, b] = nb[rng.int(nb.length)];
    reg[b * n + a] = reg[pick];
    frontier.push(b * n + a);
    left--;
  }
  return reg;
}

/** Puzzle do dia: { n, regions, solution (colunas por linha) }. Sempre de solução única. */
function generate(date) {
  const n = SIZES[seedFor(date, 'farois') % SIZES.length];
  for (let attempt = 0; attempt < 5000; attempt++) {
    const rng = makeRng(seedFor(`${date}#${attempt}`, 'farois'));
    const cols = randomPlacement(n, rng);
    if (!cols) continue;
    const regions = growRegions(n, cols, rng);
    if (regions.includes(-1)) continue;
    if (countSolutions(n, regions) === 1) return { n, regions, solution: cols };
  }
  throw new Error('farois: no unique board'); // não acontece: coberto por teste
}

function create(date) {
  const p = generate(date);
  return {
    n: p.n, regions: p.regions, solution: p.solution,
    board: Array(p.n * p.n).fill(0),
    history: [], hints: 0, mistakes: 0, solved: false, hintCell: null,
  };
}

/** Índices em conflito: mesma linha/coluna/região repetida ou faróis vizinhos. */
function conflicts(s) {
  const { n, board, regions } = s;
  const bad = new Set();
  const lamps = [];
  board.forEach((v, i) => { if (v) lamps.push(i); });
  for (let a = 0; a < lamps.length; a++) {
    for (let b = a + 1; b < lamps.length; b++) {
      const i = lamps[a];
      const j = lamps[b];
      const [xi, yi, xj, yj] = [i % n, Math.floor(i / n), j % n, Math.floor(j / n)];
      if (xi === xj || yi === yj || regions[i] === regions[j] || (Math.abs(xi - xj) <= 1 && Math.abs(yi - yj) <= 1)) { bad.add(i); bad.add(j); }
    }
  }
  return bad;
}

/** Liga/desliga o farol em (x,y). Conta um erro quando a jogada cria conflito. */
function toggle(s, x, y) {
  if (s.solved || x < 0 || y < 0 || x >= s.n || y >= s.n) return false;
  const i = y * s.n + x;
  s.history.push({ i, was: s.board[i] });
  if (s.history.length > MAX_UNDO) s.history.shift();
  s.board[i] = s.board[i] ? 0 : 1;
  s.hintCell = null;
  if (s.board[i] && conflicts(s).has(i)) s.mistakes++;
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
  const lamps = s.board.filter(Boolean).length;
  return lamps === s.n && conflicts(s).size === 0 && s.solution.every((c, r) => s.board[r * s.n + c]);
}

/** Dica: apaga um farol errado, senão mostra (e marca) uma célula certa que falta. Devolve a célula. */
function hint(s) {
  if (s.solved) return null;
  const wrong = s.board.findIndex((v, i) => v && s.solution[Math.floor(i / s.n)] !== i % s.n);
  if (wrong >= 0) { s.history.push({ i: wrong, was: 1 }); s.board[wrong] = 0; s.hints++; s.hintCell = wrong; return wrong; }
  const r = s.solution.findIndex((c, row) => !s.board[row * s.n + c]);
  if (r < 0) return null;
  const i = r * s.n + s.solution[r];
  s.history.push({ i, was: 0 });
  s.board[i] = 1;
  s.hints++;
  s.hintCell = i;
  s.solved = isSolved(s);
  return i;
}

module.exports = { SIZES, PAR_MS, generate, create, countSolutions, solve, conflicts, toggle, undo, hint, isSolved };
