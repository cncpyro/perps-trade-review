import { makeMarketEndpoint } from './market.mjs';

const serveMarket = makeMarketEndpoint();
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://solana-rpc.publicnode.com; base-uri 'none'; form-action 'none'";

export function makeServer(assets) {
  return async (request, env = {}) => {
    const path = new URL(request.url).pathname;
    if (path === '/api/sol-market') return serveMarket(request, env);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const asset = Object.hasOwn(assets, path === '/' ? '/index.html' : path) ? assets[path === '/' ? '/index.html' : path] : null;
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset.content, {
      headers: { 'content-type': asset.type, 'content-security-policy': csp, 'cache-control': 'no-cache',
        'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' }
    });
  };
}
