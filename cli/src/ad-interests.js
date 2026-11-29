'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { TAXONOMY_V1 } = require('./schema');
const { writeFileAtomic } = require('./config');
const FILE = 'ad-interests.json';
const TOPICS = TAXONOMY_V1.filter((item) => item.rule === 'permitida');
const IDS = new Set(TOPICS.map((item) => item.id));
function empty() { return { enabled: false, consented_at: null, topics: [] }; }
function normalize(raw) {
  if (!raw || typeof raw !== 'object') return empty();
  const consented_at = typeof raw.consented_at === 'string' ? raw.consented_at : null;
  return { enabled: raw.enabled === true && !!consented_at, consented_at,
    topics: Array.isArray(raw.topics) ? [...new Set(raw.topics.filter((x) => IDS.has(x)))] : [] };
}
function load(dir) { try { return normalize(JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'))); } catch { return empty(); } }
function save(dir, value) { writeFileAtomic(dir, FILE, JSON.stringify(normalize(value), null, 2) + '\n'); }
function clear(dir) { try { fs.unlinkSync(path.join(dir, FILE)); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
module.exports = { FILE, TOPICS, IDS, empty, load, save, clear };
