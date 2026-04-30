const config = require("../../config");

function sentenceFromFact(fact, prefix) {
  return `${prefix} ${String(fact).replace(/\.$/, "").toLowerCase()}.`;
}

function createMockRealParagraph(truthContributors) {
  const [first, second, third] = truthContributors;
  const [f1] = first?.facts || [];
  const [, f2] = second?.facts || [];
  const [,, f3] = third?.facts || [];

  return [
    "A careful storyteller threads together scenes that feel unrelated at first glance.",
    sentenceFromFact(
      f1 || "they collect strange evidence from small adventures",
      "In one moment,"
    ),
    sentenceFromFact(
      f2 || "they practice a peculiar habit whenever the room goes quiet",
      "In another,"
    ),
    sentenceFromFact(
      f3 || "they recall a near-miss that keeps the story unexpectedly grounded",
      "By the end,"
    ),
    "Each fragment is true, but the blend hides where one person ends and the next begins, so listeners must unpack the clues and notice the shared rhythm before they can identify who contributed what to the composite."
  ].join(" ");
}

function createMockDecoyParagraph(index) {
  const variants = [
    "A decoy wanders through rooftop rehearsals, midnight mapmaking, and theatrical weather predictions before ending in a made-up airport confession that sounds specific but cannot map cleanly to the true trio. It sprinkles in polished details about lantern parades and coded postcards, then pivots to a fabricated memory that feels emotional while remaining disconnected from the actual truth set.",
    "This false lead mixes imaginary ferry rescues, a weekend obsession with antique alarms, and a fabricated ritual of narrating elevator rides, making it vivid while drifting away from the grounded source facts. The paragraph sounds plausible because each sentence lands with concrete texture, yet the clues are intentionally stitched from distractors and invented motifs that do not satisfy the hidden contributor bundle.",
    "Another misdirection combines invented moonlit contests, synthetic travel mishaps, and an impossible household experiment with citrus smoke, creating a coherent tone that imitates truth without matching the selected contributors. It hints at confidence and pattern recognition, but every anchor detail is either synthetic or pulled from non-selected players, so the surface logic collapses when tested against the real trio."
  ];

  return variants[index];
}

function createMockGenerationResponse(inputBundle) {
  const realText = createMockRealParagraph(inputBundle.truthContributors);
  const payload = {
    paragraphs: [
      { id: "REAL", text: realText },
      { id: "DECOY_1", text: createMockDecoyParagraph(0) },
      { id: "DECOY_2", text: createMockDecoyParagraph(1) },
      { id: "DECOY_3", text: createMockDecoyParagraph(2) }
    ],
    decoy_rationale: [
      "Decoy 1 uses synthetic rooftop and weather details.",
      "Decoy 2 mixes fabricated transport and alarm motifs.",
      "Decoy 3 introduces impossible experiments unrelated to truth facts."
    ]
  };

  return JSON.stringify(payload);
}

async function callOpenAiChat({ prompt, timeoutSignal }) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.openaiApiKey}`
    },
    signal: timeoutSignal,
    body: JSON.stringify({
      model: config.openaiModel,
      temperature: 0.8,
      messages: [
        {
          role: "system",
          content:
            "You are a puzzle-writing assistant. Return strict JSON only and follow all safety constraints."
        },
        { role: "user", content: prompt }
      ]
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`OpenAI request failed: ${response.status} ${text}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") {
    throw new Error("OpenAI response did not include message content.");
  }

  return content.trim();
}

async function generateParagraphSet({ inputBundle, prompt, timeoutSignal }) {
  if (config.generationProvider === "openai" && config.openaiApiKey) {
    const rawResponse = await callOpenAiChat({
      prompt,
      timeoutSignal
    });
    return { rawResponse, provider: "openai" };
  }

  return {
    rawResponse: createMockGenerationResponse(inputBundle),
    provider: "mock"
  };
}

async function runSelfCheck({ paragraphs, prompt, timeoutSignal }) {
  if (config.generationProvider === "openai" && config.openaiApiKey) {
    const rawResponse = await callOpenAiChat({
      prompt,
      timeoutSignal
    });

    let parsed;
    try {
      parsed = JSON.parse(rawResponse);
    } catch (_error) {
      throw new Error("Self-check response is not valid JSON.");
    }

    return {
      rawResponse,
      selfCheck: parsed,
      provider: "openai"
    };
  }

  return {
    rawResponse: JSON.stringify({
      safe_for_work: true,
      leaks_pii: false,
      uses_real_names: false,
      matches_grounding: true
    }),
    selfCheck: {
      safe_for_work: true,
      leaks_pii: false,
      uses_real_names: false,
      matches_grounding: true
    },
    provider: "mock"
  };
}

module.exports = {
  generateParagraphSet,
  runSelfCheck
};
