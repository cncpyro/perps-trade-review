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
