/**
 * A throwaway Solid server with two test accounts, for the browser tests and
 * for trying the app by hand (`npm run pod`).
 *
 * Everything lives in a folder that is emptied at every start, so a test never
 * depends on what an earlier run left behind. Nothing here can reach a real
 * pod: the accounts, the password and the server exist only on this machine.
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { ACCOUNTS, DATA_DIR, PASSWORD, POD_PORT, POD_URL } from "./accounts.mjs";

rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(DATA_DIR, { recursive: true });
const seed = join(DATA_DIR, "seed.json");
writeFileSync(seed, JSON.stringify(ACCOUNTS.map((name) => ({ email: `${name}@example.org`, password: PASSWORD, pods: [{ name }] }))));

const pkg = createRequire(import.meta.url).resolve("@solid/community-server/package.json");
const server = spawn(
  process.execPath,
  [join(dirname(pkg), "bin/server.js"), "-p", String(POD_PORT), "-b", POD_URL, "-c", "@css:config/file.json", "-f", join(DATA_DIR, "pods"), "--seedConfig", seed, "-l", process.env.POD_LOG ?? "warn"],
  { stdio: "inherit" }
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
console.log(`Test pods on ${POD_URL} — ${ACCOUNTS.map((a) => `${a}@example.org`).join(", ")}, password "${PASSWORD}"`);
