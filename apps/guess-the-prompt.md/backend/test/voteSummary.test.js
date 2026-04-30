const test = require("node:test");
const assert = require("node:assert/strict");
const { buildVoteSummary } = require("../src/services/voteSummary");

test("buildVoteSummary aggregates histogram and combo counts", () => {
  const votes = [
    {
      puzzle_a_choice: "A",
      puzzle_b_choices: null,
      updated_at: "t1"
    },
    {
      puzzle_a_choice: "A",
      puzzle_b_choices: null,
      updated_at: "t2"
    },
    {
      puzzle_a_choice: "B",
      puzzle_b_choices: null,
      updated_at: "t3"
    },
    {
      puzzle_a_choice: null,
      puzzle_b_choices: JSON.stringify(["p3", "p1", "p2"]),
      updated_at: "t4"
    },
    {
      puzzle_a_choice: null,
      puzzle_b_choices: JSON.stringify(["p1", "p2", "p3"]),
      updated_at: "t5"
    }
  ];

  const summary = buildVoteSummary(votes, 10);

  assert.deepEqual(summary.puzzle_a_histogram, { A: 2, B: 1, C: 0, D: 0 });
  assert.equal(summary.participation.puzzle_a_submissions, 3);
  assert.equal(summary.participation.puzzle_b_submissions, 2);
  assert.equal(summary.puzzle_b_top_combos.length, 1);
  assert.equal(summary.puzzle_b_top_combos[0].count, 2);
  assert.deepEqual(
    [...summary.puzzle_b_top_combos[0].player_ids].sort(),
    ["p1", "p2", "p3"]
  );
});
