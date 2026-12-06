import {
  checkSwapQuote,
  dueDiligenceMemo,
  whyDidItMove,
  squadsTreasuryPolicyCheck,
} from './src/tools.mjs';

let activeTool = 'check_swap_quote';

const CONFIGS = {
  check_swap_quote: [
    { key: 'inputMintOrSymbol', label: 'Input Token / Mint', val: 'SOL' },
    { key: 'outputMintOrSymbol', label: 'Output Token / Mint', val: 'USDC' },
    { key: 'inputAmount', label: 'Input Amount', val: '10' },
    { key: 'quotedOutputAmount', label: 'Proposed Quoted Output', val: '580' },
    { key: 'maxDeviationBps', label: 'Max Deviation (bps)', val: '150' },
  ],
  due_diligence_memo: [
    { key: 'mintOrSymbol', label: 'Solana Token Symbol or Mint', val: 'JUP' },
  ],
  why_did_it_move: [
    { key: 'mintOrSymbol', label: 'Solana Token Symbol or Mint', val: 'SOL' },
  ],
  squads_treasury_policy_check: [
    { key: 'vaultAddress', label: 'Squads / Treasury Public Key', val: '4fYNw3dojWmQ4dXtSGE9epjRGy9pFSx62YypT7avPYvA' },
    { key: 'maxSingleAssetPct', label: 'Max Single Asset %', val: '60' },
    { key: 'minStablecoinPct', label: 'Min Stablecoin Runway %', val: '20' },
  ],
};

const inputsBar = document.getElementById('inputsBar');
const verdictCard = document.getElementById('verdictCard');
const citationsList = document.getElementById('citationsList');
const mcpTrace = document.getElementById('mcpTrace');
const statusText = document.getElementById('statusText');

function renderInputs() {
  inputsBar.innerHTML = '';
  for (const field of CONFIGS[activeTool]) {
    const lbl = document.createElement('label');
    lbl.textContent = field.label;
    const inp = document.createElement('input');
    inp.dataset.key = field.key;
    inp.value = field.val;
    lbl.appendChild(inp);
    inputsBar.appendChild(lbl);
  }
}

async function runActiveTool() {
  const args = {};
  inputsBar.querySelectorAll('input').forEach((inp) => {
    const raw = inp.value.trim();
    args[inp.dataset.key] = raw !== '' && !Number.isNaN(Number(raw)) && !raw.match(/^[1-9A-HJ-NP-Za-km-z]{32,}$/) ? Number(raw) : raw;
  });

  statusText.textContent = `Calling ${activeTool} (live CoinGecko + Solana RPC)...`;
  try {
    let out;
    if (activeTool === 'check_swap_quote') out = await checkSwapQuote(args);
    else if (activeTool === 'due_diligence_memo') out = await dueDiligenceMemo(args);
    else if (activeTool === 'why_did_it_move') out = await whyDidItMove(args);
    else out = await squadsTreasuryPolicyCheck(args);

    if (out.verdict) {
      verdictCard.textContent = `VERDICT: ${out.verdict} (Deviation: ${out.deviationBps} bps)\n${out.reasons.join('\n')}`;
    } else if (out.markdownMemo) {
      verdictCard.textContent = out.markdownMemo;
    } else if (out.summary) {
      verdictCard.textContent = out.summary;
    } else {
      verdictCard.textContent = `POLICY: ${out.policyStatus} | Total: $${out.totalUsd.toFixed(2)} | Stablecoin Runway: ${out.stablePct.toFixed(1)}%\n${(out.breaches || ['All rules passed']).join('\n')}`;
    }

    citationsList.innerHTML = '';
    for (const c of out.citations || []) {
      const li = document.createElement('li');
      li.textContent = `[${c.fetchedAtUtc}] ${c.sourceUrl}`;
      citationsList.appendChild(li);
    }

    const reqEnvelope = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: activeTool, arguments: args } };
    const respEnvelope = { jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] } };
    mcpTrace.textContent = `// REQUEST -> src/mcp-server.mjs (stdio)\n${JSON.stringify(reqEnvelope, null, 2)}\n\n// RESPONSE\n${JSON.stringify(respEnvelope, null, 2)}`;
    statusText.textContent = `Completed ${activeTool} cleanly (Data by CoinGecko API).`;
  } catch (e) {
    verdictCard.textContent = `Error: ${e.message}`;
    statusText.textContent = 'Request failed';
  }
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeTool = btn.dataset.tool;
    renderInputs();
    runActiveTool();
  });
});

document.getElementById('runToolBtn').addEventListener('click', runActiveTool);

renderInputs();
runActiveTool();
