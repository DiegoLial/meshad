'use strict';

/**
 * Ad content is server-supplied. A creative that is validly signed but
 * malformed (frames:[null], wrong types, objects that cannot be stringified)
 * must cost the ad — never throw into the host's ticker.
 */

const { test } = require('node:test');
const assert = require('node:assert');

const { LineRenderer, Animator, formatAd, buildTimeline, revealFrames } = require('../src/render');

const span = (t) => [{ t, fg: 'cyan' }];
const UNPRINTABLE = { toString: 1 }; // JSON can carry it; `${x}` throws on it
const RENDERS = {
  'frames:[null]': { frames: [null] },
  'frames:[]': { frames: [] },
  'frames:[{}]': { frames: [{}] },
  'frames:[42]': { frames: [42] },
  'frames:[[]]': { frames: [[]] },
  'frames:"x"': { frames: 'x' },
  'frames:{length:1}': { frames: { length: 1 } },
  'frames:[{art_lines:"x"}]': { frames: [{ art_lines: 'x' }] },
  'frames:[{art_lines:[null]}]': { frames: [{ art_lines: [null] }] },
  'frames:[{art_lines:[[null]]}]': { frames: [{ art_lines: [[null]] }] },
  'frames:[{art_lines:[[{t:123}]]}]': { frames: [{ art_lines: [[{ t: 123 }]] }] },
  'frames:[ok,null]': { frames: [{ art_lines: [span('ok')] }, null] },
  'frames:[ok,{art_lines:"x"}]': { frames: [{ art_lines: [span('ok')] }, { art_lines: 'x' }] },
  'frames:[ok,{art_lines:{}}]': { frames: [{ art_lines: [span('ok')] }, { art_lines: {} }] },
  'frames:[ok,{art_lines:[7]}]': { frames: [{ art_lines: [span('ok')] }, { art_lines: [7] }] },
  'frames:[ok,ok] hold_ms:"x"': { frames: [{ art_lines: [span('ok')], hold_ms: 'x' }, { art_lines: [span('ok')], hold_ms: null }] },
  'art_lines ausente': {},
  'art_lines:"x"': { art_lines: 'x' },
  'art_lines:{}': { art_lines: {} },
  'art_lines:[null]': { art_lines: [null] },
  'art_lines:["x"]': { art_lines: ['x'] },
  'art_lines:[[null,7,"x"]]': { art_lines: [[null, 7, 'x']] },
  'art_lines:[[{t:{}}]]': { art_lines: [[{ t: {} }]] },
  'art_lines:[[{t:UNPRINTABLE}]]': { art_lines: [[{ t: UNPRINTABLE, fg: UNPRINTABLE }]] },
  'lines:"x"': { lines: 'x' },
  'lines:{}': { lines: {} },
  'lines:[null]': { lines: [null] },
  'lines:[{}]': { lines: [{}] },
  'lines:[UNPRINTABLE]': { lines: [UNPRINTABLE] },
  'text:UNPRINTABLE': { text: UNPRINTABLE, lines: [] },
  'cta:{}': { cta: {} },
  'cta:UNPRINTABLE': { cta: UNPRINTABLE },
  'emoji:[]': { emoji: [] },
  'emoji:UNPRINTABLE': { emoji: UNPRINTABLE },
  'color:{}': { color: {} },
  'color:UNPRINTABLE': { color: UNPRINTABLE },
  'transition:{} loop:"x"': { art_lines: [span('ok')], transition: {}, loop: 'x' },
};
const FORMATS = ['text_line', 'text_block', 'rich_panel', 'ascii_panel', UNPRINTABLE];
const ADS = [];
for (const [label, over] of Object.entries(RENDERS)) {
  for (const format of FORMATS) {
    for (const transition of ['cut', 'wipe', 'typewriter']) {
      ADS.push([
        `${label} / ${typeof format === 'string' ? format : 'format:UNPRINTABLE'} / ${transition}`,
        { ad_id: 'ad_malformed01', format, render: { text: 'ok', lines: ['ok'], cta: 'mesh.io/x', color: 'cyan', emoji: null, transition, ...over } },
      ]);
    }
  }
}
for (const render of [null, 'x', 42, [], true]) ADS.push([`render:${JSON.stringify(render)}`, { ad_id: 'ad_malformed02', format: 'ascii_panel', render }]);
for (const ad of [null, undefined, 'x', 42, []]) ADS.push([`ad:${JSON.stringify(ad)}`, ad]);

const tty = (columns, rows) => ({ isTTY: true, columns, rows, writes: [], write(s) { this.writes.push(String(s)); return true; } });

test('malformed ad content never throws out of the formatters (formatAd, buildTimeline, revealFrames)', () => {
  const thrown = [];
  for (const [label, ad] of ADS) {
    for (const [cols, rows] of [[80, 24], [30, 24], [80, 5]]) {
      for (const [name, fn] of Object.entries({ formatAd, buildTimeline, revealFrames })) {
        try {
          fn(ad, cols, rows);
        } catch (e) {
          thrown.push(`${name}(${label}, ${cols}x${rows}): ${e.message}`);
        }
      }
    }
  }
  assert.deepEqual(thrown, [], `${thrown.length} call(s) threw`);
});

test('malformed ad content never throws out of the draw path the commands use; a discarded ad draws nothing', () => {
  const thrown = [];
  for (const [label, ad] of ADS) {
    const stream = tty(80, 24);
    const animator = new Animator(new LineRenderer(stream), { setTimeoutFn: (fn) => { fn(); return null; } }); // run every step now
    try {
      const drawn = animator.play({ ...buildTimeline(ad, 80, 24), loop: false });
      assert.equal(typeof drawn, 'boolean', label);
      if (!drawn) assert.equal(stream.writes.length, 0, `${label}: not drawn means nothing written`);
      else assert.ok(stream.writes.join('').includes('sponsored'), `${label}: whatever is drawn is disclosed`);
      animator.stop();
    } catch (e) {
      thrown.push(`${label}: ${e.message}`);
    }
  }
  assert.deepEqual(thrown, [], `${thrown.length} ad(s) threw`);
});

test('frames:[null] — the exact crash: the ad is discarded, nothing is drawn', () => {
  const ad = { ad_id: 'ad_framesnull1', format: 'ascii_panel', render: { text: 'ok', lines: ['ok'], cta: 'mesh.io/x', color: 'cyan', emoji: null, frames: [null] } };
  const stream = tty(80, 24);
  const animator = new Animator(new LineRenderer(stream));
  let drawn;
  assert.doesNotThrow(() => { drawn = animator.play(buildTimeline(ad, 80, 24)); });
  assert.equal(drawn, false, 'a creative with a null frame is dropped, not degraded');
  assert.equal(stream.writes.length, 0);
  assert.deepEqual(formatAd(ad, 80, 24), []);
  animator.stop();
});
