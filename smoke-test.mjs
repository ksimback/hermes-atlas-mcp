// Calls every tool and resource against the live site. Exits non-zero on failure.
import assert from "node:assert/strict";
import { connect } from "./test/client.mjs";

const { client, call } = await connect();

assert.match(await call("search_projects", { query: "memory", limit: 3 }), /# Search results/);
assert.match(await call("get_project", { owner: "NousResearch", repo: "hermes-agent" }), /# NousResearch\/hermes-agent/);
assert.match(await call("list_by_category", { slug: "best-memory-providers" }), /projects ranked by stars/);
for (const slug of ["hub", "install", "vs-claude-code"]) {
  const guide = await call("get_guide", { slug });
  assert.ok(guide.length > 2000, `${slug} guide is short`);
  assert.doesNotMatch(guide, /Privacy|<main/, `${slug} guide includes page chrome`);
}
assert.doesNotMatch(await call("ask_atlas", { question: "What is Hermes Agent?" }), /__META__/);
for (const { uri } of (await client.listResources()).resources) {
  assert.ok((await client.readResource({ uri })).contents[0].text.length > 500, `${uri} is short`);
}

await client.close();
console.log("All smoke tests passed.");
