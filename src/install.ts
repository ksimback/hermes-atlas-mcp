/**
 * install.ts — patch the MCP config of the chosen client to register
 * hermes-atlas. Safe against missing/empty/malformed files and existing
 * entries. No dependencies beyond node built-ins.
 */

import fs from "fs";
import path from "path";
import os from "os";

const SERVER_KEY = "hermes-atlas";
const SERVER_ENTRY = {
  command: "npx",
  args: ["-y", "hermes-atlas-mcp"],
};

const SUPPORTED_CLIENTS = ["claude-desktop", "cursor", "claude-code"] as const;
type Client = (typeof SUPPORTED_CLIENTS)[number];

interface ConfigLocation {
  path: string;
  note: string;
}

function resolveConfigPath(client: Client): ConfigLocation {
  const home = os.homedir();
  const platform = process.platform;

  if (client === "claude-desktop") {
    if (platform === "darwin") {
      return {
        path: path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json"),
        note: "Claude Desktop on macOS",
      };
    }
    if (platform === "win32") {
      const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
      return {
        path: path.join(appData, "Claude", "claude_desktop_config.json"),
        note: "Claude Desktop on Windows",
      };
    }
    return {
      path: path.join(home, ".config", "Claude", "claude_desktop_config.json"),
      note: "Claude Desktop on Linux (unofficial)",
    };
  }

  if (client === "cursor") {
    return {
      path: path.join(home, ".cursor", "mcp.json"),
      note: "Cursor global MCP config",
    };
  }

  return {
    path: path.join(home, ".claude.json"),
    note: "Claude Code user-level config",
  };
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readConfig(filePath: string): { config: JsonObject; servers: JsonObject; existed: boolean } {
  if (!fs.existsSync(filePath)) return { config: {}, servers: {}, existed: false };
  const raw = fs.readFileSync(filePath, "utf-8").trim();
  let config: unknown;
  try {
    config = raw ? JSON.parse(raw) : {};
  } catch (e) {
    throw new Error(
      `The config file at ${filePath} is not valid JSON. Fix it manually or move it aside, then re-run. Parse error: ${(e as Error).message}`,
    );
  }
  if (!isObject(config)) throw new Error(`The config file at ${filePath} does not contain a JSON object.`);
  const servers = config.mcpServers ?? {};
  if (!isObject(servers)) throw new Error(`"mcpServers" in ${filePath} is not an object. Fix it manually, then re-run.`);
  return { config, servers, existed: true };
}

function writeJson(filePath: string, data: JsonObject) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf-8");
}

interface Options {
  client: Client;
  force: boolean;
  printOnly: boolean;
}

/** Returns the options, or an exit code when there is nothing to run. */
function parseArgs(argv: string[]): Options | number {
  let client: string | undefined;
  let force = false;
  let printOnly = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--client") {
      client = argv[++i];
    } else if (a.startsWith("--client=")) {
      client = a.slice(9);
    } else if (a === "--force" || a === "-f" || a === "--yes" || a === "-y") {
      force = true;
    } else if (a === "--print" || a === "--dry-run") {
      printOnly = true;
    } else if (a === "--help" || a === "-h") {
      printUsage();
      return 0;
    } else {
      console.error(`Unknown option "${a}". Run with --help to see the options.`);
      return 1;
    }
  }
  if (!client) {
    printUsage();
    return 1;
  }
  const known = SUPPORTED_CLIENTS.find((c) => c === client);
  if (!known) {
    console.error(`Unknown client "${client}". Supported: ${SUPPORTED_CLIENTS.join(", ")}.`);
    return 1;
  }
  return { client: known, force, printOnly };
}

export function printUsage() {
  console.log(`hermes-atlas-mcp — register the Hermes Atlas MCP server with an AI client

Usage:
  npx hermes-atlas-mcp install --client <client> [--force] [--print]
  npx hermes-atlas-mcp uninstall --client <client> [--print]

Clients:
  claude-desktop    Claude Desktop (macOS, Windows, Linux)
  cursor            Cursor (global ~/.cursor/mcp.json)
  claude-code       Claude Code (~/.claude.json)

Options:
  --client <name>   Which client to configure (required)
  --force, -y       Overwrite an existing "hermes-atlas" entry
  --print           Show what would change without modifying any files

Examples:
  npx hermes-atlas-mcp install --client claude-desktop
  npx hermes-atlas-mcp install --client cursor --force
  npx hermes-atlas-mcp uninstall --client claude-desktop --print

Afterwards, fully quit and reopen the client so it picks up the new config.`);
}

export function runInstall(argv: string[]): number {
  const options = parseArgs(argv);
  if (typeof options === "number") return options;

  const loc = resolveConfigPath(options.client);
  let current: ReturnType<typeof readConfig>;
  try {
    current = readConfig(loc.path);
  } catch (e) {
    console.error((e as Error).message);
    return 2;
  }
  const { config, servers, existed } = current;
  const alreadyPresent = Object.hasOwn(servers, SERVER_KEY);

  if (alreadyPresent && !options.force) {
    console.log(`${loc.note}: an "mcpServers.${SERVER_KEY}" entry already exists at:`);
    console.log(`  ${loc.path}`);
    console.log(`Re-run with --force to overwrite it, or edit the file manually.`);
    return 0;
  }

  if (options.printOnly) {
    // Only our own entry: other servers' entries can hold API keys.
    console.log(`Would ${alreadyPresent ? "replace" : "add"} this "mcpServers" entry in ${loc.path}:\n`);
    console.log(JSON.stringify({ [SERVER_KEY]: SERVER_ENTRY }, null, 2));
    console.log(`\n(no changes made — --print was set)`);
    return 0;
  }

  try {
    writeJson(loc.path, { ...config, mcpServers: { ...servers, [SERVER_KEY]: SERVER_ENTRY } });
  } catch (e) {
    console.error(`Failed to write ${loc.path}: ${(e as Error).message}`);
    return 3;
  }

  const verb = existed ? (alreadyPresent ? "Updated" : "Added to") : "Created";
  console.log(`✓ ${verb} ${loc.note} config at:`);
  console.log(`    ${loc.path}`);
  console.log(`\nNext steps:`);
  console.log(`  1. Fully quit and reopen the client (closing the window is NOT enough).`);
  console.log(`  2. Start a new chat and look for the tools: search_projects,`);
  console.log(`     get_project, list_by_category, get_guide, ask_atlas.`);
  console.log(`  3. Try asking "search the Hermes atlas for memory providers".\n`);
  return 0;
}

export function runUninstall(argv: string[]): number {
  const options = parseArgs(argv);
  if (typeof options === "number") return options;

  const loc = resolveConfigPath(options.client);
  let current: ReturnType<typeof readConfig>;
  try {
    current = readConfig(loc.path);
  } catch (e) {
    console.error((e as Error).message);
    return 2;
  }
  if (!Object.hasOwn(current.servers, SERVER_KEY)) {
    console.log(`No "${SERVER_KEY}" entry found in ${loc.path}. Nothing to remove.`);
    return 0;
  }

  if (options.printOnly) {
    console.log(`Would remove the "${SERVER_KEY}" entry from ${loc.path}.`);
    console.log(`(no changes made — --print was set)`);
    return 0;
  }

  const { [SERVER_KEY]: _removed, ...restServers } = current.servers;
  try {
    writeJson(loc.path, { ...current.config, mcpServers: restServers });
  } catch (e) {
    console.error(`Failed to write ${loc.path}: ${(e as Error).message}`);
    return 3;
  }
  console.log(`✓ Removed "${SERVER_KEY}" from ${loc.note} at:`);
  console.log(`    ${loc.path}`);
  console.log(`\nRestart the client to pick up the change.`);
  return 0;
}
