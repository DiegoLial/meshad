'use strict';

/**
 * The allowlist checked only the host: http:// (and ftp://) to a public host
 * passed, and fetch followed a redirect to wherever the server pointed — body
 * and all. Public hosts are https-only, and a redirect is an error.
 */

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const { meshFetch } = require('../src/net');

const realFetch = globalThis.fetch;
const realEnv = process.env.MESHAD_API_URL;

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realEnv === undefined) delete process.env.MESHAD_API_URL;
  else process.env.MESHAD_API_URL = realEnv;
});

function listen(handler) {
  return new Promise((resolve) => {
    const hits = [];
    const server = http.createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      handler(req, res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, hits, close: () => server.close() }));
  });
}

test('public hosts are https-only: http:// and ftp:// are refused before any connection', async () => {
  delete process.env.MESHAD_API_URL;
  globalThis.fetch = async () => assert.fail('fetch must not be reached');
  for (const url of ['http://api.meshad.io/v1/x', 'http://meshad.io/meshad-cli.tgz', 'ftp://api.meshad.io/x', 'ws://api.meshad.io/x']) {
    await assert.rejects(() => meshFetch(url), /refusing non-https egress/, url);
  }
});

test('MESHAD_API_URL cannot downgrade a public host to http', async () => {
  process.env.MESHAD_API_URL = 'http://api.meshad.io';
  globalThis.fetch = async () => assert.fail('fetch must not be reached');
  await assert.rejects(() => meshFetch('http://api.meshad.io/v1/telemetry/events'), /refusing non-https egress/);
});

test('every request is sent with redirect:"error", and a caller cannot turn it back on', async () => {
  const seen = [];
  globalThis.fetch = async (url, opts) => {
    seen.push(opts);
    return { ok: true };
  };
  delete process.env.MESHAD_API_URL;
  await meshFetch('https://api.meshad.io/v1/x');
  await meshFetch('https://api.meshad.io/v1/x', { method: 'POST', body: '{}', redirect: 'follow' });
  process.env.MESHAD_API_URL = 'http://127.0.0.1:9999';
  const realWrite = process.stderr.write;
  process.stderr.write = () => true; // the one-time carve-out warning
  try {
    await meshFetch('http://127.0.0.1:9999/v1/x', { redirect: 'manual' });
  } finally {
    process.stderr.write = realWrite;
  }
  assert.deepEqual(seen.map((o) => o && o.redirect), ['error', 'error', 'error']);
  assert.equal(seen[1].method, 'POST', 'the caller\'s other options survive');
  assert.equal(seen[1].body, '{}');
});

test('a redirect from the allowed origin is an error and never reaches the other host (loopback)', async () => {
  const b = await listen((req, res) => res.end('{}'));
  const a = await listen((req, res) => {
    res.writeHead(307, { location: `${b.url}${req.url}` });
    res.end();
  });
  process.env.MESHAD_API_URL = a.url;
  const realWrite = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await assert.rejects(() => meshFetch(`${a.url}/v1/publisher/devices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer aa_pub_SECRET' },
      body: JSON.stringify({ secret: 'payload' }),
    }));
  } finally {
    process.stderr.write = realWrite;
    a.close();
    b.close();
  }
  assert.equal(a.hits.length, 1, 'the allowed origin was asked once');
  assert.deepEqual(b.hits, [], 'nothing followed the redirect');
});
