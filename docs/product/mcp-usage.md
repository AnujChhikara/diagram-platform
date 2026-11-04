# dg cloud MCP endpoint: normal traffic model

The remote MCP endpoint (`/mcp`) is **stateless by design**. There are no sessions, no `Mcp-Session-Id` headers and no standing SSE streams. Every client request is one HTTP POST carrying a JSON-RPC message; responses are `application/json` (the transport is created per request with `sessionIdGenerator: undefined` and `enableJsonResponse: true`, and the server is closed when the response is done).

`GET` and `DELETE` on `/mcp` are rejected with **405**, a JSON-RPC error body (`-32000`, `id: null`), `Content-Type: application/json` and `Allow: POST`, before any server or transport is constructed. This matches the official stateless Streamable HTTP server contract. Official SDK v1 clients still send one GET probe when they connect; the 405 answer tells them to stop — no background stream is kept open and no reconnect attempts are scheduled — rather than letting the probe turn into an endless reconnect loop.

## Why this changed

Previously every method — including `GET` — went through a fresh stateless transport and `server.close()` ran in a `finally` block, so the `GET` opened an SSE response and closed it immediately (clean EOF). The official TypeScript Streamable HTTP client treats a clean EOF as reconnectable and retried roughly once per second, resetting its retry count each time. Production on 2026-11-03 saw approximately 113,835 requests, most of them `GET /mcp` from Claude Desktop and the Claude CLI, consistent with the reconnect loop reproduced locally. Auth, account rate limits, body limits, ACL checks and JSON POST handling were never bypassed by the loop — each reconnect still paid a bearer-token lookup and rate-limit check, so it consumed provider request allowance and database operations (actual paid billing is not confirmed).

## What was measured vs estimated

Measured in `apps/cloud/test/mcp-transport.test.ts` (Miniflare D1/R2 fixture, synthetic bearer tokens, real installed MCP client with an instrumented fetch routed through the real handler and worker; engine module mocked as in the existing transport tests — no raster work is measured here):

- Equal 5-second idle windows, real client. Pre-fix lifecycle reproduced by a fixture wrapper: **5 idle GETs in 5 s** (≈1/s), each costing **1 D1 token lookup** (5 prepares), 6 total GETs. Fixed handler: **0 idle GETs/POSTs**, 0 D1 prepares, 1 total GET (the client probe).
- With fake timers advanced **10 minutes** after connect, the fixed handler served **0** additional requests and **0** additional D1 prepares.
- Tool workflow through the real client: `validate_diagram`, `write_diagram` (create), `read_diagram`, `delete_diagram` all succeed; bob's token cannot list or read alice's diagram.
- Counts are logged by the tests as `MCP_TRANSPORT_REPORT {...}` lines (connection setup, per-method POST counts, idle counts, D1 prepare/batch counts, status codes). These come from test instrumentation only — **no production telemetry was added**.

Independent manager verification (not part of this change's tests): 1,727 tests passed, 23 skipped. With the real SDK and an equal 15-second idle window, the repro showed **14 idle GETs before the fix, 0 after**. A five-tool workflow (validate/render/write/read/delete) using the real WASM raster path made **9 requests** and produced a **9,506-byte PNG**. These are local Node elapsed measurements from a test harness, not Cloudflare CPU timings; queue jobs were not drained.

Estimated, not measured: the Cloudflare CPU/request-allowance savings from removing the loop. The ratio is roughly one full request-plus-token-lookup per idle GET, but per-request CPU time on production has not been profiled; do not quote a cost figure from this document. The 2026-11-03 request count is production evidence of volume, not of per-request cost.

## What did not change

- Auth (bearer token required, 401 otherwise), account ACL, quota/daily allowance, account and write rate limits, body-size limits, revision-conflict semantics, idempotency keys, and all tool behavior are unchanged.
- The 405 for non-POST is returned **after** bearer-token auth and the account rate-limit check (so unauthorized probes still get 401 and existing auth/rate work still runs) and **before** any server/transport setup (so no per-probe server or transport construction happens). The response is a fixed JSON-RPC error; it exposes no account or diagram data.
- Malformed JSON POST bodies get a JSON-RPC `-32700` parse error; unsupported JSON-RPC methods get `-32601`. Limits are not weakened.
- No SDK upgrade and no new dependencies.

## Known follow-ups (not in this slice)

- A known follow-up is duplicate compile/layout work in the raster/render path; identifying and removing it is a separate task. It is **not** addressed here.
- Raster rendering, caches, queues and WASM were not touched; no claims are made about their cost from this change.
- If Claude Desktop or other clients are still observed polling after deploy, gather per-endpoint counts from existing logs before adding any new instrumentation.
