const test = require("node:test");
const assert = require("node:assert/strict");
const { parseGenerationOutput } = require("../src/services/generation/validation");

function makeParagraph(seedWord) {
  const words = [];
  for (let index = 0; index < 60; index += 1) {
    words.push(`${seedWord}${index}`);
  }
  return words.join(" ");
}

test("parseGenerationOutput accepts valid structured paragraph JSON", () => {
  const payload = JSON.stringify({
    paragraphs: [
      { id: "REAL", text: makeParagraph("real") },
      { id: "DECOY_1", text: makeParagraph("d1") },
      { id: "DECOY_2", text: makeParagraph("d2") },
      { id: "DECOY_3", text: makeParagraph("d3") }
    ],
    decoy_rationale: ["r1", "r2", "r3"]
  });

  const parsed = parseGenerationOutput(payload);
  assert.equal(Object.keys(parsed.paragraphs).length, 4);
  assert.deepEqual(parsed.decoyRationale, ["r1", "r2", "r3"]);
});

test("parseGenerationOutput rejects invalid paragraph length", () => {
  const payload = JSON.stringify({
    paragraphs: [
      { id: "REAL", text: "too short" },
      { id: "DECOY_1", text: makeParagraph("d1") },
      { id: "DECOY_2", text: makeParagraph("d2") },
      { id: "DECOY_3", text: makeParagraph("d3") }
    ]
  });

  assert.throws(
    () => parseGenerationOutput(payload),
    /Paragraph must be 55-95 words/
  );
});
