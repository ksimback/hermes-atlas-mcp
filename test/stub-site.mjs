// Preloaded into the server process: answers its requests to hermesatlas.com.
const repo = (owner, name, category, description, stars) => ({
  owner, repo: name, name, category, description, stars, url: `https://github.com/${owner}/${name}`,
});

const page = (body) => `<html><header>Site navigation</header>${body}<footer>Privacy</footer></html>`;

const files = {
  "/data/repos.json": [
    repo("NousResearch", "hermes-agent", "Core & Official", "The agent", 9000),
    repo("a", "hermes-telegram", "Integrations & Bridges", "Telegram bot for chat", 50),
    repo("b", "hermesclaw", "Deployment & Infra", "What is the sandbox: the robotics runtime for Hermes", 700),
    repo("c", "memory-box", "Memory & Context", "Stores memories", 10),
    repo("d", "big-memory", "Memory & Context", "Stores more memories", 20),
  ],
  "/data/summaries.json": { "a/hermes-telegram": { summary: "Talk to your agent.", highlights: ["Voice notes"] } },
  "/data/lists.json": [{ slug: "best-memory-providers", title: "Memory", description: "Ranked", filter: { category: "Memory & Context" } }],
  "/data/list-summaries.json": { "best-memory-providers": { entries: { "c/memory-box": "A box." } } },
  "/ECOSYSTEM.md": "# Ecosystem",
  "/guide/": page('<main class="article" id="main"><h1>Guide &amp; help</h1><script>x()</script></main>'),
};

const answers = {
  long: () => new Response("\u200B\u200BUse the installer.\u200E__META__" + JSON.stringify({
    model: "m", sources: [{ label: "Install", url: "https://hermesatlas.com/guide/install/", kind: "Atlas guide" }],
  }) + "__META__\u200E"),
  limited: () => Response.json({ error: "Rate limit reached (15 per-hour for you). Try again later." }, { status: 429 }),
};

globalThis.fetch = async (url, init) => {
  const { pathname } = new URL(url);
  if (pathname === "/api/chat") return answers[JSON.parse(init.body).message]();
  const file = files[pathname];
  if (file === undefined) return new Response("", { status: 404 });
  return typeof file === "string" ? new Response(file) : Response.json(file);
};
