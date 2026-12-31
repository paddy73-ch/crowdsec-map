import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import test from "node:test";
import zlib from "node:zlib";
import express from "express";
import { cacheControlFor, staticFiles } from "../server/staticFiles.js";

// fetch() decompresses on its own, so the raw bytes are read with http.get.
function getRaw(url, headers) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    }).on("error", reject);
  });
}

async function startServer() {
  const root = await mkdtemp(path.join(os.tmpdir(), "csm-static-"));
  await mkdir(path.join(root, "assets"));
  await writeFile(path.join(root, "index.html"), "<html>" + "x".repeat(2000) + "</html>");
  await writeFile(path.join(root, "assets", "app-abc123.js"), "console.log(1);".repeat(500));
  await writeFile(path.join(root, "logo.png"), "png");
  const app = express();
  app.use(staticFiles(root));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test("cacheControlFor keeps hashed assets for a year and revalidates the rest", () => {
  assert.match(cacheControlFor("/app/dist/assets/index-abc.js"), /immutable/);
  assert.equal(cacheControlFor("/app/dist/index.html"), "no-cache");
});

test("text files are gzip-compressed when the client accepts it", async () => {
  const { server, base } = await startServer();
  try {
    const response = await getRaw(`${base}/assets/app-abc123.js`, { "Accept-Encoding": "gzip" });
    assert.equal(response.headers["content-encoding"], "gzip");
    assert.match(response.headers["cache-control"], /immutable/);
    assert.match(response.headers["content-type"], /javascript/);
    assert.equal(zlib.gunzipSync(response.body).toString(), "console.log(1);".repeat(500));
    assert.ok(response.body.length < 500);
  } finally {
    server.close();
  }
});

test("a repeated request with the ETag gets 304", async () => {
  const { server, base } = await startServer();
  try {
    const first = await fetch(`${base}/assets/app-abc123.js`, { headers: { "Accept-Encoding": "gzip" } });
    const second = await fetch(`${base}/assets/app-abc123.js`, { headers: { "Accept-Encoding": "gzip", "If-None-Match": first.headers.get("etag") } });
    assert.equal(second.status, 304);
  } finally {
    server.close();
  }
});

test("clients without gzip and non-text files are served unchanged", async () => {
  const { server, base } = await startServer();
  try {
    const plain = await fetch(`${base}/assets/app-abc123.js`, { headers: { "Accept-Encoding": "identity" } });
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.equal((await plain.text()).length, "console.log(1);".length * 500);
    const png = await fetch(`${base}/logo.png`, { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(png.headers.get("content-encoding"), null);
  } finally {
    server.close();
  }
});

test("paths outside the folder are not served", async () => {
  const { server, base } = await startServer();
  try {
    const response = await fetch(`${base}/..%2f..%2fetc%2fpasswd.js`, { headers: { "Accept-Encoding": "gzip" } });
    assert.notEqual(response.status, 200);
  } finally {
    server.close();
  }
});
