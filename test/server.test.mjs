import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { connect } from "./client.mjs";

const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
let client;
let call;

before(async () => {
  ({ client, call } = await connect(["--import", new URL("./stub-site.mjs", import.meta.url).href]));
});
after(() => client.close());

test("reports the package version and lists every tool and resource", async () => {
  assert.equal(client.getServerVersion().version, version);
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name), [
    "search_projects", "get_project", "list_by_category", "get_guide", "ask_atlas",
  ]);
  for (const { uri, mimeType } of (await client.listResources()).resources) {
    const [content] = (await client.readResource({ uri })).contents;
    assert.equal(content.mimeType, mimeType);
    assert.ok(content.text.length > 0, uri);
  }
});

test("search ignores filler words and mid-word matches", async () => {
  const found = await call("search_projects", { query: "what is the best hermes telegram bot" });
  assert.match(found, /1\. \*\*a\/hermes-telegram\*\*/);
  assert.doesNotMatch(found, /hermesclaw/);
  assert.match(await call("search_projects", { query: "hermes" }), /NousResearch\/hermes-agent/);
  assert.match(await call("search_projects", { query: "claw" }), /b\/hermesclaw/);
  assert.match(await call("search_projects", { query: "zzz" }), /No projects matched "zzz"/);
  assert.match(await call("search_projects", { query: "c++" }), /No projects matched/);
});

test("get_project and list_by_category return catalog data", async () => {
  assert.match(await call("get_project", { owner: "A", repo: "Hermes-Telegram" }), /Voice notes/);
  await assert.rejects(call("get_project", { owner: "x", repo: "y" }), /not found in the Hermes Atlas catalog/);
  const list = await call("list_by_category", { slug: "best-memory-providers" });
  assert.match(list, /1\. \*\*d\/big-memory[\s\S]*2\. \*\*c\/memory-box[\s\S]*A box\./);
  await assert.rejects(call("list_by_category", { slug: "nope" }), /Available: best-memory-providers/);
});

test("get_guide returns the article without page chrome", async () => {
  const guide = await call("get_guide", { slug: "hub" });
  assert.match(guide, /Guide & help/);
  assert.doesNotMatch(guide, /navigation|Privacy|x\(\)/);
  await assert.rejects(call("get_guide", { slug: "toString" }), /Valid slugs: hub, install, vs-claude-code/);
  await assert.rejects(call("get_guide", { slug: "install" }), /HTTP 404/);
});

test("ask_atlas lists sources, and passes on the site's error", async () => {
  assert.equal(
    await call("ask_atlas", { question: "long" }),
    "Use the installer.\n\nSources:\n- [Install](https://hermesatlas.com/guide/install/)",
  );
  await assert.rejects(call("ask_atlas", { question: "limited" }), /Rate limit reached \(15 per-hour/);
});
