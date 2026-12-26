import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));

/** Starts the built server over stdio. `call` returns a tool's text and throws on tool errors. */
export async function connect(nodeArgs = []) {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [...nodeArgs, SERVER], env: { ...process.env } }));
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 100_000 });
    if (result.isError) throw new Error(result.content[0].text);
    return result.content[0].text;
  };
  return { client, call };
}
