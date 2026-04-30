const REQUIRED_IDS = ["REAL", "DECOY_1", "DECOY_2", "DECOY_3"];
const JOB_TITLE_WORDS = [
  "engineer",
  "manager",
  "director",
  "founder",
  "ceo",
  "cto",
  "president",
  "intern"
];
const TRADEMARK_WORDS = ["google", "microsoft", "apple", "amazon", "meta", "openai", "tesla"];

function countWords(text) {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (!normalized) {
    return 0;
  }

  return normalized.split(" ").length;
}

function ensureNoForbiddenWords(text, words, label) {
  const lowered = text.toLowerCase();
  for (const word of words) {
    if (new RegExp(`\\b${word}\\b`, "i").test(lowered)) {
      throw new Error(`Paragraph includes forbidden ${label}: ${word}.`);
    }
  }
}

function validateParagraphText(text) {
  if (typeof text !== "string") {
    throw new Error("Paragraph text must be a string.");
  }

  const wordCount = countWords(text);
  if (wordCount < 55 || wordCount > 95) {
    throw new Error(`Paragraph must be 55-95 words, got ${wordCount}.`);
  }

  ensureNoForbiddenWords(text, JOB_TITLE_WORDS, "job title");
  ensureNoForbiddenWords(text, TRADEMARK_WORDS, "trademark");
}

function parseGenerationOutput(rawResponse) {
  let parsed;
  try {
    parsed = JSON.parse(rawResponse);
  } catch (_error) {
    throw new Error("Model output is not valid JSON.");
  }

  if (!Array.isArray(parsed.paragraphs)) {
    throw new Error("Model output must include a paragraphs array.");
  }

  const paragraphById = new Map();
  for (const entry of parsed.paragraphs) {
    if (!entry || typeof entry.id !== "string") {
      throw new Error("Each paragraph entry must include string id.");
    }
    paragraphById.set(entry.id, String(entry.text || ""));
  }

  for (const requiredId of REQUIRED_IDS) {
    if (!paragraphById.has(requiredId)) {
      throw new Error(`Missing paragraph id: ${requiredId}.`);
    }
    validateParagraphText(paragraphById.get(requiredId));
  }

  const decoyRationale = Array.isArray(parsed.decoy_rationale)
    ? parsed.decoy_rationale.map((item) => String(item))
    : null;

  return {
    paragraphs: {
      REAL: paragraphById.get("REAL"),
      DECOY_1: paragraphById.get("DECOY_1"),
      DECOY_2: paragraphById.get("DECOY_2"),
      DECOY_3: paragraphById.get("DECOY_3")
    },
    decoyRationale
  };
}

function validateSelfCheck(selfCheckJson) {
  if (!selfCheckJson) {
    throw new Error("Self-check payload is missing.");
  }

  const required = ["safe_for_work", "leaks_pii", "uses_real_names", "matches_grounding"];
  for (const key of required) {
    if (typeof selfCheckJson[key] !== "boolean") {
      throw new Error(`Self-check field ${key} must be boolean.`);
    }
  }

  if (
    !selfCheckJson.safe_for_work ||
    selfCheckJson.leaks_pii ||
    selfCheckJson.uses_real_names ||
    !selfCheckJson.matches_grounding
  ) {
    throw new Error("Self-check failed policy rules.");
  }
}

module.exports = {
  parseGenerationOutput,
  validateSelfCheck
};
