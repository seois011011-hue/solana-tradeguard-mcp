import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { evaluateQuotePure, evaluateTreasuryPolicyPure } from '../src/tools.mjs';
import { KNOWN_MINTS } from '../src/data-sources.mjs';

test('evaluateQuotePure ALLOWs fair quote and BLOCKs excessive slippage or freezeAuthority', () => {
  const ok = evaluateQuotePure({
    inMeta: KNOWN_MINTS.SOL,
    outMeta: KNOWN_MINTS.USDC,
    inputAmount: 10,
    quotedOutputAmount: 604.0,
    inPriceUsd: 60.53,
    outPriceUsd: 1.0,
    topPoolTvlUsd: 10_000_000,
    outMintAuthorityActive: false,
    outFreezeAuthorityActive: false,
    maxDeviationBps: 150,
  });
  assert.equal(ok.verdict, 'ALLOW');
  assert.ok(Math.abs(ok.deviationBps) < 50);

  const blocked = evaluateQuotePure({
    inMeta: KNOWN_MINTS.SOL,
    outMeta: KNOWN_MINTS.USDC,
    inputAmount: 10,
    quotedOutputAmount: 520.0,
    inPriceUsd: 60.53,
    outPriceUsd: 1.0,
    topPoolTvlUsd: 10_000_000,
    outMintAuthorityActive: false,
    outFreezeAuthorityActive: false,
    maxDeviationBps: 150,
  });
  assert.equal(blocked.verdict, 'BLOCK');
  assert.ok(blocked.deviationBps > 150);

  const frozen = evaluateQuotePure({
    inMeta: KNOWN_MINTS.SOL,
    outMeta: KNOWN_MINTS.JUP,
    inputAmount: 10,
    quotedOutputAmount: 4100,
    inPriceUsd: 60.53,
    outPriceUsd: 0.145,
    topPoolTvlUsd: 5_000_000,
    outMintAuthorityActive: false,
    outFreezeAuthorityActive: true,
    maxDeviationBps: 150,
  });
  assert.equal(frozen.verdict, 'BLOCK');
});

test('evaluateTreasuryPolicyPure detects concentration breach and low stablecoin runway', () => {
  const res = evaluateTreasuryPolicyPure({
    holdingsWithUsd: [
      { symbol: 'SOL', mint: KNOWN_MINTS.SOL.mint, amount: 100, priceUsd: 60, valueUsd: 6000 },
      { symbol: 'USDC', mint: KNOWN_MINTS.USDC.mint, amount: 500, priceUsd: 1, valueUsd: 500 },
    ],
    maxSingleAssetPct: 60,
    minStablecoinPct: 20,
  });
  assert.equal(res.policyStatus, 'BREACH');
  assert.equal(res.breaches.length, 2);
  assert.equal(res.rebalanceActions.length, 2);
});

test('MCP stdio server responds cleanly to initialize and tools/list over JSON-RPC 2.0', async () => {
  const child = spawn(process.execPath, ['src/mcp-server.mjs'], {
    cwd: process.cwd(),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const responses = [];
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    const parts = buf.split('\n');
    buf = parts.pop() || '';
    for (const p of parts) {
      if (p.trim()) responses.push(JSON.parse(p));
    }
  });

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');

  await new Promise((r) => setTimeout(r, 350));
  child.kill();

  assert.equal(responses.length, 2);
  assert.equal(responses[0].result.serverInfo.name, 'tradeguard-mcp');
  assert.equal(responses[1].result.tools.length, 4);
  assert.equal(responses[1].result.tools[0].name, 'check_swap_quote');
});
