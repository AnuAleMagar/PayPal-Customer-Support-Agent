# PayPal Customer Support Agent

A PayPal support assistant that combines **hybrid RAG** (documentation search) with **MCP tools** (live data, fees, currency, web search). Users chat in a React UI; the Express backend classifies each question, routes it to the right handler, and returns grounded answers with citations when available.

---

## What it does

| Capability | How it works |
|------------|--------------|
| **Policy & how-to questions** | Hybrid search over PayPal docs: semantic vectors (Pinecone) + lexical search (PostgreSQL `chunks` table) |
| **Live / computed answers** | MCP tools: currency conversion, fee calculation, service status, timelines, date/time, web search |
| **Mixed questions** | e.g. "Is PayPal down and what's the refund policy?" — documentation + MCP in one response |
| **General chat** | Non-PayPal questions answered directly without retrieval |
| **Session memory** | Chat history stored in PostgreSQL per `sessionId` |

---

## Architecture

```
Frontend (React + Vite)
        │
        │ POST /api/query
        ▼
Backend (Express)
  ├── QueryRouter  ──── classifies query type
  ├── generalHandler
  ├── documentationOnlyHandler  ── Pinecone + PostgreSQL BM25
  ├── mcpOnlyHandler            ── MCP tools via stdio JSON-RPC
  └── hybridHandler             ── documentation + MCP combined
        │
        ├── PostgreSQL  (chunks, chat_history)
        ├── Pinecone    (vector index)
        ├── Gemini      (classification + answers)
        └── MCP Server  (stdio child process)
              ├── convert_currency
              ├── calculate_fees
              ├── search_web
              ├── check_status
              ├── estimate_timeline
              └── get_datetime
```

**Query types** (from `QueryRouter`):

- `general` — not PayPal-related
- `documentation_only` — policies, procedures, fee rates / structure
- `mcp_only` — currency, status, fee calculation, web search, date/time
- `hybrid` — needs both documentation and MCP tools

---

## Tech stack

| Layer | Technologies |
|-------|--------------|
| **Frontend** | React 19, Vite 7, Tailwind CSS, Axios, react-markdown |
| **Backend** | Node.js, Express 5, Google Generative AI (Gemini 2.5 Flash) |
| **RAG** | Pinecone (semantic), PostgreSQL full-text + `chunks` (lexical), `@xenova/transformers` (`all-mpnet-base-v2`) |
| **MCP** | `@modelcontextprotocol/sdk` — stdio transport between backend and `mcp-server` |
| **Database** | PostgreSQL (e.g. Supabase) — `chunks`, `chat_history`, `conversations`, fee tables |
| **Optional** | Google Custom Search API (MCP `search_web`), multiple `GEMINI_API_KEY_*` for rate-limit rotation |

---

## Prerequisites

- **Node.js 18+**
- **PostgreSQL** with schema and data loaded (`chunks`, `chat_history`, `conversations`, fee tables)
- **Pinecone** index populated with documentation embeddings (dimension: 768 → padded to 1024)
- API keys:
  - `GEMINI_API_KEY` (required; optional `GEMINI_API_KEY_2` … `_5` for rotation)
  - `PINECONE_API_KEY` + `PINECONE_INDEX`
  - `CONNECTION_STRING` or `DATABASE_URL` for Postgres
  - `GOOGLE_WEB_KEY` + `GOOGLE_SEARCH_ID` for MCP web search (optional)

---

## Quick start

### 1. Install dependencies

```bash
cd backend && npm install
cd ../frontend && npm install
cd ../mcp-server && npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` and set:

| Variable | Purpose |
|----------|---------|
| `CONNECTION_STRING` or `DATABASE_URL` | PostgreSQL URI |
| `POSTGRES_SSL=true`, `SUPABASE_DB=true` | Required for Supabase |
| `GEMINI_API_KEY` | Gemini API key |
| `PINECONE_API_KEY` | Pinecone API key |
| `PINECONE_INDEX` | Pinecone index name |
| `PINECONE_NAMESPACE` | Optional namespace (default: `""`) |
| `PORT` | Backend port (default `5000`) |
| `GOOGLE_WEB_KEY`, `GOOGLE_SEARCH_ID` | MCP `search_web` tool |

Optional:

| Variable | Purpose |
|----------|---------|
| `GEMINI_API_KEY_2` … `_5` | Rotate keys on 429 errors |
| `AGENT_NAME` | Display label (default: `PayPal Support AI`) |
| `MCP_SERVER_COMMAND` | Node binary for MCP child (default: `node`) |

### 3. Verify database

```bash
cd backend && npm run db:verify
```

Expected output: `Database OK: { now: ... }`

### 4. Run development servers

```bash
# Terminal 1 — API (port 5000) + MCP child process
cd backend && npm run dev

# Terminal 2 — Vite UI (port 5173)
cd frontend && npm run dev
```

Open `http://localhost:5173`. The UI calls `http://localhost:5000/api`.

On startup the backend connects to the MCP server before listening; if MCP fails, the process exits.

---

## API

Base URL: `http://localhost:5000/api`

### `POST /api/query`

**Body:**
```json
{
  "question": "How do I request a refund?",
  "sessionId": "optional-uuid"
}
```

**Response:** JSON with `answer`, `sentiment`, `citations`, `confidence`, `query_type`.

### `GET /api/chat/history/:sessionId`

Returns prior messages for a session. Query param: `limit` (default `100`).

---

## MCP tools

| Tool | Description | Key inputs |
|------|-------------|------------|
| `convert_currency` | Exchange rates and conversion | `fromCurrency`, `toCurrency`, `amount` |
| `calculate_fees` | PayPal fees from DB fee tables | `amount`, `transactionType`, `accountType`, `paymentType`, `currency` |
| `search_web` | Recent PayPal news, outages, policy changes | `query` |
| `check_status` | PayPal service status | — |
| `estimate_timeline` | Hold / release timeline estimates | `amount`, `accountAge`, `riskLevel` |
| `get_datetime` | Current date/time by location | `location` (optional) |

Inspect tools locally:
```bash
cd mcp-server && npm run inspector
```

---

## How a query is processed

1. **Classify** — `QueryRouter` (Gemini) returns `query_type`, `issue_type`, `requires_mcp_tools`
2. **Route**
   - `general` → direct Gemini reply
   - `documentation_only` → query enhancement → hybrid search (Pinecone + Postgres) → Gemini answer
   - `mcp_only` → Gemini selects tools + args → `tools/call` → formatted response
   - `hybrid` → MCP tools + hybrid search → combined context → Gemini answer
3. **Persist** — messages written to PostgreSQL when `sessionId` is provided

---

## Production

```bash
cd frontend && npm run build
cd ../backend && npm start
```

Serve `frontend/dist` via a static host or reverse-proxy it alongside the API. Update `API_BASE_URL` in `frontend/src/utils/api.js` for non-local deployments.

---

## Project layout

```
PayPalCustomerSupportAgent/
├── backend/
│   ├── index.js                  # Entry: MCP connect + HTTP server
│   ├── appHybrid.js              # Express app + routes
│   ├── controllers/              # chatControllerHybrid
│   └── services/
│       ├── QueryRouter.js        # Query classification
│       ├── handlers/             # general, mcp_only, documentation, hybrid
│       ├── search/               # hybridSearch, resultCombiner
│       ├── mcp/                  # MCP stdio client
│       └── utils/                # Gemini manager, tool selector, formatting
├── frontend/                     # React chat UI (Vite)
├── mcp-server/                   # PayPal MCP tools (stdio)
│   └── src/
│       ├── server.js
│       └── tools/registry.js
├── config/
│   └── postgres.cjs              # Shared DB config
└── .env.example                  # Environment template
```

---

## Troubleshooting

| Issue | Things to check |
|-------|-----------------|
| Server exits on start | MCP server path / `node` available; Postgres reachable; `GEMINI_API_KEY` set |
| Empty documentation answers | `PINECONE_INDEX` set; `chunks` table populated; `PINECONE_API_KEY` valid |
| Web search fails | `GOOGLE_WEB_KEY`, `GOOGLE_SEARCH_ID` in `.env` |
| Fee tool errors | Postgres fee tables seeded |
| Frontend cannot reach API | Backend on `PORT`; CORS origin matches frontend URL |

---

## License

ISC. PayPal trademarks belong to PayPal; this project is a support-agent demo, not an official PayPal product.
