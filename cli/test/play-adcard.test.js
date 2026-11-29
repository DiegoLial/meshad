'use strict';

/** Card patrocinado embaixo do jogo + fixture de demo (MESHAD_DEMO_ADS). */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const adcard = require('../src/play/adcard');
const { PlaySession } = require('../src/play/session');
const { makeStyle } = require('../src/play/term');
const { validateBrandColor } = require('../src/creative');

const FIXTURE = path.join(__dirname, 'fixtures', 'demo-ads.json');
const HEADLINES = path.join(__dirname, '..', '..', '..', '..', 'notes', 'metropoles-headlines.json');
const ANSI = /\x1b\[[0-9;]*m/g;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-card-'));

test('demo: sem MESHAD_DEMO_ADS nada é lido; com ele, 3 dev tools (demo) + 5 manchetes do Metrópoles rotuladas', () => {
  assert.deepEqual(adcard.loadDemoModels({}), []);
  assert.deepEqual(adcard.loadDemoModels({ MESHAD_DEMO_ADS: '/nao/existe.json' }), []);
  const models = adcard.loadDemoModels({ MESHAD_DEMO_ADS: FIXTURE });
  assert.equal(models.length, 8);
  const tools = models.filter((m) => m.advertiser !== 'Metrópoles');
  const news = models.filter((m) => m.advertiser === 'Metrópoles');
  assert.equal(tools.length, 3);
  for (const m of tools) assert.match(m.advertiser, /\(demo\)$/);
  assert.equal(news.length, 5);
  for (const m of news) {
    assert.equal(m.label, 'demo — sem parceria');
    assert.equal(m.cta, 'Ler no Metrópoles');
    assert.equal(m.seal, 'Patrocinado', 'o selo é sempre Patrocinado; o aviso de demo fica no rótulo da linha de baixo');
  }
  for (const m of news) assert.ok(typeof m.headline === 'string' && m.headline.length > 0);
  // O arquivo de manchetes reais fica fora do repositório (só na máquina de quem gerou a demo).
  if (fs.existsSync(HEADLINES)) {
    const real = JSON.parse(fs.readFileSync(HEADLINES, 'utf8')).items.slice(0, 5).map((i) => i.title);
    assert.deepEqual(news.map((m) => m.headline), real, 'headline = manchete real');
  }
  for (const m of models) assert.ok(validateBrandColor(m.brand).ok);
});

test('renderCard: logo na cor da marca, anunciante, headline, CTA em botão e selo — por profundidade', () => {
  const [acme] = adcard.loadDemoModels({ MESHAD_DEMO_ADS: FIXTURE });
  for (const depth of ['none', '16', '256', 'truecolor']) {
    for (const height of adcard.HEIGHTS) {
      const lines = adcard.renderCard({ style: makeStyle(depth), cols: 70, model: acme, height });
      assert.equal(lines.length, height);
      const plain = lines.join('\n').replace(ANSI, '');
      assert.match(plain, /Acme Cloud \(demo\)/);
      assert.match(plain, /\[ Testar grátis → \]/);
      assert.match(plain, /Patrocinado/);
      if (height > 1) assert.match(plain, /^╭.*╮/m);
      if (height === 6) assert.match(plain, /Deploy em 30s/);
      for (const l of lines) assert.ok(l.replace(ANSI, '').length <= 69);
      const raw = lines.join('\n');
      if (depth === 'none') assert.ok(!/\x1b/.test(raw));
      if (depth === 'truecolor') assert.match(raw, /48;2;109;93;252/, 'logo na cor da marca (#6d5dfc)');
      if (depth === '256') assert.match(raw, /48;5;\d+/);
    }
  }
});

test('o rótulo "demo — sem parceria" aparece no card do Metrópoles em toda variante', () => {
  const news = adcard.loadDemoModels({ MESHAD_DEMO_ADS: FIXTURE }).find((m) => m.advertiser === 'Metrópoles');
  for (const height of adcard.HEIGHTS) {
    const plain = adcard.renderCard({ style: makeStyle('none'), cols: 90, model: news, height }).join('\n');
    assert.match(plain, /demo — sem parceria/);
  }
});

test('sessão: jogo em cima, card embaixo; some quando o agente responde; sem demo nem anúncio não há card', () => {
  const demoAds = adcard.loadDemoModels({ MESHAD_DEMO_ADS: FIXTURE });
  const mk = (extra = {}) => new PlaySession({ game: 'farois', dir: tmp(), style: makeStyle('none'), now: () => 0, ...extra });
  const none = mk({ demoAds: [] });
  assert.doesNotMatch(none.render(70, 40).join('\n'), /Patrocinado|Demo/);

  const s = mk({ demoAds });
  s.mode = 'waiting';
  const lines = s.render(70, 40);
  assert.equal(lines.length, 40);
  const text = lines.join('\n');
  assert.ok(text.indexOf('FARÓIS') < text.indexOf('╭'), 'jogo acima do card');
  assert.ok(text.lastIndexOf('╰') > text.indexOf('Faróis #'), 'card abaixo do jogo');
  assert.match(text, /Acme Cloud \(demo\)/);

  s.mode = 'idle'; // o agente respondeu
  assert.doesNotMatch(s.render(70, 40).join('\n'), /Acme Cloud|Patrocinado/);
  s.override = true; // Espaço: jogo livre — o card continua fora
  assert.doesNotMatch(s.render(70, 40).join('\n'), /Acme Cloud|Patrocinado/);
});

test('sessão: o card não tira o tabuleiro de ninguém (variante menor em terminal baixo; sempre cabe)', () => {
  const demoAds = adcard.loadDemoModels({ MESHAD_DEMO_ADS: FIXTURE });
  for (const game of ['runner', 'termo', 'snake', 'flappy', 'blocks', 'slide', 'chess', 'farois', 'equilibrio', 'trilha']) {
    for (const rows of [24, 30, 40]) {
      const s = new PlaySession({ game, dir: tmp(), style: makeStyle('truecolor'), demoAds, now: () => 0 });
      s.mode = 'waiting';
      const lines = s.render(80, rows);
      assert.equal(lines.length, rows, `${game} ${rows}`);
      assert.match(lines.join('\n').replace(ANSI, ''), /Acme Cloud/, `${game} ${rows}: card presente`);
    }
  }
});
