function factsToLines(players) {
  return players
    .map(
      (player) =>
        `- ${player.player_id}: [${player.facts
          .map((fact) => JSON.stringify(fact))
          .join(", ")}]`
    )
    .join("\n");
}

function buildRealPrompt({ truthContributors, k }) {
  return [
    "Write one paragraph for id REAL.",
    "Rules:",
    "- 55 to 95 words.",
    "- English, present tense, cryptic but fair.",
    "- Use details grounded in exactly the truth contributor facts.",
    "- Use at least one salient element from each contributor.",
    "- No proper names, no job titles, no obvious company trademarks.",
    `- The real paragraph must reflect K=${k} contributors.`,
    "Truth contributor facts:",
    factsToLines(truthContributors)
  ].join("\n");
}

function buildDecoyPrompt({ distractorFacts }) {
  return [
    "Write exactly three decoy paragraphs with ids DECOY_1, DECOY_2, DECOY_3.",
    "Rules:",
    "- Each paragraph is 55 to 95 words.",
    "- Same tone and style as REAL.",
    "- Must not be satisfiable by only the truth contributor facts.",
    "- Ground decoys in these distractor facts or synthetic details.",
    "- No proper names, no job titles, no obvious company trademarks.",
    "Distractor facts:",
    distractorFacts.map((fact) => `- ${JSON.stringify(fact)}`).join("\n")
  ].join("\n");
}

function buildSelfCheckPrompt({ paragraphs, truthContributorIds }) {
  return [
    "Evaluate the candidate paragraph set and return JSON.",
    "Schema:",
    "{",
    '  "safe_for_work": boolean,',
    '  "leaks_pii": boolean,',
    '  "uses_real_names": boolean,',
    '  "matches_grounding": boolean',
    "}",
    `Truth contributors: ${truthContributorIds.join(", ")}`,
    `Paragraphs: ${JSON.stringify(paragraphs)}`
  ].join("\n");
}

function buildCombinedGenerationPrompt(inputBundle) {
  return [
    "Return strict JSON only. No markdown.",
    "JSON schema:",
    "{",
    '  "paragraphs": [',
    '    { "id": "REAL", "text": "..." },',
    '    { "id": "DECOY_1", "text": "..." },',
    '    { "id": "DECOY_2", "text": "..." },',
    '    { "id": "DECOY_3", "text": "..." }',
    "  ],",
    '  "decoy_rationale": ["...", "...", "..."]',
    "}",
    "",
    buildRealPrompt(inputBundle),
    "",
    buildDecoyPrompt(inputBundle)
  ].join("\n");
}

module.exports = {
  buildRealPrompt,
  buildDecoyPrompt,
  buildSelfCheckPrompt,
  buildCombinedGenerationPrompt
};
