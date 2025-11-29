const QueryRouter = require("./QueryRouter.js");
const { handleGeneralQuery } = require("./handlers/generalHandler.js");
const { handleMCPOnlyQuery } = require("./handlers/mcpOnlyHandler.js");
const {
  handleDocumentationOnlyQuery,
} = require("./handlers/documentationOnlyHandler.js");
const { handleHybridQuery } = require("./handlers/hybridHandler.js");
const { getChatHistory, pool } = require("./chat/chatHistory.js");
const { PINECONE_INDEX } = require("./config/constants.js");
const { getGeminiClientManager } = require("./utils/geminiClientManager.js");

async function handleQuery(query, sessionId) {
  const geminiManager = getGeminiClientManager();

  try {
    return await geminiManager.executeWithRetry(async (genAI) => {
      let dbClient = null;

      const queryRouter = new QueryRouter(genAI);
      const chatHistory = sessionId ? await getChatHistory(sessionId, 5) : [];
      const classification = await queryRouter.classify(query, {
        sessionHistory: chatHistory,
      });

      switch (classification.query_type) {
        case "general":
          return await handleGeneralQuery(query, genAI, sessionId);

        case "mcp_only":
          return await handleMCPOnlyQuery(
            query,
            classification,
            genAI,
            sessionId
          );

        case "documentation_only": {
          const { Pinecone } = await import("@pinecone-database/pinecone");
          const { pipeline } = await import("@xenova/transformers");

          const pinecone = new Pinecone({
            apiKey: process.env.PINECONE_API_KEY,
          });
          const index = pinecone.index(PINECONE_INDEX);
          const embedder = await pipeline(
            "feature-extraction",
            "Xenova/all-mpnet-base-v2"
          );

          dbClient = await pool.connect();
          try {
            return await handleDocumentationOnlyQuery(
              query,
              classification,
              genAI,
              embedder,
              index,
              dbClient,
              sessionId
            );
          } finally {
            if (dbClient) dbClient.release();
          }
        }

        case "hybrid": {
          const { Pinecone } = await import("@pinecone-database/pinecone");
          const { pipeline } = await import("@xenova/transformers");

          const pinecone = new Pinecone({
            apiKey: process.env.PINECONE_API_KEY,
          });
          const index = pinecone.index(PINECONE_INDEX);
          const embedder = await pipeline(
            "feature-extraction",
            "Xenova/all-mpnet-base-v2"
          );

          dbClient = await pool.connect();
          try {
            return await handleHybridQuery(
              query,
              classification,
              genAI,
              embedder,
              index,
              dbClient,
              sessionId
            );
          } finally {
            if (dbClient) dbClient.release();
          }
        }

        default:
          return await handleGeneralQuery(query, genAI, sessionId);
      }
    });
  } catch (error) {
    console.error("Error in handleQuery:", error);
    return {
      answer:
        "I'm sorry, I encountered an error processing your request. Please try again or contact PayPal support.",
      sentiment: { sentiment: "neutral", confidence: "low" },
    };
  }
}

module.exports = { handleQuery };
