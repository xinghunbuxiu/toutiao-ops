import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const SERVICE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_DIR = resolve(SERVICE_DIR, "../..");
const CLI_DIR = resolve(REPO_DIR, "cli");
const CLI_ENTRY = process.env.TOUTIAO_CLI_ENTRY || resolve(CLI_DIR, "index.js");
const NODE = process.env.NODE_BINARY || process.execPath;

function normalizeAccount(account = "default") {
  const value = String(account).trim();
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(value)) {
    throw new Error("Invalid account name. Use 1-40 letters, numbers, _ or -.");
  }
  return value;
}

/**
 * Execute the existing CLI as a child process. Arguments are passed as an
 * argv array (never through a shell), so user content cannot become shell code.
 */
export async function runCli(commandArgs, options = {}) {
  const args = [];
  if (options.account !== false) {
    args.push("--account", normalizeAccount(options.account));
  }
  args.push(...commandArgs.map(String));

  const timeout = Number(process.env.TOUTIAO_CLI_TIMEOUT_MS || 120000);
  try {
    const { stdout, stderr } = await execFileAsync(NODE, [CLI_ENTRY, ...args], {
      cwd: CLI_DIR,
      timeout,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env }
    });

    const output = stdout.trim();
    if (!output) return { ok: true, result: null, stderr: stderr.trim() };

    try {
      return { ok: true, result: JSON.parse(output), stderr: stderr.trim() };
    } catch {
      return { ok: true, result: output, stderr: stderr.trim() };
    }
  } catch (error) {
    const raw = error.stderr?.trim() || error.stdout?.trim() || error.message;
    let detail = raw;
    try {
      detail = JSON.parse(raw);
    } catch {}
    const message = typeof detail === "object" && detail?.error
      ? detail.error
      : (typeof detail === "string" ? detail : error.message);
    throw new Error(`toutiao-ops CLI failed: ${message}`, { cause: error });
  }
}

export function toMcpResult(value) {
  return {
    content: [{
      type: "text",
      text: JSON.stringify(value, null, 2)
    }]
  };
}
