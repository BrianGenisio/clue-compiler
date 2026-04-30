const config = require("../../config");
const { buildCombinedGenerationPrompt, buildSelfCheckPrompt } = require("./templates");
const { generateParagraphSet, runSelfCheck } = require("./provider");
const { parseGenerationOutput, validateSelfCheck } = require("./validation");

function seedFromOrderSeed(orderSeed, retryIndex) {
  return (Number(orderSeed) + retryIndex * 7919) >>> 0;
}

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffleEntries(entries, seed) {
  const random = createSeededRandom(seed);
  const copy = [...entries];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function buildGenerationInputBundle({ poolPlayers, secretContributors, k, sessionId }) {
  const truthContributorIds = new Set(secretContributors.map((player) => player.id));
  const truthContributors = secretContributors.map((player) => ({
    player_id: player.id,
    display_name: player.display_name || null,
    facts: [player.fact_a, player.fact_b, player.fact_c]
  }));

  const distractorFacts = poolPlayers
    .filter((player) => !truthContributorIds.has(player.id))
    .flatMap((player) => [player.fact_a, player.fact_b, player.fact_c])
    .filter(Boolean)
    .slice(0, 9);

  return {
    session_id: sessionId,
    k,
    truthContributors,
    truthContributorIds: [...truthContributorIds],
    distractorFacts,
    contributor_pool: poolPlayers.map((player) => ({
      player_id: player.id,
      display_name: player.display_name || null,
      facts: [player.fact_a, player.fact_b, player.fact_c]
    }))
  };
}

function mapParagraphsToLabels(parsedParagraphs, orderSeed, retryIndex) {
  const entries = [
    { sourceId: "REAL", text: parsedParagraphs.REAL },
    { sourceId: "DECOY_1", text: parsedParagraphs.DECOY_1 },
    { sourceId: "DECOY_2", text: parsedParagraphs.DECOY_2 },
    { sourceId: "DECOY_3", text: parsedParagraphs.DECOY_3 }
  ];
  const labels = ["A", "B", "C", "D"];
  const shuffled = shuffleEntries(entries, seedFromOrderSeed(orderSeed, retryIndex));
  const paragraphsByLabel = {};
  let realLabel = null;

  shuffled.forEach((entry, index) => {
    const label = labels[index];
    paragraphsByLabel[label] = entry.text;
    if (entry.sourceId === "REAL") {
      realLabel = label;
    }
  });

  return {
    paragraphsByLabel,
    realLabel
  };
}

async function runGenerationAttempt({ inputBundle, timeoutSignal }) {
  const prompt = buildCombinedGenerationPrompt(inputBundle);
  const generated = await generateParagraphSet({
    inputBundle,
    prompt,
    timeoutSignal
  });

  const parsed = parseGenerationOutput(generated.rawResponse);

  let selfCheck = null;
  let selfCheckRawResponse = null;
  if (config.generationSelfCheckEnabled) {
    const selfCheckPrompt = buildSelfCheckPrompt({
      paragraphs: parsed.paragraphs,
      truthContributorIds: inputBundle.truthContributorIds
    });
    const selfCheckResponse = await runSelfCheck({
      paragraphs: parsed.paragraphs,
      prompt: selfCheckPrompt,
      timeoutSignal
    });
    selfCheck = selfCheckResponse.selfCheck;
    selfCheckRawResponse = selfCheckResponse.rawResponse;
    validateSelfCheck(selfCheck);
  }

  return {
    parsed,
    rawResponse: generated.rawResponse,
    selfCheck,
    selfCheckRawResponse
  };
}

async function runGenerationPipeline({
  sessionId,
  poolPlayers,
  secretContributors,
  k,
  orderSeed,
  onAttemptResult
}) {
  const inputBundle = buildGenerationInputBundle({
    poolPlayers,
    secretContributors,
    k,
    sessionId
  });

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => {
    timeoutController.abort();
  }, config.generationTimeoutMs);

  try {
    const totalAttempts = config.generationMaxRetries + 1;

    for (let retryIndex = 0; retryIndex < totalAttempts; retryIndex += 1) {
      try {
        const result = await runGenerationAttempt({
          inputBundle,
          timeoutSignal: timeoutController.signal
        });
        const shuffled = mapParagraphsToLabels(result.parsed.paragraphs, orderSeed, retryIndex);

        await onAttemptResult({
          success: true,
          retryIndex,
          rawResponse: result.rawResponse,
          selfCheckJson: result.selfCheck,
          finalParagraphs: shuffled.paragraphsByLabel,
          decoyRationale: result.parsed.decoyRationale
        });

        return {
          retryIndex,
          inputBundle,
          paragraphsByLabel: shuffled.paragraphsByLabel,
          realLabel: shuffled.realLabel,
          decoyRationale: result.parsed.decoyRationale,
          selfCheckJson: result.selfCheck
        };
      } catch (error) {
        await onAttemptResult({
          success: false,
          retryIndex,
          rawResponse: String(error.message),
          selfCheckJson: null,
          finalParagraphs: null,
          decoyRationale: null
        });

        if (retryIndex === totalAttempts - 1) {
          throw error;
        }
      }
    }
  } finally {
    clearTimeout(timeoutId);
  }

  throw new Error("Generation pipeline exited unexpectedly.");
}

module.exports = {
  runGenerationPipeline
};
