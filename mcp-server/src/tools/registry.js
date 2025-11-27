import { Pool } from "pg";
import { createRequire } from "module";
import { CurrencyExchangeService } from "../components/currencyExchange.js";
import { WebSearchService } from "../components/webSearch.js";
import { FeeCalculatorEnhancedService } from "../components/feeCalculatorEnhanced.js";
import { ApiStatusChecker } from "../components/apiStatusChecker.js";
import { TransactionTimelineService } from "../components/transactionTimeline.js";
import { DateTimeService } from "../components/dateTime.js";

/** Single source of truth for MCP tools/list and tools/call */
export const TOOL_DEFINITIONS = [
  {
    name: "convert_currency",
    description: "Convert between currencies and get exchange rates",
    inputSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "Amount to convert (default: 1)",
        },
        fromCurrency: {
          type: "string",
          description: "Source currency code (e.g., USD, EUR, NPR)",
        },
        toCurrency: {
          type: "string",
          description: "Target currency code (e.g., USD, EUR, NPR)",
        },
      },
      required: ["fromCurrency", "toCurrency"],
    },
  },
  {
    name: "search_web",
    description:
      "Search the web for recent PayPal information, policy changes, outages, or news",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query about PayPal",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "calculate_fees",
    description:
      "Calculate PayPal transaction fees using official fee tables. Extract paymentType when mentioned (e.g. PayPal Checkout, PayPal balance or a bank account).",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number", description: "Transaction amount" },
        transactionType: {
          type: "string",
          enum: ["domestic", "international"],
          description: "Type of transaction",
        },
        accountType: {
          type: "string",
          enum: ["personal", "business"],
          description: "PayPal account type",
        },
        paymentType: {
          type: "string",
          description:
            "Payment type (e.g. PayPal Checkout, QR code Transactions, PayPal balance or a bank account)",
        },
        paymentMethod: {
          type: "string",
          description: "Legacy alias for paymentType",
        },
        currency: { type: "string", description: "Currency code (default USD)" },
        feeCategory: {
          type: "string",
          enum: ["merchant", "consumer", "auto"],
          description: "Fee category (default auto)",
        },
      },
      required: ["amount"],
    },
  },
  {
    name: "check_status",
    description: "Check PayPal service status and outages",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "estimate_timeline",
    description: "Estimate transaction hold timelines",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number", description: "Transaction amount" },
        accountAge: {
          type: "string",
          enum: ["new_account", "established_account"],
        },
        riskLevel: {
          type: "string",
          enum: ["low_risk", "medium_risk", "high_risk"],
        },
      },
    },
  },
  {
    name: "get_datetime",
    description:
      "Get current date and time, optionally for a location (Nepal, India, US, etc.)",
    inputSchema: {
      type: "object",
      properties: {
        location: {
          type: "string",
          description: "Location or timezone name",
        },
      },
    },
  },
];

const require = createRequire(import.meta.url);
const { getPostgresConfig } = require("../../../config/postgres.cjs");

export function createToolContext() {
  const dbPool = new Pool(getPostgresConfig());

  return {
    dbPool,
    currencyService: new CurrencyExchangeService(),
    webSearchService: new WebSearchService(),
    statusChecker: new ApiStatusChecker(),
    feeCalculatorEnhanced: new FeeCalculatorEnhancedService(dbPool),
    timelineService: new TransactionTimelineService(),
    dateTimeService: new DateTimeService(),
  };
}

function isPolicyQuery(query) {
  return /(policy.*change|policy.*update|change.*policy|update.*policy|terms.*change|terms.*update|user agreement.*change|user agreement.*update|recent.*policy|latest.*policy)/i.test(
    query
  );
}

function formatWebSearchResults(results, query) {
  const policy = isPolicyQuery(query);
  if (results.length === 0) {
    const message = policy
      ? `No policy updates found for: ${query}. Please check PayPal's official policy pages.`
      : `No recent results found for: ${query}`;
    return { text: message, structured: { results: [] } };
  }

  const resultLimit = policy ? 5 : 3;
  const formattedResults = results.map((r) => ({
    ...r,
    combinedScore: r.score || 0.8,
    metadata: {
      title: r.title,
      text: r.snippet,
      preview: r.snippet,
      source: r.link,
    },
    isRecent: !policy,
    isOfficial: /paypal\.com\/(legal|legalhome|.*policy)/i.test(r.link),
  }));

  const displayed = formattedResults.slice(0, resultLimit);
  const header = policy
    ? `Found ${results.length} policy update${results.length !== 1 ? "s" : ""} from PayPal's official pages:\n\n`
    : `Found ${results.length} recent result${results.length !== 1 ? "s" : ""}:\n\n`;

  const body = displayed
    .map((r, i) => {
      const badge =
        policy && r.isOfficial ? "[OFFICIAL] " : "";
      return `${i + 1}. ${badge}${r.title}\n   ${r.snippet}\n   🔗 ${r.link}`;
    })
    .join("\n\n");

  return {
    text: header + body,
    structured: { results: formattedResults },
  };
}

/**
 * Execute a tool and return MCP CallToolResult shape.
 */
export async function executeTool(name, args, ctx) {
  try {
    switch (name) {
      case "convert_currency": {
        const { fromCurrency, toCurrency, amount = 1 } = args || {};
        if (!fromCurrency || !toCurrency) {
          return errorResult("Missing required arguments: fromCurrency and toCurrency");
        }
        const result = await ctx.currencyService.getExchangeRate(
          fromCurrency,
          toCurrency,
          amount
        );
        const from = ctx.currencyService.formatCurrency(
          result.amount,
          result.from_currency
        );
        const to = ctx.currencyService.formatCurrency(
          result.converted_amount,
          result.to_currency
        );
        return okResult(
          `💱 Currency Conversion:\n\n${from} = ${to}\n\nExchange Rate: 1 ${result.from_currency} = ${result.exchange_rate} ${result.to_currency}\n\n*Rate as of ${new Date(result.timestamp).toLocaleString()}*`,
          { exchange: result }
        );
      }

      case "search_web": {
        const query = args?.query || "";
        if (!query) {
          return errorResult("Missing required argument: query");
        }
        const results = await ctx.webSearchService.searchPayPalWeb(query);
        const { text, structured } = formatWebSearchResults(results, query);
        return okResult(text, structured);
      }

      case "calculate_fees": {
        const {
          amount,
          transactionType = "domestic",
          accountType = "personal",
          paymentType = null,
          paymentMethod = null,
          currency = "USD",
          feeCategory = "auto",
        } = args || {};
        if (!amount) {
          return errorResult("Missing required argument: amount");
        }
        const result = await ctx.feeCalculatorEnhanced.calculateFees({
          amount,
          transactionType,
          accountType,
          paymentType: paymentType || paymentMethod,
          currency,
          feeCategory,
        });
        if (!result.success) {
          return errorResult(result.error || "Fee calculation failed");
        }
        return okResult(result.message || "Fee calculation completed", {
          fees: result.data,
        });
      }

      case "check_status": {
        const result = await ctx.statusChecker.getStatusResponse();
        return okResult(result.message || "Status check completed", {
          status: result.statusData,
        });
      }

      case "estimate_timeline": {
        const amount = args?.amount ?? 100;
        const queryStr = `$${amount}`;
        const result = await ctx.timelineService.handleTimelineQuery(queryStr);
        return okResult(
          result.message || "Timeline estimation completed",
          result.data ? { timeline: result.data } : undefined
        );
      }

      case "get_datetime": {
        const location = args?.location || null;
        const query = location
          ? `what is the time now in ${location}`
          : "what is the time now";
        const result = await ctx.dateTimeService.execute(query, location);
        if (!result.success) {
          return errorResult(result.message);
        }
        return okResult(result.message, { timeInfo: result.timeInfo });
      }

      default:
        return errorResult(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return errorResult(`Error executing tool ${name}: ${err.message}`);
  }
}

function okResult(text, structuredContent) {
  const result = {
    content: [{ type: "text", text }],
  };
  if (structuredContent) {
    result.structuredContent = structuredContent;
  }
  return result;
}

function errorResult(message) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}
