# AI Collaboration & Attribution Conventions

**Status:** Proposed working convention — subject to director approval  
**Scope:** GitHub contributions to the CAIRO reference architecture and, where adopted, other CAIRO repositories.

## Purpose

CAIRO uses AI assistants for different parts of research, systems design, implementation, and review. This document establishes a traceable record of **who contributed what**, **what was tested**, and **what an authorized person actually approved**. Attribution should be accurate without overstating either AI capabilities or human verification.

The repository's existing [publication and evidence policy](PUBLICATION-AND-EVIDENCE-POLICY.md) and [security policy](../SECURITY.md) take precedence on claims and disclosures.

## Branch naming conventions

Use descriptive branches prefixed according to the AI assistant responsible for the proposed change:

- `claude/<short-purpose>` — work prepared primarily with Claude.
- `chatgpt/<short-purpose>` — work prepared primarily with ChatGPT.
- `perplexity/<short-purpose>` — research or patches prepared primarily with Perplexity, if granted suitable repository permissions.
- `human/<short-purpose>` — work prepared without a principal AI collaborator.

These prefixes are coordination cues, **not proof of authorship, independent review, or authorization**. Work involving several systems should name each actual contribution in the PR description. Do not infer author identity from the GitHub account's commit author or a branch name alone.

## Pull request disclosures

Every substantive PR should record:

1. **Origin and scope:** issue or requirement, what files or components changed, and why.
2. **AI collaboration:** which assistants were used and their actual roles (research, drafting, code generation, review, testing suggestions); write “None” if no AI contributed.
3. **Human involvement:** decisions, edits, tests, and approvals actually performed by people; mark pending review accurately.
4. **Evidence:** checks actually run, observed results, environment and limitations. Separate suggested tests from executed tests.
5. **Risks and publication boundaries:** unresolved questions, potentially sensitive details, and whether public disclosure is appropriate.

Use the repository [pull request template](../.github/PULL_REQUEST_TEMPLATE.md). Its checkboxes are statements about work completed, **not automatic assurances**.

## AI research, review, and testing

- Treat outputs from Claude, ChatGPT, Perplexity, and any other assistants as **review inputs**, not independently established facts.
- Treat outputs from Claude, ChatGPT, Perplexity, Gemini Code Assist, and any other assistants as **review inputs**, not independently established facts.
- Verify citations against original authoritative sources and applicability to the system/version under discussion.
- Do not label an AI cross-review “independently evaluated.” A genuine external review identifies its reviewer, scope, method, date, and limitations.
- Report test outcomes only after the test actually runs. Document when CI or a tool did not run or results were unavailable.
- Use the private vulnerability reporting channel described in [SECURITY.md](../SECURITY.md) for sensitive findings; do not publish exploitable details merely to enable collaboration.

## Collaboration boundaries

- Create separate branches and submit focused PRs; avoid direct pushes to the protected mainline. GitHub protections must be configured separately to enforce this practice.
- Coordinate ownership through issues, PR descriptions, and reviews. Avoid changing another contributor's open PR without agreement.
- Never merge, deploy, alter production, publish private information, or accept risk based solely on one AI's recommendation.
- An authorized human must approve consequential changes. GitHub review settings and branch protection are separate controls, and should reflect the actual reviewer arrangement.

## GitHub contribution and approval identities

- **AI contribution identity:** `cairo-ai-collab` is CAIRO's shared machine account for AI-assisted branches, commits, review comments, and pull requests. The PR must disclose whether Claude, ChatGPT, Perplexity, or another assistant actually performed each contribution. The shared account alone is not proof of tool authorship.
- **Human approval identity:** `c-ai-ro-lab` represents the director's personal GitHub account and must not be used by AI tools for proposed contributions. The director retains authority for decisions, required code-owner reviews, merges, and production changes.
- **Repository owner:** `cairo-solutions` owns this repository. Its CODEOWNERS entry `* @c-ai-ro-lab` identifies the director as the default code owner; actual review enforcement depends on the repository's configured rules.
- **Approval separation:** A PR author cannot approve that PR. When the most-recent-push approval rule applies, the director should not push the last change to an AI-authored PR. AI changes must not be presented as director-approved merely because their branch and PR are visible to the director.
- **Permissions and evidence:** Give the machine account only the access needed for contributing. Do not grant it protected-branch bypass, human approval authority, or production-deployment authority. Preserve a distinct, attributable approval record and verify required checks before any merge.

## Advisory AI reviewers (GitHub Apps)

Some AI tools take part only as reviewers, through a GitHub App installed by the director. They comment on pull requests; they do not open branches, push commits, approve, or merge.

| Reviewer | GitHub identity | Installed on | Role |
|---|---|---|---|
| Gemini Code Assist (Google) | `gemini-code-assist[bot]` | `cairo-solutions` org, selected repositories only (including this one), December 2026 | Advisory code review |

**How it works**

- When a pull request opens, Gemini posts a review automatically: a comment in the Conversation tab plus comments on changed lines. It skips files under `.github/workflows/`.
- Anyone can ask for more by commenting on the pull request: `/gemini review` (a fresh review), `/gemini summary` (a summary of the changes), `/gemini <question>` (ask about the change), or `/gemini help` (list commands).
- Repository-level behavior is set in `.gemini/config.yaml`, and CAIRO's review rules for Gemini are in `.gemini/styleguide.md` (added in #27). Change either only through a reviewed PR.

**Rules**

- Gemini is **advisory**. It is not a code owner, and its comments never count as a required approval. GitHub only accepts users and teams with write access as code owners, so a GitHub App cannot be one; `.github/CODEOWNERS` records this.
- The director's code-owner approval, the required checks (`gitleaks` and `code-nodes`), and resolved conversations are still required before any merge. Nothing about the approval flow changes.
- Treat Gemini's findings like any other AI output: as review inputs to verify, not established facts. The PR author either fixes a finding or replies with the reason it does not apply. Because conversation resolution is required, open Gemini threads must be resolved before merge.
- **Apply suggestions on the author's branch.** Gemini can offer one-click "Commit suggestion" changes. On an AI-authored PR, the director should not click it: that makes the director the last pusher, and the last-push approval rule would then block the director's own approval. Ask the authoring AI to apply the change instead.
- Record Gemini's contribution in the PR's AI collaboration disclosure when its review led to a change (for example, "Gemini Code Assist reviewed; flagged X, fixed in commit Y").
- Gemini reads the pull request's code and comments. Keep secrets and private client data out of pull requests, as [SECURITY.md](../SECURITY.md) already requires.
- The director controls which repositories the app can see, from the organization's GitHub Apps settings, and can remove it there at any time. Adding it to another repository, or adding another AI reviewer app, should be recorded in this table through a reviewable PR.

## Existing history

The convention is **prospective**. Do not rewrite old commits or imply that branch names can establish who drafted historic changes.

When retrospective attribution is appropriate, append a clearly dated note to the relevant PR or decision record stating:
- which AI system drafted or submitted the content, if known;
- which human authorized it, if known;
- which verification took place, if known; and
- what cannot be substantiated.

Do not retroactively assert reviews or tests for which no evidence exists.

## Ownership and maintenance

The director retains final approval and determines access privileges. Collaborator responsibilities are practical defaults and can change by task. Update this document in a reviewable PR whenever the process changes materially.
