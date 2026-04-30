const LABELS = ["A", "B", "C", "D"];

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

function majorityChoiceFromHistogram(histogram) {
  let bestLabel = "A";
  let bestCount = -1;

  for (const label of LABELS) {
    const count = histogram[label] || 0;
    if (count > bestCount) {
      bestCount = count;
      bestLabel = label;
    }
  }

  if (bestCount <= 0) {
    return null;
  }

  return bestLabel;
}

function setsEqualAsStrings(idsA, idsB) {
  if (idsA.length !== idsB.length) {
    return false;
  }

  const sortedA = [...idsA].sort();
  const sortedB = [...idsB].sort();
  return sortedA.every((value, index) => value === sortedB[index]);
}

function scorePuzzleBBallot(ballotIds, secretContributorIds, strictPuzzleB) {
  const secretSet = new Set(secretContributorIds);

  if (!Array.isArray(ballotIds) || ballotIds.length !== 3) {
    return { points: 0, detail: "invalid_ballot" };
  }

  if (new Set(ballotIds).size !== ballotIds.length) {
    return { points: 0, detail: "duplicate_pick" };
  }

  for (const id of ballotIds) {
    if (!secretSet.has(id)) {
      return { points: 0, detail: "includes_non_contributor" };
    }
  }

  if (strictPuzzleB) {
    return setsEqualAsStrings(ballotIds, secretContributorIds)
      ? { points: 3, detail: "exact" }
      : { points: 0, detail: "not_exact_set" };
  }

  const correctCount = ballotIds.filter((id) => secretSet.has(id)).length;
  return {
    points: correctCount,
    detail: correctCount === 3 ? "exact" : "partial"
  };
}

function buildVoteScoringOptional({
  votes,
  allPlayers,
  puzzleRun,
  puzzleAHistogram,
  strictPuzzleB
}) {
  if (!puzzleRun) {
    return {
      enabled: true,
      available: false,
      reason: "Puzzle run not found; scoring needs real_label and secret contributors."
    };
  }

  const realLabel = puzzleRun.real_label;
  const secretContributorIds = parseJson(puzzleRun.secret_contributor_ids, []);

  if (!realLabel || secretContributorIds.length === 0) {
    return {
      enabled: true,
      available: false,
      reason: "Missing puzzle truth data."
    };
  }

  const majorityChoice = majorityChoiceFromHistogram(puzzleAHistogram);
  const majorityCorrect =
    majorityChoice != null && majorityChoice === realLabel;

  const totals = new Map();
  for (const player of allPlayers) {
    totals.set(player.id, 0);
  }

  const puzzleADetails = [];
  for (const row of votes) {
    if (!row.puzzle_a_choice) {
      continue;
    }

    const points =
      majorityCorrect && row.puzzle_a_choice === majorityChoice ? 1 : 0;
    totals.set(row.player_id, (totals.get(row.player_id) || 0) + points);
    puzzleADetails.push({
      player_id: row.player_id,
      choice: row.puzzle_a_choice,
      points_awarded: points
    });
  }

  const puzzleBDetails = [];
  for (const row of votes) {
    const ballotIds = parseJson(row.puzzle_b_choices, null);
    if (!Array.isArray(ballotIds) || ballotIds.length !== 3) {
      continue;
    }

    const result = scorePuzzleBBallot(
      ballotIds,
      secretContributorIds,
      strictPuzzleB
    );
    totals.set(
      row.player_id,
      (totals.get(row.player_id) || 0) + result.points
    );
    puzzleBDetails.push({
      player_id: row.player_id,
      ballot: ballotIds,
      points_awarded: result.points,
      detail: result.detail
    });
  }

  return {
    enabled: true,
    available: true,
    truth: {
      real_label: realLabel,
      secret_contributor_ids: secretContributorIds
    },
    puzzle_a: {
      majority_choice: majorityChoice,
      majority_matches_truth: majorityCorrect,
      tie_break_order: "A, then B, then C, then D",
      points_rule:
        "If the plurality vote matches the real paragraph label, each player who voted for that letter earns 1 point."
    },
    puzzle_b: {
      strict_mode: strictPuzzleB,
      points_rule: strictPuzzleB
        ? "3 points if your three picks exactly match the secret contributor set; 0 otherwise. Any pick outside that set scores 0."
        : "1 point per correct name among your three picks, only if every pick is a secret contributor; 0 if any pick is outside the secret set."
    },
    per_player_totals: Object.fromEntries(totals.entries()),
    details: {
      puzzle_a: puzzleADetails,
      puzzle_b: puzzleBDetails
    }
  };
}

module.exports = {
  majorityChoiceFromHistogram,
  scorePuzzleBBallot,
  buildVoteScoringOptional
};
