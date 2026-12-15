import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspect, makeRpc } from '../dist/solana.mjs';
import { buildMarketWindow, corroborate, summarizeMarket } from '../dist/review.mjs';
import { makeMarketEndpoint } from './market.mjs';

const { signature } = JSON.parse(await readFile(new URL('../dist/sample.json', import.meta.url), 'utf8'));
const evidence = await inspect(makeRpc(), signature, [], { archiveOnMiss: true });
const status = corroborate(evidence.transaction, evidence.positions);
assert.equal(status.state, 'verified');
const market = await makeMarketEndpoint()(new Request('http://localhost/api/sol-market?minute=' + status.minute), process.env);
assert.equal(market.status, 200);
const result = await market.json();
const summary = summarizeMarket(buildMarketWindow(result.candles, status.minute), status.minute);
assert(summary.prior && summary.execution, 'The sample requires the prior candle and execution-minute candle');
assert(summary.closedCount >= 10, 'The sample needs enough preceding market observations');
console.log(JSON.stringify({ source: result.provider, verifiedSlot: evidence.transaction.slot, market: status.position.market,
  precedingMinutes: summary.closedCount, verifiedExecutionMarketWindow: true, exitEvidence: [status.position.stop.label, status.position.target.label] }, null, 2));
