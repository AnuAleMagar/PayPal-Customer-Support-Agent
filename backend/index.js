const app = require("./appHybrid");
const config = require("./utils/config");
const logger = require("./utils/logger");
const { getMcpClient, shutdownMcpClient } = require("./services/mcp/mcpClient");

async function start() {
  try {
    await getMcpClient();
  } catch (err) {
    logger.error("Failed to connect MCP client:", err.message);
    process.exit(1);
  }

  const server = app.listen(config.PORT, () => {
    logger.info(`Server running on port ${config.PORT}`);
  });

  const shutdown = async (signal) => {
    logger.info(`${signal} received, shutting down...`);
    server.close(async () => {
      await shutdownMcpClient();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((err) => {
  logger.error("Startup failed:", err);
  process.exit(1);
});
