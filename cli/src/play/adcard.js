'use strict';

/**
 * Card patrocinado da espera, estilo native ad de app: borda arredondada, quadradinho de logo na
 * cor da marca, nome do anunciante, headline, CTA em "botão" e selo "Patrocinado". Fica EMBAIXO
 * do jogo e some assim que o agente responde (o PlaySession só o desenha fora do estado 'idle').
 *
 * Os dados vêm do que já existe: o anúncio assinado (art_lines + render.cta + render.colors.brand,
 * reverificado em skin.js) — protocolo com a API intocado. Também lê o fixture de demo local
 * (MESHAD_DEMO_ADS=arquivo.json): só quando a variável existe; nada é enviado, cobrado ou salvo.
 * Puro: (style, cols, rows, modelo) → linhas.
 */

const fs = require('node:fs');
const { displayWidth, truncateToWidth, parseRenderColors, validateBrandColor, CONTROL_CHARS_RE } = require('../creative');
const { rgbOf } = require('./term');

const MAX_FIELD = 120;
const ROTATE_MS = 12_000; // demo: troca de card a cada 12 s (cosmético)

const clean = (v) => (typeof v === 'string' ? v.split('').filter((c) => !CONTROL_CHARS_RE.test(c)).join('').replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD) : '');

const spansText = (line) => (Array.isArray(line) ? line.map((sp) => (sp && typeof sp.t === 'string' ? sp.t : '')).join('') : '');

const NAMED = { cyan: '#00e5ff', magenta: '#ff2bd6', green: '#3ddc84', yellow: '#ffb000', red: '#ff4d5e', blue: '#4cc9f0' };

/** Modelo do card a partir de um anúncio assinado e já verificado (ascii_panel). null se não houver o que mostrar. */
function modelFromAd(ad) {
  const r = (ad && ad.render) || {};
  // A API manda o criativo estático em render.art_lines e o animado em render.frames[].art_lines.
  const frame = Array.isArray(r.art_lines) ? r.art_lines
    : Array.isArray(r.frames) && r.frames[0] && Array.isArray(r.frames[0].art_lines) ? r.frames[0].art_lines : [];
  const lines = frame.map(spansText).map(clean).filter(Boolean);
  if (!lines.length) return null;
  const parsed = parseRenderColors(r.colors);
  const base = String(r.color || '').replace('bright_', '');
  return {
    advertiser: lines[0],
    headline: lines[1] || '',
    cta: clean(r.cta),
    brand: parsed ? parsed.brand : NAMED[base] || '#00e5ff',
    seal: 'Patrocinado',
    label: '',
  };
}

/** Lê o fixture de demo. Só com `env.MESHAD_DEMO_ADS`; qualquer erro → []. */
function loadDemoModels(env = process.env) {
  const file = env.MESHAD_DEMO_ADS;
  if (!file) return [];
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
  const list = raw && Array.isArray(raw.ads) ? raw.ads : [];
  return list.map((a) => ({
    advertiser: clean(a.advertiser),
    headline: clean(a.headline),
    cta: clean(a.cta),
    brand: validateBrandColor(a.brand_color).ok ? a.brand_color : '#7d8aa8',
    seal: 'Patrocinado', // o rótulo honesto de demo fica em `label`, na linha de baixo
    label: clean(a.label),
  })).filter((m) => m.advertiser);
}

/** Qual modelo do rodízio de demo aparece agora. */
function pickDemo(models, now) {
  return models.length ? models[Math.floor(now / ROTATE_MS) % models.length] : null;
}

/** Texto das variantes curtas: o rótulo de demo nunca fica de fora. */
const shortText = (m, room) => (m.label
  ? `${fit(m.advertiser, Math.max(3, room - displayWidth(m.label) - 3))} · ${m.label}`
  : fit(`${m.advertiser}${m.headline ? ` — ${m.headline}` : ''}`, room));

const MIN_TEXT = 4;
/**
 * Texto e botão das variantes curtas em `avail` colunas (o selo já ficou de fora da conta).
 * O selo nunca sai: o botão encolhe e, sem espaço, some. null = nem o texto mínimo cabe.
 */
function shortParts(model, avail) {
  // O rótulo honesto de demo também nunca sai: o texto mínimo é "A… · <rótulo>".
  const minText = model.label ? displayWidth(model.label) + 6 : MIN_TEXT;
  if (avail < minText) return null;
  let button = model.cta ? `[ ${model.cta} → ]` : '';
  if (button && avail - displayWidth(button) - 1 < minText) {
    const ctaRoom = avail - minText - 1 - displayWidth('[  → ]');
    button = ctaRoom >= 3 ? `[ ${fit(model.cta, ctaRoom)} → ]` : '';
  }
  const room = avail - (button ? displayWidth(button) + 1 : 0);
  return { text: fit(shortText(model, room), room), button };
}

const luma = (hex) => { const c = rgbOf(hex) || [0, 0, 0]; return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; };
const fit = (s, w) => (displayWidth(s) > w ? `${truncateToWidth(s, Math.max(1, w - 1))}…` : s);
const pad = (s, w) => s + ' '.repeat(Math.max(0, w - displayWidth(s)));
const wrapHeadline = (s, w) => {
  if (displayWidth(s) <= w) return [s, ''];
  const prefix = truncateToWidth(s, w);
  const cut = prefix.lastIndexOf(' ');
  const first = cut > 0 ? prefix.slice(0, cut) : prefix;
  return [first, fit(s.slice(first.length).trimStart(), w)];
};

/** Quantas linhas cada variante ocupa. */
const HEIGHTS = [6, 3, 1];

/**
 * @param {{style:object, cols:number, model:object, height:number, width?:number}} o  height ∈ HEIGHTS;
 *   `width` (opcional) = largura do jogo: o card a acompanha (mín. 56) e fica centralizado
 * @returns {string[]} linhas já estilizadas, cada uma com no máximo cols-1 colunas
 */
function renderCard({ style, cols, model, height = 6, width: want = 0 }) {
  if (cols - 1 < 24) return []; // nem a menor variante cabe com o selo
  const width = want ? Math.max(24, Math.min(cols - 1, Math.max(56, want))) : Math.max(24, Math.min(cols - 1, 64));
  const lines = renderLines({ style, model, height, width });
  const left = want ? ' '.repeat(Math.max(0, Math.floor((cols - 1 - width) / 2))) : '';
  return left ? lines.map((l) => left + l) : lines;
}

function renderLines({ style, model, height, width }) {
  const fgOn = luma(model.brand) > 150 ? 'night' : 'ink';
  const initial = (Array.from(model.advertiser)[0] || '?').toUpperCase();
  const button = model.cta ? `[ ${model.cta} → ]` : '';
  const btn = (s) => style.paint(s, { fg: style.on ? fgOn : 'ink', bg: style.on ? model.brand : undefined, bold: true });
  const seal = style.paint(` ${model.seal} `, { fg: 'mute', bg: style.on ? 'panel' : undefined });
  const sealW = displayWidth(` ${model.seal} `);
  const edge = (s) => style.paint(s, { fg: 'line' });

  if (height === 1) {
    const logo = style.paint(` ${initial} `, { fg: fgOn, bg: style.on ? model.brand : undefined, bold: true });
    const parts = shortParts(model, width - 3 - 1 - 1 - sealW); // logo, espaço, texto[ botão], espaço, selo
    if (!parts) return []; // sem lugar para o selo, não há anúncio
    return [`${logo} ${style.paint(parts.text, { fg: 'ink' })}${parts.button ? ` ${btn(parts.button)}` : ''} ${seal}`];
  }

  const inner = width - 2;
  const logoW = 5;
  const textW = inner - logoW - 3; // margem + logo + espaço + margem
  const line = (content, plainW) => `${edge('│')} ${content}${' '.repeat(Math.max(0, inner - 2 - plainW))} ${edge('│')}`;
  const logoRow = (r) => style.paint(r === 0 ? `  ${initial}  ` : '     ', { fg: fgOn, bg: style.on ? model.brand : undefined, bold: true });
  const logoPlain = (r) => (style.on ? logoRow(r) : r === 0 ? `[ ${initial} ]` : '     ');

  if (height === 3) {
    const parts = shortParts(model, inner - 2 - logoW - 1 - 1 - sealW); // margens, logo, espaço, texto[ botão], espaço, selo
    if (!parts) return [];
    const used = logoW + 1 + displayWidth(parts.text) + (parts.button ? 1 + displayWidth(parts.button) : 0) + 1 + sealW;
    const mid = `${logoPlain(0)} ${style.paint(parts.text, { fg: 'ink' })}${parts.button ? ` ${btn(parts.button)}` : ''} ${seal}`;
    return [edge(`╭${'─'.repeat(inner)}╮`), line(mid, used), edge(`╰${'─'.repeat(inner)}╯`)];
  }

  if (model.label && displayWidth(model.label) + 5 > textW) return []; // o rótulo de demo não pode sair cortado
  const label = model.label || '';
  const name = fit(model.advertiser, label ? Math.max(1, textW - displayWidth(label) - 3) : textW);
  const nameLine = label ? `${name} · ${label}` : name;
  const [head, head2] = wrapHeadline(model.headline, textW);
  const row0 = `${logoPlain(0)} ${style.paint(pad(nameLine, textW), { fg: 'ink', bold: true })}`;
  const row1 = `${logoPlain(1)} ${style.paint(pad(head, textW), { fg: 'ink' })}`;
  const row2 = `${' '.repeat(logoW)} ${style.paint(pad(head2, textW), { fg: 'ink' })}`;
  const button6 = button && displayWidth(button) > textW ? `[ ${fit(model.cta, textW - displayWidth('[  → ]'))} → ]` : button;
  const gap = Math.max(0, textW - displayWidth(button6));
  const row3 = `${' '.repeat(logoW)} ${' '.repeat(gap)}${button6 ? btn(button6) : ''}`;
  return [
    `${edge(`╭${'─'.repeat(Math.max(0, inner - sealW - 2))}`)}${seal}${edge('──╮')}`, // selo no canto da borda
    line(row0, logoW + 1 + textW),
    line(row1, logoW + 1 + textW),
    line(row2, logoW + 1 + textW),
    line(row3, logoW + 1 + textW),
    edge(`╰${'─'.repeat(inner)}╯`),
  ];
}

module.exports = { modelFromAd, loadDemoModels, pickDemo, renderCard, HEIGHTS, ROTATE_MS };
