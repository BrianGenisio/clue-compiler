const test = require("node:test");
const assert = require("node:assert/strict");
const {
  majorityChoiceFromHistogram,
  scorePuzzleBBallot,
  buildVoteScoringOptional
} = require("../src/services/voteScoring");

test("majorityChoiceFromHistogram breaks ties toward earlier letters", () => {
  assert.equal(
    majorityChoiceFromHistogram({ A: 2, B: 2, C: 0, D: 0 }),
    "A"
  );
});

test("scorePuzzleBBallot strict awards 3 only for exact set", () => {
  const secret = ["p1", "p2", "p3"];
  assert.deepEqual(scorePuzzleBBallot(["p1", "p2", "p3"], secret, true), {
    points: 3,
    detail: "exact"
  });
  assert.deepEqual(scorePuzzleBBallot(["p1", "p2", "p4"], secret, true), {
    points: 0,
    detail: "includes_non_contributor"
  });
  assert.deepEqual(scorePuzzleBBallot(["p1", "p1", "p2"], secret, true), {
    points: 0,
    detail: "duplicate_pick"
  });
});

test("buildVoteScoringOptional combines A and B points", () => {
  const puzzleRun = {
    real_label: "B",
    secret_contributor_ids: JSON.stringify(["s1", "s2", "s3"])
  };
  const allPlayers = [{ id: "u1" }, { id: "u2" }];
  const votes = [
    {
      player_id: "u1",
      puzzle_a_choice: "B",
      puzzle_b_choices: JSON.stringify(["s1", "s2", "s3"])
    },
    {
      player_id: "u2",
      puzzle_a_choice: "A",
      puzzle_b_choices: JSON.stringify(["s1", "s2", "s4"])
    }
  ];

  const scoring = buildVoteScoringOptional({
    votes,
    allPlayers,
    puzzleRun,
    puzzleAHistogram: { A: 0, B: 2, C: 0, D: 0 },
    strictPuzzleB: true
  });

  assert.equal(scoring.available, true);
  assert.equal(scoring.per_player_totals.u1, 4);
  assert.equal(scoring.per_player_totals.u2, 0);
});
