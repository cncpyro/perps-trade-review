export const PROGRAM = 'PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu';
export const DOCUMENTED_POSITION = 'FBLzd5VM67MEKkoWerXu7Nu1ksbLXQvJDx63y5aeLEvt';
export const RPC_URL = 'https://solana-rpc.publicnode.com';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const POSITION = 'aabc8fe47a40f7d0';
const REQUEST = '0c26fac72e9a20d8';
const CUSTODIES = {
  SOL: '7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz',
  BTC: '5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm',
  ETH: 'AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn'
};
const methods = [
  ['createIncreasePositionMarketRequest', 4, 5, 'Open or increase requested'],
  ['createDecreasePositionMarketRequest', 4, 5, 'Close or reduce requested'],
  ['createDecreasePositionRequest2', 4, 5, 'Exit trigger requested'],
  ['updateDecreasePositionRequest2', 3, 4, 'Exit trigger updated'],
  ['closePositionRequest', 6, 4, 'Request account closed'],
  ['closePositionRequest2', 6, 4, 'Request account closed'],
  ['increasePosition4', 5, 3, 'Increase applied'],
  ['increasePositionWithInternalSwap', 5, 3, 'Increase applied'],
  ['increasePositionPreSwap', 4, 2, 'Increase funding swap'],
  ['decreasePosition4', 7, 5, 'Decrease applied'],
  ['decreasePositionWithInternalSwap', 7, 5, 'Decrease applied'],
  ['decreasePositionWithTpsl', 7, 5, 'Protective exit executed'],
  ['decreasePositionWithTpslAndInternalSwap', 7, 5, 'Protective exit executed'],
  ['liquidateFullPosition4', 3, null, 'Liquidation applied'],
  ['instantIncreasePosition', 6, null, 'Increase applied'],
  ['instantDecreasePosition', 7, null, 'Decrease applied']
];
const hex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
let instructionTable;

export function decode58(raw) {
  if (typeof raw !== 'string' || !BASE58.test(raw) || raw.length > 2300) throw new Error('Invalid base58');
  let value = 0n;
  for (const digit of raw) value = value * 58n + BigInt(ALPHABET.indexOf(digit));
  const bytes = [];
  while (value) {
    bytes.push(Number(value & 255n));
    value >>= 8n;
  }
  const leading = raw.match(/^1*/)[0].length;
  return Uint8Array.from([...new Array(leading).fill(0), ...bytes.reverse()]);
}

export function encode58(raw) {
  let value = 0n;
  for (const byte of raw) value = (value << 8n) | BigInt(byte);
  let result = '';
  while (value) {
    result = ALPHABET[Number(value % 58n)] + result;
    value /= 58n;
  }
  let zeros = 0;
  while (zeros < raw.length && raw[zeros] === 0) zeros++;
  return '1'.repeat(zeros) + result;
}

export function identifier(value) {
  const text = String(value ?? '').trim();
  if (text.length < 32 || text.length > 88 || !BASE58.test(text)) return null;
  const length = decode58(text).length;
  return length === 32 ? {text, type: 'position'} : length === 64 ? {text, type: 'signature'} : null;
}

function account(accountInfo, prefix) {
  if (accountInfo?.owner !== PROGRAM || accountInfo?.data?.[1] !== 'base64') return null;
  const bytes = Uint8Array.from(atob(accountInfo.data[0]), char => char.charCodeAt(0));
  if (hex(bytes.subarray(0, 8)) !== prefix) return null;
  const data = new DataView(bytes.buffer);
  let offset = 8;
  const byte = () => data.getUint8(offset++);
  const bool = () => {
    const flag = byte();
    if (flag > 1) throw new Error('Invalid account boolean');
    return flag === 1;
  };
  const option = (read) => bool() ? read() : null;
  const u64 = () => {
    const value = data.getBigUint64(offset, true);
    offset += 8;
    return value;
  };
  const key = () => {
    if (offset + 32 > bytes.length) throw new Error('Truncated account key');
    const value = encode58(bytes.subarray(offset, offset + 32));
    offset += 32;
    return value;
  };
  return {byte, bool, option, u64, key};
}

function side(value) {
  return ['none', 'long', 'short'][value] ?? 'unknown';
}

export function parsePosition(address, data) {
  const r = account(data, POSITION);
  if (!r) return null;
  const owner = r.key();
  const pool = r.key();
  const custody = r.key();
  const collateral = r.key();
  const openedAt = Number(r.u64());
  const updatedAt = Number(r.u64());
  const direction = side(r.byte());
  const entry = r.u64(), size = r.u64(), collateralUsd = r.u64();
  if (size && (!entry || !['long', 'short'].includes(direction))) throw new Error('Unsupported position fields');
  const market = Object.keys(CUSTODIES).find(name => CUSTODIES[name] === custody) ?? 'Perps';
  return {address, owner, pool, custody, collateral, openedAt, updatedAt, side: direction, entry, size, collateralUsd, market};
}

export function parseRequest(address, data) {
  const r = account(data, REQUEST);
  if (!r) return null;
  const owner = r.key(), pool = r.key(), custody = r.key(), position = r.key();
  r.key(); // Input or output mint is irrelevant to trigger verification.
  const openedAt = Number(r.u64());
  r.u64(); // updateTime
  const size = r.u64();
  r.u64(); // collateralDelta
  const change = r.byte(), kind = r.byte(), direction = side(r.byte());
  r.option(r.u64); // priceSlippage
  r.option(r.u64); // jupiterMinimumOut
  r.option(r.u64); // preSwapAmount
  const trigger = r.option(r.u64);
  const above = r.option(r.bool);
  const entire = r.option(r.bool);
  const executed = r.bool();
  if (change > 2 || kind > 1 || direction === 'unknown') throw new Error('Unsupported request fields');
  return {address, owner, pool, custody, position, openedAt, size, change, kind, side: direction, trigger, above, entire, executed};
}

export function classifyRequests(position, requests) {
  const result = {stop: [], target: [], pending: []};
  for (const row of requests) {
    if (row?.position !== position.address || row.owner !== position.owner ||
        row.pool !== position.pool || row.custody !== position.custody || row.executed) continue;
    if (row.kind === 0 && [1, 2].includes(row.change)) {
      result.pending.push({address: row.address, kind: row.change === 1 ? 'Increase request pending' : 'Decrease request pending'});
      continue;
    }
    if (row.kind !== 1 || row.change !== 2 || row.side !== position.side ||
        !row.trigger || typeof row.above !== 'boolean' || !position.size ||
        row.openedAt < position.openedAt) continue;
    const stop = position.side === 'short' ? row.above : !row.above;
    const bucket = stop ? result.stop : result.target;
    bucket.push({address: row.address, trigger: row.trigger, full: row.entire === true || row.size === position.size});
  }
  return result;
}

export function snapshot(position, requests, context) {
  const checks = classifyRequests(position, requests);
  const open = position.size > 0n;
  const protect = (orders) => {
    if (!open) return {label: 'No open position', state: 'muted', orders: []};
    if (orders.some(order => order.full)) return {label: 'Full position verified', state: 'good', orders};
    if (orders.length) return {label: 'Partial protection observed', state: 'caution', orders};
    return {label: 'Unverified', state: 'caution', orders};
  };
  const stop = protect(checks.stop), target = protect(checks.target);
  return {
    address: position.address, market: position.market, side: position.side, open,
    entry: position.entry, size: position.size, collateral: position.collateralUsd,
    openedAt: position.openedAt, stop, target, pending: checks.pending,
    protected: open && stop.state === 'good' && target.state === 'good',
    slot: context.slot, requestCount: requests.length, scope: context.scope, issues: context.issues ?? []
  };
}

function methodMap() {
  instructionTable ??= Promise.all(methods.map(async (def) => {
    const snake = def[0].replace(/[A-Z]/g, ch => '_' + ch.toLowerCase());
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('global:' + snake));
    return [hex(new Uint8Array(digest).subarray(0, 8)), def];
  })).then(entries => new Map(entries));
  return instructionTable;
}

export async function transactionEvidence(transaction) {
  const instructions = transaction?.transaction?.message?.instructions ?? [];
  const inner = transaction?.meta?.innerInstructions ?? [];
  const lookup = await methodMap();
  const events = [];
  for (const group of [instructions, ...inner.map(row => row.instructions ?? [])]) {
    for (const instruction of group) {
      if (instruction.programId !== PROGRAM || typeof instruction.data !== 'string' || !BASE58.test(instruction.data) ||
          instruction.data.length > 2300 || !Array.isArray(instruction.accounts)) continue;
      const discriminator = hex(decode58(instruction.data).subarray(0, 8));
      const def = lookup.get(discriminator);
      if (!def) continue;
      const [, positionI, requestI, label] = def;
      const position = instruction.accounts[positionI];
      const request = requestI === null ? null : instruction.accounts[requestI];
      if (identifier(position)?.type !== 'position') continue;
      events.push({position, request: identifier(request)?.type === 'position' ? request : null, label});
    }
  }
  return events;
}

export function makeRpc(fetcher = fetch, url = RPC_URL) {
  let next = 0;
  const allowed = new Set(['getAccountInfo', 'getMultipleAccounts', 'getSignaturesForAddress', 'getTransaction']);
  const encode = (method, params) => {
    if (!allowed.has(method)) throw new Error('RPC method outside read-only allowlist');
    return {jsonrpc: '2.0', id: ++next, method, params};
  };
  const post = async (body, endpoint = url) => {
    const reply = await fetcher(endpoint, {
      method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json'},
      signal: AbortSignal.timeout(12000), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!reply.ok) throw new Error(reply.status === 429 ? 'Public RPC is rate-limited. Try again shortly.' : 'Public RPC could not complete this lookup.');
    return reply.json();
  };
  return {
    async get(method, params, { archiveOnMiss = false } = {}) {
      const request = encode(method, params);
      const data = await post(request);
      if (data?.error || data?.id !== request.id || !Object.hasOwn(data, 'result')) {
        throw new Error('Public RPC could not verify the requested record.');
      }
      // Only the transaction selected for review needs an archival lookup.
      // Keep the bounded account history and current exit checks on the original RPC.
      if (data.result === null && archiveOnMiss && method === 'getTransaction' &&
          url === RPC_URL && params[1]?.commitment === 'finalized') {
        const archive = await post(request, 'https://api.mainnet-beta.solana.com');
        if (archive?.error || archive?.id !== request.id || !Object.hasOwn(archive, 'result') ||
            (archive.result !== null && archive.result?.transaction?.signatures?.[0] !== params[0])) {
          throw new Error('The archive could not confirm this transaction.');
        }
        return archive.result;
      }
      return data.result;
    },
    async transactions(signatures) {
      const result = [];
      for (let index = 0; index < signatures.length; index += 3) {
        const requests = signatures.slice(index, index + 3).map(signature => this.get('getTransaction', [signature, txOptions]));
        const settled = await Promise.allSettled(requests);
        result.push(...settled.map(entry => entry.status === 'fulfilled' ? entry.value : null));
      }
      return result;
    }
  };
}

const accountOptions = {commitment: 'finalized', encoding: 'base64'};
const txOptions = {commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0};
const recordVersion = (p) => [p.owner, p.pool, p.custody, p.openedAt, p.updatedAt, p.side, p.entry, p.size].join('|');
const LOOKBACK = 16;

async function recentActivity(rpc, address) {
  const records = await rpc.get('getSignaturesForAddress', [address, {limit: LOOKBACK, commitment: 'finalized'}]);
  const txs = await rpc.transactions(records.filter(row => row.err === null).map(row => row.signature));
  const events = [];
  for (const tx of txs) {
    if (tx?.meta?.err === null) events.push(...await transactionEvidence(tx));
  }
  const readable = txs.filter(Boolean).length;
  return {events, readable, visited: txs.length, returned: records.length};
}

async function checkPosition(rpc, address, explicit, txRequests, options = {}) {
  const initial = options.initial ?? await rpc.get('getAccountInfo', [address, accountOptions]);
  const position = parsePosition(address, initial?.value);
  if (!position || (options.wallet && position.owner !== options.wallet)) return null;
  const known = new Set([...explicit, ...txRequests]);
  const issues = [];
  let scope = null;
  if (!position.size && known.size === 0) return snapshot(position, [], {slot: initial.context.slot, scope: 'Current finalized position account.'});
  try {
    const history = await recentActivity(rpc, address);
    for (const event of history.events) if (event.position === address && event.request) known.add(event.request);
    scope = 'Read ' + history.readable + ' of ' + history.visited + ' successful recent transactions; history is bounded.';
    if (history.readable !== history.visited) issues.push('Some transaction details were unavailable.');
  } catch {
    issues.push('Recent history could not be completed. Add known request accounts to check them directly.');
  }
  const list = [...known].slice(0, 80);
  if (list.length !== known.size) issues.push('The lookup reached its request-account limit.');
  const current = await rpc.get('getMultipleAccounts', [[address, ...list], {...accountOptions, minContextSlot: initial.context.slot}]);
  const positionNow = parsePosition(address, current?.value?.[0]);
  if (!positionNow || (options.wallet && positionNow.owner !== options.wallet)) return null;
  if (recordVersion(positionNow) !== recordVersion(position)) {
    issues.push('The position changed during the lookup. Run another check for refreshed coverage.');
    return snapshot(positionNow, [], {slot: current.context.slot, scope, issues});
  }
  const requests = [];
  for (const [index, key] of list.entries()) {
    try {
      const info = current.value[index + 1];
      const parsed = parseRequest(key, info);
      if (parsed) requests.push(parsed);
      else if (info && explicit.includes(key)) issues.push('A supplied request account is not a recognized Jupiter Perps request.');
    } catch { issues.push('A request account layout could not be verified.'); }
  }
  return snapshot(positionNow, requests, {slot: current.context.slot, scope: scope ?? 'Verified using current accounts.', issues});
}

export async function inspect(rpc, input, explicit = [], { archiveOnMiss = false, capture = null } = {}) {
  const id = identifier(input);
  if (!id) throw new Error('Enter a public wallet address, a Jupiter Perps position address, or a Solana transaction signature.');
  if (explicit.length > 8 || explicit.some(value => identifier(value)?.type !== 'position')) {
    throw new Error('Enter up to eight valid public request account addresses.');
  }
  if (id.type === 'position') {
    const initial = await rpc.get('getAccountInfo', [id.text, accountOptions]);
    if (initial?.value?.owner === PROGRAM) {
      const position = await checkPosition(rpc, id.text, explicit, [], {initial});
      return {type: 'live', transaction: null, positions: position ? [position] : [],
        message: position ? null : 'That Jupiter program account is not a supported position account.'};
    }
    const history = await recentActivity(rpc, id.text);
    const ids = [...new Set(history.events.map(event => event.position))].slice(0, 3);
    const checked = await Promise.allSettled(ids.map(address => checkPosition(rpc, address, explicit,
      history.events.filter(event => event.position === address).map(event => event.request).filter(Boolean), {wallet: id.text})));
    const positions = checked.flatMap(entry => entry.status === 'fulfilled' && entry.value ? [entry.value] : []);
    const limit = 'Wallet lookup uses recent activity and verifies up to three matched positions.';
    const message = positions.length ? limit : 'No Jupiter Perps position was verified for this wallet in the recent activity checked.';
    return {type: 'live', transaction: null, positions, message};
  }
  const live = await rpc.get('getTransaction', [id.text, txOptions], { archiveOnMiss });
  // Only the documented example may use its recorded, finalized Jupiter instructions.
  const recorded = live === null && capture?.transaction?.signatures?.[0] === id.text;
  const tx = recorded ? capture : live;
  if (!tx) return {type: 'live', transaction: null, positions: [],
    message: 'The public RPC did not return this finalized transaction. It may be recent, unavailable to this provider, or for a different network.'};
  if (!tx.meta || !Object.hasOwn(tx.meta, 'err')) {
    throw new Error('The RPC returned a transaction without execution status.');
  }
  const failed = tx.meta.err !== null;
  const events = await transactionEvidence(tx);
  const transaction = {signature: id.text, slot: tx.slot, time: tx.blockTime, failed,
    events: [...new Set(events.map(x => x.label))],
    increasePositions: [...new Set(events.filter(event => event.label === 'Increase applied').map(event => event.position))]};
  const positionIds = [...new Set(events.map(x => x.position))].slice(0, 3);
  const settlements = await Promise.allSettled(positionIds.map(address => checkPosition(
    rpc, address, explicit, events.filter(x => x.position === address).map(x => x.request).filter(Boolean))));
  const positions = settlements.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  const message = !positionIds.length ? 'No supported Jupiter Perps instruction was found in this transaction.' :
    positions.length < positionIds.length ? 'Some position accounts could not be resolved in the current chain snapshot.' : null;
  return {type: recorded ? 'recorded-fill' : 'live', transaction, positions, message};
}
