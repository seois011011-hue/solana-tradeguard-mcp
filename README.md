# TradeGuard MCP — Grounded CoinGecko + Solana AI Agent Server

**Grounded Model Context Protocol (MCP) Server (`stdio` JSON-RPC 2.0)**, **Squads/Treasury Policy Guard**, and **Autonomous Quote-Verification Workbench** where every numeric figure returned by the agent carries a verifiable `[sourceUrl @ UTC_timestamp]` citation from live **CoinGecko API** + **Solana Mainnet RPC**.

Built from scratch starting **December 7, 2026** for the **Superteam x CoinGecko: Long Tail Hackathon** (**AI Agents** track).

- **Live Agent Workbench:** https://seois011011-hue.github.io/solana-tradeguard-mcp/
- **HD Walkthrough Video (1080p):** https://youtu.be/jwTVSzgN148 (source: [`demo/tradeguard-demo.mp4`](./demo/tradeguard-demo.mp4) & Release `v1.0.0`)
- **Zero-Dependency MCP Server Entry:** `src/mcp-server.mjs` (`mcp-config.example.json`)

> **Data by CoinGecko API** — Every swap quote verdict, due-diligence memo, move explanation, and treasury valuation cites live [CoinGecko API](https://www.coingecko.com/en/api).

---

## Screenshots

![TradeGuard MCP Swap Quote Guard](./docs/screenshots/01-swap-guard.png)
![TradeGuard MCP Grounded Due Diligence](./docs/screenshots/02-due-diligence.png)
![TradeGuard MCP Squads Treasury Policy Check](./docs/screenshots/03-squads-treasury.png)

---

## MCP Tools Exposed (`src/mcp-server.mjs` & `src/tools.mjs`)

1. **`check_swap_quote`** — Compares a proposed Solana DEX swap quote against live CoinGecko spot prices (`api/v3/simple/price`), GeckoTerminal pool TVL, and Solana Mainnet `getAccountInfo` (`mintAuthority` / `freezeAuthority` checks, handling regulated issuer stablecoins vs unverified SPL mints), returning `ALLOW` / `WARN` / `BLOCK` + exact `deviationBps`.
2. **`due_diligence_memo`** — Generates a citation-backed token due-diligence memo combining CoinGecko spot/24h delta, top Solana DEX pool TVL & 24h volume, and Solana RPC authority + Top-10 holder share (`getTokenSupply` + `getTokenLargestAccounts`).
3. **`why_did_it_move`** — Explains 24h token price moves using CoinGecko 24h delta/volume, top DEX pool buy vs sell tx counts, and 72h 4-hour OHLCV range (`api.geckoterminal.com/api/v2/networks/solana/pools/{pool}/ohlcv/hour`).
4. **`squads_treasury_policy_check`** — Queries live SOL & SPL holdings on any Solana vault/Squads address via `getBalance` + `getTokenAccountsByOwner`, prices assets via CoinGecko, detects single-asset cap or stablecoin runway breaches, and outputs concrete USDC rebalance actions.

---

## How CoinGecko API & Solana Are Used

- **CoinGecko / GeckoTerminal (`src/data-sources.mjs`):** Attaches `{ sourceUrl, fetchedAtUtc, attribution: "Data by CoinGecko API" }` to every `simple/price`, `/tokens/{mint}`, `/pools`, and `/ohlcv/hour` query so agents never hallucinate numbers.
- **Solana Mainnet RPC (`src/data-sources.mjs`):** Executes `getAccountInfo` (`jsonParsed`), `getTokenSupply`, `getTokenLargestAccounts`, `getBalance`, and `getTokenAccountsByOwner` directly against Solana Mainnet-Beta.

---

## Quick Start & MCP Setup

```bash
# 1. Run unit & end-to-end stdio JSON-RPC MCP tests
node --test tests/tradeguard.test.mjs

# 2. Run grounded swap check CLI
node cli/tradeguard.mjs check --in SOL --out USDC --amount 10 --quoted 605

# 3. Inspect a token due diligence memo or autonomous watch tick
node cli/tradeguard.mjs dd --token JUP
node cli/tradeguard.mjs watch
```

Add `mcp-config.example.json` to Claude Desktop / Cursor / Antigravity to connect over `stdio` with zero external npm dependencies. MIT License.
