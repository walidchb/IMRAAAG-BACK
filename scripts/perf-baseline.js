/*
 * Read-only HTTP performance baseline (OPT-01).
 *
 * Measures, for the hot read endpoints: status, median/avg latency, wire bytes
 * (content-length), decoded bytes, content-encoding and cache-control. It does NOT
 * write, mutate, or seed anything. Safe to run against local or staging.
 *
 * Authenticated `/orders` is measured only when credentials are supplied:
 *   PERF_VENDOR_EMAIL / PERF_VENDOR_PASSWORD   (login once, token kept in memory)
 *   or PERF_TOKEN                              (pre-minted bearer token)
 * The token is never printed. If neither is present, /orders is reported as skipped.
 *
 * Usage:
 *   node scripts/perf-baseline.js
 *   PERF_BASE_URL=http://localhost:3000/api PERF_ITERATIONS=5 node scripts/perf-baseline.js
 *   PERF_OUT=perf-baseline.json node scripts/perf-baseline.js
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');

const BASE_URL = (process.env.PERF_BASE_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
const ITERATIONS = Math.max(1, Number.parseInt(process.env.PERF_ITERATIONS || '5', 10) || 5);
const TIMEOUT_MS = Math.max(1000, Number.parseInt(process.env.PERF_TIMEOUT_MS || '15000', 10) || 15000);

function redact(url) {
  return url.replace(/([?&](?:token|access_token|refreshToken)=)[^&]+/gi, '$1<redacted>');
}

async function request(path, { token } = {}) {
  const url = `${BASE_URL}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = process.hrtime.bigint();
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    const text = await res.text();
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    return {
      ok: res.ok,
      status: res.status,
      ms: elapsedMs,
      decodedBytes: Buffer.byteLength(text, 'utf8'),
      wireBytes: Number(res.headers.get('content-length')) || null,
      encoding: res.headers.get('content-encoding') || '',
      cacheControl: res.headers.get('cache-control') || '',
      contentType: res.headers.get('content-type') || '',
      body: res.ok ? text : null,
      error: res.ok ? null : text.slice(0, 200),
    };
  } catch (err) {
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    return {
      ok: false,
      status: 0,
      ms: elapsedMs,
      decodedBytes: 0,
      wireBytes: null,
      encoding: '',
      cacheControl: '',
      contentType: '',
      body: null,
      error: err && err.name === 'AbortError' ? 'timeout' : String(err && err.message ? err.message : err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function measure(label, path, opts = {}) {
  await request(path, opts); // warm-up, not counted
  const runs = [];
  for (let i = 0; i < ITERATIONS; i++) runs.push(await request(path, opts));
  const okRuns = runs.filter((r) => r.ok);
  const sample = runs[runs.length - 1];
  return {
    label,
    path: redact(path),
    status: sample.status,
    ok: okRuns.length === runs.length,
    okRuns: okRuns.length,
    runs: runs.length,
    medianMs: Number(median(runs.map((r) => r.ms)).toFixed(1)),
    maxMs: Number(Math.max(...runs.map((r) => r.ms)).toFixed(1)),
    decodedBytes: sample.decodedBytes,
    wireBytes: sample.wireBytes,
    encoding: sample.encoding,
    cacheControl: sample.cacheControl,
    contentType: sample.contentType,
    error: sample.error,
    body: sample.body,
  };
}

async function login() {
  if (process.env.PERF_TOKEN) return { token: process.env.PERF_TOKEN, source: 'PERF_TOKEN' };
  const identifier = process.env.PERF_VENDOR_EMAIL;
  const password = process.env.PERF_VENDOR_PASSWORD;
  if (!identifier || !password) return { token: null, source: 'none' };
  try {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const text = await res.text();
    if (!res.ok) return { token: null, source: `login failed (${res.status})` };
    const json = JSON.parse(text);
    if (!json.token) return { token: null, source: 'login response had no token' };
    return { token: json.token, source: `login (${identifier})` };
  } catch (err) {
    return { token: null, source: `login error: ${err && err.message ? err.message : err}` };
  }
}

function firstId(body) {
  if (!body) return null;
  try {
    const json = JSON.parse(body);
    const rows = Array.isArray(json) ? json : json.data || json.items || json.products || json.stores || [];
    if (!Array.isArray(rows) || !rows.length) return null;
    const row = rows[0];
    return row._id || row.id || null;
  } catch {
    return null;
  }
}

function firstString(body, keys) {
  if (!body) return null;
  try {
    const json = JSON.parse(body);
    const rows = Array.isArray(json) ? json : json.data || json.items || json.products || json.stores || [];
    if (!Array.isArray(rows) || !rows.length) return null;
    for (const key of keys) if (rows[0] && rows[0][key]) return rows[0][key];
    return null;
  } catch {
    return null;
  }
}

(async () => {
  console.log(`[PERF BASELINE] ${BASE_URL} · iterations=${ITERATIONS} · ${new Date().toISOString()}`);
  const results = [];

  const stores = await measure('stores.list', '/stores?limit=10');
  results.push(stores);

  const products = await measure('products.list', '/products?limit=20');
  results.push(products);

  const productId = firstId(products.body);
  const slugId = firstString(products.body, ['slugId', 'slug_id', 'slug']);
  const storeId = firstId(stores.body);

  if (productId) {
    results.push(await measure('products.detail', `/products/${productId}`));
    if (slugId) results.push(await measure('products.slugId', `/products/slug-id/${encodeURIComponent(slugId)}`));
    results.push(await measure('variants.publicMatrix', `/products/${productId}/variants/public-matrix`));
    results.push(await measure('variants.availability', `/products/${productId}/variants/availability`));
  } else {
    console.log('  (no product id in the listing response — skipping product/variant reads)');
  }

  if (storeId) {
    results.push(await measure('categories.store', `/categories?storeId=${encodeURIComponent(storeId)}`));
  }

  const auth = await login();
  if (auth.token) {
    console.log(`  authenticated reads via ${auth.source}`);
    results.push(await measure('orders.list', '/orders?limit=20', { token: auth.token }));
    results.push(await measure('orders.list.placed', '/orders?limit=20&orderStatus=placed', { token: auth.token }));
  } else {
    console.log(`  /orders skipped (auth source: ${auth.source})`);
  }

  console.log('');
  const header = ['endpoint', 'status', 'medianMs', 'maxMs', 'decodedB', 'wireB', 'encoding', 'cache-control'];
  console.log(header.join('\t'));
  for (const r of results) {
    console.log(
      [
        r.label,
        r.ok ? r.status : `${r.status}${r.error ? ' ' + r.error : ''}`,
        r.medianMs,
        r.maxMs,
        r.decodedBytes,
        r.wireBytes === null ? '-' : r.wireBytes,
        r.encoding || '-',
        r.cacheControl || '-',
      ].join('\t'),
    );
  }

  const payload = {
    capturedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    iterations: ITERATIONS,
    results: results.map(({ body, ...rest }) => rest),
  };
  if (process.env.PERF_OUT) {
    fs.writeFileSync(process.env.PERF_OUT, JSON.stringify(payload, null, 2));
    console.log(`\n[PERF BASELINE] wrote ${process.env.PERF_OUT}`);
  }
  process.exit(0);
})().catch((err) => {
  console.error('[PERF BASELINE] failed:', err && err.message ? err.message : err);
  process.exit(1);
});
