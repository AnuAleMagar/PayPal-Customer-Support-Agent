const { detectSentiment } = require("../utils/sentiment");
const { containsProfanity, isPolicyLikeSource } = require("../utils/textUtils");
const { formatStructuredResponse } = require("../utils/responseFormatter");
const { saveChatMessage, getChatHistory } = require("../chat/chatHistory");
const { logConversation } = require("../../dbHybrid");
const { hybridSearch } = require("../search/hybridSearch");
const { combineHybridAndWebResults } = require("../search/resultCombiner");
const { AGENT_IDENTITY } = require("../config/constants");
const { selectAndExecuteTools } = require("../utils/mcpToolSelector");
const { enhanceQueryForSearch } = require("../utils/queryEnhancer");

async function handleHybridQuery(
  query,
  classification,
  genAI,
  embedder,
  index,
  dbClient,
  sessionId
) {
  try {
    const chatHistory = sessionId ? await getChatHistory(sessionId, 10) : [];
    const mcpData = await selectAndExecuteTools(
      query,
      genAI,
      classification,
      chatHistory
    );

    const enhancedQuery = await enhanceQueryForSearch(
      query,
      classification,
      genAI
    );

    const hybridResults = await hybridSearch(
      enhancedQuery,
      embedder,
      index,
      dbClient
    );

    let finalSearchResults = hybridResults;
    const webData =
      mcpData.search_web || mcpData.web_search || mcpData.websearch;
    if (webData?.success && webData.data?.length) {
      finalSearchResults = combineHybridAndWebResults(
        hybridResults,
        webData.data
      );
    }

    if (finalSearchResults.length === 0) {
      return {
        answer: "No relevant info found. Please contact PayPal support.",
        sentiment: { sentiment: "neutral", confidence: "low" },
      };
    }

    const sentiment = await detectSentiment(query, genAI);
    const issueType =
      classification.primary_issue_type ||
      classification.issue_type?.[0] ||
      "general_help";

    if (sessionId) {
      await saveChatMessage(sessionId, "user", query, { sentiment, issueType });
    }

    const context = finalSearchResults
      .map((chunk, idx) => {
        const content =
          chunk.metadata?.text ||
          chunk.metadata?.preview ||
          chunk.snippet ||
          chunk.title ||
          "No content available";
        return `[Source ${idx + 1} - ${chunk.source}]: ${content}`;
      })
      .join("\n\n");

    let mcpContext = "";
    if (Object.keys(mcpData).length > 0) {
      mcpContext = "\n\nAdditional Real-time Information:\n";
      for (const [tool, data] of Object.entries(mcpData)) {
        if (data.success && data.message) {
          mcpContext += `\n[${tool.toUpperCase()} TOOL]: ${data.message}`;
        }
      }
    }

    const conversationContext =
      chatHistory.length > 0
        ? `\n\nPrevious conversation:\n${chatHistory
            .map((msg) => `${msg.role}: ${msg.content}`)
            .join("\n")}`
        : "";

    const lowerQ = String(query || "").toLowerCase();
    const shouldIntroduce =
      /what\s+is\s+your\s+name|who\s+are\s+you|hello|hi|hey/.test(lowerQ);
    const sawProfanity = containsProfanity(query);

    let systemInstruction = `${AGENT_IDENTITY} Keep your responses concise and under 150 words.`;

    if (shouldIntroduce) {
      systemInstruction += ` If the user asked or greeted, briefly introduce yourself as your PayPal support AI agent.`;
    }

    if (sentiment.sentiment === "frustrated" || sawProfanity) {
      systemInstruction += ` The customer may be upset. Start with one short, kind sentence, then help.`;
    } else if (sentiment.sentiment === "concerned") {
      systemInstruction += ` The customer is concerned. Be reassuring.`;
    }

    systemInstruction += `\n\nPrioritize real-time tool data for live info; use documentation for policies and procedures.`;

    const prompt = `${systemInstruction}

Context from PayPal documentation:
${context}${mcpContext}${conversationContext}

Customer: ${query}`;

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const result = await model.generateContent(prompt);
    let answer = result.response.text().trim();

    const words = answer.split(" ");
    if (words.length > 150) {
      answer = words.slice(0, 150).join(" ") + "...";
    }

    const includeDisclaimer =
      (finalSearchResults[0]?.combinedScore || 0) < 0.5 ||
      /account|legal|attorney|law|court|subpoena/i.test(query);
    const disclaimerText = includeDisclaimer
      ? "This is general information based on available documentation. For specific account issues or legal matters, please contact PayPal support directly."
      : null;

    const finalAnswer = formatStructuredResponse(
      issueType,
      includeDisclaimer,
      answer,
      disclaimerText
    );

    if (sessionId) {
      await saveChatMessage(sessionId, "assistant", finalAnswer, {
        sentiment,
        issueType,
        confidence: finalSearchResults[0]?.combinedScore || 0,
        searchType: "hybrid",
      });
    }

    logConversation({
      sessionId: sessionId || null,
      query,
      issueType,
      sentiment,
      topCitations: finalSearchResults.map((c) => ({
        source: c.metadata?.source || "Unknown",
        channel: c.source,
        isPolicy: isPolicyLikeSource(c.metadata?.source),
        score: c.combinedScore,
      })),
    });

    return {
      answer: finalAnswer,
      sentiment,
      confidence: Math.min(
        100,
        Math.max(
          0,
          Math.round((finalSearchResults[0]?.combinedScore || 0) * 100)
        )
      ),
      citations: finalSearchResults.map((c, idx) => ({
        label: `Source ${idx + 1}`,
        source: c.metadata?.source || c.metadata?.title || "docs",
        isPolicy: isPolicyLikeSource(c.metadata?.source),
        channel: c.source,
        isOfficial: c.isOfficial || false,
        isRecent: c.isRecent || false,
        priority: c.priority || "unknown",
      })),
      issueType,
      disclaimer: includeDisclaimer,
      searchType: "hybrid",
      query_type: "hybrid",
    };
  } catch (error) {
    console.error("Error in handleHybridQuery:", error);
    return {
      answer:
        "I'm sorry, I encountered an error processing your request. Please try again or contact PayPal support.",
      sentiment: { sentiment: "neutral", confidence: "low" },
    };
  }
}

module.exports = { handleHybridQuery };
