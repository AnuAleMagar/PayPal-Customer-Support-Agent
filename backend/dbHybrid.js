const { Pool } = require("pg");
const { getPostgresConfig } = require("../config/postgres.cjs");

let pool;

async function getPool() {
  if (pool) return pool;

  try {
    pool = new Pool(getPostgresConfig());
    return pool;
  } catch (err) {
    console.error("PostgreSQL connection failed:", err.message);
    return null;
  }
}

async function logConversation(entry) {
  try {
    const client = await getPool();
    if (!client) return;

    await client.query(
      `INSERT INTO conversations (session_id, query, issue_type, sentiment, top_citations, created_at) 
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [
        entry.sessionId,
        entry.query,
        entry.issueType,
        JSON.stringify(entry.sentiment),
        JSON.stringify(entry.topCitations)
      ]
    );

  } catch (err) {
    console.error("Failed to log conversation:", err.message);
  }
}

module.exports = { getPool, logConversation };