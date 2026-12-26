import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const OTHER = { command: "other", env: { API_KEY: "secret-value" } };

/** Runs the CLI against a throwaway home directory holding a Cursor config. */
function setup(t, config) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-mcp-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, ".cursor", "mcp.json");
  if (config !== undefined) {
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, config);
  }
  const run = (...args) => {
    const r = spawnSync(process.execPath, [SERVER, ...args], {
      encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    return { code: r.status, output: r.stdout + r.stderr };
  };
  return { run, read: () => fs.readFileSync(file, "utf8"), file };
}

test("install keeps other servers, and uninstall removes only our entry", (t) => {
  const { run, read } = setup(t, JSON.stringify({ theme: "x", mcpServers: { other: OTHER } }));
  assert.equal(run("install", "--client", "cursor").code, 0);
  assert.deepEqual(JSON.parse(read()), {
    theme: "x",
    mcpServers: { other: OTHER, "hermes-atlas": { command: "npx", args: ["-y", "hermes-atlas-mcp"] } },
  });
  assert.equal(run("uninstall", "--client=cursor").code, 0);
  assert.deepEqual(JSON.parse(read()), { theme: "x", mcpServers: { other: OTHER } });
});

test("install creates a missing config and leaves an existing entry alone without --force", (t) => {
  const { run, read, file } = setup(t);
  assert.equal(run("install", "--client", "cursor").code, 0);
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { "hermes-atlas": { command: "mine" } } }));
  assert.match(run("install", "--client", "cursor").output, /already exists/);
  assert.match(read(), /mine/);
  run("install", "--client", "cursor", "--force");
  assert.doesNotMatch(read(), /mine/);
});

for (const flag of ["--print", "--dry-run"]) {
  test(`${flag} writes nothing and never shows other servers' secrets`, (t) => {
    const before = JSON.stringify({ mcpServers: { other: OTHER, "hermes-atlas": { command: "old" } } });
    const { run, read } = setup(t, before);
    for (const args of [["install", "--force"], ["uninstall"]]) {
      const { code, output } = run(...args, "--client", "cursor", flag);
      assert.equal(code, 0);
      assert.match(output, /hermes-atlas/);
      assert.doesNotMatch(output, /secret-value/);
      assert.equal(read(), before);
    }
  });
}

test("--help and mistyped options never write", (t) => {
  const { run, read } = setup(t, "{}");
  const help = run("install", "--client", "cursor", "--help");
  assert.equal(help.code, 0);
  assert.match(help.output, /Usage:/);
  const typo = run("install", "--client", "cursor", "--dryrun");
  assert.equal(typo.code, 1);
  assert.match(typo.output, /Unknown option "--dryrun"/);
  assert.equal(run("install", "--client", "emacs").code, 1);
  assert.equal(read(), "{}");
});

for (const [label, config] of [["invalid JSON", "{ // note\n}"], ["a non-object mcpServers", '{"mcpServers":[1]}']]) {
  test(`${label} is reported and left untouched`, (t) => {
    const { run, read } = setup(t, config);
    for (const command of ["install", "uninstall"]) {
      const { code, output } = run(command, "--client", "cursor");
      assert.equal(code, 2);
      assert.doesNotMatch(output, /\n\s+at /);
      assert.equal(read(), config);
    }
  });
}
