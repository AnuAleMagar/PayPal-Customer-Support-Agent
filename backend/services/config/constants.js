require("dotenv").config();

const PINECONE_INDEX = process.env.PINECONE_INDEX;
const PINECONE_NAMESPACE = process.env.PINECONE_NAMESPACE || "";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const AGENT_NAME = process.env.AGENT_NAME || "PayPal Support AI";
const AGENT_IDENTITY = `You are an AI agent and PayPal customer support assistant. Do not use a personal or human name (never say name or similar). If the user greets you or asks who you are, say briefly: "Hello! I'm your PayPal support AI agent." For other questions, answer directly without introducing yourself unless it helps the reply.`;
const TOP_K = 3;

module.exports = {
  PINECONE_INDEX,
  PINECONE_NAMESPACE,
  GEMINI_API_KEY,
  AGENT_NAME,
  AGENT_IDENTITY,
  TOP_K,
};
