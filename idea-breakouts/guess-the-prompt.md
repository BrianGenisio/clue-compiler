# Guess the Prompt × Fun Facts — ideation

**North star:** Generative AI is not decoration. It **transforms** what people typed (fun facts) into something else on screen—outputs, constraints, or red herrings—so that guessing *what the model was told* (or *what it was forbidden to say*) is the game.

Below are several **shapes** the same core idea can take. You can mix them once you pick a default loop.

---

## What players bring: “fun facts” (design the input)

Treat fun facts as **structured light data**, not essays. That makes GenAI reliable and keeps rounds fast.

Examples of fields you might collect:

- **One weird skill** (free text, short)
- **A place I’ve been** / **A food I hate for no good reason**
- **A job I almost took** / **My first screen name**
- **Something true that sounds fake** (classic, but cap length)

**GenAI role #1 (optional, at entry):** normalize or “punch up” wording *for display only* (“make this PG and one line”)—or skip and keep raw for authenticity. If you punch up, store **both** raw and display so guessing can reference the real submission later.

---

## Core mechanic families (all GenAI-centered)

### Family A — **Output guessing** (classic “Guess the Prompt”)

1. Team or player submits **hidden instructions** to the model (the “prompt”), which may *reference* their fun facts or *forbid* mentioning them.
2. Everyone sees **only the model output** (poem, slogan, fake Slack thread, résumé bullet, horoscope, error message, etc.).
3. Others guess: **What instructions produced this?** or **Which fun fact was smuggled in?**

**Where fun facts plug in:**

| Variant | How facts connect | Why it’s funny / sticky |
|--------|-------------------|-------------------------|
| **Smuggle the fact** | Prompt: “Write a product update in corporate speak that *secretly proves* I once lived in a van.” Output must not name the van. | Audience hunts the buried proof. |
| **Anti-fact** | Prompt: “Roast our roadmap, but you must **never** use any word from my three fun facts.” Output is constrained; guessers infer the taboo vocabulary. | Inverse clues; harder but memorable. |
| **Wrong person** | Prompt uses **another** player’s facts (assigned by the game) while the output is shown under **your** name. | Social deduction: “That doesn’t sound like Alex…” |
| **Fact mash** | Model receives **two** players’ fact lists and must blend them into one absurd bio. | Guess which two people got merged. |

**GenAI jobs:** generate output from hidden prompt; optionally **self-check** (“does this contain banned words?”) and regenerate once or twice.

---

### Family B — **Prompt guessing** (output is fixed, prompt is wild)

1. Show a **fixed** output template on the projector (e.g., a three-line company mission haiku).
2. Each team privately asks the model to **author** that output under bizarre constraints tied to their facts (“include exactly two maritime metaphors because I sail,” “never mention cats because I’m allergic,” etc.).
3. All versions look similar **superficially** (same structure); the game is to match **output → team** or **output → hidden constraint set**.

**GenAI jobs:** enforce structure; score **constraint satisfaction** for facilitator tie-breaks.

---

### Family C — **Model as clue compiler** (facts → puzzle)

1. Each player has a **card** of 3–5 fun facts (on device).
2. GenAI reads **all** facts in the room (or in a team pod) and produces **one** cryptic paragraph + **three** fake decoy paragraphs (other models or same model with temperature).
3. Round: **Which paragraph is the real composite?** Then: **Which three people contributed to the real one?**

**GenAI jobs:** synthesis + decoys; difficulty knob (more players = vaguer composite).

---

### Family D — **“Black box” prompt assembly** (facts you don’t control)

1. Players enter facts once.
2. The system **randomly injects** 1–2 facts into someone else’s prompt slot (“your prompt secretly includes Bri’s fact: …”) without the author knowing which fact got injected.
3. Output appears; **author** guesses which foreign fact hijacked their prompt; **audience** guesses the author’s original intent.

**GenAI jobs:** merge injected facts into instructions coherently; log for reveal.

---

## Suggested default loop for an onsite (45–60 min)

**Setup (5 min):** everyone submits 3 short fun facts on phone; facilitator pairs teams.

**Round type rotates:**

1. **Smuggle the fact** (Family A) — fast, intuitive.
2. **Fact mash** (Family A) — high laughter, good for projector.
3. **Composite + decoys** (Family C) — “whole room” moment.

**Scoring (lightweight):** points for correct prompt/fact/pair guesses; bonus if the **author** fools most of the room.

**Reveal:** show the **actual prompt** + **raw facts** side by side. The reveal is half the payoff.

---

## Roles and screens

| Setup | What projector shows | What phones do |
|-------|----------------------|----------------|
| **Solo submit, team guess** | Output + timer + (optional) live vote tally | Submit facts once; teams enter guesses or vote |
| **Team author, room guesses** | Output only until reveal | Team huddle on one device or each member sees shared “war room” link |
| **Individual authors** | Rotate whose round it is | Each person has a “hand” of facts; game assigns which facts are in play |

---

## GenAI at the core (concrete responsibilities)

1. **Generation:** turn (prompt + facts + style) → output with verifiable rules (banned words, must include X, format Y).
2. **Obfuscation / decoys:** produce plausible wrong answers for multiple-choice or “pick the real composite.”
3. **Judging assist (optional):** score how well an output satisfied constraints; flag accidental leaks (e.g., van named explicitly when it should be secret).
4. **Facilitator copilot:** one-click “easier clue” or “regenerate in same style” if a round falls flat.

Human facilitator still **approves** what goes on the big screen if you want zero-risk live content.

---

## Safety and trust (keep it fun, not HR-y)

- **Length limits** and **blocklist** (client names, slurs, health details you don’t want projected).
- **Opt-in reveal:** authors choose whether their **name** is tied to a round before it projects.
- **“Work-safe mode”** toggle on prompts and outputs.
- Log prompts for **post-event delete** if compliance cares.

---

## Open design questions (good next decisions)

1. **Guess target:** Are we guessing the *exact prompt text*, a *multiple-choice paraphrase*, or *which fact(s) were in play*? (MC is fastest for large rooms.)
2. **Author anonymity:** Anonymous outputs until reveal vs. named from the start?
3. **Fact reuse:** Same facts all event vs. one-time “round cards”?
4. **Competition:** Teams vs. individuals vs. mixed “jokers” who can sabotage with an extra fake fact?
5. **Latency:** Pre-generate N outputs during breaks vs. fully live generation?

---

## One-line pitches (pick a vibe)

- **“Taboo meets telepathy”** — smuggle your fact into corporate copy; we guess the smuggle.
- **“Two interns, one bio”** — the model merges random facts; guess the merger.
- **“The prompt had a typo called Dave”** — hijacked facts corrupt the instructions; blame the model.

---

## If you want a single MVP spec (still high level)

**MVP:** Family A **Smuggle the fact** + multiple-choice **which three constraints** (not full free-text prompt guessing). Players enter 3 facts; each round one team’s model output appears; audience picks from **four** plausible “what they told the model” cards—**one** real, **three** GenAI decoys trained on other facts from the pool. Reveal shows true prompt + facts.

That keeps GenAI essential (output + decoys + optional clue regeneration) and keeps the room moving.

---

*When you’ve chosen a family (A/B/C/D) and guess format (free vs. MC), the next doc can be: round script, scoring, and wireframes for projector vs. phone.*
