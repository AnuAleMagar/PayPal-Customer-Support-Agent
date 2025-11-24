const path = require("path");
const dotenv = require("dotenv");

// Root .env first, then backend/.env overrides (if present)
dotenv.config({ path: path.join(__dirname, "../../.env") });
dotenv.config({ path: path.join(__dirname, "../.env") });

const PORT = process.env.PORT || 5000;
module.exports = { PORT };