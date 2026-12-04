import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadAssets } from './assets.mjs';

const project = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('.openai/hosting.json', project), 'utf8'));
if (!manifest.project_id || manifest.static) throw Error('A Site Worker project ID is required');
const market = await readFile(new URL('scripts/market.mjs', project), 'utf8');
const server = await readFile(new URL('scripts/server.mjs', project), 'utf8');
const assets = await loadAssets();
const bundled = market.replace(/^export /gm, '') + '\n' + server.replace(/^import .+;\r?\n/m, '').replace(/^export /gm, '')
  + '\nconst serve = makeServer(' + JSON.stringify(assets) + ');\nexport default {fetch: serve};\n';
const output = new URL('dist/server/', project);
const hosting = new URL('dist/.openai/', project);
await mkdir(output, { recursive: true });
await mkdir(hosting, { recursive: true });
await writeFile(new URL('index.js', output), bundled);
await writeFile(new URL('hosting.json', hosting), JSON.stringify(manifest, null, 2) + '\n');
const { default: artifact } = await import(new URL('index.js', output));
const response = await artifact.fetch(new Request('https://build-check.invalid/'));
if (!response.ok || !(await response.text()).includes('Perps Trade Review')) throw Error('The Worker did not serve the built application');
