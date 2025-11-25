/**
 * Shared PostgreSQL config for backend and mcp-server.
 * Set POSTGRES_SSL=true for Supabase (required).
 */
const path = require("path");
const fs = require("fs");
const root = path.join(__dirname, "..");

function loadEnvFiles() {
  const dotenvPaths = [
    path.join(root, "backend/node_modules/dotenv"),
    path.join(root, "mcp-server/node_modules/dotenv"),
  ];
  let dotenv;
  for (const p of dotenvPaths) {
    try {
      dotenv = require(p);
      break;
    } catch (_) {
      /* try next */
    }
  }
  if (dotenv) {
    dotenv.config({ path: path.join(root, ".env") });
    dotenv.config({ path: path.join(root, "backend/.env") });
    return;
  }
  // Fallback: parse KEY=VALUE lines without dotenv package
  for (const envPath of [
    path.join(root, ".env"),
    path.join(root, "backend/.env"),
  ]) {
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
      }
    }
  }
}

loadEnvFiles();

function getConnectionString() {
  return (
    process.env.DATABASE_URL ||
    process.env.CONNECTION_STRING ||
    process.env.SUPABASE_CONNECTION_STRING
  );
}

function getPostgresConfig() {
  const connectionString = getConnectionString();
  const useSsl =
    process.env.POSTGRES_SSL === "true" ||
    process.env.SUPABASE_DB === "true" ||
    /supabase\.co|pooler\.supabase\.com/i.test(
      process.env.POSTGRES_HOST || connectionString || ""
    );

  if (connectionString) {
    const config = { connectionString };
    if (useSsl) {
      config.ssl = { rejectUnauthorized: false };
    }
    return config;
  }

  const config = {
    user: process.env.POSTGRES_USER || "postgres",
    host: process.env.POSTGRES_HOST || "localhost",
    database: process.env.POSTGRES_DATABASE || "postgres",
    password: process.env.POSTGRES_PASSWORD,
    port: parseInt(process.env.POSTGRES_PORT || "5432", 10),
  };

  if (useSsl) {
    config.ssl = { rejectUnauthorized: false };
  }

  return config;
}

module.exports = { getPostgresConfig };
