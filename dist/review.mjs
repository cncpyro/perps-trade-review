export const INTERVAL = 60;
export const WINDOW = 16;
export const toMinute = seconds => Math.floor(seconds / INTERVAL) * INTERVAL;

export function corroborate(transaction, positions) {
  if (!transaction) return { state: 'missing', label: 'Finalized transaction unavailable' };
  if (transaction.failed) return { state: 'failed', label: 'Finalized transaction failed' };
  if (!transaction.events.includes('Increase applied')) {
    return { state: 'other', label: 'No supported Jupiter increase in this transaction' };
  }
  const matches = positions.filter(position => transaction.increasePositions?.includes(position.address));
  if (transaction.increasePositions?.length !== 1 || matches.length !== 1 || matches[0].market !== 'SOL') {
    return { state: 'other', label: 'Could not verify a single SOL market for this increase' };
  }
  if (!Number.isSafeInteger(transaction.time) || transaction.time <= 0) {
    return { state: 'other', label: 'The finalized transaction has no block time' };
  }
  return { state: 'verified', label: 'SOL position increase verified', minute: toMinute(transaction.time), position: matches[0] };
}

export function buildMarketWindow(raw, minute) {
  if (!Number.isSafeInteger(minute) || minute % INTERVAL !== 0) throw Error('Invalid UTC minute');
  const byTime = new Map();
  const start = minute - (WINDOW - 1) * INTERVAL;
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== 6 || row.some(value => !Number.isFinite(value))) continue;
    const [time, open, high, low, close, volume] = row;
    if (!Number.isSafeInteger(time) || time % INTERVAL !== 0 || time < start || time > minute) continue;
    if (low <= 0 || high < Math.max(open, close) || low > Math.min(open, close) || volume <= 0) continue;
    const candle = { time, open, high, low, close, volume };
    if (byTime.has(time)) throw Error('Duplicate market minute');
    byTime.set(time, candle);
  }
  return Array.from({ length: WINDOW }, (_, index) => {
    const time = start + index * INTERVAL;
    return byTime.get(time) ?? { time, missing: true };
  });
}

export function summarizeMarket(candles, minute) {
  const execution = candles.find(c => c.time === minute && !c.missing) ?? null;
  const prior = candles.find(c => c.time === minute - INTERVAL && !c.missing) ?? null;
  const closed = candles.filter(c => c.time < minute && !c.missing);
  const range = closed.length ? {
    high: Math.max(...closed.map(c => c.high)),
    low: Math.min(...closed.map(c => c.low)),
    volume: closed.reduce((sum, c) => sum + c.volume, 0)
  } : null;
  return { execution, prior, range, closedCount: closed.length, expectedClosedCount: WINDOW - 1 };
}
