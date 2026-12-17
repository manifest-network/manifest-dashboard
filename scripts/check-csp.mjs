import assert from 'node:assert/strict';

const origin = 'http://127.0.0.1:3000';

function checkPolicy(policy) {
  const directives = new Map();
  for (const part of policy.split(';')) {
    const [directive, ...sources] = part.trim().split(/\s+/);
    const name = directive.toLowerCase();
    if (!name) continue;
    assert.ok(!directives.has(name), 'Duplicate CSP directive: ' + name);
    directives.set(name, sources.sort());
  }

  const nonce = directives.get('script-src')?.find(source => /^'nonce-[A-Za-z0-9+/_-]+=*'$/.test(source));
  assert.ok(nonce, 'Missing script nonce');
  // Compare complete source lists so extra origins, hashes or unsafe keywords fail.
  const expected = {
    'default-src': ["'self'"],
    'base-uri': ["'self'"],
    'object-src': ["'none'"],
    'frame-ancestors': ["'none'"],
    'form-action': ["'self'"],
    'script-src': ["'self'", nonce],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'"],
  };
  // A more specific directive such as script-src-elem can override script-src.
  assert.deepEqual([...directives.keys()].sort(), Object.keys(expected).sort(), 'Unexpected CSP directives');
  for (const [name, sources] of Object.entries(expected)) {
    assert.deepEqual(directives.get(name), sources.sort(), 'Unexpected CSP sources for ' + name);
  }
  return nonce.slice("'nonce-".length, -1);
}

async function checkPage(path, status) {
  const response = await fetch(origin + path, {
    headers: {Accept: 'text/html'},
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') ?? '', /^text\/html(?:\s*;|$)/i);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const nonce = checkPolicy(response.headers.get('content-security-policy') ?? '');
  const html = await response.text();
  const tags = [...html.matchAll(/<script\b[^>]*>/gi)];
  assert.ok(tags.length, 'Expected a hydration script');
  if (status === 200) assert.ok(tags.length > 1, 'Expected streamed data scripts');
  for (const [tag] of tags) {
    assert.equal(tag.match(/\snonce="([^"]+)"/i)?.[1], nonce, 'Script nonce differs from CSP');
  }
  return {nonce, html};
}

const home = await checkPage('/', 200);
const reload = await checkPage('/', 200);
const missing = await checkPage('/missing-page', 404);
assert.equal(new Set([home.nonce, reload.nonce, missing.nonce]).size, 3, 'HTML responses reused a CSP nonce');

// The adapter serves built assets and handles missing /_app paths before the HTML hook.
const asset = home.html.match(/\/_app\/immutable\/[^"'\s]+\.js\b/)?.[0];
assert.ok(asset, 'Missing hashed JavaScript asset');
const script = await fetch(origin + asset, {method: 'HEAD', signal: AbortSignal.timeout(5000)});
assert.equal(script.status, 200);
assert.match(script.headers.get('cache-control') ?? '', /\bimmutable\b/);
const missingAsset = await fetch(origin + '/_app/nonexistent.js', {
  headers: {Accept: 'text/html'},
  signal: AbortSignal.timeout(5000),
});
assert.equal(missingAsset.status, 404);
assert.doesNotMatch(missingAsset.headers.get('cache-control') ?? '', /\bimmutable\b/);
