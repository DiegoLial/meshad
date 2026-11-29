'use strict';

/**
 * Puzzles diários novos (Faróis, Equilíbrio, Trilha): geração determinística com solução
 * única, jogabilidade pelas teclas, dica/desfazer, texto de compartilhar e renderização
 * em cada profundidade de cor.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const farois = require('../src/play/farois');
const equilibrio = require('../src/play/equilibrio');
const trilha = require('../src/play/trilha');
const common = require('../src/play/puzzle-common');
const puzzles = require('../src/play/puzzle-games');
const { PlaySession } = require('../src/play/session');
const { makeStyle } = require('../src/play/term');

const DATES = ['2026-01-01', '2026-03-14', '2026-06-30', '2026-09-09', '2026-11-26', '2026-12-31'];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-puz-'));
const ANSI = /\x1b\[[0-9;]*m/g;

test('puzzle-common: número do dia, relógio e texto de compartilhar em emoji', () => {
  assert.equal(common.puzzleNumber('2026-01-01'), 1);
  assert.equal(common.puzzleNumber('2026-02-06'), 37);
  assert.equal(common.clock(72_000), '1:12');
  assert.equal(common.clock(5_000), '0:05');
  assert.equal(common.shareLine('Faróis', '2026-02-06', { ms: 72_000, hints: 0, mistakes: 0, parMs: 60_000 }), 'MeshAd Faróis #37 · 1:12 🟩🟩🟨');
  assert.equal(common.rating({ hints: 1, mistakes: 2, ms: 1, parMs: 60_000 }), '🟨🟨🟩');
});

test('faróis: tamanho 6–8, determinístico e de solução única', () => {
  for (const d of DATES) {
    const a = farois.generate(d);
    assert.deepEqual(a, farois.generate(d), 'mesma data → mesmo puzzle');
    assert.ok(farois.SIZES.includes(a.n));
    assert.equal(new Set(a.regions).size, a.n, 'uma região por linha');
    assert.equal(farois.countSolutions(a.n, a.regions, 5), 1, `${d}: exatamente uma solução`);
    assert.deepEqual(farois.solve(a.n, a.regions), a.solution);
  }
  assert.notDeepEqual(farois.generate('2026-01-01').regions, farois.generate('2026-01-02').regions);
});

test('faróis: validação ao vivo, desfazer, dica e vitória', () => {
  const s = farois.create('2026-11-26');
  const [r0, r1] = s.solution;
  farois.toggle(s, r0, 0);
  assert.equal(farois.conflicts(s).size, 0);
  // vizinho na diagonal / mesma coluna → conflito e erro contado
  farois.toggle(s, r0, 1);
  assert.ok(farois.conflicts(s).has(1 * s.n + r0));
  assert.equal(s.mistakes, 1);
  assert.ok(farois.undo(s));
  assert.equal(farois.conflicts(s).size, 0);
  void r1;
  // dica sobre uma jogada errada remove o farol errado
  const wrongCol = [...Array(s.n).keys()].find((c) => c !== s.solution[1] && Math.abs(c - r0) > 1);
  farois.toggle(s, wrongCol, 1);
  const before = s.hints;
  farois.hint(s);
  assert.equal(s.hints, before + 1);
  assert.equal(s.board[1 * s.n + wrongCol], 0);
  // resolve com a solução
  const t = farois.create('2026-11-26');
  s.solution.forEach((c, y) => farois.toggle(t, c, y));
  assert.ok(t.solved);
});

test('equilíbrio: 6×6, determinístico, solução única e regras da solução', () => {
  for (const d of DATES) {
    const p = equilibrio.generate(d);
    assert.deepEqual(p, equilibrio.generate(d));
    assert.equal(equilibrio.countSolutions(new Map(p.givens), p.clues, 5), 1, `${d}: solução única`);
    const g = p.solution;
    for (let k = 0; k < 6; k++) {
      const row = g.slice(k * 6, k * 6 + 6);
      const col = [0, 1, 2, 3, 4, 5].map((r) => g[r * 6 + k]);
      for (const line of [row, col]) {
        assert.equal(line.filter((v) => v === 1).length, 3);
        for (let i = 0; i + 2 < 6; i++) assert.ok(!(line[i] === line[i + 1] && line[i] === line[i + 2]));
      }
    }
    for (const q of p.clues) assert.equal(q.kind === '=', g[q.a] === g[q.b]);
    for (const [i, v] of p.givens) assert.equal(g[i], v);
  }
});

test('equilíbrio: células travadas, erro em vermelho (conflito), desfazer, dica e vitória', () => {
  const s = equilibrio.create('2026-11-26');
  const lockedIdx = s.locked.findIndex(Boolean);
  assert.equal(equilibrio.setCell(s, lockedIdx % 6, Math.floor(lockedIdx / 6)), false, 'dada não muda');
  const free = s.board.findIndex((v, i) => !v && !s.locked[i]);
  const wrong = s.solution[free] === 1 ? 2 : 1;
  equilibrio.setCell(s, free % 6, Math.floor(free / 6), wrong);
  assert.ok(equilibrio.undo(s));
  assert.equal(s.board[free], 0);
  equilibrio.setCell(s, free % 6, Math.floor(free / 6), wrong);
  equilibrio.hint(s); // corrige a errada
  assert.equal(s.board[free], s.solution[free]);
  assert.equal(s.hints, 1);
  s.board.forEach((v, i) => { if (!s.locked[i]) equilibrio.setCell(s, i % 6, Math.floor(i / 6), s.solution[i]); });
  assert.ok(s.solved);
});

test('equilíbrio: 3 iguais seguidos e excesso por linha são sinalizados', () => {
  const s = equilibrio.create('2026-11-26');
  s.board = Array(36).fill(0);
  s.board[0] = s.board[1] = s.board[2] = 1;
  assert.deepEqual([...equilibrio.conflicts(s)].sort((a, b) => a - b), [0, 1, 2]);
});

test('trilha: 5–7, determinística, solução única comprovada, caminho cobre a grade em ordem', () => {
  for (const d of DATES) {
    const p = trilha.generate(d);
    assert.deepEqual(p, trilha.generate(d));
    assert.ok(trilha.SIZES.includes(p.n));
    const nums = new Map(p.nums);
    const r = trilha.countSolutions(p.n, nums, new Set(p.walls), 3);
    assert.deepEqual({ count: r.count, capped: r.capped }, { count: 1, capped: false }, `${d}: solução única`);
    assert.equal(new Set(p.solution).size, p.n * p.n);
    p.solution.slice(1).forEach((c, i) => assert.ok(trilha.neighbors(p.n, p.solution[i]).includes(c)));
    const order = p.solution.map((c) => nums.get(c)).filter(Boolean);
    assert.deepEqual(order, order.map((_, i) => i + 1), 'números 1..k em ordem');
    for (const w of p.walls) { const [a, b] = w.split('|').map(Number); const ia = p.solution.indexOf(a); assert.notEqual(Math.abs(ia - p.solution.indexOf(b)), 1, 'parede nunca corta a solução'); }
  }
});

test('trilha: desenhar, recuar, número fora de ordem em vermelho, dica e vitória', () => {
  const s = trilha.create('2026-11-26');
  const sol = s.solution;
  const dir = (a, b) => [(b % s.n) - (a % s.n), Math.floor(b / s.n) - Math.floor(a / s.n)];
  for (let i = 1; i < sol.length; i++) assert.ok(trilha.step(s, ...dir(sol[i - 1], sol[i])));
  assert.ok(s.solved);
  // recuo e dica
  const u = trilha.create('2026-11-26');
  assert.ok(trilha.step(u, ...dir(sol[0], sol[1])));
  assert.ok(trilha.step(u, ...dir(sol[1], sol[0])), 'andar para a célula anterior recua');
  assert.equal(u.path.length, 1);
  trilha.hint(u);
  assert.equal(u.path[u.path.length - 1], sol[1]);
  assert.equal(u.hints, 1);
});

test('controlador: cronômetro anda só depois da 1ª tecla, para na pausa e o texto de compartilhar sai no formato', () => {
  const g = puzzles.create('farois', '2026-02-06');
  g.tick();
  assert.equal(g.ms, 0, 'antes da 1ª tecla o relógio não anda');
  g.key('right');
  for (let i = 0; i < 600; i++) g.tick();
  assert.equal(g.ms, 60_000);
  g.key('p');
  g.tick();
  assert.equal(g.ms, 60_000, 'pausado');
  g.key('p');
  g.s.solution.forEach((c, y) => { g.cursor = { x: c, y }; g.key(' '); });
  assert.ok(g.over);
  assert.match(g.shareText(), /^MeshAd Faróis #37 · 1:00 🟩🟩[🟩🟨]$/u);
  assert.equal(g.result(), null, 'puzzle não vai ao ranking');
  const w = g.winTick;
  g.tick();
  assert.equal(g.winTick, w + 1, 'animação de vitória continua contando');
});

for (const [depth, check] of [
  ['none', (t) => assert.ok(!ANSI.test(t) && !/\x1b/.test(t), 'texto puro: sem escape')],
  ['16', (t) => assert.ok(/\x1b\[[0-9;]*(?:3[0-7]|9[0-7]|4[0-7]|10[0-7])m/.test(t) && !/38;[25];/.test(t), '16 cores: só SGR básico')],
  ['256', (t) => assert.ok(/38;5;\d+|48;5;\d+/.test(t) && !/38;2;/.test(t), '256: índices xterm')],
  ['truecolor', (t) => assert.ok(/38;2;\d+;\d+;\d+|48;2;\d+;\d+;\d+/.test(t), 'truecolor: RGB 24-bit')],
]) {
  test(`render dos puzzles em profundidade ${depth}: cabe na largura e usa a paleta certa`, () => {
    for (const game of puzzles.PUZZLE_IDS) {
      for (const rows of [24, 40]) {
        const s = new PlaySession({ game, dir: tmp(), style: makeStyle(depth), now: () => Date.parse('2026-11-26T12:00:00Z') });
        s.key('right');
        s.key(' ');
        const lines = s.render(70, rows);
        assert.equal(lines.length, rows);
        const text = lines.join('\n');
        check(text);
        for (const l of lines) assert.ok(l.replace(ANSI, '').length <= 69, `linha larga demais em ${game}`);
        // trilha pinta com fundo de célula, sem glifos de bloco
        if (depth !== 'none' && rows === 40 && game !== 'trilha') assert.match(text.replace(ANSI, ''), /[▀▄█▛▜▙▟]/, 'blocos Unicode');
      }
    }
  });
}

test('sessão: menu 8/9/0 abre os puzzles, vitória anima e mostra o painel final com o texto de compartilhar', () => {
  const s = new PlaySession({ game: null, dir: tmp(), style: makeStyle('truecolor'), now: () => Date.parse('2026-02-06T12:00:00Z') });
  for (const [k, id] of [['8', 'farois'], ['9', 'equilibrio'], ['0', 'trilha']]) {
    s.menuKey(k);
    assert.equal(s.game, id);
    s.game = null;
  }
  s.menuKey('8');
  s.g.s.solution.forEach((c, y) => { s.g.cursor = { x: c, y }; s.key(' '); });
  assert.ok(s.finished);
  const before = s.render(70, 40).join('\n');
  for (let i = 0; i < 10; i++) s.tick();
  const after = s.render(70, 40).join('\n');
  assert.notEqual(before, after, 'onda de cor muda entre quadros');
  assert.match(after.replace(ANSI, ''), /MeshAd Faróis #37 · 0:0\d/);
  assert.match(after.replace(ANSI, ''), /Resolvido|Solved/);
  assert.match(s.shareText, /^MeshAd Faróis #37/);
});
