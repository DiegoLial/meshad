'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CandidatePool, canonicalJson, verifyEnvelope } = require('../src/candidate-selection');
const { validateTargeting, isTerminalType } = require('../src/schema');
const { spawnSync } = require('node:child_process');
const PROFILE = { consent: true, topics: ['iab1_auto', 'CANARIO-PERFIL-7731'] };
const now = Date.now();
const keys = crypto.generateKeyPairSync('ed25519');
const key = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const candidate = (id, overrides = {}) => ({ campaign_id: id, creative_id: `cr_${id}`, criteria: { version: 1, category: 'iab1_auto', interests_any: ['iab1_auto'] }, creative: { format: 'text_line', body: { text: 'Oferta' }, color: 'cyan', emoji: null, landing_url: 'https://example.com', min_wait_ms: 0 }, pricing_model: 'cpm', ecpm_micros: 3000000, price_micros: 1000000, billable: false, ...overrides });
function sign(candidates, expires = now + 60000) {
  const body = { version: 1, id: 'batch', expires_at: new Date(expires).toISOString(), candidates };
  return { ...body, signature: crypto.sign(null, Buffer.from(canonicalJson(body)), keys.privateKey).toString('base64') };
}
const options = { profile: PROFILE, terminalType: 'codex', locale: 'pt-BR', country: 'BR' };

test('assinatura, validade, filtros, preço, desempate e cap local', async () => {
  let time = now;
  const pool = new CandidatePool({ apiUrl: 'https://api.meshad.io', egress: async () => ({ ok: true, json: async () => envelope }), getPublicKey: async () => key, now: () => time, random: () => 0.9, validateTargeting, isTerminalType, cap: 1 });
  const envelope = sign([
    candidate('low', { ecpm_micros: 1 }),
    candidate('a', { criteria: { version: 1, category: 'iab1_auto', interests_any: ['iab1_auto'], terminal_type: ['codex'], locales: ['pt-BR'], countries: ['BR'], hours_local: [new Date(now).getHours()] } }),
    candidate('b'), candidate('wrong', { ecpm_micros: 9000000, criteria: { version: 1, category: 'iab1_food', interests_any: ['iab1_food'] } }),
  ]);
  assert.equal(verifyEnvelope(envelope, key, time), true);
  await pool.refresh();
  let ad = pool.select(options); assert.equal(ad.campaign_id, 'b'); pool.record(ad);
  ad = pool.select(options); assert.equal(ad.campaign_id, 'a'); pool.record(ad);
  assert.equal(pool.select(options).campaign_id, 'low');
  assert.equal(pool.select({ ...options, profile: { consent: false, topics: PROFILE.topics } }), null);
  time += 3600001; assert.equal(pool.select(options), null, 'lote expirado');
  const altered = structuredClone(envelope); altered.candidates[0].price_micros++;
  assert.equal(verifyEnvelope(altered, key, now), false);
  assert.equal(verifyEnvelope(sign([], now - 1), key, now), false);
});

test('comando separa notícias e anúncios, persiste 0600 e permite revogar', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-ads-profile-'));
  const env = { ...process.env, MESHAD_CONFIG_DIR: dir, MESHAD_LANG: 'pt-BR' };
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, '../bin/meshad.js'), 'interests', ...args], { env, encoding: 'utf8' });
  try {
    fs.writeFileSync(path.join(dir, 'interests.json'), JSON.stringify({ enabled: true, consented_at: 'old', topics: ['lang:rust'] }));
    assert.equal(cli('set', 'iab1_auto').status, 0);
    let saved = JSON.parse(fs.readFileSync(path.join(dir, 'ad-interests.json')));
    assert.equal(saved.enabled, false); assert.equal(saved.consented_at, null);
    assert.equal(fs.statSync(path.join(dir, 'ad-interests.json')).mode & 0o777, 0o600);
    assert.equal(cli('--ads', 'on').status, 0);
    assert.match(cli('list').stdout, /iab1_auto/);
    assert.equal(cli('set', 'iab1_health').status, 2);
    assert.equal(cli('--ads', 'off').status, 0);
    saved = JSON.parse(fs.readFileSync(path.join(dir, 'ad-interests.json')));
    assert.equal(saved.consented_at, null); assert.equal(saved.enabled, false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'interests.json'))).consented_at, 'old');
    assert.equal(cli('clear').status, 0); assert.equal(fs.existsSync(path.join(dir, 'ad-interests.json')), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'interests.json'))).consented_at, 'old');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('espião CLI: rede e logs não recebem perfil durante espera, falha e repetição', async () => {
  const net = require('node:net'), tls = require('node:tls'), http = require('node:http'), https = require('node:https');
  const child = require('node:child_process');
  const { EventEmitter } = require('node:events');
  const { LineRenderer } = require('../src/render');
  const originalRender = LineRenderer.prototype.render;
  LineRenderer.prototype.render = () => true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshad-ads-spy-'));
  const oldDir = process.env.MESHAD_CONFIG_DIR;
  process.env.MESHAD_CONFIG_DIR = dir;
  const config = require('../src/config');
  config.save({ ...config.DEFAULTS, anon_id: crypto.randomUUID(), terminal_type_default: 'codex', min_wait_ms: 1600, onboarding_done: true });
  fs.writeFileSync(path.join(dir, 'ad-interests.json'), JSON.stringify({ enabled: true, consented_at: 'ok', topics: PROFILE.topics }), { mode: 0o600 });
  const captures = [], logs = [], requests = [];
  const old = { net: net.connect, tls: tls.connect, http: http.request, https: https.request, fetch: globalThis.fetch, spawn: child.spawn, stderr: process.stderr.write, log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug };
  for (const [obj, name] of [[net, 'connect'], [tls, 'connect'], [http, 'request'], [https, 'request']]) obj[name] = (...args) => { captures.push(JSON.stringify(args)); throw new Error('rede direta interceptada'); };
  process.stderr.write = (x) => { logs.push(String(x)); return true; };
  console.log = (...args) => logs.push(args.join(' ')); console.error = (...args) => logs.push(args.join(' ')); console.warn = (...args) => logs.push(args.join(' ')); console.info = (...args) => logs.push(args.join(' ')); console.debug = (...args) => logs.push(args.join(' '));
  let candidateCalls = 0, recordedCap = null;
  globalThis.fetch = async (url, opts = {}) => {
    requests.push({ url: String(url), method: opts.method || 'GET', headers: opts.headers, body: opts.body });
    const endpoint = new URL(url).pathname;
    if (endpoint === '/v1/keys/public') return { ok: true, json: async () => ({ algorithm: 'ed25519', public_key_b64: key }) };
    if (endpoint === '/v1/ads/candidates') { if (++candidateCalls === 1) throw new Error(PROFILE.topics[1]); return { ok: true, json: async () => sign([candidate('auto')], Date.now() + 60000) }; }
    if (endpoint === '/v1/ads/pack') return { ok: true, json: async () => ({ ads: [], ttl_seconds: 30 }) };
    if (endpoint === '/v1/telemetry/events') return { ok: true, status: 202, json: async () => ({ accepted: 1 }) };
    throw new Error('erro de rede');
  };
  child.spawn = () => { const proc = new EventEmitter(); proc.stdout = new EventEmitter(); proc.stderr = new EventEmitter(); proc.exitCode = null; setTimeout(() => { proc.exitCode = 0; proc.emit('close', 0); }, 4100); return proc; };
  try {
    // A falha contém o canário: nunca deve ser registrada nem reutilizada numa requisição.
    const p = new CandidatePool({ apiUrl: 'https://api.meshad.io', getPublicKey: async () => key, egress: require('../src/net').meshFetch, validateTargeting, isTerminalType });
    assert.equal(p.select(options), null); await p.refresh(); await p.refresh();
    delete require.cache[require.resolve('../src/commands/run')];
    assert.equal(await require('../src/commands/run')('run', ['--', 'mock-agent']), 0);
    recordedCap = JSON.parse(fs.readFileSync(path.join(dir, 'ad-caps.json'), 'utf8'));
  } finally {
    LineRenderer.prototype.render = originalRender;
    net.connect = old.net; tls.connect = old.tls; http.request = old.http; https.request = old.https; globalThis.fetch = old.fetch; child.spawn = old.spawn;
    process.stderr.write = old.stderr; console.log = old.log; console.error = old.error; console.warn = old.warn; console.info = old.info; console.debug = old.debug;
    if (oldDir === undefined) delete process.env.MESHAD_CONFIG_DIR; else process.env.MESHAD_CONFIG_DIR = oldDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(candidateCalls >= 3);
  assert.equal(recordedCap[0].campaign_id, 'auto');
  assert.equal(captures.length, 0);
  const outgoing = JSON.stringify({ requests, captures, logs });
  for (const topic of PROFILE.topics) for (const variant of [topic, encodeURIComponent(topic), Buffer.from(topic).toString('base64')]) assert.ok(!outgoing.includes(variant), 'perfil em saída');
  const posted = requests.find((x) => x.url.endsWith('/v1/ads/candidates')); assert.equal(posted.body, '{}');
  const telemetry = requests.filter((x) => x.url.endsWith('/v1/telemetry/events')).flatMap((x) => JSON.parse(x.body).events);
  assert.ok(telemetry.some((event) => event.event === 'idle_start'));
  assert.ok(!telemetry.some((event) => event.event === 'impression' || event.event === 'click'));
});
