#!/usr/bin/env node
import {
  checkSwapQuote,
  dueDiligenceMemo,
  whyDidItMove,
  squadsTreasuryPolicyCheck,
} from '../src/tools.mjs';

function argVal(flag, defVal) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : defVal;
}

async function main() {
  const cmd = process.argv[2] || 'check';
  let result;
  if (cmd === 'check') {
    result = await checkSwapQuote({
      inputMintOrSymbol: argVal('--in', 'SOL'),
      outputMintOrSymbol: argVal('--out', 'USDC'),
      inputAmount: Number(argVal('--amount', '10')),
      quotedOutputAmount: Number(argVal('--quoted', '580')),
      maxDeviationBps: Number(argVal('--max-bps', '150')),
    });
  } else if (cmd === 'dd') {
    result = await dueDiligenceMemo({ mintOrSymbol: argVal('--token', 'JUP') });
  } else if (cmd === 'move') {
    result = await whyDidItMove({ mintOrSymbol: argVal('--token', 'SOL') });
  } else if (cmd === 'treasury') {
    result = await squadsTreasuryPolicyCheck({
      vaultAddress: argVal('--vault', '4fYNw3dojWmQ4dXtSGE9epjRGy9pFSx62YypT7avPYvA'),
      maxSingleAssetPct: Number(argVal('--max-pct', '60')),
      minStablecoinPct: Number(argVal('--min-stable', '20')),
    });
  } else if (cmd === 'watch') {
    const tokens = ['SOL', 'JUP', 'BONK'];
    const ticks = [];
    for (const t of tokens) {
      ticks.push(await whyDidItMove({ mintOrSymbol: t }));
    }
    result = { mode: 'autonomous-policy-watch', attribution: 'Data by CoinGecko API', checkedAtUtc: new Date().toISOString(), ticks };
  } else {
    console.error('Usage: node cli/tradeguard.mjs [check|dd|move|treasury|watch] ...');
    process.exit(1);
  }
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
