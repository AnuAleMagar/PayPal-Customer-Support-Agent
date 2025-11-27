const path = require("path");

const MCP_SERVER_SCRIPT = path.resolve(
  __dirname,
  "../../../mcp-server/src/server.js"
);

let clientInstance = null;
let connectPromise = null;
let cachedTools = null;

/**
 * Singleton MCP client — communicates with the tool server via JSON-RPC over stdio.
 */
async function getMcpClient() {
  if (clientInstance) {
    return clientInstance;
  }

  if (!connectPromise) {
    connectPromise = createClient();
  }

  clientInstance = await connectPromise;
  return clientInstance;
}

async function createClient() {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import(
    "@modelcontextprotocol/sdk/client/stdio.js"
  );

  const transport = new StdioClientTransport({
    command: process.env.MCP_SERVER_COMMAND || "node",
    args: [MCP_SERVER_SCRIPT],
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || "development",
    },
    stderr: "inherit",
  });

  const client = new Client(
    { name: "paypal-support-backend", version: "2.0.0" },
    { capabilities: {} }
  );

  await client.connect(transport);

  const { tools } = await client.listTools();
  cachedTools = tools;

  return {
    client,
    async listTools() {
      if (cachedTools) return cachedTools;
      const res = await client.listTools();
      cachedTools = res.tools;
      return cachedTools;
    },
    async callTool(name, args = {}) {
      const result = await client.callTool({
        name,
        arguments: args,
      });

      const text =
        result.content
          ?.filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n") || "";

      return {
        success: !result.isError,
        message: text,
        data: normalizeStructuredData(name, result.structuredContent),
        isError: result.isError,
      };
    },
    getToolsDescription() {
      return formatToolsForPrompt(cachedTools || []);
    },
    async close() {
      try {
        await transport.close();
      } catch (_) {
        /* ignore */
      }
      clientInstance = null;
      connectPromise = null;
      cachedTools = null;
    },
  };
}

function normalizeStructuredData(toolName, structured) {
  if (!structured) return null;
  if (toolName === "search_web" && structured.results) {
    return structured.results;
  }
  if (structured.fees) return structured.fees;
  if (structured.exchange) return structured.exchange;
  if (structured.status) return structured.status;
  if (structured.timeline) return structured.timeline;
  if (structured.timeInfo) return structured.timeInfo;
  return structured;
}

function formatToolsForPrompt(tools) {
  let description = "Available MCP Tools (from tools/list):\n\n";
  for (const tool of tools) {
    description += `**${tool.name}**\n`;
    description += `Description: ${tool.description}\n`;
    description += `Schema: ${JSON.stringify(tool.inputSchema, null, 2)}\n\n`;
  }
  return description;
}

async function shutdownMcpClient() {
  if (clientInstance) {
    await clientInstance.close();
  }
}

module.exports = { getMcpClient, shutdownMcpClient };
