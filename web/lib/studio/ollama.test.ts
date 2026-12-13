import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

import { OLLAMA_TAG_TIMEOUT_MS, probeOllama as probeLocalOllama } from "./local/ollama";
import { OLLAMA_PROBE_TIMEOUT_MS, probeOllama } from "./ollama";

function listen(server: http.Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

test("cold Ollama /api/tags slower than the old 2s timeout is detected on the first probe", async (t) => {
  assert.ok(OLLAMA_PROBE_TIMEOUT_MS >= 8000);
  assert.ok(OLLAMA_TAG_TIMEOUT_MS >= 8000);
  let hits = 0;
  const server = http.createServer((_req, res) => {
    hits += 1;
    setTimeout(() => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "cold:latest" }] }));
    }, 2500);
  });
  t.after(() => new Promise((resolve) => server.close(() => resolve(undefined))));
  const baseUrl = await listen(server);
  const first = await probeOllama(baseUrl);
  assert.equal(first.available, true);
  assert.deepEqual(first.models, ["cold:latest"]);
  assert.match(first.detail, /cold:latest/);
  assert.equal(hits, 1);
});

test("cold Ollama socket reset is retried inside the first probe", async (t) => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (hits === 1) {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ models: [{ name: "warm:latest" }] }));
  });
  server.on("clientError", () => undefined);
  t.after(() => new Promise((resolve) => server.close(() => resolve(undefined))));
  const baseUrl = await listen(server);
  const first = await probeOllama(baseUrl);
  assert.equal(first.available, true);
  assert.deepEqual(first.models, ["warm:latest"]);
  assert.equal(hits, 2);
});

test("an Ollama probe timeout is not retried", async (t) => {
  let hits = 0;
  const server = http.createServer((_req, res) => {
    hits += 1;
    res.on("error", () => undefined);
    setTimeout(() => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "late" }] }));
    }, 400);
  });
  server.on("clientError", () => undefined);
  t.after(() => new Promise((resolve) => server.close(() => resolve(undefined))));
  const baseUrl = await listen(server);
  const result = await probeOllama(baseUrl, fetch, 120);
  assert.equal(result.available, false);
  assert.equal(hits, 1);
});

test("local runtime Ollama probe retries one cold socket failure", async () => {
  let calls = 0;
  const report = await probeLocalOllama({ ollamaBaseUrl: "http://127.0.0.1:11434", selectedModel: "" }, async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("fetch failed");
    return new Response(JSON.stringify({ models: [{ name: "warm:latest" }] }), { status: 200 });
  });
  assert.equal(report.reachable, true);
  assert.deepEqual(report.models, ["warm:latest"]);
  assert.equal(calls, 2);

  let aborted = 0;
  const timedOut = await probeLocalOllama({ ollamaBaseUrl: "http://127.0.0.1:11434", selectedModel: "" }, async () => {
    aborted += 1;
    throw new DOMException("The operation was aborted", "AbortError");
  });
  assert.equal(timedOut.reachable, false);
  assert.equal(aborted, 1);
});
