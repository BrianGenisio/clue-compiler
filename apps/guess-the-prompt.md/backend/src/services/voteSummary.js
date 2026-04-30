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

function buildVoteSummary(votes, totalPlayersInSession) {
  const histogram = { A: 0, B: 0, C: 0, D: 0 };
  const comboCounts = new Map();
  let puzzleASubmissions = 0;
  let puzzleBSubmissions = 0;

  for (const row of votes) {
    const choice = row.puzzle_a_choice;
    if (choice && histogram[choice] !== undefined) {
      histogram[choice] += 1;
      puzzleASubmissions += 1;
    }

    const ids = parseJson(row.puzzle_b_choices, null);
    if (Array.isArray(ids) && ids.length === 3) {
      const sortedKey = [...ids].sort().join("|");
      comboCounts.set(sortedKey, (comboCounts.get(sortedKey) || 0) + 1);
      puzzleBSubmissions += 1;
    }
  }

  const puzzleBTopCombos = [...comboCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 25)
    .map(([key, count]) => ({
      player_ids: key.split("|"),
      count
    }));

  return {
    puzzle_a_histogram: histogram,
    puzzle_b_top_combos: puzzleBTopCombos,
    participation: {
      total_players: totalPlayersInSession,
      puzzle_a_submissions: puzzleASubmissions,
      puzzle_b_submissions: puzzleBSubmissions
    }
  };
}

module.exports = {
  buildVoteSummary
};
