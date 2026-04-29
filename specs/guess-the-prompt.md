# Specification: Guess the Prompt — **Clue Compiler** variant

**Working title:** *Clue Compiler* (subtitle on slides: “Guess the Prompt × Fun Facts”)  
**Total duration:** ≤ **20 minutes** (hard cap)  
**Core mechanic:** **Model as clue compiler** — generative AI ingests many fun facts, emits **one real composite clue** plus **decoys**, players infer truth from model output.

This document is implementable: roles, timing, data, AI behavior, and room flow.

---

## 1. Purpose and success criteria

**Purpose:** Warm up a room quickly; make generative AI **load-bearing** (synthesis + deception), not a chat gimmick.

**Success looks like:**

- Every attendee submits **structured fun facts** once.
- The group completes **one full puzzle cycle** (pick real clue → pick contributors → reveal) within the timebox.
- The **reveal** names the real paragraph, the **contributor set**, and optionally the **model rationale** in one screen.

---

## 2. Constraints and assumptions

| Constraint | Spec |
|------------|------|
| Wall clock | **20:00** max; facilitator may end discussion early to protect reveal time. |
| Room size | **12–80** attendees; see §6 for scaling. |
| Devices | Each attendee (or one device per pair) can open a **submission URL**; projector shows **facilitator view**. |
| Accounts | Prefer **no login**; session code + optional display name. |
| Network | Assume conference Wi‑Fi; design for **one** heavy generation after lock (§8). |

---

## 3. Roles

| Role | Responsibility |
|------|------------------|
| **Facilitator** | Hosts clock, narrates phases, locks submissions, triggers generation, drives projector, declares results. |
| **Players** | Enter fun facts during intake; vote/guess during puzzle phases (device or show-of-hands per facilitator choice). |
| **System (GenAI)** | Builds composite + decoys from a **closed fact set**; optional moderator pass (§8.3). |

---

## 4. Player-facing data: fun facts intake

### 4.1 Fields (required)

Each player submits **exactly three** strings (enforce max length, e.g. **80 characters** each):

| Field ID | Prompt (example) | Validation |
|----------|------------------|------------|
| `fact_a` | “Something true that *sounds* fake” | Non-empty, trim, blocklist (§10) |
| `fact_b` | “A weird skill, hobby, or habit” | Non-empty |
| `fact_c` | “A place, food, or ‘almost happened’ story” | Non-empty |

Store per player: `player_id`, `display_name` (optional), `fact_a|b|c`, `submitted_at`.

### 4.2 Optional: display normalization

If the product **rewrites** facts for PG clarity, persist **`raw`** and **`display`**; the **reveal** must show **raw** (or both) so the room trusts the game.

---

## 5. Game state machine (single session)

States are linear for the 20‑minute format:

1. **`LOBBY`** — session open; facts editable.  
2. **`LOCKED`** — intake closed; facilitator confirms contributor pool (§6).  
3. **`GENERATING`** — system calls GenAI; show spinner + silly copy on projector.  
4. **`PUZZLE_A`** — “Which paragraph is the real composite?”  
5. **`PUZZLE_B`** — “Which **K** people contributed to the real composite?”  
6. **`REVEAL`** — show answers + sources.  
7. **`DONE`**

No branches except **abort to REVEAL** if time runs low (facilitator skips extended debate).

---

## 6. Scaling: contributor pool

**Problem:** Eighty facts × one paragraph = too vague; guessing “who” in two minutes is impossible.

**Rule:** The composite is built from a **Contributor pool** of size **N = 8`** (default). Constants:

| Constant | Value | Notes |
|----------|-------|--------|
| `N` (contributors) | **8** | Tuned for 20‑minute solvability. |
| `K` (contributors to guess) | **3** | The composite must **ground** in exactly these three players’ facts (see §8). |
| Decoys | **3** | Total **4** paragraphs on screen (1 real + 3 decoys). |

**Selection algorithm (deterministic + fair):**

1. When facilitator taps **Lock**, collect all players with three valid facts.  
2. If `P ≤ 8`, everyone is in the pool; set `K = min(3, P)` and adjust copy (smaller group).  
3. If `P > 8`, **randomly sample 8** distinct players (uniform, seeded by `session_id` for reproducibility). Announce: *“This round’s mystery crew is eight people chosen at random—you’ll find out who at the end.”*

**Non‑pool players** still participate in voting; they are not eligible to be named in **PUZZLE_B** unless you run a second session later.

---

## 7. Timing script (≤ 20 minutes)

Facilitator should keep **phase clocks** visible (phone timer or slide).

| Elapsed | Phase | Projector | Player devices |
|---------|--------|-----------|------------------|
| **0:00–1:30** | Welcome + rules | Title + QR + “3 facts each” | Open link, enter facts |
| **1:30–5:00** | Intake | Progress bar (“72% submitted”) | Edit/submit facts |
| **5:00–5:30** | Lock + pool notice | “Locked — building puzzle” | Read-only or thank-you |
| **5:30–6:30** | `GENERATING` | Spinner + one-line “AI is compiling clues” | Optional: fun tip text |
| **6:30–11:00** | `PUZZLE_A` | Four paragraphs labeled **A–D** | Vote A–D (or hold up cards) |
| **11:00–16:00** | `PUZZLE_B` | Same four + roster of **8** first names (or photos) | Pick **3** names (multi-select) |
| **16:00–19:00** | Debrief + `REVEAL` | Real paragraph highlighted; **K=3** contributors + which facts used | N/A |
| **19:00–20:00** | Close | Optional: one sentence “how the model was prompted” | Applause, link expires |

**Slippage rule:** If generation exceeds **60s**, facilitator talks for **30s max**; if still failing, use **precomputed backup** (§8.4) or skip to a **stored demo puzzle** (facilitator-only fallback).

---

## 8. Generative AI specification

### 8.1 Inputs to the model (server-side only)

JSON-shaped bundle (conceptual):

```json
{
  "session_id": "uuid",
  "contributor_pool": [
    { "player_id": "…", "display_name": "Sam", "facts": ["…", "…", "…"] }
  ],
  "k": 3,
  "style": "cryptic_paragraph",
  "difficulty": "medium"
}
```

**Secret subset:** Server randomly chooses **exactly `K` contributors** from the pool of **8**; their **9** facts (3×3) are the **ground truth** for the real composite. The other **5** players in the pool are **red herrings for PUZZLE_B** (names appear, but their facts must **not** be required to explain the real paragraph).

The model **must** be instructed that the real paragraph may only “encode” or allude to facts from those **K** players (see §8.2).

### 8.2 Real composite output (`REAL`)

**Format:** **One** English paragraph, **55–95 words**, present tense, **no proper names**, **no job titles**, **no obvious company trademarks**. Tone: cryptic but fair (deducible in hindsight).

**Grounding rules:**

- Must incorporate **at least one** salient element from **each** of the **K** chosen players (distributed: not all from one person).  
- Must **not** uniquely identify any single person by name.  
- Optional: allow **one** mild anachronism or metaphor family (e.g., all nautical) as **style glue**.

### 8.3 Decoy outputs (`DECOY_1..3`)

Each decoy:

- Same length band as `REAL`.  
- Same general “riddle paragraph” voice.  
- Must **not** be satisfiable by the same **K** facts alone; decoys should be grounded in **synthetic** details (invented quirks) **or** in facts from **non-selected** pool members only (server can pass 3–5 “distractor facts” explicitly labeled *do not overlap with truth set*).

**Independence:** Prefer **one model call** returning structured JSON `{ "paragraphs": [ {"id":"REAL",...}, ... ] }` **or** one call for `REAL` then a second call for decoys with explicit “avoid these themes” list derived from `REAL`.

### 8.4 Moderation and repair pass (recommended)

**Pass 1 — Generate.**  
**Pass 2 — Self-check (same or smaller model):** JSON verdict: `{ "safe_for_work": bool, "leaks_pii": bool, "uses_real_names": bool, "matches_grounding": bool }`.  
If fail: **regenerate** `REAL` or entire set (max **2** retries), then facilitator fallback.

### 8.5 Facilitator fallback

If all retries fail: show **static slide** “AI is shy tonight” and run **manual** two truths style — out of scope for product but **required** for live event spec.

---

## 9. Puzzle phases (mechanics)

### 9.1 `PUZZLE_A` — Pick the real composite

- Present paragraphs **A–D** in **randomized order** (order seed stored for reveal).  
- **Resolution:** Majority vote (device) **or** fastest facilitator option: **count hands** A–D.  
- **Scoring (optional):** +1 point to each player on the majority if correct (low stakes).

### 9.2 `PUZZLE_B` — Pick the **K** contributors

- Show **only** the **8** pool first names (or “Player 7” if anonymous).  
- Players select **exactly 3** names.  
- **Correct answer:** the **`K` secret contributors** chosen server-side at generation time.  
- **Partial credit (optional):** 3 points all correct, 1 point per correct name, 0 if any wrong name included (strict mode recommended for speed).

### 9.3 `REVEAL`

Projector shows:

1. Correct paragraph ID (e.g., “**C** was real”).  
2. The **three** contributors + **which fact lines** mapped to which clause (bullet list).  
3. **Decoy explanations** in **one line each** (“This decoy leaned on distractor facts about kayaks and Mars.”).

---

## 10. Safety and compliance

- **Client-side + server blocklist:** slurs; obvious sexual content; medical diagnoses; political candidates (optional org policy).  
- **No** customer names, revenue, or confidential project names in prompts. Facilitator announces this before intake.  
- **Retention:** delete session facts from server **≤ 24h** after event (configurable).  
- **Photo policy:** if using avatars, follow company consent rules.

---

## 11. MVP product checklist (engineering)

- [ ] Session create / join by code  
- [ ] Three-field fact form + validation  
- [ ] Lock + sample pool of 8 + secret `K` trio  
- [ ] Gen pipeline: generate → self-check → retry  
- [ ] Projector: four paragraphs + timer overlays  
- [ ] Voting: `PUZZLE_A` + `PUZZLE_B` aggregates (or export counts to facilitator)  
- [ ] Reveal page driven by server truth JSON  

---

## 12. Stretch (post-MVP)

- Second **10‑minute** micro-round with a **new** random trio from the same pool.  
- Difficulty knob: `K=4` or pool `N=12`.  
- Team pods: one composite **per table**, faster parallel reveals.

---

## 13. Copy deck (facilitator, one screen each)

1. *“You’ll enter three short truths. The AI will turn some of them into a fake-sounding riddle paragraph—but only one paragraph is the real mashup.”*  
2. *“First vote: which letter is real? Second vote: which three people got cooked into the real one?”*  
3. *“Names on the board are a mix of real contributors and decoys—three names matter.”*

---

*Document version: 1.0 — timed for ≤20 minutes, single-session Clue Compiler flow.*
