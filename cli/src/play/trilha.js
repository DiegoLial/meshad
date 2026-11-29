'use strict';

/**
 * Trilha — grade n×n (5–7). Desenhe UM caminho contínuo que começa no 1, passa
 * pelos números 1..k em ordem, termina no k e cobre todas as células. Paredes
 * (opcionais) bloqueiam a passagem entre duas células vizinhas.
 *
 * Gerador determinístico: sorteia um caminho que cobre a grade, numera pontos
 * dele e acrescenta números/paredes até o solucionador achar uma única solução.
 * Estado puro; sem I/O.
 *
 * Células i = y*n + x. walls: Set de "a|b" (a<b). path: lista de índices (começa na célula do 1).
 */

const { seedFor, makeRng } = require('./rng');
const { shuffle } = require('./puzzle-common');

const SIZES = [5, 6, 7];
const PAR_MS = { 5: 60_000, 6: 90_000, 7: 120_000 };
const NODE_CAP = 6_000; // além disso a contagem é abandonada e o puzzle ganha mais pistas

const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function neighbors(n, i) {
  const x = i % n;
  const y = Math.floor(i / n);
  const out = [];
  if (y > 0) out.push(i - n);
  if (x < n - 1) out.push(i + 1);
  if (y < n - 1) out.push(i + n);
  if (x > 0) out.push(i - 1);
  return out;
}

/** Caminho hamiltoniano aleatório (DFS com poda de conectividade). */
function randomPath(n, rng) {
  const total = n * n;
  const seen = Array(total).fill(false);
  const path = [];
  let budget = 400_000;
  const mark = new Uint8Array(total);
  const stack = new Int32Array(total);
  const connected = (from) => {
    mark.fill(0);
    let sp = 0;
    let count = 1;
    mark[from] = 1; stack[sp++] = from;
    while (sp) for (const j of neighbors(n, stack[--sp])) if (!seen[j] && !mark[j]) { mark[j] = 1; count++; stack[sp++] = j; }
    return count === total - path.length + 1;
  };
  const go = (i) => {
    if (budget-- <= 0) return false;
    seen[i] = true; path.push(i);
    if (path.length === total) return true;
    if (connected(i)) {
      const next = shuffle(neighbors(n, i).filter((j) => !seen[j]), rng);
      for (const j of next) if (go(j)) return true;
    }
    seen[i] = false; path.pop();
    return false;
  };
  return go(rng.int(total)) ? path : null;
}

/**
 * Conta soluções (até `limit`). nums: Map célula→número (1..k). Retorna { count, capped }.
 * Regras: começa no 1, números visitados em ordem, termina no k, cobre tudo.
 */
function countSolutions(n, nums, walls, limit = 2) {
  const total = n * n;
  const k = Math.max(...nums.values());
  const start = [...nums].find(([, v]) => v === 1)[0];
  const seen = Array(total).fill(false);
  let count = 0;
  let nodes = 0;
  let capped = false;
  let visited = 0;
  const open = (a, b) => !walls.has(key(a, b));
  const mark = new Uint8Array(total);
  const stack = new Int32Array(total);
  const connectedFrom = (from) => {
    mark.fill(0);
    let sp = 0;
    let count = 1;
    mark[from] = 1; stack[sp++] = from;
    while (sp) {
      const a = stack[--sp];
      for (const j of neighbors(n, a)) if (!seen[j] && !mark[j] && open(a, j)) { mark[j] = 1; count++; stack[sp++] = j; }
    }
    return count === total - visited + 1;
  };
  const go = (i, next) => {
    if (count >= limit || capped) return;
    if (++nodes > NODE_CAP) { capped = true; return; }
    seen[i] = true; visited++;
    if (visited === total) { if (next === k + 1) count++; } else if (connectedFrom(i)) {
      for (const j of neighbors(n, i)) {
        if (seen[j] || !open(i, j)) continue;
        const num = nums.get(j);
        if (num !== undefined && num !== next) continue; // número fora de ordem
        if (num === undefined && next === k + 1) continue; // k já visitado e não é o fim
        go(j, num === next ? next + 1 : next);
      }
    }
    seen[i] = false; visited--;
  };
  go(start, 2);
  return { count, capped };
}

/** Puzzle do dia: { n, nums: [[cell, number]...], walls: ["a|b"...], solution: path }. Solução única comprovada. */
function generate(date) {
  const n = SIZES[seedFor(date, 'trilha') % SIZES.length];
  for (let attempt = 0; attempt < 500; attempt++) {
    const rng = makeRng(seedFor(`${date}#${attempt}`, 'trilha'));
    const path = randomPath(n, rng);
    if (!path) continue;
    const total = n * n;
    const onPath = new Map(path.map((c, idx) => [c, idx]));
    // Números iniciais: começo, fim e alguns no meio.
    let marks = new Set([0, total - 1]);
    const extra = n; // pontos intermediários numerados
    for (let m = 1; m <= extra; m++) marks.add(Math.round((m * (total - 1)) / (extra + 1)));
    const walls = new Set();
    const nonPathEdges = [];
    for (let i = 0; i < total; i++) for (const j of neighbors(n, i)) if (i < j && Math.abs(onPath.get(i) - onPath.get(j)) !== 1) nonPathEdges.push([i, j]);
    const wallOrder = shuffle(nonPathEdges, rng);
    const free = () => shuffle([...Array(total).keys()].filter((idx) => !marks.has(idx)), rng);
    let wi = 0;
    for (let step = 0; step < total + wallOrder.length; step++) {
      const nums = new Map([...marks].sort((a, b) => a - b).map((idx, num) => [path[idx], num + 1]));
      const r = countSolutions(n, nums, walls);
      if (r.count === 1 && !r.capped) {
        return { n, nums: [...nums], walls: [...walls], solution: path };
      }
      // Alterna: parede (barata e visível), depois número, para ficar com cara de puzzle.
      const adds = r.capped ? 2 : 1; // contagem estourou: o puzzle está solto demais, aperta mais rápido
      for (let q = 0; q < adds; q++) {
        if ((step + q) % 3 !== 2 && wi < wallOrder.length) { const [a, b] = wallOrder[wi++]; walls.add(key(a, b)); } else {
          const f = free();
          if (f.length) marks.add(f[0]);
        }
      }
    }
  }
  throw new Error('trilha: no unique puzzle');
}

function create(date) {
  const p = generate(date);
  const nums = new Map(p.nums);
  const start = [...nums].find(([, v]) => v === 1)[0];
  return {
    n: p.n, nums, walls: new Set(p.walls), solution: p.solution, k: Math.max(...nums.values()),
    path: [start], hints: 0, mistakes: 0, solved: false, hintCell: null, history: [],
  };
}

const adjacent = (n, a, b) => neighbors(n, a).includes(b);

/** Conflitos: número visitado fora de ordem (índices das células). */
function conflicts(s) {
  const bad = new Set();
  let next = 1;
  for (const c of s.path) {
    const num = s.nums.get(c);
    if (num === undefined) continue;
    if (num === next) next++; else bad.add(c);
  }
  return bad;
}

/** Estende o caminho para a célula vizinha da cabeça (ou recua se for a anterior). Devolve true se algo mudou. */
function step(s, dx, dy) {
  if (s.solved) return false;
  const head = s.path[s.path.length - 1];
  const x = (head % s.n) + dx;
  const y = Math.floor(head / s.n) + dy;
  if (x < 0 || y < 0 || x >= s.n || y >= s.n) return false;
  const to = y * s.n + x;
  if (s.path.length > 1 && s.path[s.path.length - 2] === to) { s.path.pop(); s.hintCell = null; return true; }
  if (s.walls.has(key(head, to)) || s.path.includes(to)) return false;
  s.path.push(to);
  s.hintCell = null;
  if (conflicts(s).has(to)) s.mistakes++;
  s.solved = isSolved(s);
  return true;
}

/** Desfaz o último passo (a primeira célula, o 1, fica sempre). */
function undo(s) {
  if (s.solved || s.path.length <= 1) return false;
  s.path.pop();
  return true;
}

function isSolved(s) {
  const last = s.path[s.path.length - 1];
  return s.path.length === s.n * s.n && conflicts(s).size === 0 && s.nums.get(last) === s.k;
}

/** Dica: se o caminho desvia da solução, recua até o último trecho certo; senão avança um passo certo. */
function hint(s) {
  if (s.solved) return null;
  let ok = 0;
  while (ok < s.path.length && s.path[ok] === s.solution[ok]) ok++;
  if (ok < s.path.length) s.path.length = Math.max(1, ok);
  else if (s.path.length < s.solution.length) s.path.push(s.solution[s.path.length]);
  s.hints++;
  const head = s.path[s.path.length - 1];
  s.hintCell = head;
  s.solved = isSolved(s);
  return head;
}

module.exports = { SIZES, PAR_MS, generate, create, countSolutions, conflicts, step, undo, hint, isSolved, neighbors, adjacent, key };
