'use strict';

/**
 * Views dos puzzles diários: estado → linhas estilizadas (nunca mais largas que `cols - 1`).
 * Tudo é desenhado num Framebuffer (term.js): truecolor / 256 / 16 por `style`, e texto puro
 * (glifos distintos, sem cor) em depth 'none'. Cosmético: nada aqui volta para um engine.
 */

const { Framebuffer, mix } = require('./term');
const { displayWidth } = require('../creative');
const trilha = require('./trilha');
const equilibrio = require('./equilibrio');
const farois = require('./farois');
const { clock, rating, puzzleNumber } = require('./puzzle-common');
const { WIN_ANIM_TICKS } = require('./puzzle-games');

const REGION_COLORS = ['#2f6bff', '#12b886', '#8e44ff', '#ff3d9a', '#ff8a1f', '#00b8ff', '#d9a400', '#b5651d'];
const REGION_LETTERS = 'ABCDEFGH';
const LAMP = '#fff4c2';
const SOFT_RED = '#ff4d5e';
const CELL_BG = '#222c5c';
const CELL_LOCK = '#3a4885';
const FRAME = '#6d7bb0';
const WHITE = '#ffffff';
const ANSI_RE = /\x1b\[[0-9;]*m/g;

/** Azulejos: do maior (8×3) ao menor (2×1), sempre com 1 coluna/linha escura de vão entre eles. */
const TIERS = [
  { cw: 8, ch: 3, gx: 1, gy: 1 },
  { cw: 6, ch: 3, gx: 1, gy: 1 },
  { cw: 6, ch: 2, gx: 1, gy: 1 },
  { cw: 4, ch: 2, gx: 1, gy: 1 },
  { cw: 2, ch: 1, gx: 1, gy: 1 },
];
const PLAIN_TIERS = [{ cw: 3, ch: 1, gx: 1, gy: 1 }, { cw: 3, ch: 1, gx: 0, gy: 0 }];
const PLAIN_FLAT = [{ cw: 3, ch: 1, gx: 0, gy: 0 }]; // sem pistas nos vãos (Faróis), o texto puro fica compacto
const LAST_RESORT = { cw: 3, ch: 1, gx: 0, gy: 0 };
const PAD_X = 1; // respiro entre a moldura e os azulejos

/** h∈[0,360) → '#rrggbb' vivo. */
function hue(h, s = 0.75, l = 0.58) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Onda de vitória: cor da célula (x,y) no instante `tick`; null depois que a animação acaba. */
function waveColor(base, x, y, tick) {
  if (tick <= 0 || tick >= WIN_ANIM_TICKS) return null;
  const fade = 1 - tick / WIN_ANIM_TICKS;
  const pulse = Math.max(0, 1 - Math.abs(((x + y) * 0.9) - tick * 0.55 % 16) / 2.2);
  const rainbow = hue((((x + y) * 28) + tick * 14) % 360);
  return mix(base, rainbow, Math.min(0.9, 0.35 * fade + 0.55 * pulse));
}


function put(fb, x, y, str, fg, bg, bold = false) { fb.text(x, y, str, { fg, bg, bold }); }

/** Caixa arredondada ╭╮╰╯ ao redor de um retângulo (x,y,w,h) do framebuffer. */
function box(fb, x, y, w, h, color) {
  put(fb, x, y, `╭${'─'.repeat(w - 2)}╮`, color);
  put(fb, x, y + h - 1, `╰${'─'.repeat(w - 2)}╯`, color);
  for (let j = 1; j < h - 1; j++) { put(fb, x, y + j, '│', color); put(fb, x + w - 1, y + j, '│', color); }
}

/**
 * Escolhe o maior azulejo que cabe: n×n azulejos + vãos + moldura. `rows` é o espaço do jogo no
 * session (cabeçalho, rodapé e a linha do chip ficam de fora).
 */
function layout(n, { style, cols, rows }, g, { flatPlain = false } = {}) {
  const availW = Math.max(1, cols - 1);
  const availH = rows - 7 - (g.over ? 3 : 0); // o painel final tem 4 linhas no lugar do rodapé de 1
  const fit = (t) => ({ ...t, W: n * t.cw + (n - 1) * t.gx, H: n * t.ch + (n - 1) * t.gy });
  const ok = (t) => t.W + 2 * (PAD_X + 1) <= availW && t.H + 2 <= availH;
  const tiers = style.on && flatPlain ? TIERS.map((t) => ({ ...t, gx: 0, gy: 0 })) : style.on ? TIERS : flatPlain ? PLAIN_FLAT : PLAIN_TIERS;
  const list = tiers.map(fit);
  const L = list.find(ok) || fit(LAST_RESORT);
  return { ...L, ox: PAD_X + 1, oy: 1, FW: L.W + 2 * (PAD_X + 1), FH: L.H + 2 };
}

/** Framebuffer da grade já com a moldura ╭╮╰╯. */
function newBoard(L) {
  const fb = new Framebuffer(L.FW, L.FH, { bg: null });
  box(fb, 0, 0, L.FW, L.FH, FRAME);
  return fb;
}

const tileX = (L, x) => L.ox + x * (L.cw + L.gx);
const tileY = (L, y) => L.oy + y * (L.ch + L.gy);

/** Azulejo retangular sólido. */
function paintTile(fb, L, x, y, bg) {
  fb.fillBg(tileX(L, x), tileY(L, y), L.cw, L.ch, bg);
}

/** Sprite de blocos centralizado no azulejo. */
function icon(fb, L, x, y, rows, fg) {
  const w = rows[0].length;
  const X = tileX(L, x) + Math.floor((L.cw - w) / 2);
  const Y = tileY(L, y) + Math.floor((L.ch - rows.length) / 2);
  rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== ' ') put(fb, X + i, Y + j, r[i], fg); });
}

/** Cursor: borda clara em volta do azulejo (cantos ▛▜▙▟ quando há altura). */
function rim(fb, L, x, y) {
  const X = tileX(L, x);
  const Y = tileY(L, y);
  const R = X + L.cw - 1;
  if (L.ch === 1) { put(fb, X, Y, '▌', WHITE); put(fb, R, Y, '▐', WHITE); return; }
  put(fb, X, Y, `▛${'▀'.repeat(L.cw - 2)}▜`, WHITE);
  put(fb, X, Y + L.ch - 1, `▙${'▄'.repeat(L.cw - 2)}▟`, WHITE);
  for (let j = 1; j < L.ch - 1; j++) { put(fb, X, Y + j, '▌', WHITE); put(fb, R, Y + j, '▐', WHITE); }
}

const vis = (l) => displayWidth(l.replace(ANSI_RE, ''));
const indent = (line, cols, width = vis(line)) => `${' '.repeat(Math.max(0, Math.floor((cols - 1 - width) / 2)))}${line}`;

function headerLine(g, style, t) {
  const bits = [
    style.paint(`${g.name} #${puzzleNumber(g.date)}`, { fg: 'ink', bold: true }),
    style.paint(clock(g.ms), { fg: g.paused ? 'amber' : 'cyan', bold: true }),
    style.paint(`${t('play.puzzle.hints')} ${g.s.hints}`, { fg: 'mute' }),
    style.paint(`${t('play.puzzle.errors')} ${g.s.mistakes}`, { fg: g.s.mistakes ? 'amber' : 'mute' }),
  ];
  return bits.join(style.paint('  ·  ', { fg: 'line' }));
}

/** Painel final: tempo, nota e texto de compartilhar, dentro de uma caixa. */
function finalPanel(g, style, t, width) {
  const ms = g.ms;
  const stars = rating({ hints: g.s.hints, mistakes: g.s.mistakes, ms, parMs: g.parMs });
  const rows = [
    style.gradient(`★ ${t('play.puzzle.solved')}`, 'lime', 'cyan', { bold: true }),
    `${style.paint(clock(ms), { fg: 'ink', bold: true })}  ${stars}`,
    style.paint(g.shareText(), { fg: 'mute' }),
  ];
  return rows.map((r) => r).concat(style.paint(t('play.puzzle.again', { width }), { fg: 'mute' }));
}

function footer(g, style, t) {
  if (g.over) return '';
  if (!g.started) return style.paint(t('play.puzzle.start'), { fg: 'amber', bold: true });
  if (g.paused) return style.paint(t('play.paused'), { fg: 'amber', bold: true });
  if (g.notice) return style.paint(t(`play.puzzle.notice.${g.notice}`), { fg: g.notice === 'blocked' ? 'amber' : 'lime' });
  return style.paint(t(`play.puzzle.keys.${g.id}`), { fg: 'mute' });
}

function assemble(g, grid, { style, cols, t }, width) {
  const w = Math.max(1, cols - 1);
  const out = [indent(headerLine(g, style, t), cols), ''];
  out.push(...grid.map((l) => indent(l, cols, width)));
  out.push('', ...(g.over ? finalPanel(g, style, t, w) : [footer(g, style, t)]).map((l) => indent(l, cols)));
  out.width = width;
  return out;
}

// ── Faróis ──────────────────────────────────────────────────────────────────

function faroisView(g, o) {
  const { style } = o;
  const s = g.s;
  const n = s.n;
  const L = layout(n, o, g, { flatPlain: true });
  const fb = newBoard(L);
  const bad = farois.conflicts(s);
  const lampSprite = ['★'];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const region = s.regions[i];
      const isBad = bad.has(i);
      const lamp = !!s.board[i];
      const cur = !g.over && g.cursor.x === x && g.cursor.y === y;
      let bg = REGION_COLORS[region];
      if (isBad) bg = mix(bg, SOFT_RED, 0.55);
      const win = g.over ? waveColor(bg, x, y, g.winTick) : null;
      if (win) bg = win;
      const X = tileX(L, x);
      const Y = tileY(L, y);
      if (!style.on) {
        const Lt = REGION_LETTERS[region];
        put(fb, X, Y, lamp ? (cur ? '[*]' : isBad ? '!*!' : `*${Lt}*`) : cur ? `[${Lt}]` : ` ${Lt} `, 'ink');
        continue;
      }
      if (lamp) bg = mix(bg, LAMP, 0.2); // brilho em volta do farol
      if (cur) bg = mix(bg, WHITE, 0.16);
      paintTile(fb, L, x, y, bg);
      if (x > 0) {
        const different = s.regions[i - 1] !== region;
        const edge = mix(bg, '#000000', different ? 0.65 : 0.22);
        for (let j = 0; j < L.ch; j++) put(fb, X, Y + j, different ? '▌' : '▏', edge);
      }
      if (y > 0) {
        const different = s.regions[i - n] !== region;
        const edge = mix(bg, '#000000', different ? 0.65 : 0.22);
        for (let j = 0; j < L.cw; j++) put(fb, X + j, Y, different ? '▀' : '▔', edge);
      }
      if (lamp) icon(fb, L, x, y, lampSprite, isBad ? '#ffd0d6' : LAMP);
      else if (s.hintCell === i) icon(fb, L, x, y, ['◇'], WHITE);
      if (cur) rim(fb, L, x, y);
    }
  }
  return assemble(g, fb.toLines(style), o, L.FW);
}

// ── Equilíbrio ──────────────────────────────────────────────────────────────

const ORANGE = '#ff8a1f';
const BLUE = '#2f9bff';

function equilibrioView(g, o) {
  const { style } = o;
  const s = g.s;
  const N = equilibrio.N;
  const L = layout(N, o, g);
  const fb = newBoard(L);
  const bad = equilibrio.conflicts(s);
  const mr = Math.floor((L.ch - 1) / 2);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const v = s.board[i];
      const isBad = bad.has(i);
      const cur = !g.over && g.cursor.x === x && g.cursor.y === y;
      let bg = v === 1 ? ORANGE : v === 2 ? BLUE : CELL_BG;
      if (s.locked[i]) bg = mix(bg, WHITE, 0.12);
      if (isBad) bg = mix(bg, SOFT_RED, 0.5);
      const win = g.over ? waveColor(bg, x, y, g.winTick) : null;
      if (win) bg = win;
      if (!style.on) {
        const sym = v === 1 ? '●' : v === 2 ? '○' : ' ';
        put(fb, tileX(L, x), tileY(L, y), cur ? `[${sym}]` : isBad ? `!${sym}!` : s.locked[i] ? `·${sym}·` : ` ${sym} `, 'ink');
        continue;
      }
      if (cur) bg = mix(bg, WHITE, 0.16);
      paintTile(fb, L, x, y, bg);
      if (v) icon(fb, L, x, y, [v === 1 ? '●' : '○'], WHITE);
      else if (cur) icon(fb, L, x, y, ['·'], WHITE);
      if (cur) rim(fb, L, x, y);
    }
  }
  for (const q of s.clues) {
    const ax = q.a % N;
    const ay = Math.floor(q.a / N);
    const horiz = q.b === q.a + 1;
    const glyph = q.kind === '=' ? '=' : (style.on ? '×' : 'x');
    const color = q.kind === '=' ? '#a4ffd0' : '#ffd2a1';
    const broken = bad.has(q.a) && bad.has(q.b) && s.board[q.a] && s.board[q.b] && (q.kind === '=') !== (s.board[q.a] === s.board[q.b]);
    const c = broken ? SOFT_RED : color;
    if (horiz) put(fb, tileX(L, ax) + L.cw, tileY(L, ay) + mr, glyph, c, undefined, true);
    else put(fb, tileX(L, ax) + Math.floor((L.cw - 1) / 2), tileY(L, ay) + L.ch, glyph, c, undefined, true);
  }
  return assemble(g, fb.toLines(style), o, L.FW);
}

// ── Trilha ──────────────────────────────────────────────────────────────────

const WALL = '#e6edf7';
const DARK = '#0b1020';

function trilhaView(g, o) {
  const { style } = o;
  const s = g.s;
  const n = s.n;
  const L = layout(n, o, g);
  const fb = newBoard(L);
  const idxOf = new Map(s.path.map((c, i) => [c, i]));
  const bad = trilha.conflicts(s);
  const total = n * n;
  const colorAt = (i) => hue((i / total) * 280 + 170, 0.8, 0.58);
  const head = s.path[s.path.length - 1];
  const mr = Math.floor((L.ch - 1) / 2); // linha da faixa dentro do azulejo
  const c0 = Math.floor((L.cw - 2) / 2); // a faixa vertical tem 2 colunas
  const linked = (a, b) => idxOf.has(a) && idxOf.has(b) && Math.abs(idxOf.get(a) - idxOf.get(b)) === 1;
  const ribbon = (cx, cy, w, h, color) => { if (style.on) fb.fillBg(cx, cy, w, h, color); };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const c = y * n + x;
      const k = idxOf.get(c);
      const visited = k !== undefined;
      const num = s.nums.get(c);
      const X = tileX(L, x);
      const Y = tileY(L, y);
      const cur = visited && c === head && !g.over;
      if (!style.on) {
        const d = String(num);
        const txt = num !== undefined ? (c === head ? `[${d}` : ` ${d}`).padEnd(3, ' ').slice(0, 3) : c === head ? ' @ ' : visited ? ' o ' : ' . ';
        put(fb, X, Y, txt, 'ink');
      } else {
        let ink = visited ? colorAt(k) : null;
        let bg = visited ? mix(ink, DARK, 0.6) : CELL_BG;
        if (bad.has(c)) bg = mix(bg, SOFT_RED, 0.5);
        const win = g.over ? waveColor(bg, x, y, g.winTick) : null;
        if (win) { bg = win; if (ink) ink = mix(ink, WHITE, 0.3); }
        paintTile(fb, L, x, y, cur ? mix(bg, WHITE, 0.16) : bg);
        if (visited) { // faixa colorida contínua: do centro do azulejo até o vizinho ligado, atravessando o vão
          const dirs = { l: x > 0 && linked(c, c - 1), r: x < n - 1 && linked(c, c + 1), u: y > 0 && linked(c, c - n), d: y < n - 1 && linked(c, c + n) };
          ribbon(X + c0, Y + mr, Math.min(2, L.cw), 1, ink);
          if (dirs.l) ribbon(X, Y + mr, c0, 1, ink);
          if (dirs.r) {
            ribbon(X + c0 + 2, Y + mr, L.cw - c0 - 2 + L.gx, 1, ink);
            if (L.gx) ribbon(X + L.cw, Y + mr, 1, 1, mix(ink, colorAt(idxOf.get(c + 1)), 0.5));
          }
          if (dirs.u) ribbon(X + c0, Y, Math.min(2, L.cw), mr, ink);
          if (dirs.d) {
            ribbon(X + c0, Y + mr + 1, Math.min(2, L.cw), L.ch - mr - 1, ink);
            if (L.gy) ribbon(X + c0, Y + L.ch, Math.min(2, L.cw), 1, mix(ink, colorAt(idxOf.get(c + n)), 0.5));
          }
        }
        if (num !== undefined) numberCircle(fb, L, x, y, String(num));
        else if (cur) icon(fb, L, x, y, ['◆'], WHITE);
        if (cur) rim(fb, L, x, y);
      }
      if (x < n - 1 && s.walls.has(trilha.key(c, c + 1)) && L.gx) for (let j = 0; j < L.ch; j++) put(fb, X + L.cw, Y + j, style.on ? '┃' : '|', WALL);
      if (y < n - 1 && s.walls.has(trilha.key(c, c + n)) && L.gy) put(fb, X, Y + L.ch, (style.on ? '━' : '-').repeat(L.cw), WALL);
    }
  }
  return assemble(g, fb.toLines(style), o, L.FW);
}

/** Número dentro de um círculo claro (4 colunas quando há altura; faixa de 2 colunas nas telas pequenas). */
function numberCircle(fb, L, x, y, label) {
  const X = tileX(L, x);
  const Y = tileY(L, y);
  const digits = label.padStart(2, ' ').slice(-2);
  const CIRCLE = '#f2f5fb';
  if (L.ch === 1) { put(fb, X + Math.floor((L.cw - 2) / 2), Y, digits, DARK, CIRCLE, true); return; }
  const left = X + Math.floor((L.cw - 4) / 2);
  const mid = Y + Math.floor((L.ch - 1) / 2);
  put(fb, left, mid, '█', CIRCLE);
  put(fb, left + 1, mid, digits, DARK, CIRCLE, true);
  put(fb, left + 3, mid, '█', CIRCLE);
  if (L.ch >= 3) {
    put(fb, left, mid - 1, '▗▄▄▖', CIRCLE);
    put(fb, left, mid + 1, '▝▀▀▘', CIRCLE);
  } else put(fb, left, mid + 1, '▝▀▀▘', CIRCLE);
}

/** Largura (colunas) que o puzzle ocupa na menor variante, para o session saber se cabe. */
function gridSize(id, n) {
  return id === 'trilha' ? n * 4 - 1 : id === 'equilibrio' ? 6 * 4 + 5 : n * 3;
}

module.exports = { faroisView, equilibrioView, trilhaView, gridSize, hue, waveColor, REGION_COLORS, box };
