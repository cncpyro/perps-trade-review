import { readFile } from 'node:fs/promises';

const contentTypes = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['styles.css', 'text/css; charset=utf-8'],
  ['app.mjs', 'text/javascript; charset=utf-8'],
  ['solana.mjs', 'text/javascript; charset=utf-8'],
  ['review.mjs', 'text/javascript; charset=utf-8'],
  ['sample.json', 'application/json']
]);

export async function loadAssets() {
  const assets = {};
  for (const [name, type] of contentTypes) {
    const content = await readFile(new URL('../dist/' + name, import.meta.url), 'utf8');
    assets['/' + name] = { type, content };
  }
  return assets;
}
