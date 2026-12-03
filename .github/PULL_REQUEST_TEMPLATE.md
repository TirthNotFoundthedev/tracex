<!--
Rules: docs/pull-requests.md. Short version:
- One problem per PR.
- "Tests pass" is not evidence. Show what you saw.
- Screenshots and video are uploaded to this PR. They are not committed.
- Plain words. Write for someone who has never opened this repo.
-->

## What this is

<!-- Two or three lines. What part of TraceX does this touch (officer app, admin app, API, matching engine, data kit, tests, process)? What was wrong or missing? What does a user or developer see after this PR that they did not see before? -->

**Linear:** TIR-___ · **Phase:** P_ · **Spec:** `docs/specs/___.md` (or "none")

## Summary

<!--
Pick the smallest picture that shows the change. Delete the others.
- logic: pseudocode
- runtime flow: call tree
- screens: component tree
- many files: a shallow file tree
- systems talking: a Mermaid sequence diagram
- small change to a known shape: a ```diff block
-->

```text

```

## Evidence

<!--
Best first: screenshots (UI change: 1280px and 375px, English and Hindi, changed screens only).
Then: a failing-then-passing test, with the test name and the line it checks.
Then: command output, API response, or a CI run link.
Add a short video only if the change is about motion or timing.
-->

- **Before:**
  **After:**

**How I checked:** <!-- what you ran or clicked, in order -->

```sh
# a reviewer can paste this and see the same result
```

**CI run:** <!-- link; for browser walks, the `playwright-report` artifact holds traces and screenshots -->

## Merge Danger

**Door:** <!-- two-way (revert and nothing is lost) or one-way (data, schema, contract, secret, or published tag cannot be undone) -->

**Blast Radius:** <!-- one word: docs, tests, one-screen, one-app, API, data, everything -->

<!-- Optional: who or what could break. Layout shift, phone width, Hindi strings, API consumers, migrations, access control, audit log. -->

## Before merge

- [ ] One problem only. No unrelated cleanup.
- [ ] Docs touched by the change are updated in this PR (spec, `docs/architecture.md`, runbook, `DESIGN_RULES.md`).
- [ ] New decision logged in `DECISIONS.md`. `STATE.md` updated if this is a checkpoint.
- [ ] Linear issue set to In Progress now, Done when this merges, PR linked.
- [ ] Touches login, access control, audit log or data handling: Security Reviewer asked.
- [ ] Branch contains current `main` and all four checks are green on this head (D93).

---

<!-- Last line of every PR. Replace the three parts. Do not use "Generated with Claude Code". -->

Committed by <model and effort> · Code written by <who or what wrote it> · <harness>
