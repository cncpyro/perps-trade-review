import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarketWindow, corroborate, summarizeMarket } from '../dist/review.mjs';
import { makeMarketEndpoint, parseMinute, POOL, SOL, USDC } from '../scripts/market.mjs';

const minute = 1796378400;
const candle = (time, high = 105) => [time, 100, high, 98, 102, 1000];
const position = { address: 'matched', market: 'SOL' };
const transaction = { failed: false, events: ['Increase applied'], time: minute + 15, increasePositions: [position.address] };

test('binds the SOL market to the executed increase, even when other positions are present', () => {
  assert.deepEqual(corroborate(transaction, [position, { address: 'other', market: 'BTC' }]),
    { state: 'verified', label: 'SOL position increase verified', minute, position });
  assert.equal(corroborate({ ...transaction, increasePositions: ['other'] }, [position]).state, 'other');
  assert.equal(corroborate({ ...transaction, increasePositions: ['matched', 'other'] }, [position]).state, 'other');
});

test('separates failed transactions and unverified block time from execution', () => {
  assert.equal(corroborate({ ...transaction, failed: true }, [position]).state, 'failed');
  assert.equal(corroborate({ ...transaction, time: null }, [position]).state, 'other');
  assert.equal(corroborate(null, []).state, 'missing');
});

test('preserves missing minutes and keeps post-fill price data out of the baseline', () => {
  const spot = buildMarketWindow([candle(minute + 60, 999), candle(minute, 200), candle(minute - 60, 115), candle(minute - 180, 120)], minute);
  const summary = summarizeMarket(spot, minute);
  assert.equal(spot.length, 16);
  assert.equal(spot.at(-3).missing, true);
  assert.equal(summary.execution.high, 200);
  assert.equal(summary.prior.high, 115);
  assert.equal(summary.range.high, 120);
  assert.equal(summary.closedCount, 2);
  assert.equal(summary.range.volume, 2000);
});

test('rejects malformed or duplicate market candles', () => {
  assert.throws(() => buildMarketWindow([candle(minute), candle(minute)], minute), /Duplicate/);
  const [last] = buildMarketWindow([[minute, 100, 70, 85, 110, 50]], minute).slice(-1);
  assert.equal(last.missing, true);
});

test('market request permits a supported completed UTC minute only', () => {
  const make = query => new URL('https://test.invalid/api/sol-market?' + query);
  assert.equal(parseMinute(make('minute=' + minute), minute + 61), minute);
  assert.equal(parseMinute(make('minute=' + minute + '&host=example.org'), minute + 61), null);
  assert.equal(parseMinute(make('minute=' + minute), minute + 59), null);
});

test('uses the fixed benchmark and passes the key via an upstream header only', async () => {
  const payload = { meta: { base: { address: SOL }, quote: { address: USDC } }, data: { attributes: { ohlcv_list: [candle(minute)] } } };
  const route = makeMarketEndpoint({
    clock: () => (minute + 65) * 1000,
    fetcher: async (url, options) => {
      assert.equal(new URL(url).origin, 'https://pro-api.coingecko.com');
      assert(new URL(url).pathname.includes(POOL));
      assert.equal(new URL(url).searchParams.get('before_timestamp'), String(minute + 59));
      assert.equal(options.headers['x-cg-pro-api-key'], 'unit-test-key');
      assert.equal(options.redirect, 'manual');
      assert(!url.includes('unit-test-key'));
      return Response.json(payload);
    }
  });
  const response = await route(new Request('https://test.invalid/api/sol-market?minute=' + minute), { COINGECKO_API_KEY: 'unit-test-key' });
  assert.equal(response.status, 200);
  const text = await response.text();
  assert(text.includes('CoinGecko API'));
  assert(!text.includes('unit-test-key'));
});

test('uses public candles without a credential when the hosted Pro feed fails', async () => {
  const backends = [];
  const payload = { meta: { base: { address: SOL }, quote: { address: USDC } }, data: { attributes: { ohlcv_list: [candle(minute)] } } };
  const route = makeMarketEndpoint({
    clock: () => (minute + 65) * 1000,
    fetcher: async (url, { headers }) => {
      backends.push([new URL(url).hostname, headers['x-cg-pro-api-key']]);
      return backends.length === 1 ? new Response(null, { status: 403 }) : Response.json(payload);
    }
  });
  const response = await route(new Request('https://test.invalid/api/sol-market?minute=' + minute), { COINGECKO_API_KEY: 'unit-test-key' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  assert.equal((await response.json()).provider, 'GeckoTerminal by CoinGecko');
  assert.deepEqual(backends, [['pro-api.coingecko.com', 'unit-test-key'], ['api.geckoterminal.com', undefined]]);
});

import { makeRpc, RPC_URL } from '../dist/solana.mjs';

test('looks up a missing older fill at finalized commitment and verifies its signature', async () => {
  const calls = [];
  const rpc = makeRpc(async (url, options) => {
    const data = JSON.parse(options.body);
    calls.push([url, data.method, data.params[1].commitment]);
    return Response.json({ id: data.id, result: url === RPC_URL ? null :
      { transaction: { signatures: ['chosen'] }, slot: 477346540 } });
  });
  const params = ['chosen', { commitment: 'finalized' }];
  assert.equal((await rpc.get('getTransaction', params, { archiveOnMiss: true })).slot, 477346540);
  assert.deepEqual(calls, [[RPC_URL, 'getTransaction', 'finalized'],
    ['https://api.mainnet-beta.solana.com', 'getTransaction', 'finalized']]);
  await assert.rejects(rpc.get('getTransaction', ['other', params[1]], { archiveOnMiss: true }), /archive/);
  assert.equal(await rpc.get('getTransaction', params), null);
  assert.equal(await rpc.get('getAccountInfo', params, { archiveOnMiss: true }), null);
  assert.equal(calls.length, 6);
});

test('an archive miss stays missing and a primary hit needs no second request', async () => {
  let calls = 0;
  const rpc = makeRpc(async (_, options) => {
    const data = JSON.parse(options.body);
    calls++;
    return Response.json({ id: data.id, result: data.params[0] === 'present' ? { slot: 55 } : null });
  });
  const lookup = sig => rpc.get('getTransaction', [sig, { commitment: 'finalized' }], { archiveOnMiss: true });
  assert.equal(await lookup('absent'), null);
  assert.equal((await lookup('present')).slot, 55);
  assert.equal(calls, 3);
});

import { readFile } from 'node:fs/promises';
import { inspect } from '../dist/solana.mjs';

test('recorded example reproduces the increase but supplies no current exit evidence', async () => {
  const { signature, capture } = JSON.parse(await readFile(new URL('../dist/sample.json', import.meta.url)));
  const methods = [];
  const rpc = { async get(method) {
    methods.push(method);
    if (method === 'getTransaction') return null;
    throw Error('live account unavailable');
  } };
  const example = await inspect(rpc, signature, [], { capture });
  assert.equal(example.type, 'recorded-fill');
  assert.equal(example.transaction.slot, 477346540);
  assert.ok(example.transaction.events.includes('Increase applied'));
  assert.ok(methods.includes('getAccountInfo'));
  assert.deepEqual(example.positions, []);
  assert.notEqual(corroborate(example.transaction, example.positions).state, 'verified');
  const changed = structuredClone(capture);
  changed.transaction.signatures[0] = 'different';
  assert.equal((await inspect(rpc, signature, [], { capture: changed })).transaction, null);
  assert.equal((await inspect(rpc, signature)).transaction, null);
});
