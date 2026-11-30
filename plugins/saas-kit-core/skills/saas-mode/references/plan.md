# /plan

Socratic planning session. Right-sized planning pipeline:
- **Size L/XL (Default):** Full 5-phase pipeline (Tech Lead Socratic interview 5-7 questions → PRD → Designer UI/UX → Tech Lead Architecture → Goldfish Cold-Read Spec Gate).
- **Size M (or `--mini`):** Fast Mini-Plan (1-2 targeted questions → `docs/plans/mini-*.md` using `mini-plan-template.md`, skips formal PRD and Designer subagents; pass `--cold-review` to run Phase 5 Goldfish Spec Gate).
- **Size S:** Do NOT use `/plan` for bug fixes, CSS tweaks, or typos. Route directly to `/hotfix` or domain specialist with strict TDD.

**HARD-GATES:**
1. For Size L/XL, Tech Lead Socratic interview begins BEFORE any spec work. Skipping the interview = invalid spec.
2. **Goldfish Cold-Read Gate:** Before user approval and `/build` for Size L/XL (or Size M with `--cold-review`), a zero-context reviewer (`qa` or `security-auditor`) MUST audit the written spec files without receiving the interview transcript.

## Execution Mode: Sequential (Tech Lead + Optional Design Pass + Cold-Read Gate)

| Phase | Mode | Why |
|---|---|---|
| Phase 0: Context Check | (orchestrator) | Avoid redoing prior planning on existing specs |
| Phase 1: Socratic Interview | **Tech Lead** | Ask 5-7 targeted questions one at a time to lock scope |
| Phase 2: PRD Spec | **Tech Lead** | Write PRD using `prd-template.md` preserving interview context |
| Phase 3: UI/UX Design | **implementer** (`designer-expert`) | Receives PRD spec (UI features only), writes design doc |
| Phase 4: Architecture Plan | **Tech Lead** | Synthesizes PRD + Design into executable plan with `routerSkill` & `ownedPaths` |
| Phase 5: Goldfish Spec Gate | **qa** / **security-auditor** (zero-context) → **Tech Lead** | Cold-read Comprehension, Zoom-Out & Implementation Readiness check before `/build` |

Pipeline (not parallel) because each phase's output is the next phase's input. Parallelism here would produce contradictions.

## Agent Flow

```
Tech Lead (Interview + PRD) → [Optional: implementer + designer-expert] → Tech Lead (Architecture Plan) → Cold-Read Reviewer (qa / security-auditor, zero-context) → Tech Lead (Fix / Push back / Defer) → User Approval
```

## Phase 0: Context Check (avoid redoing planning)

1. **Read `docs/prds/`** — list existing PRDs
2. **Read `docs/designs/`** — list existing design docs
3. **Read `docs/plans/`** — list existing plans
4. **Determine mode:**
   - User said "new feature" → initial planning, proceed to Phase 1
   - User references existing spec → resume, ask which sections to update
   - User said "revise X" → partial update, only re-run affected phases

Print and confirm:
```
Found PRDs: {list}
Found plans: {list}
Mode: {initial | resume | partial}
Proceed? (y/n)
```

## Phase 1: Tech Lead — Socratic Interview

- Ask **5-7 clarifying questions** (one at a time, Superpowers style)
- Scale question count to request complexity (1-2 for Size M mini-plan, 5-7 for Size L/XL new module)
- Wait for user response between each question. Do NOT batch questions.

**Why one at a time?** Users overwhelmed by 7 simultaneous questions either skip them or answer superficially. One question → deep answer. Five deep answers = real spec.

## Phase 2: Tech Lead — Spec Document (PRD)

After interview, Tech Lead writes PRD to `docs/prds/{feature-name}-prd.md` using `prd-template.md`:
- Problem statement (what, for whom, current workaround)
- User stories (As/I want/So that)
- Acceptance criteria (testable, in/out of scope explicit)
- Technical constraints
- Open questions (anything unresolved)

**Why explicit "Out of Scope"?** Scope creep is the #1 cause of project delay. Writing it down creates accountability and lets you push back later.

## Phase 3: Designer (implementer + designer-expert) — UI/UX Plan

Only if feature has UI. Non-UI features (API, migrations, config) skip this phase.

- Map user flows (entry → action → outcome)
- Identify required screens/pages
- Define component inventory
- Create design tokens (colors, spacing, typography)
- Optional: generate via Stitch or Pencil
- Output: `docs/designs/{feature-name}-design.md`

**Why designer before Tech Lead?** Tech Lead needs to know UI complexity (component count, state management needs) to plan API surface and task breakdown correctly. Skipping = architects optimize for the wrong thing.

## Phase 4: Tech Lead — Architecture Plan

- NX project structure (apps, libs affected)
- Data model (Prisma schema outline)
- API design (endpoints or GraphQL schema)
- Task breakdown with dependencies
- Concrete file paths, error/edge-case paths, and disjoint `ownedPaths` + `routerSkill` per task
- Parallel execution opportunities (frontend/nestjs/python/rustacean/devops can be parallel?)
- Output: `docs/plans/{feature-name}-plan.md`

**Why Tech Lead last before review?** Tech Lead synthesizes user intent + Design complexity into an executable plan. Running architect before designer = spec'd into a corner by decisions designer would have flagged.

## Phase 5: Goldfish Spec Gate — Zero-Context Cold-Read Review

Mandatory for **Size L/XL**; optional (`--cold-review`) for **Size M**; skipped for **Size S**.

1. **Strict Context Isolation:** Spawn a fresh `qa` subagent (and/or `security-auditor` when auth, multi-tenant isolation, secrets, or untrusted input are involved). Pass **ONLY** the paths to the generated spec files (`docs/prds/{feature}-prd.md`, `docs/designs/{feature}-design.md` if present, `docs/plans/{feature}-plan.md`, or `docs/plans/mini-*.md`). **NEVER** pass the Socratic interview transcript or prior chat history.
2. **3 Cold-Read Checks:**
   - **Comprehension Test:** Paraphrase the end-to-end flow solely from the spec files and list every unstated assumption, missing definition, or ambiguity the reviewer had to guess.
   - **Zoom-Out & Scope Discipline:** Flag over-engineering, duplicated infrastructure, or scope creep violating the explicit *Out of Scope* section.
   - **Implementation Readiness:** Verify concrete file paths, disjoint `ownedPaths` + `routerSkill` assignments, error/edge-case paths, and testable acceptance criteria so `/build` workers (`implementer` / `implementer-pro`) do not have to guess.
3. **Resolution Protocol (`Tech Lead`):** Triage every finding using one of three explicit dispositions:
   - `Fix`: Edit the spec/plan directly to close the gap.
   - `Push back`: Reject with concrete technical/scope rationale (no blind sycophancy).
   - `Defer`: Record as an explicit follow-up / non-blocking item.
4. **Bounded Loop & Human Checkpoint:** Maximum **2 cold-read rounds**. Present a concise triage table to the user for explicit approval before moving to `/build`:

| Finding | Disposition | Rationale / Action |
|---|---|---|
| ... | `Fix` / `Push back` / `Defer` | ... |

## Output

After `/plan`:
1. ✅ Approved PRD at `docs/prds/{feature}-prd.md`
2. ✅ Design doc at `docs/designs/{feature}-design.md` (UI features only)
3. ✅ Architecture plan at `docs/plans/{feature}-plan.md`
4. ✅ Cold-read Spec Gate passed (Size L/XL, or Size M with `--cold-review`)
5. ✅ User has explicitly approved all outputs

**Next:** Run `/build` to start implementation.

## Document Standards

| Output | Path | Template |
|---|---|---|
| PRD | `docs/prds/{feature}-prd.md` | `standards/prd-template.md` |
| Design Doc | `docs/designs/{feature}-design.md` | `standards/design-doc-template.md` |
| Plan | `docs/plans/{feature}-plan.md` | `standards/plan-template.md` |

All documents must follow templates. Do not skip required sections.

## Anti-patterns (BLOCKING)

- ❌ Skipping Socratic interview (Tech Lead HARD-GATE)
- ❌ Multiple questions in one message (user overload)
- ❌ Specs with TBD/TODO (plan failure)
- ❌ Designer phase on non-UI features (waste)
- ❌ Tech Lead before PRD spec (architecting in the dark)
- ❌ Passing interview chat history to the Phase 5 cold-read reviewer (breaks context isolation)
- ❌ Blindly accepting every review comment without `Fix` / `Push back` / `Defer` triage
