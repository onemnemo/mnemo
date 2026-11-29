#!/usr/bin/env node
// git grep -I skips files with a NUL byte. This script therefore reads each file directly.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEXT_EXTENSIONS = new Set([
  ".cs", ".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs",
  ".json", ".yml", ".yaml", ".css", ".html", ".xml", ".svg",
  ".md", ".sln", ".csproj", ".props", ".targets", ".config", ".manifest",
  ".editorconfig", ".gitignore", ".gitattributes",
  ".sh", ".ps1", ".bat", ".txt", ".toml", ".typ", ".aff", ".dic",
]);

const ALLOWED = new Map([
  [
    "mnemo-web/src/mindmap/library/shelf.ts",
    "a NUL-prefixed sentinel folder id that can never collide with a real one",
  ],
  [
    "mnemo-web/src/notes/editor/mapper/generate.ts",
    "a control character in the fixture generator's deliberately awkward text samples",
  ],
]);

function trackedFiles() {
  const output = execFileSync("git", ["ls-files", "-z"], { maxBuffer: 1024 * 1024 * 64 });
  return output.toString("utf8").split("\0").filter(Boolean);
}

function extensionOf(path) {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

let scanned = 0;
const offenders = [];

for (const path of trackedFiles()) {
  if (!TEXT_EXTENSIONS.has(extensionOf(path))) continue;
  scanned += 1;

  const bytes = readFileSync(path);
  if (!bytes.includes(0)) continue;
  if (ALLOWED.has(path)) continue;

  offenders.push(path);
}

console.log(`scanned ${scanned} tracked source files for NUL bytes`);

if (offenders.length > 0) {
  for (const path of offenders) {
    console.error(`NUL byte found in ${path}`);
  }
  console.error(
    `${offenders.length} file(s) carry an unexpected NUL byte. If this one is deliberate, add it to ALLOWED in scripts/check-nul-bytes.mjs with the reason.`,
  );
  process.exit(1);
}

console.log("no unexpected NUL bytes found");
