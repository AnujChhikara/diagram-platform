#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";

const ALLOWED_HOSTS = new Set(["localhost", "diagrams.madebetter.dev"]);
const MAX_REQUESTS = 8;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_SLEEP_MS = 250;
const SELECTED_HEADERS = [
  "content-type",
  "content-length",
  "cache-control",
  "cf-ray",
  "server-timing",
  "x-request-id",
  "retry-after",
];

function usage() {
  return [
    "Usage: node scripts/profile-worker-render.mjs [--dry-run] [--url URL] [--repeat N] [--timeout-ms MS] [--sleep-ms MS]",
    "Default mode is dry-run unless --url is provided.",
    "Allowed --url hosts: localhost, diagrams.madebetter.dev",
  ].join("\n");
}

function parseArgs(argv) {
  const options = { dryRun: false, url: null, repeat: 1, timeoutMs: DEFAULT_TIMEOUT_MS, sleepMs: DEFAULT_SLEEP_MS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--url") options.url = argv[++i];
    else if (arg === "--repeat") options.repeat = Number(argv[++i]);
    else if (arg === "--timeout-ms") options.timeoutMs = Number(argv[++i]);
    else if (arg === "--sleep-ms") options.sleepMs = Number(argv[++i]);
    else if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (!Number.isInteger(options.repeat) || options.repeat < 1) throw new Error("--repeat must be a positive integer");
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 100) throw new Error("--timeout-ms must be at least 100");
  if (!Number.isFinite(options.sleepMs) || options.sleepMs < 0) throw new Error("--sleep-ms must be non-negative");
  return options;
}

function makeNodeLines(count, prefix) {
  return Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(3, "0")} "Node ${i}"`).join("\n");
}

function makeRelationLines(count, nodeCount) {
  const lines = [];
  for (let i = 0; i < count; i++) {
    const from = `n${String(i % nodeCount).padStart(3, "0")}`;
    const to = `n${String((i * 7 + 13) % nodeCount).padStart(3, "0")}`;
    lines.push(`${from} -> ${to} "r${i}"`);
  }
  return lines.join("\n");
}

function payloads() {
  const tinyDsl = 'model "Tiny probe"\nservice a "A"\nservice b "B"\na -> b "uses"\n';
  const hundredNodes = 100;
  const hundredTwentyRelations = 120;
  const largeDsl = [
    'model "Render probe 100 nodes / 120 relations"',
    makeNodeLines(hundredNodes, "service n"),
    makeRelationLines(hundredTwentyRelations, hundredNodes),
    "",
  ].join("\n");
  const fieldLabelDsl = [
    'er "Field and label budget probe"',
    'table wide "A deliberately long table label used for label-budget observation" {',
    ...Array.from({ length: 24 }, (_, i) => `  field_${i} text ${i === 0 ? "pk" : ""} "A deliberately long field label used for field-budget observation ${i}"`.trim()),
    "}",
    "",
  ].join("\n");
  return [
    { name: "tiny-valid-dsl", dsl: tinyDsl, nodes: 2, relations: 1 },
    { name: "nodes-100-relations-120", dsl: largeDsl, nodes: hundredNodes, relations: hundredTwentyRelations },
    { name: "field-label-budget", dsl: fieldLabelDsl, nodes: 1, relations: 0, fields: 24 },
  ];
}

function toRenderBody(dsl) {
  return {
    files: { "probe.dg": dsl },
    entry: "probe.dg",
    theme: "light",
    background: true,
    source: false,
    fonts: false,
  };
}

function utcNow() {
  return new Date().toISOString();
}

function selectedHeaders(response) {
  const result = {};
  for (const name of SELECTED_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) result[name] = value;
  }
  return result;
}

async function runRequest(endpoint, payload, timeoutMs) {
  const nonce = `probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const url = new URL(endpoint);
  url.searchParams.set("probe", nonce);
  const body = toRenderBody(payload.dsl);
  const requestBody = JSON.stringify(body);
  const startedAt = utcNow();
  const startMs = Date.now();
  let status = null;
  let responseBytes = null;
  let headers = {};
  let resourceError = null;
  let responseOk = false;
  let renderOk = false;
  let diagnosticCount = null;
  let svgBytes = null;
  let edgeErrorTitle = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("hard timeout")), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: requestBody,
        credentials: "omit",
        signal: controller.signal,
      });
      status = response.status;
      responseOk = response.ok;
      headers = selectedHeaders(response);
      const text = await response.text();
      responseBytes = Buffer.byteLength(text, "utf8");
      if (response.ok) {
        const result = JSON.parse(text);
        renderOk = result.ok === true && typeof result.svg === "string" && result.svg.includes("<svg");
        diagnosticCount = Array.isArray(result.diagnostics) ? result.diagnostics.length : null;
        svgBytes = typeof result.svg === "string" ? Buffer.byteLength(result.svg, "utf8") : null;
      } else if (headers["content-type"]?.includes("text/html")) {
        edgeErrorTitle = text.match(/<title>([^<]{1,120})<\/title>/i)?.[1] ?? null;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    resourceError = { name: error?.name ?? "Error", message: String(error?.message ?? error) };
  }
  const endMs = Date.now();
  const endedAt = utcNow();
  return {
    payload: payload.name,
    nonceQueryTag: nonce,
    endpoint: url.toString(),
    startedAtUtc: startedAt,
    endedAtUtc: endedAt,
    wallLatencyMs: endMs - startMs,
    status,
    responseOk,
    renderOk,
    diagnosticCount,
    svgBytes,
    edgeErrorTitle,
    requestBytes: Buffer.byteLength(requestBody, "utf8"),
    responseBytes,
    selectedHeaders: headers,
    resourceError,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const allPayloads = payloads();
  const dryRun = options.dryRun || !options.url;
  if (options.url) {
    const parsed = new URL(options.url);
    if (!ALLOWED_HOSTS.has(parsed.hostname)) {
      throw new Error(`URL host is not allowed: ${parsed.hostname}; allowed hosts are ${[...ALLOWED_HOSTS].join(", ")}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("URL must use http or https");
  }
  const endpoint = options.url ? new URL("/api/render", options.url).toString() : "http://localhost/api/render (dry-run only)";

  if (dryRun) {
    console.log(JSON.stringify({
      mode: "dry-run",
      note: "No network requests were made. Worker CPU, memory, and render time are not measured by this client probe; only planned request sizes are shown.",
      allowedHosts: [...ALLOWED_HOSTS],
      endpoint,
      timeoutMs: options.timeoutMs,
      sleepMs: options.sleepMs,
      repeat: options.repeat,
      maxRequests: MAX_REQUESTS,
      payloads: allPayloads.map((payload) => ({
        name: payload.name,
        nodes: payload.nodes,
        relations: payload.relations,
        fields: payload.fields ?? 0,
        requestBytes: Buffer.byteLength(JSON.stringify(toRenderBody(payload.dsl)), "utf8"),
      })),
    }, null, 2));
    return;
  }

  const results = [];
  let stoppedBy429 = false;
  let requestCount = 0;
  outer: for (let repeatIndex = 0; repeatIndex < options.repeat; repeatIndex++) {
    for (const payload of allPayloads) {
      if (requestCount >= MAX_REQUESTS) break outer;
      if (stoppedBy429) break outer;
      const result = await runRequest(endpoint, payload, options.timeoutMs);
      results.push({ repeat: repeatIndex + 1, ...result });
      requestCount++;
      if (result.status === 429) stoppedBy429 = true;
      if (requestCount < MAX_REQUESTS && !stoppedBy429) await delay(options.sleepMs);
    }
  }

  console.log(JSON.stringify({
    mode: "live",
    endpointBase: options.url,
    note: "Client wall latency and byte counts only. Worker CPU time and peak memory are not observable from the browser/client; use Cloudflare invocation metrics keyed by nonceQueryTag. No cookies or user diagrams were sent.",
    stoppedBy429,
    requestCount,
    maxRequests: MAX_REQUESTS,
    results,
  }, null, 2));
  if (results.some((result) => !result.renderOk)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(JSON.stringify({ error: String(error?.message ?? error) }));
  process.exitCode = 1;
});
