import assert from 'node:assert/strict';

async function checkPage() {
  const response = await fetch('http://127.0.0.1:3000/', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const policy = response.headers.get('content-security-policy') ?? '';
  const scripts = policy.split(';').map(s => s.trim()).find(s => s.startsWith('script-src '));
  assert.ok(scripts, 'Missing script-src');
  assert.doesNotMatch(scripts, /'unsafe-(inline|eval)'/);
  const nonce = scripts.match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, 'Missing script nonce');

  const html = await response.text();
  const tags = [...html.matchAll(/<script\b[^>]*>/gi)];
  assert.ok(tags.length > 1, 'Expected hydration and streamed data scripts');
  for (const [tag] of tags) {
    assert.equal(tag.match(/\bnonce="([^"]+)"/)?.[1], nonce, 'Script nonce differs from CSP');
  }
  return nonce;
}

assert.notEqual(await checkPage(), await checkPage(), 'HTML responses reused a CSP nonce');
