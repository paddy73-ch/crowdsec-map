import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import express from "express";

const gzip = promisify(zlib.gzip);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json"
};
// Vite names the files in /assets after their content, so a changed file always has a new name.
const HASHED = /[\\/]assets[\\/]/;

export function cacheControlFor(filePath) {
  return HASHED.test(filePath) ? "public, max-age=31536000, immutable" : "no-cache";
}

// The app's own files (JS, CSS, page) are text: served gzip-compressed once per file and kept in memory,
// so a phone on a weak connection downloads about a third of the bytes. Everything else is served as it is.
export function staticFiles(root) {
  const cache = new Map();
  const plain = express.static(root, { setHeaders: (response, filePath) => response.setHeader("Cache-Control", cacheControlFor(filePath)) });

  return async function serve(request, response, next) {
    try {
      const type = TYPES[path.extname(request.path).toLowerCase()];
      if ((request.method !== "GET" && request.method !== "HEAD") || !type || !/\bgzip\b/.test(request.headers["accept-encoding"] || "")) {
        return plain(request, response, next);
      }
      const filePath = path.join(root, decodeURIComponent(request.path));
      if (!filePath.startsWith(root + path.sep)) return plain(request, response, next);
      const info = await stat(filePath).catch(() => null);
      if (!info?.isFile()) return plain(request, response, next);

      let entry = cache.get(filePath);
      if (!entry || entry.mtimeMs !== info.mtimeMs) {
        const body = await gzip(await readFile(filePath), { level: 9 });
        entry = { mtimeMs: info.mtimeMs, body, etag: `W/"${info.size}-${Math.round(info.mtimeMs)}-gz"` };
        cache.set(filePath, entry);
      }
      response.set({ "Content-Type": type, "Content-Encoding": "gzip", Vary: "Accept-Encoding", ETag: entry.etag, "Cache-Control": cacheControlFor(filePath) });
      if (request.headers["if-none-match"] === entry.etag) return response.status(304).end();
      return response.send(entry.body);
    } catch (error) {
      return next(error);
    }
  };
}
