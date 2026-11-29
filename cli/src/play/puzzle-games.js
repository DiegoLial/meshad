'use strict';

/**
 * Controladores dos três puzzles diários (Faróis, Equilíbrio, Trilha): a cola entre as teclas do
 * PlaySession e o engine puro. Mesma superfície dos jogos de play/arcade.js
 * (id, realtime, tickMs, started, paused, over, won, score, key, tick, log, result, shareText, barScore)
 * mais o que os puzzles precisam: cronômetro (em ticks, para quando o agente responde), cursor,
 * aviso da última ação e a contagem da animação de vitória.
 *
 * Teclas: setas/WASD movem · Espaço/Enter age · H dica · U ou Z desfaz · P pausa · R recomeça.
 * Sem relógio, sem I/O. O puzzle não vai ao ranking (result() é sempre null) e os pontos nunca viram dinheiro.
 */

const farois = require('./farois');
const equilibrio = require('./equilibrio');
const trilha = require('./trilha');
const { shareLine, pointsFor, clock } = require('./puzzle-common');

const PUZZLE_TICK_MS = 100;
const WIN_ANIM_TICKS = 80; // 8 s de onda de cor; depois a tela fica parada

/** setas / WASD → [dx, dy] (hjkl ficam livres: H é a dica). */
function moveOf(k) {
  switch (k) {
    case 'up': case 'w': return [0, -1];
    case 'down': case 's': return [0, 1];
    case 'left': case 'a': return [-1, 0];
    case 'right': case 'd': return [1, 0];
    default: return null;
  }
}

class PuzzleGame {
  constructor(id, name, date, engine) {
    this.id = id;
    this.name = name;
    this.date = date;
    this.puzzle = true;
    this.engine = engine;
    this.realtime = true; // o tick conta o cronômetro e anima a vitória
    this.tickMs = PUZZLE_TICK_MS;
    this.s = engine.create(date);
    this.started = false;
    this.paused = false;
    this.ticks = 0;
    this.winTick = 0;
    this.cursor = { x: 0, y: 0 };
    this.notice = null; // 'hint' | 'undo' | 'blocked' | null — o session traduz
    this.noticeUntil = 0;
  }

  get over() { return this.s.solved; }
  get won() { return true; }
  get ms() { return this.ticks * this.tickMs; }
  get parMs() { return this.engine.PAR_MS[this.s.n] || this.engine.PAR_MS; }
  get score() { return this.over ? pointsFor({ ms: this.ms, hints: this.s.hints, mistakes: this.s.mistakes }) : 0; }

  say(kind) { this.notice = kind; this.noticeUntil = this.ticks + 20; }

  key(k) {
    if (this.over) return;
    if (k === 'p' && this.started) { this.paused = !this.paused; return; }
    if (this.paused) return;
    this.started = true;
    if (k === 'h') { this.engine.hint(this.s); this.say('hint'); return; }
    if (k === 'u' || k === 'z') { this.say(this.engine.undo(this.s) ? 'undo' : 'blocked'); return; }
    this.act(k);
  }

  tick() {
    if (this.over) { if (this.winTick < WIN_ANIM_TICKS) this.winTick++; return; }
    if (!this.started || this.paused) return;
    this.ticks++;
    if (this.notice && this.ticks > this.noticeUntil) this.notice = null;
  }

  moveCursor(k) {
    const d = moveOf(k);
    if (!d) return false;
    const n = this.s.n;
    this.cursor = { x: Math.min(n - 1, Math.max(0, this.cursor.x + d[0])), y: Math.min(n - 1, Math.max(0, this.cursor.y + d[1])) };
    return true;
  }

  log() { return []; }
  result() { return null; }
  barScore() { return clock(this.ms); }
  shareText() {
    return shareLine(this.name, this.date, { ms: this.ms, hints: this.s.hints, mistakes: this.s.mistakes, parMs: this.parMs });
  }
}

class FaroisGame extends PuzzleGame {
  constructor(date) { super('farois', 'Faróis', date, farois); }

  act(k) {
    if (this.moveCursor(k)) return;
    if (k === ' ' || k === 'enter') farois.toggle(this.s, this.cursor.x, this.cursor.y);
  }
}

class EquilibrioGame extends PuzzleGame {
  constructor(date) { super('equilibrio', 'Equilíbrio', date, equilibrio); }

  act(k) {
    if (this.moveCursor(k)) return;
    const { x, y } = this.cursor;
    if (k === ' ' || k === 'enter') equilibrio.setCell(this.s, x, y);
    else if (k === '1') equilibrio.setCell(this.s, x, y, 1);
    else if (k === '2') equilibrio.setCell(this.s, x, y, 2);
    else if (k === 'x' || k === 'backspace' || k === '0') equilibrio.setCell(this.s, x, y, 0);
  }
}

class TrilhaGame extends PuzzleGame {
  constructor(date) {
    super('trilha', 'Trilha', date, trilha);
    const head = this.s.path[0];
    this.cursor = { x: head % this.s.n, y: Math.floor(head / this.s.n) };
  }

  act(k) {
    const d = moveOf(k);
    if (d && !trilha.step(this.s, d[0], d[1])) this.say('blocked');
    const head = this.s.path[this.s.path.length - 1];
    this.cursor = { x: head % this.s.n, y: Math.floor(head / this.s.n) };
  }

  key(k) {
    super.key(k);
    const head = this.s.path[this.s.path.length - 1]; // dica/desfazer também movem a cabeça
    this.cursor = { x: head % this.s.n, y: Math.floor(head / this.s.n) };
  }
}

const PUZZLES = { farois: FaroisGame, equilibrio: EquilibrioGame, trilha: TrilhaGame };
const PUZZLE_IDS = Object.keys(PUZZLES);

function create(id, date) { return new PUZZLES[id](date); }

module.exports = { PUZZLE_IDS, PUZZLE_TICK_MS, WIN_ANIM_TICKS, create, moveOf };
