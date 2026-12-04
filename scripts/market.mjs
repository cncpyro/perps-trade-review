export const SOL = 'So11111111111111111111111111111111111111112';
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
const MAX_AGE = 30 * 24 * 60 * 60;
const MAX_WINDOWS = 64;
const WINDOW_TTL = 60 * 60 * 1000;
const FALLBACK_TTL = 60 * 1000;

function json(payload, status = 200, caching = 'no-store') {
  return Response.json(payload, { status, headers: { 'cache-control': caching, 'x-content-type-options': 'nosniff' } });
}

export function parseMinute(url, now) {
  const value = url.searchParams.get('minute') ?? '';
  if (!/^\d{10}$/.test(value) || url.searchParams.size !== 1) return null;
  const minute = Number(value);
  if (minute % 60 !== 0 || minute < now - MAX_AGE || minute + 60 > now) return null;
  return minute;
}

async function requestMarket(minute, key, fetcher) {
  const origin = key ? 'https://pro-api.coingecko.com/api/v3/onchain' : 'https://api.geckoterminal.com/api/v2';
  const path = '/networks/solana/pools/' + POOL + '/ohlcv/minute';
  const query = new URLSearchParams({ before_timestamp: String(minute + 59), limit: '16', currency: 'usd', token: 'base' });
  const headers = { accept: 'application/json' };
  if (key) headers['x-cg-pro-api-key'] = key;
  const response = await fetcher(origin + path + '?' + query, { headers, redirect: 'manual', signal: AbortSignal.timeout(key ? 4000 : 7500) })
    .catch(() => { throw Error('Upstream connection failed'); });
  if (!response.ok) throw Error('Upstream HTTP ' + response.status);
  const payload = await response.json();
  const meta = payload.meta;
  if (meta?.base?.address !== SOL || meta?.quote?.address !== USDC || !Array.isArray(payload.data?.attributes?.ohlcv_list)) {
    throw Error('The reference pool or candle format did not match the requested market');
  }
  return {
    provider: key ? 'CoinGecko API' : 'GeckoTerminal by CoinGecko',
    pool: POOL,
    minute,
    candles: payload.data.attributes.ohlcv_list.slice(0, 16)
  };
}

async function requestAvailableMarket(minute, key, fetcher) {
  if (key) {
    try {
      return await requestMarket(minute, key, fetcher);
    } catch (error) {
      const reason = /^(Upstream HTTP \d{3}|Upstream connection failed)$/.test(error?.message) ? error.message : 'Unexpected response';
      console.warn('CoinGecko benchmark unavailable. Using GeckoTerminal.', reason);
    }
  }
  return requestMarket(minute, undefined, fetcher);
}

export function makeMarketEndpoint({ fetcher = (url, options) => fetch(url, options), clock = Date.now } = {}) {
  const cache = new Map();
  const running = new Map();
  const requests = [];

  return async (request, env = {}) => {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const now = clock();
    const minute = parseMinute(new URL(request.url), Math.floor(now / 1000));
    if (minute === null) return json({ error: 'Use a completed UTC minute from the last 30 days.' }, 400);
    const key = env.COINGECKO_API_KEY?.trim();
    const index = (key ? 'pro:' : 'public:') + minute;
    const cached = cache.get(index);
    if (cached && cached.until > now) return json(cached.data, 200, cached.cacheControl);
    let pending = running.get(index);
    if (!pending) {
      while (requests.length && requests[0] <= now - 60000) requests.shift();
      if (requests.length >= 12) return json({ error: 'Market feed is busy. Retry in a minute.' }, 429);
      requests.push(now);
      pending = requestAvailableMarket(minute, key, fetcher);
      running.set(index, pending);
    }
    try {
      const data = await pending;
      const usingFallback = key && data.provider !== 'CoinGecko API';
      const ttl = usingFallback ? FALLBACK_TTL : WINDOW_TTL;
      const cacheControl = usingFallback ? 'public, max-age=60' : 'public, max-age=600';
      if (cache.size >= MAX_WINDOWS) cache.delete(cache.keys().next().value);
      cache.set(index, { data, until: now + ttl, cacheControl });
      return json(data, 200, cacheControl);
    } catch {
      return json({ error: 'The reference market feed is temporarily unavailable.' }, 502);
    } finally {
      running.delete(index);
    }
  };
}
