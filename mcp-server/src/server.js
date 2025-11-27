#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import {
  TOOL_DEFINITIONS,
  createToolContext,
  executeTool,
} from "./tools/registry.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });
dotenv.config({ path: path.join(__dirname, "../../.env") });

class PayPalMCPServer {
  constructor() {
    this.ctx = createToolContext();
    this.server = new Server(
      { name: "paypal-support-tools", version: "2.0.0" },
      { capabilities: { tools: {} } }
    );
    this.registerHandlers();
  }

  registerHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: TOOL_DEFINITIONS,
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      return executeTool(name, args ?? {}, this.ctx);
    });
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error("PayPal MCP server running on stdio (JSON-RPC)");
  }
}

const server = new PayPalMCPServer();
server.run().catch((err) => {
  console.error("MCP server failed:", err);
  process.exit(1);
});
