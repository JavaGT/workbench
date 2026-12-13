#!/usr/bin/env bun

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(HERE, "../..");

const MODULES = {
  gate: "gate.mjs",
  "main-health": "main-health.mjs",
  heavy: "../heavy-command.mjs",
};

export const USAGE = "flow <gate|main-health|heavy> ...";

export function main(argv = process.argv.slice(2)) {
  const [sub, ...rest] = argv;
  if (!sub) {
    console.log(`Usage: ${USAGE}`);
    return 0;
  }
  const file = MODULES[sub];
  if (!file) {
    console.error(`flow: unknown subcommand: ${sub}`);
    console.error(`Usage: ${USAGE}`);
    return 1;
  }
  const res = spawnSync(process.execPath, [path.join(HERE, file), ...rest], { stdio: "inherit", cwd: ROOT });
  if (res.error) {
    console.error(`flow: could not start ${sub}: ${res.error.message}`);
    return 1;
  }
  return res.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  process.exitCode = main();
}
