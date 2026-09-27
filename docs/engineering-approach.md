# The AI-Engineering Approach

*A reusable playbook for building software with Claude Code, distilled from building Careery, the
"Claude Code Practical Guide" field guide, and a full crash-course walkthrough (JS Mastery's Claude
Code course, building a luxury e-commerce storefront) that shows the same concepts in motion, feature
by feature. Adopt this whole document as the starting point for the next project — copy the
templates in §9, then fill them in for the new domain.*

---

## 0. The core idea

Two things compound if you get them right, and both are just discipline, not tooling:

1. **Layered, precedence-ordered documentation** so the agent (and you) always know *what's true*
   without re-deriving it every session, and *which document wins* when two disagree.
2. **Thin, complete, tested slices** ("tracer bullets") so every unit of work is verifiable and
   shippable, instead of a big unverified pile of code that "should" work.

Everything else — skills, subagents, hooks, MCP, worktrees, `/batch` — is *infrastructure* that
serves those two goals: keep the agent's context correct, and keep each slice of work small,
isolated, and checked.

> **One mental model.** Don't memorize commands. Ask: *what problem am I solving right now?*
> - Need Claude to always know something → put it in a context doc
> - Need a repeatable multi-step process → make it a Skill
> - Need something to happen with zero chance of being forgotten → make it a Hook
> - Need to reach an outside system → wire an MCP server
> - Need isolated thinking on a side question → spawn a Subagent
> - Need isolated *files* so parallel agents don't collide → use a Worktree
> - Need to review an approach before code exists → enter Plan Mode
> - Need to recover from a wrong turn → rewind / branch
> - Need a huge mechanical change split into independent PRs → `/batch`

### 0.1 The agentic loop, underneath everything

Every non-trivial task Claude runs follows the same loop: **gather context → take action → verify the
result** — and repeats it as new information comes in. Debugging a failing test looks like: run the
test, read the error, search for the relevant logic, inspect the files involved, make a change, run
the test again, and if it still fails, use *that* new result to try again. The tool calls you watch
scroll by aren't noise — they're the loop made visible: `Read`/`Glob`/`Grep` is gathering context,
`Edit`/`Write`/`Bash` is taking action, a re-run of tests or the app is verifying. **Watch what it's
doing, not just what it says when it's done** — if you see it reading the inventory schema while
debugging a stock bug, you know what it's investigating; if you see no verification step before it
declares success, that's worth stopping and asking for. And because it's a loop, not a single
transaction, you can interrupt mid-loop (a single `Esc`) the moment it heads somewhere wrong, instead
of waiting for the whole task to finish and then untangling the result.

Local runs (terminal, IDE) read your project on your own machine rather than uploading and indexing
the whole repository elsewhere — but "runs locally" does not mean "nothing ever leaves the machine":
file contents Claude needs to reason about a task are sent to the model to do that reasoning. If the
codebase is private/company-owned, that's a data-handling question to settle deliberately (which
account, what data policy applies), not an assumption to make by default — it's exactly why §3.4's
permission `deny` rules on secrets exist as a backstop rather than a formality.

---

## 1. Document architecture (the part that matters most)

Every project gets a small, fixed set of documents, each with **one job**, read in a fixed order,
with an explicit **precedence rule** for when they conflict. This is what Careery's `AGENTS.md` /
`CLAUDE.md` / `context/` / `docs/specs/` structure does, and it's the single highest-leverage habit
in this whole approach — an agent with clean layered context outperforms a smarter agent with a messy
one.

### 1.1 The entrypoint

- **`AGENTS.md`** at the repo root: the single source every AI tool reads. Covers stack, build
  approach, commands, where to read what, the rules that never bend, tooling, git conventions, and
  the full skills/MCP inventory with *why each was added and what clashes with the project*.
- **`CLAUDE.md`** at the repo root: one line, `@AGENTS.md`, so Claude Code specifically loads the
  same file. (Other tools — Cursor, Codex, etc. — get their own one-line pointer file if needed.)
  This means you maintain **one** file, not one per tool.
- Nested `AGENTS.md` files (e.g. `lib/auth/AGENTS.md`, `lib/ai/AGENTS.md`) live next to code that
  needs *local* rules a global file would drown out — the one door every model call goes through,
  the one module holding a service-role key, the gate every route in a subsystem passes. Listed by
  name in the root `AGENTS.md` so they're discoverable, read only when the task touches that
  subsystem. In a large or monorepo codebase this can go further: many nested files, each loaded
  only when Claude is actually working in that area, instead of one root file trying to carry
  everything.
- There are also **personal, cross-project instructions** (`~/.claude/CLAUDE.md`, applies to
  everything you work on) and **personal, project-local instructions**
  (`.claude/CLAUDE.local.md` or `.claude.local.md`, applies only to you on this one project —
  a local test account, a personal sandbox URL — and normally stays out of git). All levels load
  together; use the narrowest one that fits so a rule doesn't leak somewhere it doesn't belong.
- **Claude also has automemory**, separate from the entrypoint file: things it *learns* while
  working with you (a quirk of your local setup, a correction you gave twice) get written into a
  per-project memory folder (`memory.md` plus topic files) without you asking. `/memory` inspects
  what's stored. The distinction that matters: `AGENTS.md`/`CLAUDE.md` is what you *intentionally*
  tell it; automemory is what it *inferred* from working with you. Skim automemory occasionally —
  if it keeps re-learning the same correction, that's a signal the fact belongs in the entrypoint
  file instead, where it's guaranteed to load every session rather than depend on the memory system
  surfacing it.

### 1.1.1 Writing rules that actually change behavior

The wording discipline matters as much as the file structure. A rule only earns its place in the
budget if removing it would make Claude assume the wrong thing — otherwise ask whether it really
needs to be loaded every session, or whether it's discoverable from the code itself.

| Vague (don't write this) | Specific (write this instead) |
|---|---|
| "Write high-quality code, follow best practices" | *(delete — says nothing actionable)* |
| "Format the code properly" | "Use two-space indentation" |
| "Test your work" | "Run `npm test` before finishing the task" |
| "Keep the API code organized" | "API handlers live in `src/api/handlers`" |
| "Make the UI premium" | "Large product imagery, generous spacing, restrained controls on storefront pages" |

The more specific the instruction, the less Claude has to guess what you meant — and a guess that's
wrong 20% of the time compounds across every session that loads the file. Keep the whole file lean:
guidance around ~200 lines is common, but if everything true and necessary fits in 30–40 lines,
that's strictly better, not something to pad out. If the file is growing past that because a whole
concern (testing conventions, database conventions, security rules) deserves its own space, split it
into a rules subfolder (e.g. `.claude/rules/testing.md`, `database.md`) that can even be scoped to
match specific file paths, so Claude only loads that concern's rules when it's touching matching
files — the same "read only what the task needs" principle from §1.2, applied inside the entrypoint
itself.

**A living file, not a write-once file.** The entrypoint should grow *because the project made a
real decision Claude should remember* (after a plan-mode session settles a schema, ask Claude to
fold just the resulting conventions back into the entrypoint) — not because someone kept bolting on
rules. And it should shrink too: when a described location, command, or architecture stops being
true, delete or correct that line immediately. A rule that's stale is worse than no rule, because
it's confidently wrong before the session even starts. If Claude keeps making the same incorrect
assumption across sessions, that recurring mistake is the signal the entrypoint (or a rules file) is
either missing the fact or actively states it wrong.

### 1.2 The context layer (`context/`)

Standing rules that don't change per-feature. Split by concern, each independently skimmable:

| Doc | Job |
|---|---|
| `project-overview.md` | **Read first, always.** The model, the flow, §4 "rules that never bend" (invariants), when to stop and ask |
| `architecture.md` | Stack, trust boundaries, data model, the AI layer, the tricky subsystems |
| `build-plan.md` | What to build next, in what order, each step's gate |
| `code-standards.md` | How to write it: error handling, testing discipline, naming, the risky paths that need tests-first |
| `library-docs.md` | Approved dependencies and their real gotchas (not the vendor's happy path) |
| `progress-tracker.md` | Current state, blockers, decision log. **Read at session start, update at session end** |
| `ui-tokens.md`, `ui-rules.md`, `ui-registry.md` | The design system, as its own three-way split (§1.6) — read before any visual work |
| other domain-specific docs | i18n, whatever else your product needs as its own concern |

**The precedence rule** (copy this pattern verbatim, adjust names):
1. `project-overview.md` "rules that never bend" — overrides everything
2. `progress-tracker.md` decision log — a recorded human decision beats a general rule
3. The spec currently being built, for its own feature — wins over the docs below it, and building
   it *includes* updating those docs to match, in the same change
4. `architecture.md`
5. `code-standards.md` / domain rule docs
6. `build-plan.md` task wording

If a conflict isn't resolved by this order: **stop and ask.** Never pick silently.

**The warning that matters:** *do not read every context doc every session.* Read the entrypoint,
the progress tracker, and only the one document the current task needs. Loading everything degrades
the work before it begins — this is the same "context quality matters" point the field guide makes
about `/context`, applied at the documentation-design level instead of the session level.

### 1.3 The decision layer (`docs/specs/`)

One file (or folder with `index.md` for a decision with children) per decision, format
`docs/specs/NNNN-title.md` or `docs/specs/NNNN-title/index.md`. A spec:
- Records **one decision** with its full reasoning and status (Draft / Accepted / Superseded)
- Can **amend** a rule in `context/` — when it does, the amendment is copied into the relevant
  context doc in the same change, and the spec is cited as the reason
- Can **reorder or re-slice** the build plan without rewriting it (a later spec superseding an
  earlier one's ordering, while the earlier one still governs everything else it decided)
- Is what a slash command (`/architect` in Careery) generates *before* a new feature starts, if no
  spec exists for it yet

This gives you an audit trail: *why* does the schema look like this, *why* is company suppression
enforced in a database view instead of the UI, *why* did the build order change. Six months in, that
trail is what keeps a fast-moving AI-built codebase from becoming archaeology.

### 1.4 Deleting a source of truth

When a document is superseded and starts actively contradicting later decisions, **delete it**, note
why and when in the entrypoint, and keep a "here's what it said and why it's wrong now" table so
nobody accidentally restores stale reasoning from git history. Careery did this with the original
human-written brief. A living doc set beats an append-only one.

### 1.5 Rules that never bend (invariants)

A short, numbered list of correctness requirements — not style preferences — that live in the
entrypoint's most-read document. Each one should be enforceable at the *lowest* layer that can
enforce it (a database view/RLS policy beats an application check beats a code review beats a
comment asking nicely). Examples of the shape these take, generalized from Careery's 14:

- A hard privacy/suppression rule, enforced in the database, not just the UI
- "Every call to [expensive/risky external system] goes through one module" — no second door
- "The model reads; it never [writes/collects/decides] directly" — a human or deterministic code
  confirms anything consequential
- "[Category of output] never invents facts" — verification passes, not prompt instructions
- Untrusted input (user text, scraped content, anything from outside your system) is *never*
  treated as instructions, even when fed to a model

Write these once, put them at the top, and refer back to them by number everywhere else in the docs.

### 1.6 The design/UI layer — its own three-way split

Visual work deserves the same document discipline as data and business logic, and for the same
reason: without it, every session re-derives "what does this app look like" from scratch, drifts
slightly from the last session's version, and the product slowly stops looking like one system. Split
it into three files with three distinct jobs, mirroring Careery's `ui-tokens.md` / `ui-rules.md` /
`ui-registry.md` — don't merge them, because they change at different rates and get read for
different reasons:

- **`ui-tokens.md` — the raw values, and *only* the raw values.** Every colour, type scale, spacing
  step, radius, motion duration/easing, container width, breakpoint. This is the single source of
  truth a component's styles pull from; nothing hardcodes a hex code, a `px` value, or a duration
  when a token exists for it. Changing the brand's primary colour should mean editing one file, not
  grepping for every place blue got typed in by hand.
- **`ui-rules.md` — how the tokens get composed into surfaces.** Per-area conventions: what the app
  shell looks like, how a specific recurring pattern (a stage form, a card, an overlay) should behave,
  what "editorial and product-focused, not dashboard-style" *means* in concrete terms for this
  product. This is where "large product imagery, generous spacing, restrained controls" — a rule from
  §1.1.1's own good-example row — actually lives, expanded into real guidance instead of staying a
  one-liner in the entrypoint.
- **`ui-registry.md` — the component inventory.** A running list of what's already been built, checked
  *before* creating anything new and updated *after*. This is the single highest-value habit in the
  whole layer: without it, every session that needs a card or a modal has even odds of building a
  near-duplicate instead of reusing what's there, and the component library silently forks into three
  slightly different button implementations within a month.

**Precedence stays explicit, same as §1.2:** if a visual reference (a competitor's site, a Figma file,
screenshots) and the written rules disagree, **the written rules win** — the reference is raw material
you distilled once, not a live source of truth Claude re-consults every session. State this
precedence in the entrypoint's document map exactly like any other precedence rule, so nobody re-opens
the reference mid-project and starts pulling from it directly again.

**Deriving the design system from a real reference, the pattern worth copying step for step:**
1. Point Claude at a real reference (a competitor's site, a set of screenshots) and ask it to
   **analyze**, not copy: typography, spacing, layout, navigation, imagery treatment, buttons,
   borders, colour, responsive behaviour — explicitly **without copying its text, assets, or
   branding**. Say that constraint out loud in the prompt; it won't be inferred.
2. Have it **implement those principles as a global design system**: tokens in the actual CSS/theme
   layer the framework uses (Tailwind's `@theme`, a CSS-variables file, whatever the stack's
   equivalent is), not scattered inline styles — this step *produces* `ui-tokens.md`'s content, not
   just the code.
3. Have it **write down the rules it just implemented** — this step *produces* `ui-rules.md`'s
   content. Don't let this stay implicit in the CSS; a rule that only exists as "whatever the code
   currently does" degrades the moment someone edits the code without reading it first.
4. From here on, every new surface reuses the tokens and rules instead of re-deriving them — which is
   exactly what a `build-ui`-shaped skill (§3.7) should encode as its first two steps: *inspect the
   existing page and design tokens, search for reusable components, before writing anything new.*
5. Reference screens themselves (if you were handed real designs, not just a live competitor site) are
   worth keeping around read-only and gitignored — useful for a human to eyeball, never meant to be
   read fresh by Claude every session once its content has been distilled into the three files above.

**A design system this well-specified is what makes visual work safe to leave in the looser
permission modes** (§3.4): unlike a schema or an auth flow, a redesigned card or an added page is easy
to look at, accept, or throw away, precisely *because* the tokens and rules constrain what "correct"
looks like well enough that a wrong attempt is obviously wrong on sight, not a subtle bug you'd only
catch in review.

---

## 2. Build methodology: tracer bullets, not phases

**Tracer Bullet development**: every feature after the initial scaffold lands as *one tested path*
through every layer — migration → policy → repo/data layer → business logic → route/action → UI —
before the next feature starts. Thin but complete, always shippable, always verified.

**Positions, not phases.** Maintain one ordered table (`build-plan.md`'s "Build order") of what to
build next. Work it top to bottom, one unchecked row at a time — never jump to "the next numbered
section" of a bigger reference document. A feature too big for one slice splits into lettered
positions (04a, 04b, ...), each still a complete tested slice, each adding *its own* write path —
don't let a later position quietly inherit permissions/write-access a slice never earned.

**The cadence per position:**
1. Read the position's own spec (write one first if it doesn't exist)
2. Read only the context docs that position needs
3. Implement as one tracer-bullet slice, tests-first on the risky paths
4. Add that position's own write path / permission grant — never inherited
5. Run the gate checks if this position ends at a gate
6. Update the progress tracker: done, decisions made, blockers hit
7. If blocked by an invariant or an open question: **stop and ask**, don't guess

**Never batch several positions before testing.** Compounding bugs in early layers (schema, auth,
scoring) are expensive precisely because everything above them assumes they're correct.

**A parallel-track "Phase 0"-style workstream** (data collection, design assets, content, anything
non-code the product needs) can run *alongside* the build without blocking it, with its own gate
that only blocks the specific features that need it — don't let a slow non-code workstream stall
the whole build.

---

## 3. From the field guide: the Claude Code control surface

Everything below is the practical toolkit for *executing* the methodology in §1–2 inside Claude
Code itself. Organized by the problem each control solves, not memorized as a command list.

### 3.1 Starting and resuming sessions

| Do this | When |
|---|---|
| `claude` | Normal interactive session |
| `claude "task"` | Start with the first task already queued |
| `claude -p "task"` | One-shot: run, print, exit — for shell scripts, CI, cron, pipes (`tail -n 300 app.log \| claude -p "find the cause"`) |
| `claude -c` | Continue the most recent session in this project |
| `claude -r` / `claude -r "name"` / `/resume` | Resume a specific older session by name |

### 3.2 Context hygiene — the three different problems

These get conflated constantly. They are **not interchangeable**:

- **`/clear`** — different problem. You're moving to unrelated work; the old context is dead weight.
- **`/compact`** — same problem, too much context. Still the same task, session just got large. You
  can steer what survives: `/compact preserve all schema decisions and the unresolved auth bug`.
- **`/branch name`** — you want to try a *different approach* to the *same* problem without losing
  the path you're already on. Creates a new conversation from the current point; the original stays
  intact and resumable.
- **`/fork`** — either an alias for `/branch`, *or* (when forked-subagent behavior is enabled)
  launches a background agent that **inherits the full current conversation history** and works
  while you keep going in the main session. Use it when a side task needs everything that's already
  been decided in this conversation — a normal subagent starts fresh with only what you hand it; a
  fork starts with everything.
- **`/context`** — inspect what's currently occupying the window (conversation, tool results, files
  read, `CLAUDE.md`/`AGENTS.md`, memory, loaded skills, MCP results, subagent findings). Use it the
  moment Claude starts forgetting instructions, repeating itself, referencing stale decisions, or
  losing focus — it's the diagnostic for exactly the failure mode §1.2's "don't read everything"
  warning tries to prevent.

  **Context rot is not a cliff at the edge of the window — it starts early.** A model advertising a
  200k-token window can show measurable degradation starting around 50k tokens: a *quarter* of the
  way in, not near the limit. The number on the box is the technical ceiling, not the point quality
  starts slipping. Treat "context window size" as a hard ceiling you should rarely approach, not a
  budget you're entitled to spend. Practical corollary: `/clear` proactively when switching topics,
  don't wait for the window to feel full — by the time it feels full, quality has likely already
  degraded for a while.
- **`/btw question`** — a side question answered without polluting the main conversation history.

**Decision table:**

| Symptom | Fix |
|---|---|
| Moving to unrelated work | `/clear` |
| Same task, session too large | `/compact` (optionally with what to preserve) |
| Want to try another approach, keep this one alive | `/branch` |
| Side task needs the current conversation's full history | `/fork` |
| Claude seems to be losing the thread | `/context` to diagnose |
| Small tangent, don't want it in history | `/btw` |

### 3.3 Where instructions belong

This is the generalized version of §1's document architecture, extended to *all* the mechanisms
Claude Code offers — use this table whenever you're not sure where a new rule should live:

| The rule is... | Put it in |
|---|---|
| Something Claude should always know about this project | `AGENTS.md` / a `context/` doc |
| A repeatable multi-step way of doing a *kind* of work | A **Skill** |
| Something that MUST happen, no exceptions, zero reliance on the model remembering | A **Hook** |
| Something Claude must never be allowed to do | **Permissions** (`deny`) |
| A one-time request specific to right now | A **prompt** |
| A connection to an external service or data source | **MCP** |
| A separate, focused investigation that shouldn't pollute the main thread | A **Subagent** |
| Isolated filesystem access so parallel work can't collide | A **Worktree** |

### 3.4 Permissions

`/permissions` opens `allow` / `ask` / `deny` rule groups. Pattern to copy:

```json
{
  "permissions": {
    "allow": ["Bash(npm run typecheck)", "Bash(npm test *)", "Bash(git status)", "Bash(git diff *)"],
    "ask":   ["Bash(git push *)"],
    "deny":  ["Read(.env)", "Read(.env.*)", "Edit(.env)", "Edit(.env.*)"]
  }
}
```
Let Claude freely run safe, cheap, read-only or standard verification commands. Ask before anything
that leaves the machine or changes shared state (pushes, deploys, force-anything). Deny direct access
to secrets outright — never rely on the model remembering not to read `.env`.

**Permission modes** (`Shift+Tab` to cycle): **Manual** (asks more — use while learning or in
sensitive repos), **Accept Edits** (routine edits stop interrupting — use once comfortable),
**Plan** (investigate + propose before any edit), **Auto** (the safety system decides). Always check
the *current* mode rather than assuming — don't trust a screenshot from someone else's session.

### 3.5 Plan Mode

`/plan <task>` — investigate and propose an approach before touching source. Use it for anything
**expensive to get wrong or reverse**: schema changes, auth, permissions, architecture, migrations,
large refactors, unfamiliar code, anything spanning several systems. Skip it for "change this text" /
"fix this margin" / "rename this variable" — the overhead isn't worth it below a certain blast radius.

Write the plan prompt as a spec-shaped brief, not a one-liner:
> Bad: `Build product variants.`
> Better: `/plan Study the current product/inventory implementation and propose how variants should
> be introduced without breaking existing products. Include schema changes, migration path, API
> impact, admin changes and storefront changes. Don't implement yet.`

Then **interrogate the plan** before approving: *Why this table and not that one? Can v1 skip this
axis of complexity? What existing code breaks?* — this is the cheapest place in the whole workflow to
catch a bad decision; catching it here is a two-minute conversation, catching it in review is a
2,000-line diff. If a plan tries to build much more than the current milestone needs (a full
multi-table inventory system when you only need quantity-on-hand right now), say so immediately and
have it re-plan smaller — don't let scope creep survive into the approved plan just because rejecting
it feels like friction. Editing the plan directly (open it in an external editor, mark up what should
change) works as well as arguing about it in chat.

**Plan Mode assumes you already know *what* to build and need help with *how*.** "Add products,
categories, and stock using Postgres and Drizzle" is plan-mode-ready: the target is clear, the
approach is the open question. "Build proper inventory management" is not — that sentence hides a
dozen unresolved product questions (multiple warehouses? reservations? low-stock alerts? history?)
that plan mode will either guess at or awkwardly ask you one by one. When the *scope itself* is vague,
resolve that first — a dedicated scoping conversation/skill that turns a fuzzy idea into a concrete,
bounded slice — before ever entering plan mode for the how. Don't skip this step by hoping a
sufficiently detailed plan-mode prompt will paper over an undefined feature.

**Approving a plan exits Plan Mode.** Claude doesn't stay read-only afterward — it moves straight
into implementation using whatever mode you send it into next. Decide that explicitly rather than
being surprised by it.

### 3.6 Models and effort — two independent dials

- **Model** = which brain. Faster/cheaper model for simple edits, renaming, formatting, routine CRUD,
  basic tests, straightforward components. Stronger reasoning model for architecture, subtle
  debugging, schema design, security review, large refactors, deep review, unfamiliar legacy code.
- **Effort** (`/effort`, `/effort high`) = how hard to think on *this* task, independent of which
  model. Don't max effort on `change button text to "Checkout"`. Do raise it for "figure out why
  checkout occasionally creates duplicate orders under concurrent requests."

Pick both per task, not once per project. A project's `AGENTS.md` can *suggest* defaults (e.g.
"schema and RLS work: strong model, high effort; UI copy tweaks: fast model, default effort") but the
person driving the session should still choose consciously.

### 3.7 Skills — the encoded process

A Skill is a reusable, named process. Project skills live in `.claude/skills/<name>/SKILL.md` (or an
org-wide plugin marketplace, as Careery's `.agents/skills/` + `skills-lock.json` pin does). Structure:

```markdown
---
description: Build or significantly update customer-facing UI using the existing
  project's components, design system and responsive patterns.
---
Build: $ARGUMENTS

BEFORE IMPLEMENTING
1. Inspect the existing page.
2. Search for reusable components.
3. Inspect the design tokens.
4. Check how similar pages are structured.

DURING IMPLEMENTATION
1. Reuse existing primitives. 2. Keep the change focused.
3. Follow established typography and spacing. 4. Make it responsive.

BEFORE FINISHING
1. Run the application. 2. Inspect the result.
3. Run typecheck. 4. Report what changed.
```

**When to create one:** the moment you catch yourself typing the same "first inspect this, then check
that, then follow these conventions, then test these things, then report like this" preamble more
than once. Useful shapes: `/build-ui`, `/review-ui`, `/build-feature`, `/verify-feature`,
`/review-changes`, `/debug`, `/deploy`.

**Dynamic skills** can embed live command output with `` !`command` `` so the skill always operates on
current state — e.g. a `/review-changes` skill whose body starts with `` ## Current Diff !`git diff HEAD` ``
never needs the diff pasted in by hand.

**The description is the trigger, not documentation for you.** Claude matches your request against
every installed skill's name and description to decide whether to auto-load it — a vague description
("useful UI workflow") simply won't fire when you need it. Write the description as a precise
statement of *what it does and when to use it* ("Build or significantly update customer-facing UI
using the existing project's components, design system and responsive patterns"), the same way you'd
write the specific-not-vague entrypoint rules in §1.1.1.

**Skills load in layers (progressive disclosure).** Claude first sees only the name + description of
every installed skill (cheap). Only when one matches does it load that skill's full `SKILL.md` body.
And only if the body points to a reference file (a template, a script, a deeper design-system doc in
the same folder) does that get loaded — and only when actually needed. This is why a skill's own
`SKILL.md` should stay focused and push bulk reference material into sibling files the skill links to,
rather than inlining everything: the skill's *metadata* is in every session's attention budget the
moment it's installed, even when unused, but its *body* and *references* are not.

**Model-invoked vs. user-invoked.** By default a skill can trigger two ways: you type `/skill-name`,
or Claude recognizes your request matches the skill's description and loads it on its own. That's
usually what you want. But for a skill with real side effects — `/deploy`, `/commit-and-push` — you
don't want Claude deciding on its own that "everything looks ready, I'll deploy it." Add
`disable model invocation: true` to that skill's frontmatter so it only ever fires when you type it
explicitly.

**Skills aren't only something you write.** A library's own maintainers can ship a skill that teaches
an agent the correct, current way to use their API (auth libraries, payment SDKs) — install it the
same way as any other (`npx skills add <source>`), and treat it with the same scrutiny: read the
`SKILL.md` and any bundled scripts before installing, since a skill can carry scripts and tool access,
not just markdown. A **plugin** is the broader unit one level up: a package that can bundle several
skills *and* other Claude Code capabilities (an MCP server connection, for instance) together —
install with `claude plugin install <name>`, inspect what's installed with `/plugins`.

**Skills improve from use, not from a perfect first draft.** Don't try to write the ideal skill on
day one. Ship a working version, watch where Claude still gets it wrong while using it for real work,
and fix the specific gap — a missing verification step, a description that doesn't trigger at the
right moments, a rule that needed to be more specific. Anthropic's own `skill-creator` skill can build
and iterate a new skill through conversation, and can run before/after evaluation cases to check that
a skill change actually improves behavior rather than just sounding better. And once an inventory
grows, an auditing skill (a "skill doctor" pattern) that reports which installed skills are unused
dead weight — costing context via their metadata on every session for zero benefit — is worth having;
delete what nothing ever triggers. Ten sharp, well-triggered skills beat a hundred vague ones.

**Governance for a skill inventory** (copy Careery's pattern as the project's skill count grows):
maintain one list in `AGENTS.md` of every installed skill, its source, and — critically — **the
specific place its default guidance is wrong for this project** (a skill written for an older
framework version, a skill whose example conventions clash with this repo's file layout). Review new
skills for hidden instructions or piped-install scripts before adding them, and record that the
review happened. Explicitly record **declined** skills and why (redundant with another skill, teaches
a workflow this project rejected) — that prevents someone re-proposing the same skill next quarter.

### 3.8 Hooks — deterministic automation

The difference from a skill: *a skill says "follow this process"; a hook says "this runs, no matter
what, when this event fires."* Configure in settings, or ask Claude to create the config — `/hooks`
is an inspection view, not (currently) an editor.

Two archetypes worth having in nearly every project:

**Format-on-write** (`PostToolUse`):
```json
{"hooks": {"PostToolUse": [{"matcher": "Edit|Write",
  "hooks": [{"type": "command", "command": "npx prettier --write ."}]}]}}
```

**Block dangerous commands** (`PreToolUse`, before Bash): a script that inspects the proposed command
and rejects `rm -rf /`, `DROP DATABASE`, `git push --force`, etc. This is strictly stronger than
adding "don't run dangerous commands" to a prompt — a hook can't be talked out of firing.

Useful lifecycle events beyond those two: `SessionStart`, `UserPromptSubmit`, `PreCompact` /
`PostCompact`, `Notification`, `SubagentStart` / `SubagentStop`, `SessionEnd`, `WorktreeCreate` /
`WorktreeRemove`, `TaskCreated` / `TaskCompleted`, `TeammateIdle`. Reach for a hook anywhere a rule
in `AGENTS.md` keeps getting silently skipped — that's the signal it needed to be a hook, not a
sentence.

### 3.9 MCP — reaching outside the codebase

MCP (Model Context Protocol) connects Claude to systems that aren't files in this repo: issue
trackers, error monitoring, docs, a live database, internal APIs. Rule of thumb from Anthropic's own
docs: **the moment you catch yourself manually copying information from another service into the
conversation more than once, that's an MCP server.**

```bash
claude mcp add --transport http notion https://mcp.notion.com/mcp
claude mcp list
claude mcp get notion
claude mcp remove notion
```
`/mcp` opens the manager and handles auth for supported remote servers.

**Governance, generalized from Careery's pattern:** name every connected MCP server in `AGENTS.md`
with what it's *for* in this project, and put a hard rule around anything that can write, deploy, or
spend money — e.g. "write/deploy/purchase tools run only when the project owner explicitly asks for
it in chat; schema changes go through migration files, not `execute_sql`." An MCP server that can
mutate state needs the same "ask" treatment in your permission policy that a `git push` does.

### 3.10 Subagents — isolated context, focused task

The point of a subagent is not "a specialized AI expert" — it's **context isolation**: a separate
window that reads a lot without bloating the main conversation, and returns only the useful result.

```
MAIN AGENT: implementing checkout
  → Agent 1: inspect database and stock model
  → Agent 2: inspect admin product editing flow
  → Agent 3: inspect test coverage and edge cases
```
Each agent can read dozens of files; the main conversation only needs their three summaries.

**Concrete fan-out pattern, worth copying verbatim:** before building any feature that touches
several existing subsystems (an admin panel spanning auth, inventory, orders, and existing UI
patterns, say), delegate one focused, independent investigation per subsystem in a single request —
"investigate the current data model," "investigate stock/inventory behavior," "investigate current
auth and the safest way to add admin access," "investigate the current order lifecycle," "investigate
existing UI patterns to reuse" — and tell each one explicitly: **return current behavior, relevant
files, important constraints, and a recommended approach; do not implement anything yet.** Claude runs
independent investigations like these in parallel automatically when none depends on another's
answer, then folds the results into one combined summary. This is dramatically faster wall-clock
(five investigations running at once instead of serially) *and* keeps the main conversation's context
to the five summaries instead of the fifty-plus files that produced them — the two benefits of
subagents (isolation and parallelism) arriving together. Only after the combined findings come back
do you scope what the first version of the feature actually needs — and explicitly name what it does
**not** need yet, the same discipline as a tight plan-mode brief.

**Don't over-anthropomorphize the delegation.** A subagent isn't smarter because you gave it a title
like "senior staff backend engineer" — that doesn't add knowledge to the context window. The useful
question is never "what persona should this agent have," it's "what work can happen separately that
my main conversation doesn't need to carry." Scope subagents by *what they investigate or build*, not
by invented seniority.

**Built-in subagent types** exist even before you define any custom ones: an `explore` agent for
read-only codebase investigation, a `plan` agent used during planning research, and a `general-purpose`
agent for everything else. You don't have to name these yourself — Claude dispatches them
automatically — but you can also request one explicitly ("use an explore subagent to inspect how
admin authorization should fit into the current auth implementation") when you want to be sure work
is isolated rather than happening inline.

Custom subagents live at `.claude/agents/<name>.md`:
```markdown
---
name: feature-reviewer
description: Review a completed feature in a fresh context for bugs, regressions,
  unnecessary changes and missing verification.
tools: Read, Grep, Glob
---
Review the requested feature. Return:
## Critical ## Major ## Minor ## Verification ## Recommendation
```
A custom agent definition can also pin its own model, effort, permission set, skills, MCP servers,
background-execution behavior, and worktree isolation — treat each one as a small, versioned
configuration, not just a prompt.

`/tasks` shows what's currently running in the background (subagents, long Bash commands, forks).

### 3.11 Backgrounding and Agent View

`/background` (or `/bg`) detaches the current session so it keeps working without holding the
terminal — optionally with a last instruction: `/bg run the full test suite and fix any failures`.
`claude --bg "task"` starts directly in the background. Manage detached sessions with
`claude attach <id>`, `claude logs <id>`, `claude stop <id>`.

`claude agents` opens a dashboard across *multiple full Claude sessions* (working / needs input /
finished / failed) — distinct from `/agents`, which manages subagents *inside* the current session.

### 3.12 Worktrees — filesystem isolation for parallel agents

Two agents editing the same checkout at once produce conflicts fast. A worktree solves the
filesystem half of that:
```bash
claude --worktree feature-auth   # or -w
```
creates an isolated checkout (default `.claude/worktrees/`). Run several in parallel terminals, one
per feature, with zero shared-file collisions. A custom subagent can declare `isolation: worktree` so
every invocation gets its own checkout automatically.

**Subagent vs Worktree, precisely:** subagent solves *context* isolation; worktree solves *filesystem*
isolation. They compose — a subagent that also needs to safely edit files in parallel with the main
session should run inside a worktree.

### 3.13 `/batch` — large, genuinely divisible work

For changes big enough to split into independent units: Claude researches the codebase, breaks the
job into roughly 5–30 independent pieces, you approve the plan, then background subagents in
isolated worktrees implement, test, and open a PR **per unit**.

Good candidates: `/batch migrate all Jest tests to Vitest`, `/batch replace deprecated API client
usage across packages`, `/batch move all legacy class components to functional components`.

Bad candidates: anything with tightly coupled decisions across units (`/batch build checkout`) — if
the pieces can't be reviewed and merged independently, they aren't actually independent, and `/batch`
will just produce twenty PRs that all depend on each other.

### 3.14 Review, recovery, and diagnosis

- `/diff` — review what Claude actually changed, before accepting/shipping
- `/review` — review code without immediately editing it (pre-merge)
- `/security-review` — security-focused pass; run it whenever a change touches auth, secrets, APIs,
  or permissions, not just "when it feels risky"

  **Prefer an independent reviewer for security, not just the implementing session.** The model that
  designed and wrote the implementation has a structural blind spot judging its own decisions
  afterward — it tends to confirm what it already believed. A second, separate system (a different
  review tool, a fresh subagent with no memory of the implementation discussion, or a human) catches
  categories of issue the builder's own self-review reliably misses: a scaffolded form left with no
  explicit method (defaulting to `GET`, silently leaking submitted data into URLs/logs), a
  configuration value that's *accepted* but never validated as strong enough (an auth secret that
  passes only because nothing checks its entropy), an endpoint whose error responses differ just
  enough to let an attacker enumerate valid accounts. None of these are "the code is broken" bugs —
  they're missing guardrails that only show up when something adversarial specifically goes looking.
  Run this at real checkpoints (after the first backend/data layer lands, again before anything faces
  real users or real payments), not once at the very end.
  **On a finding: investigate before you fix.** Have the implementing session confirm the finding is
  real *in this specific codebase* before touching anything — an automated report's mechanism can be
  accurate while its stated premise doesn't match your actual setup (better or worse than described).
  Then triage deliberately: fix now if it's real and cheap; write it down and defer if the complete
  fix would drag in a whole subsystem you deliberately haven't built yet (e.g. a timing-safe fix for
  account-enumeration that requires an email-verification flow you scoped out of this milestone). What
  you never do is silently ignore a confirmed finding — a decision to defer is still a decision,
  recorded somewhere (the progress tracker, an open-questions doc, even a comment), not a thing that
  quietly stops being anyone's problem.
- `/rewind` (or `Esc Esc`) — return to an earlier checkpoint when Claude went down the wrong path
- `/doctor` — diagnose Claude Code itself (install, hooks, settings, plugins, MCP, environment) when
  behavior seems broken rather than wrong

### 3.15 Fast lookups and everyday shortcuts

| Shortcut | Use |
|---|---|
| `Ctrl+C` | Interrupt |
| `Esc` | Stop current work |
| `Esc Esc` | Checkpoint/rewind controls |
| `Shift+Tab` | Cycle permission modes |
| `Ctrl+G` | Open content in external editor |
| `Ctrl+R` | Search command/prompt history |
| `Ctrl+B` | Background the running work |
| `Ctrl+T` | Toggle task list |
| `/` | Browse commands and skills |
| `@path/to/file` | Mention a file/directory directly — `Review @src/auth/session.ts` beats "look somewhere in the auth code" |
| `!command` | Run a shell command inline, result lands in-conversation without asking Claude to decide whether to run it |

---

## 4. Two different kinds of "specialization": models and agents

The field guide's model/effort split (§3.6) and Careery's actual agent inventory (§5 below) are two
*different* specialization axes — don't conflate them:

- **Model choice** answers *"how capable a brain does this specific step need?"* — a property of a
  single request, changeable mid-session, cheap to get wrong and easy to correct.
- **Agent/subagent choice** answers *"who should own this piece of work, with what tools, what
  context, and what isolation?"* — a property of a *task*, usually decided once per delegation.

A well-designed project uses both axes together: a `feature-reviewer` subagent (agent axis) might
itself be configured to run on a strong reasoning model at high effort (model axis) because reviewing
is exactly the kind of work that benefits from both isolation *and* horsepower, while a
`typo-fixer`-shaped skill invoked inline never needs either.

**Practical agent inventory to design per project** (generalize, don't copy verbatim):

| Agent shape | Job | Typical tools | Typical model/effort |
|---|---|---|---|
| Main session | Owns the feature end to end, holds the plan | Full toolset | Strong model; effort matched to the step |
| `*-reviewer` | Fresh-context review of a completed slice | Read, Grep, Glob (read-only) | Strong model, high effort — review is where cheap models miss subtle bugs |
| Research/explore agent | Fan-out search across many files, returns a conclusion not a dump | Read, Grep, Glob, WebFetch/WebSearch | Fast model is often enough — it's breadth, not depth |
| Domain-specialist agent (e.g. `security-review`, a schema-migration agent) | One recurring, high-stakes kind of check | Scoped to what that check needs | Strong model, high effort, often with its own worktree |
| Background "keep going" agent | Long mechanical task while you move to other work | Whatever the task needs | Matched to the mechanical vs. judgment mix of the task |

---

## 5. A worked example: how Careery actually applies all of this

Concrete instantiation of §1–4, kept here as a reference pattern to copy and reshape, not to
literalize into an unrelated project.

- **Stack pinned exactly** (`AGENTS.md` §Stack), including *where* a risky capability is allowed to
  live (`@anthropic-ai/sdk` only inside `lib/ai/`; the service-role storage key only inside
  `lib/storage/`) — this is §1.5's "enforce invariants at the lowest layer" applied to library usage,
  not just data.
- **Build order is one table** (`context/build-plan.md`'s "Build order"), worked top to bottom in
  positions, not the document's own section order — §2 verbatim.
- **Fourteen rules that never bend**, numbered, in the most-read document, each with *why*, several
  explicitly enforced in the database rather than trusted to application code or code review.
- **Twenty skills, inventoried by name**, each with its source repo and — for every one whose default
  guidance conflicts with this project — the specific override ("its route-protection guidance is
  wrong here: it teaches `middleware.ts`, which must never exist in this project; each route calls
  its own guard instead"). Declined skills are recorded with why, so the decision doesn't get
  silently re-litigated.
- **MCP servers gated by intent**: connected servers are listed, and their write/deploy/purchase
  tools are explicitly scoped to "only when the project owner asks for it in chat" — read-heavy use
  is unrestricted, state-changing use is not.
- **A decision log** (`progress-tracker.md`) that outranks the general rules whenever a human made a
  specific call that overrides the default — this is what keeps the precedence order in §1.2 from
  fighting reality six weeks later.
- **A retired source of truth**, deleted rather than left to rot, with a table of what it said, what
  replaced it, and why — so nobody resurrects stale reasoning from git blame.
- **The design layer split three ways**, `ui-tokens.md` / `ui-rules.md` / `ui-registry.md`, rebuilt
  once from a real set of reference screens rather than accreted page by page — with an explicit
  precedence line ("where they disagree with the product direction, the direction wins") so the
  visual reference never quietly out-ranks a later written decision.

---

## 6. Everyday workflow (the field guide's cadence, merged with §2's cadence)

For a normal feature/position:

1. Start Claude in the project; confirm project context is correct (`/context` if unsure)
2. Give it one focused feature/position — not several at once
3. `/plan` if the approach matters (schema, auth, architecture, anything expensive to reverse);
   review and *interrogate* the plan before approving
4. Implement; watch what files and commands it actually touches
5. Let it verify: typecheck, tests, the app running
6. `/diff` before accepting
7. Run the full test suite
8. A fresh subagent (or `/review`) for anything that matters — fresh context catches what the
   implementing session's own momentum missed
9. `/security-review` whenever the change touches auth, secrets, APIs, or permissions
10. Update the context docs / decision log if a permanent project rule changed in the process
11. `/compact` if continuing the same work next session; `/clear` before unrelated work

---

## 7. Quick decision guide

| Symptom / need | Reach for |
|---|---|
| Claude doesn't understand the project | `AGENTS.md` / `/init` |
| Keeps forgetting something learned in a past session | `/memory`, or promote it into a context doc |
| Current session getting messy | `/context` to diagnose |
| Same task, context too large | `/compact` |
| Completely different task | `/clear` |
| Need to think before coding | `/plan` |
| Want another approach without losing this conversation | `/branch` |
| Side task needs the current conversation's context | `/fork` |
| A repeated multi-step workflow | Skill |
| Something must happen automatically, no exceptions | Hook |
| Need Jira/GitHub/Sentry/a database/etc. | MCP |
| Focused investigation, isolated context | Subagent |
| Need multiple agents coordinating | Agent team |
| Need filesystem isolation | Worktree |
| Huge migration splitting into independent pieces | `/batch` |
| Want the session to keep working while you move on | `/background` |
| Inspect background work | `/tasks`, `claude agents` |
| Went in the wrong direction | `/rewind` |
| Ready to ship | `/diff` → `/review` → `/security-review` |
| Claude Code itself seems broken | `/doctor` |

---

## 8. Governance habits worth stealing

- **Name and date every rewrite** of a standing document ("v3, 2026-09-14, rewritten for the
  direction recorded in spec 0002") so anyone can tell how fresh a rule is at a glance.
- **Record contradictions, don't just silently resolve them** — a dedicated `contradictions.md` log
  is cheap insurance against the same disagreement resurfacing and being "resolved" a different way
  next time.
- **Keep an open-questions doc** for gaps and unstated assumptions, checked before designing anything
  that touches one — turns "we'll figure it out" into a tracked, visible backlog item instead of a
  landmine.
- **Gate mark-as-done on acceptance criteria, not on "the code compiles."** Never mark a build-plan
  row complete without meeting the criteria the spec for it defined.
- **Tests-first on the risky paths, named explicitly** — don't leave "write tests" as a vague
  aspiration; name the specific directories/modules (data layer, AI calls, entity resolution,
  migrations, anything security-adjacent) that get the failing-test-first treatment, and let
  everything else land tests-with-code.
- **Re-sync the entrypoint after every feature, not just when it feels stale.** After a slice ships,
  have a dedicated pass (a "sync"-shaped skill, or just a deliberate prompt) check recent commits
  against the entrypoint and context docs, update anything that changed (a moved module, a renamed
  command, a settled schema decision), and flag anything that no longer matches reality. A session
  that starts by loading a stale entrypoint is worse off than one with no entrypoint at all — it's
  confidently wrong from message one, and every rule in §1.1.1 about specificity backfires the moment
  the specific thing it names stops being true.
- **Break work into slices you can individually accept or discard.** The easiest changes to review
  are the ones you can look at, approve or throw away, and move on from independently — a redesigned
  section, one new page, one fixed bug. Resist the pull to describe an entire feature area in one
  prompt and find out afterward what got built; land one slice, look at it, decide, then start the
  next. This is the tracer-bullet discipline from §2 applied at the granularity of a single session's
  prompt, not just a build-plan position.

---

## 9. Bootstrap checklist for a new project

Copy this when starting the next thing:

1. Write `AGENTS.md` (stack, build approach, commands, rules that never bend, skills/MCP inventory,
   git conventions) and a one-line `CLAUDE.md` that imports it.
2. Create `context/project-overview.md` with §4-style "rules that never bend," numbered, each with a
   one-line reason, and a document map with read order + precedence.
3. Create `context/architecture.md`, `context/code-standards.md`, `context/build-plan.md`,
   `context/progress-tracker.md` as empty-but-structured stubs; fill build-plan's "Build order"
   table with positions as they're decided, not all up front.
4. Set up `docs/specs/` and write spec 0001 for the scaffold itself.
5. Decide the tracer-bullet unit for this domain (what does "one thin complete slice" mean here?) and
   write it into `build-plan.md`'s "How to work."
6. Pin tooling: linter, formatter, pre-commit hook running the fast checks, CI running the full set.
7. Inventory skills as they're added — source, purpose, and any override needed for this project's
   conventions; record declines too.
8. Wire MCP servers only as a real repeated-copy-paste need appears; gate anything that writes,
   deploys, or spends behind an explicit "ask first" rule.
9. Add the two starter hooks (format-on-write, block-dangerous-commands) immediately — they're cheap
   and catch real mistakes from session one.
10. Define custom subagents for the review/security passes this project will run repeatedly, with
    scoped tools and a fresh-context return format.
11. Decide the default model/effort posture per kind of task, and note it in `AGENTS.md` so it isn't
    re-decided every session.
12. Check whether any library you're about to depend on ships its own skill (auth, payments, and
    similar SDKs increasingly do) before writing one from scratch — install and review it instead of
    re-deriving current best practice from training data.
13. Plan an independent-review checkpoint (a separate tool, a fresh subagent, or a human) for the
    first milestone that touches auth, payments, or real user data — don't let the implementing
    session be the only judge of its own security decisions.
14. The first time any real UI gets built, run the reference → tokens → rules derivation in §1.6
    once, up front, rather than letting the design system accrete ad hoc from whatever the first few
    pages happened to need — create `ui-tokens.md`, `ui-rules.md`, and an empty `ui-registry.md` in
    that session, and write (or install) a `build-ui`-shaped skill whose first steps are "inspect the
    registry and tokens before creating anything new."

---

*Source material: Careery's `AGENTS.md`, `CLAUDE.md`, and `context/` (project-overview.md,
build-plan.md) as built 2026-09; "Claude Code — Practical Guide" field guide (53-page reference,
2026); a full crash-course walkthrough building an e-commerce storefront end to end (project setup →
CLAUDE.md → permissions → plan mode → skills → subagents/parallel investigation → shipping →
independent security review), which supplied the worked examples in §0.1, §1.1–1.1.1, §3.2, §3.5,
§3.7, §3.10 and §3.14. Combine, adapt, and prune per project — this document is itself meant to be
edited, not followed verbatim.*
