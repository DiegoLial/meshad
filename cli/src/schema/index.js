/**
 * Vendored copy of packages/schema — the public data contract.
 *
 * The CLI must be installable standalone (`npm install -g` from a git
 * subdirectory, no monorepo checkout required), so it can't depend on
 * packages/schema via a `file:` path. This file and
 * packages/schema/index.js (plus their telemetry-schema.json) must stay
 * byte-identical — test/schema-sync.test.js enforces that.
 *
 * Zero-dependency validation of the closed telemetry allowlist.
 * Used by BOTH the client (before sending) and the gateway (on receipt),
 * so a payload outside the contract can never be produced nor accepted.
 */
'use strict';

const TELEMETRY_SCHEMA = require('./telemetry-schema.json');

const EVENT_TYPES = ['idle_start', 'idle_end', 'impression', 'click', 'heartbeat'];
const TERMINAL_TYPES = [
  'claude-code', 'gemini-cli', 'codex', 'aider', 'opencode',
  'cursor', 'windsurf', 'kiro', 'continue', 'other',
];
const ALLOWED_FIELDS = ['event', 'ts', 'anon_id', 'terminal_type', 'duration_ms', 'ad_id', 'sdk_version', 'surface'];
/** Where an impression/click happened: the footer ad, or inside a sponsored game. */
const SURFACES = ['footer', 'game'];
const REQUIRED_FIELDS = ['event', 'ts', 'anon_id', 'terminal_type', 'sdk_version'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AD_ID_RE = /^ad_[A-Za-z0-9]{8,32}$/;
const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;

/**
 * Validate a single telemetry event against the closed allowlist.
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validateEvent(ev) {
  const errors = [];
  if (ev === null || typeof ev !== 'object' || Array.isArray(ev)) {
    return { ok: false, errors: ['event must be an object'] };
  }
  for (const key of Object.keys(ev)) {
    if (!ALLOWED_FIELDS.includes(key)) {
      errors.push(`field not in allowlist: ${key}`);
    }
  }
  for (const key of REQUIRED_FIELDS) {
    if (!(key in ev)) errors.push(`missing required field: ${key}`);
  }
  if (errors.length) return { ok: false, errors };

  if (!EVENT_TYPES.includes(ev.event)) errors.push(`invalid event type: ${ev.event}`);
  if (typeof ev.ts !== 'string' || Number.isNaN(Date.parse(ev.ts))) errors.push('ts must be an ISO-8601 timestamp');
  if (typeof ev.anon_id !== 'string' || !UUID_RE.test(ev.anon_id)) errors.push('anon_id must be a lowercase UUID');
  if (!TERMINAL_TYPES.includes(ev.terminal_type)) errors.push(`invalid terminal_type: ${ev.terminal_type}`);
  if (typeof ev.sdk_version !== 'string' || !SEMVER_RE.test(ev.sdk_version)) errors.push('sdk_version must be semver');

  if ('duration_ms' in ev) {
    if (!Number.isInteger(ev.duration_ms) || ev.duration_ms < 0 || ev.duration_ms > 86400000) {
      errors.push('duration_ms must be an integer in [0, 86400000]');
    }
    if (!['idle_end', 'impression'].includes(ev.event)) {
      errors.push(`duration_ms not allowed on event type: ${ev.event}`);
    }
  }
  if ('ad_id' in ev) {
    if (typeof ev.ad_id !== 'string' || !AD_ID_RE.test(ev.ad_id)) errors.push('ad_id has invalid format');
    if (!['impression', 'click'].includes(ev.event)) {
      errors.push(`ad_id not allowed on event type: ${ev.event}`);
    }
  }
  if ('surface' in ev) {
    if (!SURFACES.includes(ev.surface)) errors.push(`invalid surface: ${ev.surface}`);
    if (!['impression', 'click'].includes(ev.event)) {
      errors.push(`surface not allowed on event type: ${ev.event}`);
    }
  }
  if (ev.event === 'impression' && !('ad_id' in ev)) errors.push('impression requires ad_id');
  if (ev.event === 'click' && !('ad_id' in ev)) errors.push('click requires ad_id');
  if (ev.event === 'idle_end' && !('duration_ms' in ev)) errors.push('idle_end requires duration_ms');

  return { ok: errors.length === 0, errors };
}

/** Same anon_id rule the telemetry contract enforces (lowercase UUID). */
function isAnonId(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Same terminal_type rule the telemetry contract enforces. */
function isTerminalType(value) {
  return TERMINAL_TYPES.includes(value);
}

/**
 * Validate a batch. The whole batch is rejected if ANY event is invalid —
 * an official client can never legitimately produce a partially valid batch.
 * @returns {{ ok: boolean, results: {ok: boolean, errors: string[]}[] }}
 */
function validateBatch(events) {
  if (!Array.isArray(events) || events.length === 0 || events.length > 100) {
    return { ok: false, results: [], batchError: 'events must be an array of 1..100 items' };
  }
  const results = events.map(validateEvent);
  return { ok: results.every((r) => r.ok), results };
}

module.exports = {
  TELEMETRY_SCHEMA,
  SCHEMA_VERSION: '1.0.0',
  EVENT_TYPES,
  SURFACES,
  TERMINAL_TYPES,
  ALLOWED_FIELDS,
  REQUIRED_FIELDS,
  validateEvent,
  validateBatch,
  isAnonId,
  isTerminalType,
};

// Taxonomia própria, com identificadores estáveis; categorias sensíveis não são tópicos de perfil.
const TAXONOMY_V1 = Object.freeze([
  ['iab1_tech', 'Tecnologia e computadores', 'Technology and computers', 'permitida'],
  ['iab1_devtools', 'Ferramentas de desenvolvimento', 'Developer tools', 'permitida'],
  ['iab1_ai', 'IA e software', 'AI and software', 'permitida'],
  ['iab1_food', 'Alimentação e delivery', 'Food and delivery', 'permitida'],
  ['iab1_auto', 'Automóveis e mobilidade', 'Automotive and mobility', 'permitida'],
  ['iab1_home', 'Casa e decoração', 'Home and decor', 'permitida'],
  ['iab1_shopping', 'Produtos de consumo e compras', 'Consumer goods and shopping', 'permitida'],
  ['iab1_sports', 'Esporte e lazer', 'Sports and leisure', 'permitida'],
  ['iab1_travel', 'Viagens', 'Travel', 'permitida'],
  ['iab1_education', 'Educação', 'Education', 'permitida'],
  ['iab1_culture', 'Cultura e entretenimento', 'Culture and entertainment', 'permitida'],
  ['iab1_games', 'Jogos', 'Games', 'permitida'],
  ['iab1_business', 'Negócios e produtividade', 'Business and productivity', 'permitida'],
  ['iab1_finance', 'Finanças', 'Finance', 'revisão'],
  ['iab1_care', 'Cuidados pessoais e bem-estar', 'Personal care and wellness', 'revisão'],
  ['iab1_health', 'Saúde e medicamentos', 'Health and medicines', 'restrita'],
  ['iab1_alcohol', 'Álcool', 'Alcohol', 'bloqueada'],
  ['iab1_gambling', 'Apostas', 'Gambling', 'bloqueada'],
  ['iab1_politics', 'Política e eleições', 'Politics and elections', 'bloqueada'],
  ['iab1_adult', 'Conteúdo adulto', 'Adult content', 'bloqueada'],
].map(([id, pt, en, rule]) => Object.freeze({ id, label: Object.freeze({ pt, en }), rule })));
const TARGETING_FIELDS = ['version', 'category', 'interests_any', 'terminal_type', 'locales', 'countries', 'hours_local'];
const PROFILE_TOPICS = new Set(TAXONOMY_V1.filter((x) => x.rule === 'permitida').map((x) => x.id));

/** Valida os critérios públicos da campanha, sem receber perfil de usuário. */
function validateTargeting(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, errors: ['targeting deve ser objeto'] };
  for (const key of Object.keys(value)) if (!TARGETING_FIELDS.includes(key)) errors.push(`campo desconhecido: ${key}`);
  if (value.version !== 1) errors.push('version deve ser 1');
  const category = TAXONOMY_V1.find((x) => x.id === value.category);
  if (!category) errors.push('category desconhecida');
  else if (category.rule === 'bloqueada') errors.push('category bloqueada');
  const list = (key, valid) => {
    if (value[key] === undefined) return;
    if (!Array.isArray(value[key]) || value[key].length > 100 || !value[key].every(valid) || new Set(value[key]).size !== value[key].length) errors.push(`${key} inválido`);
  };
  list('interests_any', (x) => PROFILE_TOPICS.has(x));
  list('terminal_type', (x) => TERMINAL_TYPES.includes(x));
  list('locales', (x) => typeof x === 'string' && /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(x));
  list('countries', (x) => typeof x === 'string' && /^[A-Z]{2}$/.test(x));
  list('hours_local', (x) => Number.isInteger(x) && x >= 0 && x <= 23);
  if (category && category.rule === 'restrita' && Array.isArray(value.interests_any) && value.interests_any.length) errors.push('category restrita não permite interesses');
  return { ok: errors.length === 0, errors };
}
Object.assign(module.exports, { TAXONOMY_V1, TARGETING_FIELDS, validateTargeting });
