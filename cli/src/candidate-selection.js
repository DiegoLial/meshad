/** Seleção local do envelope experimental de candidatos. */
'use strict';
const crypto = require('node:crypto');

// Mesmo JSON canônico do servidor: objetos ordenados recursivamente, UTF-8.
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function verifyEnvelope(envelope, key, now = Date.now()) {
  try {
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) || envelope.version !== 1 ||
        typeof envelope.id !== 'string' || !Array.isArray(envelope.candidates) ||
        typeof envelope.signature !== 'string' || typeof envelope.expires_at !== 'string' ||
        !Number.isFinite(Date.parse(envelope.expires_at)) || Date.parse(envelope.expires_at) <= now ||
        Object.keys(envelope).sort().join(',') !== 'candidates,expires_at,id,signature,version') return false;
    const { signature, ...signed } = envelope;
    const publicKey = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' });
    if (publicKey.asymmetricKeyType !== 'ed25519') return false;
    return crypto.verify(null, Buffer.from(canonicalJson(signed)), publicKey, Buffer.from(signature, 'base64'));
  } catch { return false; }
}
function validCriteria(criteria, validateTargeting, isTerminalType) {
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) return false;
  const keys = Object.keys(criteria);
  if (!keys.length) return true;
  if (keys.length === 1 && keys[0] === 'terminal_type') return Array.isArray(criteria.terminal_type) && criteria.terminal_type.every(isTerminalType);
  return validateTargeting(criteria).ok;
}
function matches(candidate, { profile, terminalType, locale, country, now, history, cap, validateTargeting, isTerminalType }) {
  if (!candidate || candidate.billable !== false || typeof candidate.campaign_id !== 'string' ||
      typeof candidate.creative_id !== 'string' || !Number.isSafeInteger(candidate.ecpm_micros) || candidate.ecpm_micros < 0 ||
      !Number.isSafeInteger(candidate.price_micros) || candidate.price_micros < 0 ||
      !['cpm', 'cpc'].includes(candidate.pricing_model) || !validCriteria(candidate.criteria, validateTargeting, isTerminalType)) return false;
  const t = candidate.criteria;
  if (t.interests_any?.length && !(profile?.consent === true && Array.isArray(profile.topics) && t.interests_any.some((x) => profile.topics.includes(x)))) return false;
  if (t.terminal_type?.length && !t.terminal_type.includes(terminalType)) return false;
  if (t.locales?.length && !t.locales.some((x) => x.toLowerCase() === String(locale || '').toLowerCase())) return false;
  if (t.countries?.length && !t.countries.includes(country)) return false;
  if (t.hours_local?.length && !t.hours_local.includes(new Date(now).getHours())) return false;
  const count = history.filter((x) => x && x.campaign_id === candidate.campaign_id && Number.isFinite(x.ts) && x.ts <= now && x.ts > now - 3600000).length;
  return count < cap;
}
function toAd(candidate, terminalType) {
  const cr = candidate.creative;
  if (!cr || !['text_line', 'text_block', 'rich_panel', 'ascii_panel'].includes(cr.format) ||
      !cr.body || typeof cr.body !== 'object' || typeof cr.landing_url !== 'string' ||
      !Number.isFinite(cr.min_wait_ms) || cr.min_wait_ms < 0) return null;
  try { if (new URL(cr.landing_url).protocol !== 'https:') return null; } catch { return null; }
  const replace = (x) => typeof x === 'string' ? x.split('{terminal}').join(terminalType) : '';
  const lines = Array.isArray(cr.body.lines) ? cr.body.lines.map(replace) : [replace(cr.body.text)];
  if (cr.format !== 'ascii_panel' && !lines.some(Boolean)) return null;
  if (cr.format === 'ascii_panel' && !Array.isArray(cr.body.art_lines)) return null;
  return {
    ad_id: candidate.creative_id, campaign_id: candidate.campaign_id, format: cr.format,
    min_wait_ms: cr.min_wait_ms, billable: false, price_micros: candidate.price_micros,
    pricing_model: candidate.pricing_model,
    render: { text: lines[0] || '', lines, cta: cr.landing_url, color: cr.color, emoji: cr.emoji ?? null,
      ...(cr.body.art_lines ? { art_lines: cr.body.art_lines } : {}),
      ...(cr.body.frames ? { frames: cr.body.frames, transition: cr.body.transition || 'cut', loop: !!cr.body.loop } : {}) },
  };
}
class CandidatePool {
  constructor({ apiUrl, egress, getPublicKey, now = Date.now, random = Math.random, validateTargeting, isTerminalType, cap = 3, history = [], saveHistory = () => {} }) {
    Object.assign(this, { apiUrl, egress, getPublicKey, now, random, validateTargeting, isTerminalType, cap, history, saveHistory });
    this.envelope = null; this.key = null; this.inflight = null; this.lastAttempt = -Infinity;
  }
  refresh() {
    if (this.inflight) return this.inflight;
    this.lastAttempt = this.now();
    this.inflight = (async () => {
      try {
        const [key, res] = await Promise.all([this.getPublicKey(), this.egress(`${this.apiUrl}/v1/ads/candidates`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(3000),
        })]);
        if (!res.ok) { this.envelope = null; return; }
        const envelope = await res.json();
        if (!verifyEnvelope(envelope, key, this.now())) { this.envelope = null; return; }
        this.key = key; this.envelope = envelope;
      } catch { this.envelope = null; } // não registrar erros: podem conter dados arbitrários do host
    })().finally(() => { this.inflight = null; });
    return this.inflight;
  }
  refreshIfNeeded() {
    if (this.envelope && verifyEnvelope(this.envelope, this.key, this.now())) return;
    if (this.now() - this.lastAttempt >= 30000) this.refresh();
  }
  select({ profile, terminalType, locale, country }) {
    const now = this.now();
    if (!verifyEnvelope(this.envelope, this.key, now)) return null;
    const choices = this.envelope.candidates.filter((c) => matches(c, { profile, terminalType, locale, country, now, history: this.history, cap: this.cap, validateTargeting: this.validateTargeting, isTerminalType: this.isTerminalType }))
      .map((c) => ({ candidate: c, ad: toAd(c, terminalType) })).filter((x) => x.ad);
    if (!choices.length) return null;
    const best = choices.reduce((max, x) => Math.max(max, x.candidate.ecpm_micros), 0);
    const tied = choices.filter((x) => x.candidate.ecpm_micros === best);
    return tied[Math.min(tied.length - 1, Math.floor(this.random() * tied.length))].ad;
  }
  record(ad) {
    const now = this.now();
    this.history = this.history.filter((x) => x && Number.isFinite(x.ts) && x.ts > now - 3600000 && x.ts <= now);
    this.history.push({ campaign_id: ad.campaign_id, ts: now });
    try { this.saveHistory(this.history); } catch { /* cap em memória enquanto o processo estiver ativo */ }
  }
}
module.exports = { CandidatePool, canonicalJson, verifyEnvelope, matches, toAd };
