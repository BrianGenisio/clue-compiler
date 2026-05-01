const {
  getPlayersByIds,
  getVotesBySessionId,
  getLatestFinalGenerationArtifactBySessionId,
  getGameRatingHistogram
} = require("../db/repositories");
const { buildVoteSummary } = require("./voteSummary");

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
      `Paragraph ${label} was built as a decoy using alternate threads from the pool.`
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
  const votes = getVotesBySessionId(sessionId);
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
    pool_roster = poolPlayers.map((player) => ({
      player_id: player.id,
      display_name: player.display_name || shortPlayerLabel(player.id)
    }));
  }

  let reveal = null;
  if (
    puzzleRun &&
    (session.state === "REVEAL" || session.state === "DONE")
  ) {
    const secretIds = parseJson(puzzleRun.secret_contributor_ids, []);
    const secretSet = new Set(secretIds);
    const secretPlayers = getPlayersByIds(secretIds);
    const artifact = getLatestFinalGenerationArtifactBySessionId(sessionId);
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
      })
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
    if (session.state === "REVEAL" || session.state === "DONE") {
      const { histogram, submission_count: ratingSubmissionCount } =
        getGameRatingHistogram(sessionId);
      vote_tallies.rating_histogram = histogram;
      vote_tallies.rating_submission_count = ratingSubmissionCount;
    }
  }

  return {
    puzzle,
    pool_roster,
    reveal,
    vote_tallies
  };
}

module.exports = {
  buildFacilitatorProjectorPayload
};
