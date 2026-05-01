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

function buildDecoyPrompt({ k }) {
  return [
    "Write exactly three decoy paragraphs with ids DECOY_1, DECOY_2, DECOY_3.",
    "Rules:",
    "- Each paragraph is 55 to 95 words.",
    "- Same tone and style as REAL (cryptic, fair-sounding icebreaker composite).",
    "- Every concrete detail must be invented. Do not use any fact from a real participant in this session.",
    "- Do not quote, paraphrase, or echo distinctive beats from the Truth contributor facts you wrote for REAL (avoid overlapping hobbies, places, objects, pets, milestones, mishaps, or unusual specifics).",
    `- Must not be satisfiable using only those truth facts; each decoy should mislead toward different invented threads while staying disjoint from the real composite.`,
    "- Invent fresh domains unrelated to the truth set (e.g. different pastimes, travel habits, household quirks, imaginary collections) so listeners cannot match decoys to people they know from the room.",
    "- No proper names, no job titles, no obvious company trademarks.",
    `- If useful, imply about K=${k} anonymous voices, but only with wholly fictional specifics.`,
    'In "decoy_rationale", give three short notes explaining how each decoy stays synthetic and avoids the truth facts.'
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
