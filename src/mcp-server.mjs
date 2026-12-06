#!/usr/bin/env node
import readline from 'node:readline';
import {
  checkSwapQuote,
  dueDiligenceMemo,
  whyDidItMove,
  squadsTreasuryPolicyCheck,
} from './tools.mjs';

const TOOLS = [
  {
    name: 'check_swap_quote',
    description: 'Compare a proposed Solana swap quote against live CoinGecko spot prices, DEX pool TVL, and SPL mint/freeze authorities.',
    inputSchema: {
      type: 'object',
      properties: {
        inputMintOrSymbol: { type: 'string', description: 'e.g. SOL or mint address' },
        outputMintOrSymbol: { type: 'string', description: 'e.g. USDC or mint address' },
        inputAmount: { type: 'number' },
        quotedOutputAmount: { type: 'number' },
        maxDeviationBps: { type: 'number', default: 150 },
      },
      required: ['inputMintOrSymbol', 'outputMintOrSymbol', 'inputAmount', 'quotedOutputAmount'],
    },
  },
  {
    name: 'due_diligence_memo',
    description: 'Generate a grounded token research memo citing live CoinGecko prices, GeckoTerminal pools, and Solana RPC authorities.',
    inputSchema: {
      type: 'object',
      properties: { mintOrSymbol: { type: 'string' } },
      required: ['mintOrSymbol'],
    },
  },
  {
    name: 'why_did_it_move',
    description: 'Explain 24h token price moves using CoinGecko 24h delta/volume and top Solana DEX pool buy/sell orderflow.',
    inputSchema: {
      type: 'object',
      properties: { mintOrSymbol: { type: 'string' } },
      required: ['mintOrSymbol'],
    },
  },
  {
    name: 'squads_treasury_policy_check',
    description: 'Audit live Solana vault/Squads holdings via RPC + CoinGecko valuations and emit rebalance policy actions.',
    inputSchema: {
      type: 'object',
      properties: {
        vaultAddress: { type: 'string' },
        maxSingleAssetPct: { type: 'number', default: 60 },
        minStablecoinPct: { type: 'number', default: 20 },
      },
      required: ['vaultAddress'],
    },
  },
];

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

async function handleRequest(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'tradeguard-mcp', version: '1.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    let output;
    if (name === 'check_swap_quote') output = await checkSwapQuote(args);
    else if (name === 'due_diligence_memo') output = await dueDiligenceMemo(args);
    else if (name === 'why_did_it_move') output = await whyDidItMove(args);
    else if (name === 'squads_treasury_policy_check') output = await squadsTreasuryPolicyCheck(args);
    else {
      return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } });
    }
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        isError: false,
      },
    });
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    await handleRequest(msg);
  } catch (err) {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } });
  }
});
