// utils/exec.js
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Variables never handed to third-party code (npm install scripts, PostCSS plugins…) */
const SECRET_ENV_PATTERN = /TOKEN|SECRET|PASSWORD|WEBHOOK|API_KEY|PRIVATE_KEY|^SMTP_|^GIT_CONFIG_/i;

/**
 * Returns a copy of the environment without secrets
 * @param {Record<string, string>} [extra] - Variables to add
 * @returns {Record<string, string>}
 */
export function safeEnv(extra = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !SECRET_ENV_PATTERN.test(key))
  );
  return { ...env, ...extra };
}

/** Longest line kept by summarizeStderr: the start and, above all, the end (the cause, in Hugo's error chains) */
const MAX_LINE = 600;

/**
 * Shortens an error line: Go module cache paths become module paths, long lines keep their start and end
 * @param {string} line
 * @returns {string}
 */
function shortenLine(line) {
  const short = line.replace(/(?:[A-Za-z]:)?[^\s"'(]*\/pkg\/mod\//g, "");
  return short.length > MAX_LINE ? `${short.slice(0, 150)} … ${short.slice(-(MAX_LINE - 153))}` : short;
}

/**
 * Extracts the meaningful error lines of a command's output (not the stack traces)
 * @param {string} output
 * @returns {string}
 */
export function summarizeStderr(output) {
  const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const errors = lines.filter((line) => /^(panic:|error\b|fatal\b)/i.test(line));
  return [...new Set(errors.length > 0 ? errors : lines.slice(-3))].slice(0, 3).map(shortenLine).join("\n");
}

/**
 * Runs a command without a shell: arguments are passed as-is and never
 * interpreted, so values coming from site configs cannot inject commands.
 * @param {string} command
 * @param {string[]} [args]
 * @param {Object} [options]
 * @param {string} [options.cwd]
 * @param {Record<string, string>} [options.env]
 * @param {boolean} [options.stream=false] - Stream the output to the console (long commands) instead of capturing it
 * @returns {Promise<string>} Trimmed stdout (empty when streamed)
 */
export async function run(command, args = [], { cwd, env = process.env, stream = false } = {}) {
  if (!stream) {
    const { stdout } = await execFileAsync(command, args, { cwd, env, maxBuffer: 64 * 1024 * 1024 });
    return stdout.trim();
  }

  await new Promise((resolve, reject) => {
    // The output is still shown live, but its end is kept to explain a failure
    // (both streams: some tools, Hugo included, print their errors on stdout)
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let outputTail = "";
    const keep = (target) => (chunk) => {
      target.write(chunk);
      outputTail = (outputTail + chunk).slice(-50_000);
    };
    child.stdout.on("data", keep(process.stdout));
    child.stderr.on("data", keep(process.stderr));
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) return resolve();
      const details = summarizeStderr(outputTail);
      const reason = `"${path.basename(command)} ${args.join(" ")}" failed (${signal ?? `exit code ${code}`})`;
      reject(new Error(details ? `${reason}: ${details}` : reason));
    });
  });
  return "";
}
