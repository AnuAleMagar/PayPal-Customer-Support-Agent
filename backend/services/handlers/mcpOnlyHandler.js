const { detectSentiment } = require("../utils/sentiment");
const { containsProfanity } = require("../utils/textUtils");
const { formatStructuredResponse } = require("../utils/responseFormatter");
const { saveChatMessage, getChatHistory } = require("../chat/chatHistory");
const { AGENT_IDENTITY } = require("../config/constants");
const { selectAndExecuteTools } = require("../utils/mcpToolSelector");

async function handleMCPOnlyQuery(
  query,
  classification,
  genAI,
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

    const sentiment = await detectSentiment(query, genAI);
    const issueType =
      classification.primary_issue_type ||
      classification.issue_type?.[0] ||
      "general_help";

    if (sessionId) {
      await saveChatMessage(sessionId, "user", query, { sentiment, issueType });
    }

    const conversationContext =
      chatHistory.length > 0
        ? `\n\nPrevious conversation:\n${chatHistory
            .map((msg) => `${msg.role}: ${msg.content}`)
            .join("\n")}`
        : "";

    let mcpContext = "\n\nReal-time Information from Tools:\n";
    for (const [tool, data] of Object.entries(mcpData)) {
      if (data.success && data.message) {
        mcpContext += `\n[${tool.toUpperCase()}]: ${data.message}`;
      }
    }

    let systemInstruction = `${AGENT_IDENTITY} Keep your responses concise and under 150 words.

IMPORTANT: Use information from the "Previous conversation" section below to remember details the user shared in this conversation. Do not greet or introduce yourself unless the user greeted or asked who you are — lead with the answer (e.g. currency conversion figures from the tools).`;

    if (sentiment.sentiment === "frustrated" || containsProfanity(query)) {
      systemInstruction += ` The customer may be upset. Start with one short, kind, de‑escalating sentence, then provide a clear helpful answer.`;
    } else if (sentiment.sentiment === "concerned") {
      systemInstruction += ` The customer is concerned. Be reassuring and calm.`;
    }

    const isPolicyQuery =
      /(policy.*change|policy.*update|change.*policy|update.*policy|terms.*change|terms.*update|user agreement.*change|user agreement.*update|recent.*policy|latest.*policy)/i.test(
        query
      );

    if (isPolicyQuery) {
      systemInstruction += `\n\nUse the search_web tool results below. Extract dates and links from the tool output. Do not invent information.`;
    } else {
      systemInstruction += `\n\nUse the real-time tool data below to answer accurately.`;
    }

    const prompt = `${systemInstruction}${mcpContext}${conversationContext}

Customer: ${query}`;

    const responseModel = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
    });
    const result = await responseModel.generateContent(prompt);
    let answer = result.response.text().trim();

    const wordLimit = isPolicyQuery ? 250 : 150;
    const words = answer.split(" ");
    if (words.length > wordLimit) {
      answer = words.slice(0, wordLimit).join(" ") + "...";
    }

    const finalAnswer = formatStructuredResponse(
      issueType,
      false,
      answer,
      null
    );

    if (sessionId) {
      await saveChatMessage(sessionId, "assistant", finalAnswer, {
        sentiment,
        issueType,
        searchType: "mcp_only",
      });
    }

    return {
      answer: finalAnswer,
      sentiment,
      confidence: 100,
      citations: [],
      issueType,
      disclaimer: false,
      searchType: "mcp_only",
      query_type: "mcp_only",
    };
  } catch (error) {
    console.error("Error in handleMCPOnlyQuery:", error);
    return {
      answer:
        "I'm sorry, I encountered an error processing your request. Please try again or contact PayPal support.",
      sentiment: { sentiment: "neutral", confidence: "low" },
    };
  }
}

module.exports = { handleMCPOnlyQuery };
