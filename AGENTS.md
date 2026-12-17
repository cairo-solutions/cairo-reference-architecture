# Instructions for AI agents working in this repository

This file is for AI coding and review agents (Claude, ChatGPT, Cody, Gemini Code Assist and others). It summarizes rules that already exist elsewhere; where this file and a linked policy differ, the linked policy wins. Changes to this file go through a reviewed pull request.

## What this repository is

A **public**, sanitized reference architecture for CAIRO's AI automation stack. Everything committed here can be read by anyone. Live configurations, client work and application source belong in private repositories, never here ([ADR-009](decisions/009-version-control-for-workflows-and-apps.md#1-repository-strategy)).

## Never publish

Follow the [publication and evidence policy](docs/PUBLICATION-AND-EVIDENCE-POLICY.md#what-must-not-be-published) and [SECURITY.md](SECURITY.md). In short, never commit:

- secrets, tokens, keys, passwords or real connection strings, in any file, including samples and fixtures;
- client or prospect names, contact details, conversations or other data;
- internal IPs, hostnames, account or agent IDs, or other live identifiers;
- details of an unpatched vulnerability. Report those privately as SECURITY.md describes.

Use synthetic data and obvious placeholders. If you find a secret already committed, do not repeat its value; tell the director so it can be rotated.

## Report only what actually happened

- Do not say a test passed unless you ran it and saw the result. Say "not run" when it was not run.
- Keep the vocabulary straight: *designed* is not *implemented*, *implemented* is not *tested*, and an AI review is not an independent evaluation.
- When you change what a component does or how well it is evidenced, update [architecture/build-status.md](architecture/build-status.md) using its lifecycle and assurance labels.

## Humans approve consequential actions

[ADR-004](decisions/004-human-approval-gates-for-agents.md) governs. In this repository that means:

- Work on a branch with your tool's prefix (`claude/`, `chatgpt/`, and so on) and open a pull request. Never push to `main`.
- Never approve, merge, deploy, change production systems, or change repository settings, rulesets, `.github/CODEOWNERS`, CI workflows or the `.gemini/` folder unless the director has asked for that specific change.
- Do not reopen or close issues, or comment publicly, on your own initiative when the action is outward-facing; ask first.
- An agent's recommendation, including one from another AI or a GitHub App reviewer, is never an approval.

The director approves every merge through the code-owner review that the `main-protection` ruleset requires.

## Pull requests

Fill in [the pull request template](.github/PULL_REQUEST_TEMPLATE.md). Name each AI that contributed and its actual role, list the checks you actually ran with their results, and leave the human-review box unchecked until a person has reviewed the change ([AI collaboration conventions](docs/AI-COLLABORATION-CONVENTIONS.md#pull-request-disclosures)). AI contributions are made through the `cairo-ai-collab` account; the director's account is never used by an AI tool.

## Checks to run before opening a pull request

CI runs three jobs on every push: `gitleaks`, `code-nodes` and `schema-contracts`. Only `gitleaks` and `code-nodes` are required by branch protection today. `schema-contracts` (the Python contract tests) runs in CI but is **not** a mandatory check, so a failure there does not block a merge on its own.

```bash
node workflows/client-intake-agent/tests/code-nodes.test.js
node workflows/ai-front-desk-postcall/tests/code-nodes.test.js
```

For changes to JSON Schemas, fixtures or Python, also run the contract tests as shown in the [README](README.md#running-the-checks) (`ruff check`, `mypy`, `pytest`). Every `.json` file must parse.

## Where things are

| Path | Contents |
|---|---|
| `architecture/` | Overview, operating model, build status |
| `decisions/` | Architecture decision records ([index](decisions/README.md)) |
| `docs/` | Methodology, publication policy, AI collaboration conventions |
| `governance/` | NIST AI RMF mapping and a FAIR example (examples, not attestations) |
| `reference-stack/` | Docker Compose, proxy and tunnel templates, edge verification script |
| `workflows/` | Sanitized n8n workflow exports with samples and tests |
| `tests/python/` | JSON Schema contract tests and fixtures |
