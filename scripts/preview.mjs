import { createServer } from 'node:http';
import { loadAssets } from './assets.mjs';
import { makeServer } from './server.mjs';

const port = Number(process.env.PERPS_REVIEW_PORT ?? 4191);
const origin = 'http://127.0.0.1:' + port;
const serve = makeServer(await loadAssets());
createServer(async (req, res) => {
  try {
    const incoming = new Request(new URL(req.url, origin), { method: req.method });
    const result = await serve(incoming, { COINGECKO_API_KEY: process.env.COINGECKO_API_KEY });
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('Request could not be completed.');
  }
}).listen(port, '127.0.0.1', () => console.log('Perps Trade Review at ' + origin));
