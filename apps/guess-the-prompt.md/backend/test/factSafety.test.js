const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeFactForDisplay,
  validateFacts
} = require("../src/services/factSafety");

test("validateFacts returns friendly field errors for blocked terms", () => {
  const result = validateFacts({
    factA: "I mention slur-placeholder in this text",
    factB: "Clean fact",
    factC: "Another clean fact",
    blockedTerms: ["slur-placeholder"]
  });

  assert.equal(Boolean(result.fieldErrors.fact_a), true);
  assert.equal(Boolean(result.fieldErrors.fact_b), false);
  assert.equal(Boolean(result.fieldErrors.fact_c), false);
});

test("validateFacts returns warning for duplicate fact values", () => {
  const result = validateFacts({
    factA: "I collect maps",
    factB: "i collect maps",
    factC: "I bake bread",
    blockedTerms: []
  });

  assert.equal(result.warnings.length, 1);
});

test("normalizeFactForDisplay trims whitespace and capitalizes first letter", () => {
  const normalized = normalizeFactForDisplay("   i ride bikes to work   ");
  assert.equal(normalized, "I ride bikes to work");
});
