'use strict';

/**
 * Matriz de layout: todo jogo × tamanho de terminal × anúncio × profundidade de cor.
 * Regras que nenhuma combinação pode quebrar (achadas nos prints do Ghostty e do Tilix, 2026-11-26):
 *   1. anúncio na tela => selo "Patrocinado" inteiro na tela (e o rótulo de demo, quando houver);
 *   2. nenhuma linha passa da largura do painel;
 *   3. o tabuleiro não é cortado: toda moldura que abre, fecha.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const adcard = require('../src/play/adcard');
const { PlaySession } = require('../src/play/session');
const { makeStyle } = require('../src/play/term');
const { displayWidth } = require('../src/creative');

const ANSI = /\x1b\[[0-9;:]*m/g;
const GAMES = ['runner', 'termo', 'snake', 'flappy', 'blocks', 'slide', 'chess', 'farois', 'equilibrio', 'trilha'];
const SIZES = [[26, 18], [34, 20], [40, 23], [56, 24], [80, 24], [100, 30], [140, 45]];
const MODELS = {
  curto: { advertiser: 'Orbit CI', headline: 'Builds rápidos', cta: 'Ver', brand: '#ff8c1a', seal: 'Patrocinado', label: '' },
  longo: { advertiser: 'Acme Corporation Brasil Ltda', headline: 'Uma manchete bem comprida para obrigar a quebra de linha no card', cta: 'Comece seu teste gratuito agora', brand: '#6d5dfc', seal: 'Patrocinado', label: '' },
  semCta: { advertiser: 'Nimbus DB', headline: 'Postgres com branches', cta: '', brand: '#00b3a4', seal: 'Patrocinado', label: '' },
  demo: { advertiser: 'Metrópoles', headline: 'Chuvas no DF: saiba como ativar alertas', cta: 'Ler no Metrópoles', brand: '#d7263d', seal: 'Patrocinado', label: 'demo — sem parceria' },
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-matrix-'));

const opens = (s) => (s.match(/[╭┌]/g) || []).length;
const closes = (s) => (s.match(/[╰└]/g) || []).length;

test('renderCard: em qualquer largura, ou o card some ou o selo e o rótulo aparecem inteiros, sem passar da largura', () => {
  for (const [name, model] of Object.entries(MODELS)) {
    for (let cols = 20; cols <= 140; cols++) {
      for (const height of adcard.HEIGHTS) {
        for (const want of [0, 20, 60]) {
          const lines = adcard.renderCard({ style: makeStyle('none'), cols, model, height, width: want });
          const id = `${name} cols=${cols} h=${height} view=${want}`;
          if (!lines.length) continue;
          assert.equal(lines.length, height, id);
          const text = lines.join('\n');
          assert.match(text, /Patrocinado/, `${id}: selo`);
          if (model.label) assert.ok(text.includes(model.label), `${id}: rótulo de demo`);
          for (const l of lines) assert.ok(displayWidth(l) <= cols - 1, `${id}: ${displayWidth(l)} > ${cols - 1}: ${l}`);
          if (height > 1) assert.equal(opens(text), closes(text), `${id}: borda fechada`);
        }
      }
    }
  }
});

test('sessão: todo jogo, em todo tamanho, com qualquer anúncio — selo visível, nada passa da largura, tabuleiro inteiro', () => {
  for (const game of GAMES) {
    for (const [cols, rows] of SIZES) {
      const bare = new PlaySession({ game, dir: tmp(), style: makeStyle('none'), demoAds: [], now: () => 0 });
      bare.mode = 'waiting';
      const bareText = bare.render(cols, rows).join('\n');
      const tooSmall = !/│|║|┃/.test(bareText) && bareText.length < 400; // aviso de terminal pequeno: nada a medir
      for (const [name, model] of Object.entries(MODELS)) {
        for (const depth of ['none', 'truecolor']) {
          const id = `${game} ${cols}x${rows} ${name} ${depth}`;
          const s = new PlaySession({ game, dir: tmp(), style: makeStyle(depth), adCard: model, demoAds: [], now: () => 0 });
          s.mode = 'waiting';
          const lines = s.render(cols, rows);
          assert.equal(lines.length, rows, `${id}: altura`);
          const plain = lines.map((l) => l.replace(ANSI, ''));
          for (const l of plain) assert.ok(displayWidth(l) <= cols - 1, `${id}: linha larga demais: ${l}`);
          const text = plain.join('\n');
          const showsAd = text.includes(model.advertiser.slice(0, 2)) && /Patrocinado|\[ .* → \]/.test(text);
          if (showsAd) assert.match(text, /Patrocinado/, `${id}: anúncio sem selo\n${text}`);
          if (model.label && showsAd) assert.ok(text.includes(model.label), `${id}: sem rótulo de demo\n${text}`);
          if (!tooSmall) assert.equal(opens(text), closes(text), `${id}: moldura aberta (tabuleiro cortado?)\n${text}`);
        }
      }
    }
  }
});

test('modelFromAd: criativo estático (render.art_lines) e animado (render.frames) viram card', () => {
  const art = [[{ t: 'Acme Cloud' }], [{ t: 'Deploy em 30s' }]];
  for (const render of [{ art_lines: art, cta: 'Testar' }, { frames: [{ art_lines: art }], cta: 'Testar' }]) {
    const m = adcard.modelFromAd({ render });
    assert.ok(m, JSON.stringify(render));
    assert.equal(m.advertiser, 'Acme Cloud');
    assert.equal(m.headline, 'Deploy em 30s');
  }
  assert.equal(adcard.modelFromAd({ render: {} }), null);
});
