// Grounded CoinGecko + GeckoTerminal + Solana Mainnet RPC adapter attaching { sourceUrl, fetchedAtUtc } citations to every data fetch.

const CG_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GT_BASE = 'https://api.geckoterminal.com/api/v2';
const DEFAULT_RPC = 'https://api.mainnet-beta.solana.com';
const FALLBACK_RPCS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'];

export const KNOWN_MINTS = {
  SOL: { id: 'solana', symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', decimals: 9 },
  USDC: { id: 'usd-coin', symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6 },
  JUP: { id: 'jupiter-exchange-solana', symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', decimals: 6 },
  BONK: { id: 'bonk', symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', decimals: 5 },
  WIF: { id: 'dogwifcoin', symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', decimals: 6 },
  RAY: { id: 'raydium', symbol: 'RAY', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', decimals: 6 },
  JitoSOL: { id: 'jito-staked-sol', symbol: 'JitoSOL', mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', decimals: 9 },
};

const MINT_TO_META = Object.fromEntries(Object.values(KNOWN_MINTS).map((m) => [m.mint, m]));

export function resolveTokenRef(mintOrSymbol) {
  const raw = String(mintOrSymbol || 'SOL').trim();
  const upper = raw.toUpperCase();
  for (const [k, meta] of Object.entries(KNOWN_MINTS)) {
    if (k.toUpperCase() === upper) return meta;
  }
  if (MINT_TO_META[raw]) return MINT_TO_META[raw];
  return { id: '', symbol: raw.slice(0, 6), mint: raw, decimals: 6 };
}

function buildCgHeaders(opts = {}) {
  const headers = { Accept: 'application/json' };
  const key = opts.apiKey || (typeof process !== 'undefined' ? process.env?.COINGECKO_API_KEY : '');
  const isPro = Boolean(opts.isPro || (typeof process !== 'undefined' && process.env?.COINGECKO_PRO === '1'));
  if (key) headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = key;
  return { headers, base: isPro ? CG_PRO_BASE : CG_BASE };
}

async function fetchJson(url, headers = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCoinGeckoSimplePrices(ids, opts = {}) {
  const { headers, base } = buildCgHeaders(opts);
  const url = `${base}/simple/price?ids=${ids.join(',')}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`;
  const fetchedAtUtc = new Date().toISOString();
  const data = await fetchJson(url, headers);
  return { data, citation: { sourceUrl: url, fetchedAtUtc, attribution: 'Data by CoinGecko API' } };
}

export async function fetchGeckoTerminalTokenAndPools(mint) {
  const tokenUrl = `${GT_BASE}/networks/solana/tokens/${mint}`;
  const poolsUrl = `${GT_BASE}/networks/solana/tokens/${mint}/pools?page=1`;
  const fetchedAtUtc = new Date().toISOString();
  const [tokenJson, poolsJson] = await Promise.all([
    fetchJson(tokenUrl),
    fetchJson(poolsUrl).catch(() => ({ data: [] })),
  ]);
  const topPool = Array.isArray(poolsJson?.data) && poolsJson.data.length > 0 ? poolsJson.data[0] : null;
  let ohlcv = [];
  if (topPool?.attributes?.address) {
    const ohlcvUrl = `${GT_BASE}/networks/solana/pools/${topPool.attributes.address}/ohlcv/hour?aggregate=4&limit=18`;
    const oRes = await fetchJson(ohlcvUrl).catch(() => null);
    ohlcv = oRes?.data?.attributes?.ohlcv_list || [];
  }
  return {
    tokenAttr: tokenJson?.data?.attributes || {},
    pools: poolsJson?.data || [],
    ohlcv,
    citations: [
      { sourceUrl: tokenUrl, fetchedAtUtc, attribution: 'Data by CoinGecko API' },
      { sourceUrl: poolsUrl, fetchedAtUtc, attribution: 'Data by CoinGecko API' },
    ],
  };
}

async function rpcPost(method, params, rpcUrl) {
  const url = rpcUrl || (typeof process !== 'undefined' ? process.env?.SOLANA_RPC_URL : '') || DEFAULT_RPC;
  const list = [url, ...FALLBACK_RPCS.filter((u) => u !== url)];
  let lastErr;
  for (const endpoint of list) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8500);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || 'RPC Error');
      return { result: json.result, endpoint };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Solana RPC unreachable');
}

export async function fetchSolanaMintOnChain(mint, rpcUrl) {
  const fetchedAtUtc = new Date().toISOString();
  if (mint === KNOWN_MINTS.SOL.mint) {
    return {
      mint,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: null,
      citation: { sourceUrl: rpcUrl || DEFAULT_RPC, fetchedAtUtc, method: 'native-sol' },
    };
  }
  const [acc, supply, largest] = await Promise.all([
    rpcPost('getAccountInfo', [mint, { encoding: 'jsonParsed' }], rpcUrl),
    rpcPost('getTokenSupply', [mint], rpcUrl).catch(() => null),
    rpcPost('getTokenLargestAccounts', [mint], rpcUrl).catch(() => null),
  ]);
  const info = acc?.result?.value?.data?.parsed?.info || {};
  const totalUi = Number(supply?.result?.value?.uiAmountString || 0);
  let top10HolderPct = null;
  if (totalUi > 0 && Array.isArray(largest?.result?.value)) {
    const sum = largest.result.value
      .slice(0, 10)
      .reduce((s, x) => s + Number(x.uiAmountString || x.uiAmount || 0), 0);
    top10HolderPct = Math.min(100, (sum / totalUi) * 100);
  }
  return {
    mint,
    mintAuthorityActive: Boolean(info.mintAuthority),
    freezeAuthorityActive: Boolean(info.freezeAuthority),
    decimals: info.decimals ?? null,
    top10HolderPct,
    citation: { sourceUrl: acc.endpoint, fetchedAtUtc, method: 'getAccountInfo+getTokenLargestAccounts' },
  };
}

export async function fetchSolanaVaultHoldings(vaultAddress, rpcUrl) {
  const fetchedAtUtc = new Date().toISOString();
  const [bal, spl] = await Promise.all([
    rpcPost('getBalance', [vaultAddress], rpcUrl),
    rpcPost(
      'getTokenAccountsByOwner',
      [vaultAddress, { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }, { encoding: 'jsonParsed' }],
      rpcUrl,
    ),
  ]);
  const holdings = [
    { symbol: 'SOL', mint: KNOWN_MINTS.SOL.mint, amount: Number(bal?.result?.value || 0) / 1e9 },
  ];
  for (const item of spl?.result?.value || []) {
    const info = item?.account?.data?.parsed?.info;
    const amt = Number(info?.tokenAmount?.uiAmount || 0);
    if (info?.mint && amt > 0) {
      const meta = MINT_TO_META[info.mint];
      holdings.push({
        symbol: meta?.symbol || `${info.mint.slice(0, 4)}...${info.mint.slice(-4)}`,
        mint: info.mint,
        amount: amt,
      });
    }
  }
  return {
    vaultAddress,
    holdings,
    citation: { sourceUrl: bal.endpoint, fetchedAtUtc, method: 'getBalance+getTokenAccountsByOwner' },
  };
}
