// utils/toolchain/download.js
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const DOWNLOAD_TIMEOUT = 5 * 60_000;

/**
 * GET a URL
 * @param {string} url
 * @param {{ headers?: Record<string, string> }} [options]
 * @returns {Promise<Response>}
 */
export async function get(url, { headers } = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) });
  if (!response.ok) throw new Error(`GET ${url}: HTTP ${response.status}`);
  return response;
}

/**
 * Downloads a file, hashing it on the fly (no token is sent: release files are public)
 * @param {string} url
 * @param {string} filePath
 * @returns {Promise<string>} SHA-256 (hex)
 */
export async function download(url, filePath) {
  const response = await get(url);
  const hash = createHash("sha256");
  const hasher = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), hasher, createWriteStream(filePath));
  return hash.digest("hex");
}
