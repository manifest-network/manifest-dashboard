import type {RequestEvent} from '@sveltejs/kit';
import {describe, expect, it} from 'vitest';
import {handle} from './hooks.server';

describe('dashboard response caching', () => {
  it.each([
    ['/', 200, 'text/html; charset=utf-8', 'no-store'],
    ['/_app/missing.js', 404, 'Text/HTML; charset=UTF-8', 'no-store'],
    ['/missing.json', 404, 'text/html', 'no-store'],
    ['/_app/immutable/start.js', 200, 'text/javascript', 'public, max-age=31536000, immutable'],
    ['/logo.svg', 200, 'image/svg+xml', 'public, max-age=86400, stale-while-revalidate=86400'],
    ['/data.json', 200, 'application/json', 'public, max-age=3600, stale-while-revalidate=86400'],
    ['/other', 200, 'text/html-extra', null],
  ] as const)('%s (%i, %s)', async (path, status, contentType, expected) => {
    const response = await handle({
      event: {url: new URL(path, 'https://example.test')} as RequestEvent,
      resolve: async () => new Response(null, {status, headers: {'Content-Type': contentType}}),
    });
    expect(response.headers.get('cache-control')).toBe(expected);
  });
});
