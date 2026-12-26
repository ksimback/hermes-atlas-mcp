#!/usr/bin/env node
/** hermes-atlas-mcp — MCP server exposing the Hermes Atlas ecosystem catalog. */

import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  loadRepos,
  loadSummaries,
  loadLists,
  loadListSummaries,
  loadEcosystemMarkdown,
  searchRepos,
  SITE_URL,
} from "./catalog.js";
import { runInstall, runUninstall, printUsage } from "./install.js";

const { version } = createRequire(import.meta.url)("../package.json");

const server = new McpServer({ name: "hermes-atlas-mcp", version });

const reply = (text: string) => ({ content: [{ type: "text" as const, text }] });
const failure = (text: string) => ({ ...reply(text), isError: true });

// ── Tools ────────────────────────────────────────────────────────────────

// Suppress TS2589 "excessively deep" errors from zod shape inference in SDK 1.29.
// The runtime is verified by test/server.test.mjs; the errors are a known TS inference
// limit, not a real bug.

// @ts-expect-error TS2589 zod+SDK depth inference
server.registerTool(
  "search_projects",
  {
    title: "Search Hermes Atlas projects",
    description:
      "Search the Hermes Atlas catalog of 100+ community-built Hermes Agent tools, skills, plugins, memory providers, workspaces, and integrations. Query can be natural language ('memory providers', 'telegram bot', 'vscode plugin'). Optional category filter: 'Core & Official' | 'Workspaces & GUIs' | 'Memory & Context' | 'Skills & Skill Registries' | 'Plugins & Extensions' | 'Integrations & Bridges' | 'Multi-Agent & Orchestration' | 'Developer Tools' | 'Deployment & Infra' | 'Domain Applications' | 'Guides & Docs' | 'Forks & Derivatives'. Optional limit (1-50, default 10).",
    inputSchema: {
      query: z.string(),
      category: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    },
  },
  async ({ query, category, limit }) => {
    const [repos, summaries] = await Promise.all([loadRepos(), loadSummaries()]);
    const results = searchRepos(repos, summaries, query, { category, limit });

    if (results.length === 0) {
      return reply(
        `No projects matched "${query}"${category ? ` in category "${category}"` : ""}. Try a broader term or drop the category filter.`,
      );
    }

    const lines = [
      `# Search results for "${query}"${category ? ` (category: ${category})` : ""}`,
      `Found ${results.length} projects, sorted by relevance.`,
      "",
      ...results.map((r, i) => {
        const stars = r.stars.toLocaleString();
        const official = r.official ? " (official)" : "";
        const summary = r.summary ? ` — ${r.summary.slice(0, 220)}` : "";
        return `${i + 1}. **${r.owner}/${r.repo}**${official} · ${r.category} · ${stars}★\n   ${SITE_URL}/projects/${r.owner}/${r.repo}${summary}`;
      }),
    ];

    return reply(lines.join("\n"));
  },
);

server.registerTool(
  "get_project",
  {
    title: "Get Hermes Atlas project details",
    description:
      "Get the full summary, metadata, and canonical URL for a specific Hermes ecosystem project. Args: owner (GitHub owner, e.g. 'NousResearch'), repo (GitHub repo name, e.g. 'hermes-agent').",
    inputSchema: {
      owner: z.string(),
      repo: z.string(),
    },
  },
  async ({ owner, repo }) => {
    const [repos, summaries] = await Promise.all([loadRepos(), loadSummaries()]);
    const found = repos.find(
      (r) => r.owner.toLowerCase() === owner.toLowerCase() && r.repo.toLowerCase() === repo.toLowerCase(),
    );

    if (!found) {
      return failure(
        `Project ${owner}/${repo} not found in the Hermes Atlas catalog. Use search_projects to discover what's available.`,
      );
    }

    const key = `${found.owner}/${found.repo}`;
    const summary = summaries[key];

    const lines = [
      `# ${found.owner}/${found.repo}${found.official ? " (official)" : ""}`,
      `**Category:** ${found.category}`,
      `**Stars:** ${found.stars.toLocaleString()}`,
      `**GitHub:** ${found.url}`,
      `**Canonical URL:** ${SITE_URL}/projects/${found.owner}/${found.repo}`,
      "",
      `**Description:** ${found.description}`,
    ];

    if (summary?.summary) {
      lines.push("", "## Summary", "", summary.summary);
    }
    if (summary?.highlights?.length) {
      lines.push("", "## Highlights", ...summary.highlights.map((h) => `- ${h}`));
    }

    return reply(lines.join("\n"));
  },
);

server.registerTool(
  "list_by_category",
  {
    title: "List Hermes Atlas projects by curated list",
    description:
      "Return the ranked list of projects in a Hermes Atlas curated list. Valid slug values: 'best-memory-providers' | 'top-skills' | 'deployment-options' | 'multi-agent-frameworks' | 'developer-tools' | 'workspaces-and-guis'.",
    inputSchema: {
      slug: z.string(),
    },
  },
  async ({ slug }) => {
    const [lists, repos, listSummaries] = await Promise.all([
      loadLists(),
      loadRepos(),
      loadListSummaries(),
    ]);

    const list = lists.find((l) => l.slug === slug);
    if (!list) {
      return failure(`List "${slug}" not found. Available: ${lists.map((l) => l.slug).join(", ")}.`);
    }

    const matched = repos
      .filter((r) => list.filter?.category && r.category === list.filter.category)
      .sort((a, b) => (b.stars || 0) - (a.stars || 0));

    const entries = listSummaries[slug]?.entries || {};

    const lines = [
      `# ${list.title}`,
      `Canonical URL: ${SITE_URL}/lists/${slug}`,
      "",
      list.description,
      "",
      `## ${matched.length} projects ranked by stars`,
      "",
      ...matched.map((r, i) => {
        const key = `${r.owner}/${r.repo}`;
        const blurb = entries[key] || r.description;
        const stars = r.stars.toLocaleString();
        const official = r.official ? " (official)" : "";
        return `${i + 1}. **${r.owner}/${r.repo}**${official} · ${stars}★\n   ${SITE_URL}/projects/${r.owner}/${r.repo}\n   ${blurb}`;
      }),
    ];

    return reply(lines.join("\n"));
  },
);

server.registerTool(
  "get_guide",
  {
    title: "Get Hermes Handbook guide page",
    description:
      "Fetch the full text of a Hermes Handbook guide page. Args: slug — one of 'hub' (beginner's guide at /guide/), 'install' (/guide/install/), or 'vs-claude-code' (/guide/vs-claude-code/). Any other slug returns an error.",
    inputSchema: {
      slug: z.string(),
    },
  },
  async ({ slug }) => {
    const urlMap: Record<string, string> = {
      hub: "/guide/",
      install: "/guide/install/",
      "vs-claude-code": "/guide/vs-claude-code/",
    };
    if (!Object.hasOwn(urlMap, slug)) {
      return failure(`Unknown guide slug "${slug}". Valid slugs: ${Object.keys(urlMap).join(", ")}.`);
    }
    const url = `${SITE_URL}${urlMap[slug]}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      return failure(`Failed to fetch guide: HTTP ${res.status}`);
    }
    const html = await res.text();
    const article = html.match(/<(main|article)\b[^>]*id="main"[^>]*>([\s\S]*?)<\/\1>/);
    const body = article ? article[2] : html;
    const text = body
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*\n+/g, "\n\n")
      .trim();

    return reply(`# Guide: ${slug}\nCanonical URL: ${url}\n\n${text}`);
  },
);

server.registerTool(
  "ask_atlas",
  {
    title: "Ask Hermes Atlas (free-form RAG)",
    description:
      "Ask a free-form natural-language question (up to 2,000 characters) about the Hermes Agent ecosystem. Delegates to the Hermes Atlas RAG endpoint which searches across repos, summaries, guides, and the ECOSYSTEM.md overview, then returns a cited answer. Good for questions like 'What's the best memory provider for production?' or 'How does Hermes compare to Claude Code?'.",
    inputSchema: {
      question: z.string().min(1).max(2000),
    },
  },
  async ({ question }) => {
    const res = await fetch(`${SITE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: question, history: [] }),
      signal: AbortSignal.timeout(90_000),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return failure(
        `ask_atlas failed: ${body?.error ?? `HTTP ${res.status}`} You can still use search_projects.`,
      );
    }

    // The endpoint streams plain text and ends with a metadata trailer. While
    // it is still thinking it sends zero-width spaces to keep the connection open.
    const raw = (await res.text()).replaceAll("\u200B", "");
    const trailer = raw.match(/\u200E__META__(.*?)__META__\u200E/s);
    const sources: Array<{ label: string; url: string }> = trailer ? JSON.parse(trailer[1]).sources ?? [] : [];
    const answer = raw.replace(trailer?.[0] ?? "", "").trim();
    if (!answer) return failure("ask_atlas returned an empty answer. You can still use search_projects.");

    const links = sources.map((s) => `- [${s.label}](${s.url})`);
    return reply(links.length > 0 ? `${answer}\n\nSources:\n${links.join("\n")}` : answer);
  },
);

// ── Resources ────────────────────────────────────────────────────────────

const json = async (value: Promise<unknown>) => JSON.stringify(await value, null, 2);

const resources = [
  {
    id: "repos",
    title: "full repo catalog",
    description:
      "Full JSON catalog of every project tracked by Hermes Atlas (owner, repo, stars, category, description, URL).",
    mimeType: "application/json",
    load: () => json(loadRepos()),
  },
  {
    id: "summaries",
    title: "AI-generated project summaries",
    description: "Prose summary and highlights per project, generated from the GitHub README via LLM.",
    mimeType: "application/json",
    load: () => json(loadSummaries()),
  },
  {
    id: "lists",
    title: "curated lists",
    description: "The six editorial lists (best-memory-providers, top-skills, etc.) with category filters.",
    mimeType: "application/json",
    load: () => json(loadLists()),
  },
  {
    id: "ecosystem",
    title: "ECOSYSTEM.md overview",
    description:
      "The hand-curated narrative overview of the Hermes Agent ecosystem. Best starting point for 'what is Hermes and what's in the ecosystem' questions.",
    mimeType: "text/markdown",
    load: loadEcosystemMarkdown,
  },
];

for (const { id, title, description, mimeType, load } of resources) {
  server.registerResource(
    `hermes-atlas-${id}`,
    `hermes-atlas://${id}`,
    { title: `Hermes Atlas — ${title}`, description, mimeType },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType, text: await load() }] }),
  );
}

// ── Run ──────────────────────────────────────────────────────────────────

async function main() {
  const subcommand = process.argv[2];
  if (subcommand === "install") {
    process.exit(runInstall(process.argv.slice(3)));
  }
  if (subcommand === "uninstall") {
    process.exit(runUninstall(process.argv.slice(3)));
  }
  if (subcommand === "--help" || subcommand === "-h" || subcommand === "help") {
    printUsage();
    process.exit(0);
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("hermes-atlas-mcp connected on stdio");
}

main().catch((err) => {
  console.error("hermes-atlas-mcp fatal:", err);
  process.exit(1);
});
