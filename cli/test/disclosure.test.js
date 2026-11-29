'use strict';

/**
 * The `sponsored` row is the LAST line of text_block / rich_panel / ascii_panel
 * and the tail of its own row. A terminal too short kept the first rows and cut
 * it; a long CTA pushed it off the right edge — and `meshad run` still counted
 * the impression. Rule: if the disclosure does not fit, nothing is drawn,
 * play() is false, and no impression exists.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LineRenderer, Animator, buildTimeline, formatAd } = require('../src/render');
const { IdleStateMachine } = require('../src/fsm');
const { startMockServer } = require('./helpers/mock-server');

const BIN = path.join(__dirname, '..', 'bin', 'meshad.js');
const span = (t) => [{ t, fg: 'cyan' }];
const DISCLOSURE = '· sponsored · (meshad pause)';
const FORMATS = ['text_block', 'rich_panel', 'ascii_panel'];
const render = (cta = 'mesh.io/x') => ({
  text: 'Linha um', lines: ['Linha um', 'Linha dois', 'Linha tres'], cta, color: 'cyan', emoji: null,
  art_lines: [span('ARTE 1'), span('ARTE 2'), span('ARTE 3'), span('ARTE 4'), span('ARTE 5')],
});
const cta = (len) => `mesh.io/${'x'.repeat(len - 8)}`;

/** The exact draw path of `meshad run` / `meshad demo`. */
function play(ad, columns, rows) {
  const stream = { isTTY: true, columns, rows, writes: [], write(s) { this.writes.push(String(s)); return true; } };
  const animator = new Animator(new LineRenderer(stream));
  const drawn = animator.play(buildTimeline(ad, columns, rows));
  const screen = stream.writes.join('');
  animator.stop();
  return { drawn, screen, painted: (screen.match(/\x1b\[\d+;1H/g) || []).length };
}

for (const format of FORMATS) {
  test(`${format}: a short terminal (rows 3, 4, 5) never shows an ad without its disclosure`, () => {
    for (const rows of [2, 3, 4, 5, 6, 8, 12, 24]) {
      const { drawn, screen, painted } = play({ ad_id: 'ad_x', format, render: render() }, 80, rows);
      if (drawn) assert.ok(screen.includes(DISCLOSURE), `rows=${rows}: drawn without the disclosure`);
      else assert.equal(painted, 0, `rows=${rows}: play() is false, so nothing may be on screen`);
    }
  });

  test(`${format}: an 80-character CTA on 80 columns is not drawn at all`, () => {
    const ad = { ad_id: 'ad_x', format, render: render(cta(80)) };
    const { drawn, screen } = play(ad, 80, 24);
    assert.equal(drawn, false);
    assert.equal(screen, '', 'nothing written');
    assert.deepEqual(formatAd(ad, 80, 24), [], 'and the non-TTY path of `demo` has nothing to print either');
  });

  test(`${format}: whatever the CTA length and the width, drawn implies disclosed`, () => {
    for (const columns of [12, 20, 30, 40, 60, 80, 120]) {
      for (let len = 8; len <= 130; len++) {
        const ad = { ad_id: 'ad_x', format, render: render(cta(len)) };
        const { drawn, screen, painted } = play(ad, columns, 24);
        if (drawn) assert.ok(screen.includes(DISCLOSURE), `cols=${columns} cta=${len}: drawn without the disclosure`);
        else assert.equal(painted, 0, `cols=${columns} cta=${len}: not drawn but painted`);
        const lines = formatAd(ad, columns, 24);
        if (lines.length) assert.ok(lines.join('\n').includes(DISCLOSURE), `formatAd cols=${columns} cta=${len}: lines without the disclosure`);
      }
    }
  });
}

test('a CTA padded with control characters (zero width until sanitized) cannot push the disclosure out', () => {
  for (const format of ['text_line', ...FORMATS]) {
    for (let n = 0; n <= 90; n += 3) {
      const ad = { ad_id: 'ad_x', format, render: render(`mesh.io/x${'\x07'.repeat(n)}`) };
      const { drawn, screen, painted } = play(ad, 80, 24);
      if (drawn) assert.ok(screen.includes(DISCLOSURE), `${format} n=${n}: drawn without the disclosure`);
      else assert.equal(painted, 0, `${format} n=${n}: not drawn but painted`);
    }
  }
});

test('text_block and rich_panel need their full height: rows 3 and 4 draw nothing', () => {
  for (const format of ['text_block', 'rich_panel']) {
    for (const rows of [3, 4]) assert.equal(play({ ad_id: 'ad_x', format, render: render() }, 80, rows).drawn, false, `${format} rows=${rows}`);
  }
  assert.equal(play({ ad_id: 'ad_x', format: 'text_block', render: render() }, 80, 5).drawn, true, 'text_block fits in 5 rows');
});

test('FSM: abortDisplay — a display that never reached the screen yields no clear, no impression, no cap', () => {
  const fsm = new IdleStateMachine({ minWaitMs: 1000, capPerHour: 6 });
  fsm.idleStart(0);
  assert.deepEqual(fsm.tick(1000).map((a) => a.type), ['display']);
  fsm.abortDisplay();
  assert.deepEqual(fsm.tick(1100), [], 'one attempt per wait: the ticker does not retry');
  assert.deepEqual(fsm.idleEnd(9000).map((a) => a.type), ['idle_end']);
  assert.deepEqual(fsm.history, [], 'no slot of the frequency cap was spent');
  // The next wait is a normal one.
  fsm.idleStart(10000);
  assert.deepEqual(fsm.tick(11000).map((a) => a.type), ['display']);
  assert.deepEqual(fsm.idleEnd(14000).map((a) => a.type), ['clear', 'impression', 'idle_end']);
});

function cli(args, env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [BIN, ...args], { env: { ...process.env, ...env }, timeout: 30000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
    });
  });
}

async function initialized(mockUrl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-disclosure-'));
  const env = { MESHAD_CONFIG_DIR: dir, MESHAD_API_URL: mockUrl, NO_COLOR: '1' };
  const r = await cli(['init', '--yes', '--email', 'e2e@test.dev'], env);
  assert.equal(r.code, 0, r.stderr || r.stdout);
  return { dir, env };
}

test('e2e: run — an ad that was not drawn (here: stdout is not a terminal) is not an impression', async (t) => {
  const mock = await startMockServer();
  t.after(() => mock.close());
  const { dir, env } = await initialized(mock.url);
  const cfgFile = path.join(dir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')), min_wait_ms: 1000 }));

  // 6s of silence, min wait 1s: the FSM reaches 'display' with ~5s to spare.
  const script = 'process.stdout.write("before\\n"); setTimeout(() => { process.stdout.write("after\\n"); }, 6000);';
  const r = await cli(['run', '--', process.execPath, '-e', script], env);
  assert.equal(r.code, 0, r.stderr || r.stdout);
  assert.equal(r.stdout.includes('sponsored'), false, 'nothing was drawn');

  const types = mock.received.events.map((e) => e.event);
  assert.ok(types.includes('idle_start') && types.includes('idle_end'), `the wait itself was observed: ${types.join(', ')}`);
  assert.equal(types.includes('impression'), false, `no impression for an ad nobody saw: ${types.join(', ')}`);
});

test('e2e: demo — an ad whose CTA leaves no room for the disclosure is neither printed nor counted', async (t) => {
  const mock = await startMockServer({ cta: cta(120) });
  t.after(() => mock.close());
  const { env } = await initialized(mock.url);
  const r = await cli(['demo', '--wait', '6'], env);
  assert.equal(r.code, 0, r.stderr || r.stdout);
  assert.equal(r.stdout.includes('MockTool'), false, 'the ad body was not printed');
  const types = mock.received.events.map((e) => e.event);
  assert.equal(types.includes('impression'), false, `no impression: ${types.join(', ')}`);
});
