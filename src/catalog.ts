/**
 * catalog.ts — fetches Hermes Atlas catalog data from hermesatlas.com
 *
 * All data is public. We fetch over HTTP, cache in-memory for 1 hour, and
 * refresh on demand. Bundling the static JSON would work but goes stale
 * fast (the catalog gains repos weekly).
 */

export const SITE_URL = "https://hermesatlas.com";
const TTL_MS = 60 * 60 * 1000; // 1h

export interface Repo {
  owner: string;
  repo: string;
  name: string;
  description: string;
  stars: number;
  url: string;
  official?: boolean;
  category: string;
}

export interface Summary {
  summary: string;
  highlights: string[];
}

export interface List {
  slug: string;
  title: string;
  description: string;
  filter?: { category?: string };
}

export interface ListSummary {
  entries: Record<string, string>;
}

const cache = new Map<string, { value: unknown; fetchedAt: number }>();

async function fetchCached<T>(path: string, parse: (res: Response) => Promise<T>): Promise<T> {
  const url = `${SITE_URL}${path}`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
    return cached.value as T;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  const value = await parse(res);
  cache.set(url, { value, fetchedAt: Date.now() });
  return value;
}

const fetchJson = <T>(path: string) => fetchCached<T>(path, (res) => res.json() as Promise<T>);

export function loadRepos(): Promise<Repo[]> {
  return fetchJson<Repo[]>("/data/repos.json");
}

export function loadSummaries(): Promise<Record<string, Summary>> {
  return fetchJson<Record<string, Summary>>("/data/summaries.json");
}

export function loadLists(): Promise<List[]> {
  return fetchJson<List[]>("/data/lists.json");
}

export function loadListSummaries(): Promise<Record<string, ListSummary>> {
  return fetchJson<Record<string, ListSummary>>("/data/list-summaries.json");
}

export function loadEcosystemMarkdown(): Promise<string> {
  return fetchCached("/ECOSYSTEM.md", (res) => res.text());
}

// Every project here is about Hermes, so the word says nothing about relevance.
const STOPWORDS = new Set(
  "an and are as at best by can do for from hermes how in is it me of on or some that the there to what which with".split(" "),
);

/**
 * Lightweight relevance search over the catalog (name/description/summary/category).
 * Ranked by presence of match terms with a small bonus for title hits and
 * official/high-star projects.
 */
export function searchRepos(
  repos: Repo[],
  summaries: Record<string, Summary>,
  query: string,
  options: { category?: string; limit?: number } = {},
): Array<Repo & { score: number; summary?: string }> {
  const limit = options.limit ?? 10;
  const words = (query.toLowerCase().match(/[\p{L}\p{N}]+(?:[-_.][\p{L}\p{N}]+)*/gu) ?? []).filter(
    (word) => word.length > 1,
  );
  const meaningful = words.filter((word) => !STOPWORDS.has(word));
  const terms = (meaningful.length > 0 ? meaningful : words).map((word) => ({
    word,
    // Start of a word only, so "bot" finds "bots" but not "robotics".
    pattern: new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/\./g, "\\.")}`, "gu"),
  }));

  if (terms.length === 0) return [];

  return repos
    .filter((r) => !options.category || r.category === options.category)
    .map((r) => {
      const key = `${r.owner}/${r.repo}`;
      const summary = summaries[key]?.summary || "";
      const haystack = [
        r.name,
        r.repo,
        r.owner,
        r.description,
        r.category,
        summary,
      ].join(" ").toLowerCase();

      const name = `${r.owner}/${r.repo}`.toLowerCase();

      let score = 0;
      for (const { word, pattern } of terms) {
        if (name.includes(word)) score += 5;
        score += Math.min(haystack.match(pattern)?.length ?? 0, 3);
      }

      if (score > 0 && r.official) score += 1;
      if (score > 0 && r.stars >= 1000) score += 1;

      return { ...r, score, summary };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (b.stars || 0) - (a.stars || 0);
    })
    .slice(0, limit);
}
