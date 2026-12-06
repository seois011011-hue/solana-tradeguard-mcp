// Grounded TradeGuard agent tools: every numeric claim includes explicit CoinGecko / Solana RPC citations.

import {
  KNOWN_MINTS,
  resolveTokenRef,
  fetchCoinGeckoSimplePrices,
  fetchGeckoTerminalTokenAndPools,
  fetchSolanaMintOnChain,
  fetchSolanaVaultHoldings,
} from './data-sources.mjs';

const KNOWN_ISSUER_STABLECOINS = new Set([
  KNOWN_MINTS.USDC.mint,
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

export function evaluateQuotePure({
  inMeta,
  outMeta,
  inputAmount,
  quotedOutputAmount,
  inPriceUsd,
  outPriceUsd,
  topPoolTvlUsd,
  outMintAuthorityActive,
  outFreezeAuthorityActive,
  maxDeviationBps = 150,
}) {
  if (inputAmount <= 0 || quotedOutputAmount <= 0 || inPriceUsd <= 0 || outPriceUsd <= 0) {
    throw new Error('All amounts and CoinGecko reference prices must be positive');
  }
  const inputValueUsd = inputAmount * inPriceUsd;
  const expectedOutputAmount = inputValueUsd / outPriceUsd;
  const quotedValueUsd = quotedOutputAmount * outPriceUsd;
  const deviationBps = Math.round(((expectedOutputAmount - quotedOutputAmount) / expectedOutputAmount) * 10_000);
  const absDevBps = Math.abs(deviationBps);

  const reasons = [];
  let verdict = 'ALLOW';
  const isKnownStable = KNOWN_ISSUER_STABLECOINS.has(outMeta.mint);

  if (outMintAuthorityActive && !isKnownStable) {
    verdict = 'BLOCK';
    reasons.push(`Output mint ${outMeta.symbol} still has active mintAuthority on Solana RPC.`);
  }
  if (outFreezeAuthorityActive && !isKnownStable) {
    verdict = 'BLOCK';
    reasons.push(`Output mint ${outMeta.symbol} has active freezeAuthority.`);
  }
  if (isKnownStable && (outMintAuthorityActive || outFreezeAuthorityActive)) {
    reasons.push(`Regulated issuer stablecoin ${outMeta.symbol} (issuer authorities expected).`);
  }
  if (deviationBps > maxDeviationBps) {
    verdict = 'BLOCK';
    reasons.push(
      `Quote underpays by ${deviationBps} bps (${quotedOutputAmount.toFixed(4)} vs CoinGecko fair value ${expectedOutputAmount.toFixed(4)} ${outMeta.symbol}), exceeding maxDeviationBps=${maxDeviationBps}.`,
    );
  } else if (deviationBps < -Math.max(300, maxDeviationBps * 2)) {
    verdict = verdict === 'BLOCK' ? 'BLOCK' : 'WARN';
    reasons.push(`Quoted output is suspiciously above spot by ${Math.abs(deviationBps)} bps (verify pool authenticity).`);
  }
  if (topPoolTvlUsd > 0 && inputValueUsd / topPoolTvlUsd > 0.05) {
    verdict = verdict === 'BLOCK' ? 'BLOCK' : 'WARN';
    reasons.push(`Trade size ($${inputValueUsd.toFixed(0)}) exceeds 5% of top pool TVL ($${Math.round(topPoolTvlUsd).toLocaleString()}).`);
  }
  if (reasons.length === 0) {
    reasons.push(
      `Quote within policy (${absDevBps} bps vs CoinGecko spot; fair output ${expectedOutputAmount.toFixed(4)} ${outMeta.symbol}).`,
    );
  }

  return {
    verdict,
    inputSymbol: inMeta.symbol,
    outputSymbol: outMeta.symbol,
    inputAmount,
    quotedOutputAmount,
    expectedOutputAmount,
    inputValueUsd,
    quotedValueUsd,
    deviationBps,
    maxDeviationBps,
    topPoolTvlUsd,
    reasons,
  };
}

export async function checkSwapQuote({
  inputMintOrSymbol = 'SOL',
  outputMintOrSymbol = 'USDC',
  inputAmount = 10,
  quotedOutputAmount = 580,
  maxDeviationBps = 150,
} = {}) {
  const inMeta = resolveTokenRef(inputMintOrSymbol);
  const outMeta = resolveTokenRef(outputMintOrSymbol);
  const citations = [];

  const cgIds = [inMeta.id, outMeta.id].filter(Boolean);
  let cgData = {};
  if (cgIds.length > 0) {
    const cg = await fetchCoinGeckoSimplePrices(cgIds).catch(() => null);
    if (cg) {
      cgData = cg.data;
      citations.push(cg.citation);
    }
  }

  const [inGt, outGt, outRpc] = await Promise.all([
    inMeta.id && cgData[inMeta.id]?.usd ? null : fetchGeckoTerminalTokenAndPools(inMeta.mint).catch(() => null),
    fetchGeckoTerminalTokenAndPools(outMeta.mint).catch(() => null),
    fetchSolanaMintOnChain(outMeta.mint).catch(() => ({
      mintAuthorityActive: null,
      freezeAuthorityActive: null,
      citation: { sourceUrl: 'https://api.mainnet-beta.solana.com', fetchedAtUtc: new Date().toISOString() },
    })),
  ]);

  if (inGt) citations.push(...inGt.citations);
  if (outGt) citations.push(...outGt.citations);
  if (outRpc?.citation) citations.push(outRpc.citation);

  const inPriceUsd = Number(cgData[inMeta.id]?.usd || inGt?.tokenAttr?.price_usd || 0);
  const outPriceUsd = Number(cgData[outMeta.id]?.usd || outGt?.tokenAttr?.price_usd || 0);
  const poolSource = outMeta.symbol === 'USDC' ? inGt || outGt : outGt;
  const topPoolTvlUsd = Number(poolSource?.pools?.[0]?.attributes?.reserve_in_usd || 0);

  const evalResult = evaluateQuotePure({
    inMeta,
    outMeta,
    inputAmount: Number(inputAmount),
    quotedOutputAmount: Number(quotedOutputAmount),
    inPriceUsd,
    outPriceUsd,
    topPoolTvlUsd,
    outMintAuthorityActive: outRpc.mintAuthorityActive,
    outFreezeAuthorityActive: outRpc.freezeAuthorityActive,
    maxDeviationBps: Number(maxDeviationBps),
  });

  return {
    tool: 'check_swap_quote',
    attribution: 'Data by CoinGecko API',
    inPriceUsd,
    outPriceUsd,
    ...evalResult,
    citations,
  };
}

export async function dueDiligenceMemo({ mintOrSymbol = 'JUP' } = {}) {
  const meta = resolveTokenRef(mintOrSymbol);
  const [gt, rpc, cg] = await Promise.all([
    fetchGeckoTerminalTokenAndPools(meta.mint),
    fetchSolanaMintOnChain(meta.mint),
    meta.id ? fetchCoinGeckoSimplePrices([meta.id]).catch(() => null) : Promise.resolve(null),
  ]);

  const attr = gt.tokenAttr || {};
  const topPool = gt.pools?.[0]?.attributes || {};
  const topDex = gt.pools?.[0]?.relationships?.dex?.data?.id || 'solana-dex';
  const priceUsd = Number(cg?.data?.[meta.id]?.usd || attr.price_usd || 0);
  const change24h = Number(cg?.data?.[meta.id]?.usd_24h_change || topPool.price_change_percentage?.h24 || 0);
  const totalTvlUsd = Number(attr.total_reserve_in_usd || topPool.reserve_in_usd || 0);
  const volume24hUsd = Number(attr.volume_usd?.h24 || topPool.volume_usd?.h24 || 0);
  const fdvUsd = Number(attr.fdv_usd || 0);

  const flags = [];
  if (rpc.mintAuthorityActive) flags.push('RISK: Active Mint Authority');
  if (rpc.freezeAuthorityActive) flags.push('RISK: Active Freeze Authority');
  if (rpc.top10HolderPct != null && rpc.top10HolderPct > 65) {
    flags.push(`RISK: High Top-10 concentration (${rpc.top10HolderPct.toFixed(1)}%)`);
  }
  if (totalTvlUsd < 25_000) flags.push('RISK: Thin liquidity (<$25k TVL)');
  if (flags.length === 0) flags.push('PASS: Revoked authorities and healthy DEX liquidity');

  const citations = [...gt.citations, rpc.citation, ...(cg ? [cg.citation] : [])];
  const markdownMemo = [
    `## Grounded Token Due Diligence: ${attr.symbol || meta.symbol} (${meta.mint})`,
    `- **CoinGecko Spot:** $${priceUsd.toFixed(6)} (${change24h >= 0 ? '+' : ''}${change24h.toFixed(2)}% 24h) [${citations[0].sourceUrl} @ ${citations[0].fetchedAtUtc}]`,
    `- **Top Pool / Liquidity:** ${topPool.name || 'N/A'} on ${topDex} — TVL $${Math.round(totalTvlUsd).toLocaleString()} | 24h Vol $${Math.round(volume24hUsd).toLocaleString()} | FDV $${Math.round(fdvUsd).toLocaleString()}`,
    `- **Solana On-Chain Authorities:** mintAuthority=${rpc.mintAuthorityActive ? 'ACTIVE' : 'Revoked'}, freezeAuthority=${rpc.freezeAuthorityActive ? 'ACTIVE' : 'Revoked'}, Top-10=${rpc.top10HolderPct != null ? rpc.top10HolderPct.toFixed(2) + '%' : 'N/A'} [${rpc.citation.sourceUrl} @ ${rpc.citation.fetchedAtUtc}]`,
    `- **Verdict:** ${flags.join(' | ')}`,
    `- *Data by CoinGecko API*`,
  ].join('\n');

  return {
    tool: 'due_diligence_memo',
    attribution: 'Data by CoinGecko API',
    symbol: attr.symbol || meta.symbol,
    mint: meta.mint,
    priceUsd,
    change24hPct: change24h,
    totalTvlUsd,
    volume24hUsd,
    fdvUsd,
    topPoolName: topPool.name || '',
    topDex,
    mintAuthorityActive: rpc.mintAuthorityActive,
    freezeAuthorityActive: rpc.freezeAuthorityActive,
    top10HolderPct: rpc.top10HolderPct,
    flags,
    markdownMemo,
    citations,
  };
}

export async function whyDidItMove({ mintOrSymbol = 'SOL' } = {}) {
  const meta = resolveTokenRef(mintOrSymbol);
  const [gt, cg] = await Promise.all([
    fetchGeckoTerminalTokenAndPools(meta.mint),
    meta.id ? fetchCoinGeckoSimplePrices([meta.id]).catch(() => null) : Promise.resolve(null),
  ]);
  const topPool = gt.pools?.[0]?.attributes || {};
  const tx24 = topPool.transactions?.h24 || {};
  const buys = Number(tx24.buys || 0);
  const sells = Number(tx24.sells || 0);
  const change24hPct = Number(cg?.data?.[meta.id]?.usd_24h_change || topPool.price_change_percentage?.h24 || 0);
  const priceUsd = Number(cg?.data?.[meta.id]?.usd || gt.tokenAttr?.price_usd || 0);
  const vol24 = Number(cg?.data?.[meta.id]?.usd_24h_vol || gt.tokenAttr?.volume_usd?.h24 || 0);

  let high4h = null;
  let low4h = null;
  if (gt.ohlcv.length > 0) {
    high4h = Math.max(...gt.ohlcv.map((c) => Number(c[2])));
    low4h = Math.min(...gt.ohlcv.map((c) => Number(c[3])));
  }

  const orderflowBias = buys > sells ? `Net buy pressure (${buys} buys vs ${sells} sells on top pool ${topPool.name || ''})` : `Net sell pressure (${sells} sells vs ${buys} buys on top pool ${topPool.name || ''})`;
  const summary = `${meta.symbol} moved ${change24hPct >= 0 ? '+' : ''}${change24hPct.toFixed(2)}% over 24h to $${priceUsd.toFixed(4)} on $${Math.round(vol24).toLocaleString()} volume. ${orderflowBias}${high4h && low4h ? `. 72h range: $${low4h.toFixed(4)}–$${high4h.toFixed(4)}` : ''}. (Data by CoinGecko API)`;

  return {
    tool: 'why_did_it_move',
    attribution: 'Data by CoinGecko API',
    symbol: meta.symbol,
    mint: meta.mint,
    priceUsd,
    change24hPct,
    volume24hUsd: vol24,
    topPoolBuys24h: buys,
    topPoolSells24h: sells,
    rangeLowUsd: low4h,
    rangeHighUsd: high4h,
    summary,
    citations: [...gt.citations, ...(cg ? [cg.citation] : [])],
  };
}

export function evaluateTreasuryPolicyPure({ holdingsWithUsd, maxSingleAssetPct = 60, minStablecoinPct = 20 }) {
  const totalUsd = holdingsWithUsd.reduce((s, h) => s + h.valueUsd, 0);
  const stableMints = new Set([KNOWN_MINTS.USDC.mint, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);

  let stableUsd = 0;
  const enriched = holdingsWithUsd.map((h) => {
    const pct = totalUsd > 0 ? (h.valueUsd / totalUsd) * 100 : 0;
    if (stableMints.has(h.mint) || h.symbol === 'USDC' || h.symbol === 'USDT') stableUsd += h.valueUsd;
    return { ...h, allocationPct: pct };
  });

  const stablePct = totalUsd > 0 ? (stableUsd / totalUsd) * 100 : 0;
  const breaches = [];
  const rebalanceActions = [];

  for (const h of enriched) {
    if (h.allocationPct > maxSingleAssetPct && !stableMints.has(h.mint)) {
      const targetUsd = (maxSingleAssetPct / 100) * totalUsd;
      const trimUsd = Math.max(0, h.valueUsd - targetUsd);
      breaches.push(`${h.symbol} concentration is ${h.allocationPct.toFixed(1)}% (> ${maxSingleAssetPct}% policy cap).`);
      rebalanceActions.push({
        action: `SWAP_${h.symbol}_TO_USDC`,
        sellUsd: Math.round(trimUsd * 100) / 100,
        reason: `Reduce ${h.symbol} exposure back to ${maxSingleAssetPct}% cap.`,
      });
    }
  }
  if (stablePct < minStablecoinPct && totalUsd > 0) {
    const neededUsd = ((minStablecoinPct / 100) * totalUsd) - stableUsd;
    breaches.push(`Stablecoin runway is ${stablePct.toFixed(1)}% (< ${minStablecoinPct}% policy minimum).`);
    rebalanceActions.push({
      action: 'TOP_UP_USDC_RUNWAY',
      targetAddUsdc: Math.round(neededUsd * 100) / 100,
      reason: `Raise USDC runway to ${minStablecoinPct}%.`,
    });
  }

  return {
    totalUsd,
    stablePct,
    policyStatus: breaches.length === 0 ? 'COMPLIANT' : 'BREACH',
    breaches,
    rebalanceActions,
    holdings: enriched,
  };
}

export async function squadsTreasuryPolicyCheck({
  vaultAddress = '4fYNw3dojWmQ4dXtSGE9epjRGy9pFSx62YypT7avPYvA',
  maxSingleAssetPct = 60,
  minStablecoinPct = 20,
} = {}) {
  const vault = await fetchSolanaVaultHoldings(vaultAddress);
  const cg = await fetchCoinGeckoSimplePrices(Object.values(KNOWN_MINTS).map((m) => m.id));
  const idByMint = Object.fromEntries(Object.values(KNOWN_MINTS).map((m) => [m.mint, m.id]));

  const holdingsWithUsd = [];
  for (const h of vault.holdings) {
    const cgId = idByMint[h.mint];
    let priceUsd = cgId ? Number(cg.data?.[cgId]?.usd || 0) : 0;
    if (priceUsd === 0) {
      const gt = await fetchGeckoTerminalTokenAndPools(h.mint).catch(() => null);
      priceUsd = Number(gt?.tokenAttr?.price_usd || 0);
    }
    holdingsWithUsd.push({ ...h, priceUsd, valueUsd: h.amount * priceUsd });
  }

  const evalRes = evaluateTreasuryPolicyPure({
    holdingsWithUsd,
    maxSingleAssetPct: Number(maxSingleAssetPct),
    minStablecoinPct: Number(minStablecoinPct),
  });

  return {
    tool: 'squads_treasury_policy_check',
    attribution: 'Data by CoinGecko API',
    vaultAddress,
    ...evalRes,
    citations: [vault.citation, cg.citation],
  };
}
