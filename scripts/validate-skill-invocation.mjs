#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

if (!process.argv[2] || process.argv.length !== 3) {
  console.error("Usage: validate-skill-invocation.mjs <skill-directory>");
  process.exit(2);
}

// Preserve the standalone Node entry point used by existing callers.
const validator = fileURLToPath(new URL("./validate-skill-invocation.py", import.meta.url));
try {
  execFileSync("python3", [validator, "--", process.argv[2]], { stdio: "inherit" });
} catch (error) {
  if (error.status == null) console.error(`Cannot run the invocation validator: ${error.message}`);
  process.exit(error.status ?? 1);
}
