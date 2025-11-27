const { getMcpClient } = require("../mcp/mcpClient");

/**
 * AI tool selection + execution via MCP JSON-RPC (tools/call).
 */
async function selectAndExecuteTools(
  query,
  genAI,
  classification,
  chatHistory = []
) {
  const mcp = await getMcpClient();
  const toolsDescription = mcp.getToolsDescription();

  const conversationContext =
    chatHistory.length > 0
      ? `\n\nPrevious conversation:\n${chatHistory
          .map((msg) => `${msg.role}: ${msg.content}`)
          .join("\n")}`
      : "";

  const toolSelectionPrompt = `You are a tool selection assistant. Based on the user's query, decide which MCP tool(s) to call and what arguments to pass.

${toolsDescription}

User Query: "${query}"
${conversationContext}

Respond with ONLY valid JSON:
{
  "tools": [
    { "name": "tool_name", "arguments": { "arg1": "value1" } }
  ]
}

Rules:
- Extract arguments from the query (e.g. "100 dollar" → amount: 100, fromCurrency: "USD")
- Map currency terms: dollar→USD, nrs/npr→NPR, euro→EUR
- Datetime queries → get_datetime; include location if mentioned
- Fee calculations with amounts → calculate_fees; include paymentType when mentioned
- Policy change queries → search_web
- If no tool needed: {"tools": []}
- Return ONLY JSON`;

  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
  const toolSelectionResult = await model.generateContent(toolSelectionPrompt);
  const toolSelectionResponse = toolSelectionResult.response.text().trim();

  let toolCalls = [];
  try {
    let jsonText = toolSelectionResponse.trim();
    if (jsonText.includes("```json")) {
      jsonText = jsonText.split("```json")[1].split("```")[0].trim();
    } else if (jsonText.includes("```")) {
      jsonText = jsonText.split("```")[1].split("```")[0].trim();
    }
    const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
    if (jsonMatch) jsonText = jsonMatch[0];
    const parsed = JSON.parse(jsonText);
    toolCalls = parsed.tools || [];
  } catch (error) {
    console.error("⚠️ Failed to parse AI tool selection:", error.message);
  }

  const mcpData = {};
  for (const toolCall of toolCalls) {
    try {
      const toolResult = await mcp.callTool(
        toolCall.name,
        toolCall.arguments || {}
      );
      if (toolResult) {
        mcpData[toolCall.name] = toolResult;
      }
    } catch (error) {
      console.error(`❌ MCP tools/call ${toolCall.name}:`, error.message);
      mcpData[toolCall.name] = {
        success: false,
        message: `Error: ${error.message}`,
      };
    }
  }

  return mcpData;
}

module.exports = { selectAndExecuteTools };
