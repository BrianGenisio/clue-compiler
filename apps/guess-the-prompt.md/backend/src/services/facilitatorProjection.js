const {
  getPlayersByIds,
  getVotesBySessionAndRound,
  getLatestFinalGenerationArtifactForPuzzleRun,
  getGameRatingHistogram,
  getSubmittedPlayersBySessionId
} = require("../db/repositories");
const { buildVoteSummary } = require("./voteSummary");
const { resolveSessionRoundIndex, allowsGameRatings } = require("../domain/sessionState");

const PARAGRAPH_KEYS = {
  A: "paragraph_a_text",
  B: "paragraph_b_text",
  C: "paragraph_c_text",
  D: "paragraph_d_text"
};

function parseJson(value, fallback) {
  if (!value) {
    return fallback;
  }

  try {
    return JSON.parse(value);
  } catch (_error) {
    return fallback;
  }
}

function shortPlayerLabel(playerId) {
  return `Player ${playerId.replace(/-/g, "").slice(0, 6)}`;
}

function buildClauseBullets(player) {
  const name = player.display_name || shortPlayerLabel(player.id);
  return [
    {
      fact_key: "fact_a",
      text: player.fact_a,
      clause_hint: `${name}'s first fact anchors an early image in the riddle.`
    },
    {
      fact_key: "fact_b",
      text: player.fact_b,
      clause_hint: `${name}'s second fact adds a middle twist.`
    },
    {
      fact_key: "fact_c",
      text: player.fact_c,
      clause_hint: `${name}'s third fact lands the closing beat.`
    }
  ];
}

function buildDecoyLines(puzzleRun, rationales) {
  const realLabel = puzzleRun.real_label;
  const decoyLabels = ["A", "B", "C", "D"].filter((label) => label !== realLabel);
  const list = Array.isArray(rationales) ? rationales : [];
  return decoyLabels.map((label, index) => ({
    label,
    paragraph_preview: String(puzzleRun[PARAGRAPH_KEYS[label]] || "").slice(0, 120),
    one_liner:
      list[index] ||
      `Paragraph ${label} was built as a decoy using invented details (not taken from players' facts).`
  }));
}

function setsEqualAsSets(left, right) {
  if (left.size !== right.size) {
    return false;
  }
  for (const value of left) {
    if (!right.has(value)) {
      return false;
    }
  }
  return true;
}

function priorRoundPlayerIdSet(session) {
  if (!session.multi_pool_rounds || !session.pool_round_plan_json) {
    return new Set();
  }
  const plan = parseJson(session.pool_round_plan_json, []);
  const cur = Number(session.pool_round_current) || 1;
  const ids = new Set();
  for (let r = 0; r < cur - 1 && r < plan.length; r += 1) {
    for (const id of plan[r] || []) {
      ids.add(id);
    }
  }
  return ids;
}

function buildPriorRoundsRoster(session, allPlayers) {
  const want = priorRoundPlayerIdSet(session);
  if (want.size === 0) {
    return [];
  }
  const byId = new Map(allPlayers.map((p) => [p.id, p]));
  const rows = [];
  for (const id of want) {
    const p = byId.get(id);
    if (!p) {
      continue;
    }
    rows.push({
      player_id: p.id,
      display_name: p.display_name || shortPlayerLabel(p.id),
      facts: {
        fact_a: p.fact_a,
        fact_b: p.fact_b,
        fact_c: p.fact_c
      }
    });
  }
  rows.sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
  return rows;
}

function buildAllSubmittedFacts(sessionId) {
  const submitted = getSubmittedPlayersBySessionId(sessionId);
  return submitted
    .map((p) => ({
      player_id: p.id,
      display_name: p.display_name || shortPlayerLabel(p.id),
      facts: {
        fact_a: p.fact_a,
        fact_b: p.fact_b,
        fact_c: p.fact_c
      }
    }))
    .sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
}

function buildRevealGuessLeaders({ votes, realLabel, secretContributorIds, allPlayers }) {
  const secretSet = new Set(secretContributorIds);
  const nameById = new Map(
    allPlayers.map((player) => [player.id, player.display_name || shortPlayerLabel(player.id)])
  );

  const correctPuzzleA = [];
  const correctPuzzleB = [];
  const correctBoth = [];

  for (const row of votes) {
    const playerId = row.player_id;
    const displayName = nameById.get(playerId) || shortPlayerLabel(playerId);
    const aOk = Boolean(row.puzzle_a_choice && row.puzzle_a_choice === realLabel);
    const ids = parseJson(row.puzzle_b_choices, null);
    const choiceSet = Array.isArray(ids) && ids.length === 3 ? new Set(ids) : null;
    const bOk =
      choiceSet != null &&
      choiceSet.size === 3 &&
      secretSet.size === 3 &&
      setsEqualAsSets(choiceSet, secretSet);

    const entry = { player_id: playerId, display_name: displayName };
    if (aOk) {
      correctPuzzleA.push(entry);
    }
    if (bOk) {
      correctPuzzleB.push(entry);
    }
    if (aOk && bOk) {
      correctBoth.push(entry);
    }
  }

  const byName = (a, b) => String(a.display_name).localeCompare(String(b.display_name));
  correctPuzzleA.sort(byName);
  correctPuzzleB.sort(byName);
  correctBoth.sort(byName);

  return {
    correct_puzzle_a: correctPuzzleA,
    correct_puzzle_b: correctPuzzleB,
    correct_both: correctBoth
  };
}

function buildFacilitatorProjectorPayload({
  sessionId,
  session,
  allPlayers,
  puzzleRun,
  sessionPool
}) {
  const roundIdx = resolveSessionRoundIndex(session);
  const votes = getVotesBySessionAndRound(sessionId, roundIdx);
  const summary = buildVoteSummary(votes, allPlayers.length);

  let puzzle = null;
  let pool_roster = [];

  if (puzzleRun) {
    puzzle = {
      paragraphs: {
        A: puzzleRun.paragraph_a_text,
        B: puzzleRun.paragraph_b_text,
        C: puzzleRun.paragraph_c_text,
        D: puzzleRun.paragraph_d_text
      },
      order_seed: puzzleRun.order_seed
    };
    if (session.state === "REVEAL" || session.state === "DONE") {
      puzzle.real_label = puzzleRun.real_label;
    }
  }

  if (sessionPool) {
    const poolIds = parseJson(sessionPool.pool_player_ids, []);
    const poolPlayers = getPlayersByIds(poolIds);
    pool_roster = poolPlayers.map((player) => {
      const row = {
        player_id: player.id,
        display_name: player.display_name || shortPlayerLabel(player.id)
      };
      if (session.state === "REVEAL" || session.state === "DONE") {
        row.facts = {
          fact_a: player.fact_a,
          fact_b: player.fact_b,
          fact_c: player.fact_c
        };
      }
      return row;
    });
  }

  let reveal = null;
  if (
    puzzleRun &&
    (session.state === "REVEAL" || session.state === "DONE")
  ) {
    const secretIds = parseJson(puzzleRun.secret_contributor_ids, []);
    const secretSet = new Set(secretIds);
    const secretPlayers = getPlayersByIds(secretIds);
    const artifact = getLatestFinalGenerationArtifactForPuzzleRun(puzzleRun.id);
    const rationales = parseJson(artifact?.decoy_rationale_json, null);

    const poolIdsForReveal = sessionPool ? parseJson(sessionPool.pool_player_ids, []) : [];
    const nonContributorIds = poolIdsForReveal.filter((playerId) => !secretSet.has(playerId));
    const poolNonContributors = getPlayersByIds(nonContributorIds);

    const realParagraph =
      puzzleRun[PARAGRAPH_KEYS[puzzleRun.real_label]] || "";

    reveal = {
      real_label: puzzleRun.real_label,
      real_paragraph_text: realParagraph,
      secret_contributors: secretPlayers.map((player) => ({
        player_id: player.id,
        display_name: player.display_name || shortPlayerLabel(player.id),
        facts: {
          fact_a: player.fact_a,
          fact_b: player.fact_b,
          fact_c: player.fact_c
        },
        clause_bullets: buildClauseBullets(player)
      })),
      decoys: buildDecoyLines(puzzleRun, rationales),
      pool_non_contributors: poolNonContributors.map((player) => ({
        player_id: player.id,
        display_name: player.display_name || shortPlayerLabel(player.id),
        facts: {
          fact_a: player.fact_a,
          fact_b: player.fact_b,
          fact_c: player.fact_c
        }
      })),
      guess_leaders: buildRevealGuessLeaders({
        votes,
        realLabel: puzzleRun.real_label,
        secretContributorIds: secretIds,
        allPlayers
      }),
      ...(allowsGameRatings(session)
        ? { all_submitted_player_facts: buildAllSubmittedFacts(sessionId) }
        : {})
    };
  }

  let vote_tallies = null;
  if (
    ["PUZZLE_A", "PUZZLE_B", "REVEAL", "DONE"].includes(session.state)
  ) {
    vote_tallies = {
      puzzle_a_histogram: summary.puzzle_a_histogram,
      puzzle_b_top_combos: summary.puzzle_b_top_combos.slice(0, 12),
      participation: summary.participation
    };
    if (allowsGameRatings(session)) {
      const { histogram, submission_count: ratingSubmissionCount } =
        getGameRatingHistogram(sessionId);
      vote_tallies.rating_histogram = histogram;
      vote_tallies.rating_submission_count = ratingSubmissionCount;
    }
  }

  const multiRound =
    session.multi_pool_rounds != null && Number(session.multi_pool_rounds) === 1;

  const prior_rounds_roster =
    multiRound &&
    ["PUZZLE_A", "PUZZLE_B", "GENERATING", "REVEAL"].includes(session.state) &&
    (Number(session.pool_round_current) || 1) > 1
      ? buildPriorRoundsRoster(session, allPlayers)
      : null;

  return {
    puzzle,
    pool_roster,
    reveal,
    vote_tallies,
    multi_round: {
      enabled: multiRound,
      current_round: Number(session.pool_round_current) || 1,
      total_rounds: Number(session.pool_round_total) || 1,
      allows_game_rating: allowsGameRatings(session)
    },
    prior_rounds_roster
  };
}

module.exports = {
  buildFacilitatorProjectorPayload
};
