/**
 * Format chat response (optional disclaimer only; no "Issue:" header).
 */
function formatStructuredResponse(
  _issueType,
  includeDisclaimer,
  rawAnswer,
  disclaimer
) {
  return [rawAnswer, includeDisclaimer && disclaimer && `Disclaimer: ${disclaimer}`]
    .filter(Boolean)
    .join("\n\n");
}

module.exports = { formatStructuredResponse };
