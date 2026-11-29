'use strict';

/**
 * Two ways a signed ad reached past the renderer's assumptions:
 *  - `color` indexed a plain object, so "constructor" / "__proto__" resolved to
 *    Object.prototype members and were written into the SGR sequence;
 *  - a multi-megabyte line was measured whole, synchronously, on the host's
 *    event loop (seconds for 4 MB) before being cut to the terminal width.
 */

const { test } = require('node:test');
const assert = require('node:assert');

const { LineRenderer, Animator, buildTimeline, formatAd, colorCode, sanitizeLine, COLOR_CODES } = require('../src/render');

const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', '__defineGetter__', 'isPrototypeOf'];
const BUDGET_MS = 50;
const BIG = 'G'.repeat(4 << 20);
const R = (o) => ({ text: 'Compre agora', lines: ['Compre agora'], cta: 'mesh.io/x', color: 'cyan', emoji: null, ...o });

/** The exact draw path of `meshad run` / `meshad demo`; returns how long the synchronous call took. */
function play(ad, columns = 80) {
  const stream = { isTTY: true, columns, rows: 24, writes: [], write(s) { this.writes.push(String(s)); return true; } };
  const animator = new Animator(new LineRenderer(stream));
  const t0 = process.hrtime.bigint();
  const drawn = animator.play(buildTimeline(ad, columns, 24));
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const screen = stream.writes.join('');
  animator.stop();
  return { drawn, screen, ms };
}

test('color: a key that only exists on Object.prototype is ignored (falls back to dim)', () => {
  for (const key of PROTO_KEYS) assert.equal(colorCode(key), COLOR_CODES.dim, key);
  for (const [name, code] of Object.entries(COLOR_CODES)) assert.equal(colorCode(name), code, name);
  for (const junk of [undefined, null, '', 'nope', 42, {}, []]) assert.equal(colorCode(junk), COLOR_CODES.dim);
});

test('color: nothing from the prototype is ever written to the terminal', () => {
  for (const key of PROTO_KEYS) {
    for (const format of ['text_line', 'text_block', 'rich_panel', 'ascii_panel']) {
      const ad = { ad_id: 'ad_x', format, render: R({ color: key, art_lines: [[{ t: 'ARTE' }]] }) };
      const { drawn, screen } = play(ad);
      assert.equal(drawn, true, `${key}/${format}: an unknown colour does not cost the ad`);
      assert.doesNotMatch(screen, /function|native code|\[object/, `${key}/${format}`);
      for (const line of formatAd(ad, 80, 24)) assert.match(line, /^\x1b\[2m/, `${key}/${format}: dim`);
    }
  }
});

test(`a 4 MB line is handled in under ${BUDGET_MS} ms, in every text field and format`, () => {
  play({ ad_id: 'ad_warm', format: 'rich_panel', render: R({}) }); // warm up (Intl.Segmenter, JIT)
  const slow = [];
  for (const format of ['text_line', 'text_block', 'rich_panel', 'ascii_panel']) {
    for (const [field, over] of Object.entries({
      'text+lines': { text: BIG, lines: [BIG] },
      'lines x3': { lines: [BIG, BIG, BIG] },
      cta: { cta: BIG },
      emoji: { emoji: BIG },
    })) {
      const { drawn, screen, ms } = play({ ad_id: 'ad_big', format, render: R(over) });
      if (ms >= BUDGET_MS) slow.push(`${format}/${field}: ${ms.toFixed(0)} ms`);
      if (drawn) assert.ok(screen.includes('sponsored'), `${format}/${field}: drawn means disclosed`);
      assert.ok(screen.length < 4096, `${format}/${field}: the giant line never reaches the terminal (${screen.length} bytes)`);
    }
  }
  assert.deepEqual(slow, []);
});

test(`4 MB inside the art of an ascii_panel is handled in under ${BUDGET_MS} ms too`, () => {
  play({ ad_id: 'ad_warm', format: 'ascii_panel', render: R({ art_lines: [[{ t: 'ARTE' }]] }) });
  const slow = [];
  for (const [label, over] of Object.entries({
    'art_lines span': { art_lines: [[{ t: BIG, fg: 'cyan' }]] },
    'frames span': { frames: [{ art_lines: [[{ t: 'ok' }]] }, { art_lines: [[{ t: BIG }]] }], transition: 'wipe' },
    'a million spans': { art_lines: [Array.from({ length: 1 << 20 }, () => ({ t: 'ab' }))] },
    'a million lines': { art_lines: Array.from({ length: 1 << 20 }, () => [{ t: 'ab' }]) },
  })) {
    const { ms, screen } = play({ ad_id: 'ad_big', format: 'ascii_panel', render: R(over) });
    if (ms >= BUDGET_MS) slow.push(`${label}: ${ms.toFixed(0)} ms`);
    assert.ok(screen.length < 8192, `${label}: ${screen.length} bytes written`);
  }
  assert.deepEqual(slow, []);
});

test('bounding a field never clips the disclosure off the row, however wide the terminal', () => {
  for (const format of ['text_line', 'text_block', 'rich_panel', 'ascii_panel']) {
    for (const columns of [80, 300, 600, 1200, 5000]) {
      for (const len of [9, 400, 500, 520, 600, 1100, 4 << 20]) {
        const big = 'x'.repeat(len);
        const ad = { ad_id: 'ad_x', format, render: R({ cta: big, lines: [big, big], emoji: big.slice(0, 600), art_lines: [[{ t: 'ARTE' }]] }) };
        const { drawn, screen } = play(ad, columns);
        if (drawn) assert.ok(screen.includes('· sponsored · (meshad pause)'), `${format} cols=${columns} cta=${len}: drawn without the disclosure`);
        else assert.equal(screen, '', `${format} cols=${columns} cta=${len}`);
      }
    }
  }
});

test('sanitizeLine bounds its input before measuring it', () => {
  const t0 = process.hrtime.bigint();
  const out = sanitizeLine(BIG, Infinity);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(ms < BUDGET_MS, `${ms.toFixed(0)} ms`);
  assert.ok(out.length > 0 && out.length <= 4096, `${out.length} chars kept`);
  assert.equal(sanitizeLine('curto', 80), 'curto', 'ordinary lines are untouched');
});
