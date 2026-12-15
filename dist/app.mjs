import { identifier, inspect, makeRpc } from './solana.mjs';
import { buildMarketWindow, corroborate, summarizeMarket } from './review.mjs';

const get = id => document.getElementById(id);
const rpc = makeRpc();
const shortTime = seconds => new Date(seconds * 1000).toISOString().slice(11, 16);
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
let attempt = 0;
let chartWindow;
let sampleCapture;

function element(tag, content, style) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (style) node.className = style;
  return node;
}

function status(text, error = false) {
  get('status').textContent = text;
  get('status').dataset.error = String(error);
}

function drawChart() {
  if (!chartWindow) return;
  const { candles, minute } = chartWindow;
  const canvas = get('chart');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const prices = candles.filter(c => !c.missing);
  if (!prices.length) return;
  const low = Math.min(...prices.map(c => c.low));
  const high = Math.max(...prices.map(c => c.high));
  const buffer = Math.max((high - low) * .13, .015);
  const top = 10;
  const bottom = height - 25;
  const axis = width >= 380 ? 57 : 44;
  const stride = (width - axis - 6) / candles.length;
  const y = price => top + (high + buffer - price) / (high - low + 2 * buffer) * (bottom - top);
  ctx.font = '11px system-ui';
  for (const p of [low - buffer, (low + high) / 2, high + buffer]) {
    const at = y(p);
    ctx.strokeStyle = '#303a50';
    ctx.beginPath(); ctx.moveTo(axis, at); ctx.lineTo(width, at); ctx.stroke();
    ctx.fillStyle = '#b5bed3';
    ctx.fillText(money.format(p), 0, at + 4, axis - 5);
  }
  candles.forEach((candle, index) => {
    const center = axis + (index + .5) * stride;
    if (candle.time === minute) {
      ctx.fillStyle = '#c6b5ff28'; ctx.fillRect(center - stride / 2, top, stride, bottom - top);
    }
    if (candle.missing) return;
    const tone = candle.time === minute ? '#c6b5ff' : candle.close >= candle.open ? '#9df0dc' : '#f2939c';
    ctx.strokeStyle = tone; ctx.fillStyle = tone;
    ctx.beginPath(); ctx.moveTo(center, y(candle.high)); ctx.lineTo(center, y(candle.low)); ctx.stroke();
    const body = Math.max(1, Math.abs(y(candle.open) - y(candle.close)));
    ctx.fillRect(center - stride * .23, Math.min(y(candle.open), y(candle.close)), stride * .46, body);
  });
  for (const index of [0, 5, 10, 15]) {
    const left = Math.min(width - 28, axis + index * stride);
    ctx.fillStyle = index === 15 ? '#c6b5ff' : '#b5bed3';
    ctx.fillText(shortTime(candles[index].time), left, height - 6);
  }
}

function renderMarket(payload, minute) {
  if (payload.minute !== minute || !Array.isArray(payload.candles)) throw Error('Market benchmark did not match the requested minute.');
  const candles = buildMarketWindow(payload.candles, minute);
  if (candles.every(c => c.missing)) throw Error('The reference pool returned no trades in this window.');
  const { prior, execution, range, closedCount, expectedClosedCount } = summarizeMarket(candles, minute);
  get('prior').textContent = prior ? money.format(prior.close) : 'Unavailable';
  get('range').textContent = execution ? money.format(execution.low) + ' to ' + money.format(execution.high) : 'Unavailable';
  get('volume').textContent = range ? money.format(range.volume) : 'Unavailable';
  get('coverage').textContent = closedCount + '/' + expectedClosedCount + ' preceding minutes observed';
  get('source').textContent = payload.provider === 'CoinGecko API' ? 'Data by CoinGecko API' : 'Data by GeckoTerminal / CoinGecko';
  get('candles').replaceChildren(...candles.map(candle => {
    const row = element('tr');
    row.dataset.execution = String(candle.time === minute);
    row.append(element('td', shortTime(candle.time)));
    for (const key of ['open', 'high', 'low', 'close', 'volume']) {
      row.append(element('td', candle.missing ? '–' : money.format(candle[key])));
    }
    return row;
  }));
  get('market-content').hidden = false;
  chartWindow = { candles, minute };
  drawChart();
}

function renderPositions(positions) {
  const target = get('positions');
  target.replaceChildren();
  if (!positions.length) target.append(element('p', 'No matching current position snapshot was verified.', 'muted'));
  for (const position of positions) {
    const row = element('section', undefined, 'position-row');
    row.append(element('h4', position.market + ' ' + position.side.toUpperCase() + (position.open ? ' · Open' : ' · Closed')));
    const values = element('dl');
    for (const [name, result] of [['Stop-loss', position.stop], ['Take-profit', position.target]]) {
      const group = element('div');
      group.append(element('dt', name), element('dd', result.label, result.state));
      values.append(group);
    }
    row.append(values);
    const link = element('a', 'Position at finalized slot ' + position.slot.toLocaleString());
    link.href = 'https://explorer.solana.com/address/' + encodeURIComponent(position.address);
    link.rel = 'noreferrer'; link.target = '_blank';
    row.append(link);
    target.append(row);
  }
}

async function review() {
  const active = ++attempt;
  const signature = identifier(get('signature').value);
  get('result').hidden = true;
  get('market-content').hidden = true;
  chartWindow = undefined;
  if (signature?.type !== 'signature') {
    status('Enter a public Solana transaction signature.', true);
    return;
  }
  const button = get('review');
  button.disabled = true;
  get('sample').disabled = true;
  status('Reading the finalized Jupiter transaction…');
  try {
    const evidence = await inspect(rpc, signature.text, [], { capture: sampleCapture });
    if (active !== attempt) return;
    const verdict = corroborate(evidence.transaction, evidence.positions);
    get('verdict').textContent = evidence.type === 'recorded-fill'
      ? 'Recorded example \u00b7 ' + verdict.label : verdict.label;
    get('verdict').dataset.state = verdict.state;
    const tx = evidence.transaction;
    get('blocktime').textContent = tx?.time
      ? new Date(tx.time * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC · slot ' + tx.slot.toLocaleString()
      : (evidence.message ?? 'Transaction time unavailable');
    get('explorer').href = 'https://explorer.solana.com/tx/' + encodeURIComponent(signature.text);
    renderPositions(verdict.position ? [verdict.position] : []);
    get('result').hidden = false;
    get('market-note').hidden = false;
    get('market-note').textContent = verdict.state === 'verified' ? 'Loading timestamped spot candles…' : 'Market comparison requires a verified SOL increase.';
    status('');
    if (verdict.state !== 'verified') return;
    try {
      const response = await fetch('/api/sol-market?minute=' + verdict.minute, { signal: AbortSignal.timeout(11000) });
      const market = await response.json();
      if (!response.ok) throw Error(market.error ?? 'Market context unavailable.');
      if (active !== attempt) return;
      renderMarket(market, verdict.minute);
      get('market-note').hidden = true;
    } catch (error) {
      if (active === attempt) get('market-note').textContent = error.name === 'TimeoutError' ? 'The market feed timed out.' : error.message;
    }
  } catch {
    if (active === attempt) status('The public Solana RPC did not complete the review. Please try again.', true);
  } finally {
    if (active === attempt) { button.disabled = false; get('sample').disabled = false; }
  }
}

async function loadSample() {
  const startingAttempt = attempt;
  get('sample').disabled = true;
  try {
    const response = await fetch('./sample.json', { signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw Error('Sample unavailable');
    const sample = await response.json();
    if (startingAttempt !== attempt) return;
    sampleCapture = sample.capture;
    get('signature').value = sample.signature;
    await review();
  } catch {
    if (startingAttempt === attempt) status('The sample is unavailable. You can still enter a public SOL increase signature.', true);
  } finally {
    if (startingAttempt === attempt) get('sample').disabled = false;
  }
}

get('lookup').addEventListener('submit', event => { event.preventDefault(); void review(); });
get('sample').addEventListener('click', () => void loadSample());
new ResizeObserver(drawChart).observe(get('chart'));
void loadSample();
