const FACT_FIELDS = ["fact_a", "fact_b", "fact_c"];

function normalizeWhitespace(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ");
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findBlockedTerm(text, blockedTerms) {
  const normalized = normalizeWhitespace(text).toLowerCase();
  for (const term of blockedTerms) {
    const pattern = new RegExp(`\\b${escapeRegex(term)}\\b`, "i");
    if (pattern.test(normalized)) {
      return term;
    }
  }

  return null;
}

function normalizeFactForDisplay(rawFact) {
  const normalized = normalizeWhitespace(rawFact);
  if (!normalized) {
    return normalized;
  }

  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function validateFacts({ factA, factB, factC, blockedTerms }) {
  const factsByField = {
    fact_a: factA,
    fact_b: factB,
    fact_c: factC
  };

  const fieldErrors = {};

  for (const field of FACT_FIELDS) {
    const blockedTerm = findBlockedTerm(factsByField[field], blockedTerms);
    if (blockedTerm) {
      fieldErrors[field] = `Please remove sensitive or unsafe language (${blockedTerm}).`;
    }
  }

  const normalizedFacts = FACT_FIELDS.map((field) =>
    normalizeWhitespace(factsByField[field]).toLowerCase()
  );
  const uniqueFacts = new Set(normalizedFacts.filter(Boolean));
  const warnings = [];

  if (uniqueFacts.size !== normalizedFacts.filter(Boolean).length) {
    warnings.push("Two facts look duplicated. Variety makes the puzzle better.");
  }

  return {
    fieldErrors,
    warnings
  };
}

module.exports = {
  normalizeWhitespace,
  normalizeFactForDisplay,
  validateFacts
};
