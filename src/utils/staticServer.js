// utils/staticServer.js
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { logger } from "./logger.js";

const CONTENT_TYPES = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webm": "video/webm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

const fileInfo = (filePath) => stat(filePath).catch(() => null);

/**
 * Resolves a request URL to a file inside root, or null if it escapes it
 * @param {string} root - Absolute root folder
 * @param {string} url - Request URL
 * @returns {string|null}
 */
export function resolveRequestPath(root, url) {
  const { pathname } = new URL(url, "http://localhost");
  const filePath = path.resolve(root, `.${decodeURIComponent(pathname)}`);
  const relative = path.relative(root, filePath);
  const escapes = relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  return escapes ? null : filePath;
}

/**
 * Serves a built Hugo site (public/) on 127.0.0.1, on a free port
 * @param {string} publicPath
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startStaticServer(publicPath) {
  const root = path.resolve(publicPath);

  const server = createServer(async (req, res) => {
    try {
      let filePath = resolveRequestPath(root, req.url);
      if (!filePath) return res.writeHead(403).end("Forbidden");

      let info = await fileInfo(filePath);
      if (info?.isDirectory()) {
        filePath = path.join(filePath, "index.html");
        info = await fileInfo(filePath);
      }

      let status = 200;
      if (!info?.isFile()) {
        // Hugo's 404 page, so that a missing page looks like it would online
        status = 404;
        filePath = path.join(root, "404.html");
        info = await fileInfo(filePath);
        if (!info?.isFile()) return res.writeHead(404).end("Not found");
      }

      res.writeHead(status, {
        "Content-Type": CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": info.size,
      });
      createReadStream(filePath).on("error", () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(400).end("Bad request");
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve); // port 0: the OS picks a free port
  });

  const url = `http://127.0.0.1:${server.address().port}`;
  logger.info(`Serving ${publicPath} at ${url}`);

  return {
    url,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
