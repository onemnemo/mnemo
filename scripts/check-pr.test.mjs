// Run from the repository root with node --test scripts/check-pr.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  addsUnreleasedLine,
  messageNotes,
  messageProblems,
  readRules,
  shippedPaths,
  subjectNotes,
  subjectProblems,
} from "./check-pr.mjs";

const rules = readRules(readFileSync(new URL("../standards/07-git.md", import.meta.url), "utf8"));

test("reads the wrapped type and scope lists from the standard", () => {
  assert.ok(rules.types.includes("feat"));
  assert.ok(rules.types.includes("revert"), "the type list continues on a second line");
  assert.ok(!rules.types.includes("style is formatting"), "the explanation bullet is not part of the list");
  assert.ok(rules.scopes.includes("notes"));
  assert.ok(rules.scopes.includes("transfer"), "the scope list continues over several lines");
  assert.ok(rules.scopes.includes("app"));
  assert.ok(rules.scopes.includes("library"));
  assert.ok(rules.scopes.includes("standards"), "the list is read to its last line");
});

test("accepts a subject in the standard form", () => {
  assert.deepEqual(subjectProblems("fix(notes): keep the caret in a caption field", rules), []);
  assert.deepEqual(subjectProblems("feat(notes)!: store blocks in rows", rules), [], "a breaking change");
  assert.deepEqual(subjectNotes("fix(notes): keep the caret in a caption field", rules), []);
});

test("warns about an unknown scope without failing it", () => {
  assert.deepEqual(subjectProblems("feat(calendar): add a month view", rules), []);
  assert.match(subjectNotes("feat(calendar): add a month view", rules)[0], /not one of the scopes/);
});

test("refuses subjects that break the form", () => {
  assert.equal(subjectProblems("overview: build edit mode", rules).length, 1);
  assert.equal(subjectProblems("fix(Notes): keep it", rules).length, 1, "the scope is lowercase");
  assert.match(subjectProblems("wip(notes): explain", rules)[0], /not an allowed type/);
  assert.match(subjectProblems("fix(notes): Keep it", rules)[0], /capital/);
  assert.match(subjectProblems("fix(notes): keep it.", rules)[0], /full stop/);
  assert.match(subjectProblems("fix(notes): keep it \u2014 now", rules)[0], /dash/);
  assert.match(subjectProblems("fix(notes): keep it \u2013 now", rules)[0], /dash/);
});

test("allows a dash in the body and refuses tool attribution", () => {
  assert.deepEqual(messageProblems("fix(notes): keep it\n\nIt broke \u2014 badly.", rules), []);
  const claude = "fix(notes): keep it\n\nCo-Authored-By: Claude <noreply@anthropic.com>";
  assert.match(messageProblems(claude, rules)[0], /credits a tool/);
  const generated = "fix(notes): keep it\n\nGenerated with Claude Code";
  assert.match(messageProblems(generated, rules)[0], /generated/);
});

test("lets a person stay as co-author but notes it", () => {
  const message = "fix(notes): keep it\n\nCo-authored-by: Ada Lovelace <ada@example.com>";
  assert.deepEqual(messageProblems(message, rules), []);
  assert.equal(messageNotes(message).length, 1);
  const named = "fix(notes): keep it\n\nCo-authored-by: Devin Raider <devin@example.com>";
  assert.deepEqual(messageProblems(named, rules), [], "a person named like a tool is still a person");
});

test("checks only the subject of a bot commit", () => {
  const message = "chore(repo): bump vite from 7.0.0 to 7.1.0\n\nRelease notes \u2014 quoted.";
  assert.deepEqual(messageProblems(message, rules, { bot: true }), []);
});

test("counts app source as shipped and leaves tests out", () => {
  const paths = [
    "mnemo-web/src/features/notes/Editor.tsx",
    "mnemo-web/src/features/notes/Editor.test.tsx",
    "Mnemo.Host/Program.cs",
    "Mnemo.Host.Tests/ProgramTests.cs",
    "README.md",
    "mnemo-web/package.json",
  ];
  assert.deepEqual(shippedPaths(paths), ["mnemo-web/src/features/notes/Editor.tsx", "Mnemo.Host/Program.cs"]);
});

test("wants a new line under Unreleased, not elsewhere", () => {
  const before = "# Changelog\n\n## Unreleased\n\n### Fixed\n\n- old\n\n## 0.8.2\n\n- shipped\n";
  const added = before.replace("- old\n", "- old\n- new\n");
  const elsewhere = before.replace("- shipped\n", "- shipped\n- new\n");
  assert.ok(addsUnreleasedLine(before, added));
  assert.ok(!addsUnreleasedLine(before, elsewhere));
  assert.ok(!addsUnreleasedLine(before, before));
  assert.ok(addsUnreleasedLine("", added.replace(/\n/g, "\r\n")));
});
