# Build Status

Where the CAIRO operating system stands. Component names are generic; see the [operating model](multi-agent-operating-model.md) for what each role does.

**Last updated:** December 18, 2026. Prepared by Claude (AI) from this repository's issues, pull requests and settings. The director approved and merged the December refresh (#28) and the forwarder template (#29) on December 17, 2026.

## How to read this page

Each component has two separate statuses. A component can be running without its controls having been checked, so one never implies the other.

**Lifecycle status:** where the component is in its build.

| Label | Meaning |
|---|---|
| Designed | Architecture decided; build not started |
| In progress | Being built or tested; not complete in the stated scope |
| Live | Running in the stated environment |
| On hold | Partly built; paused for higher priorities |

**Assurance status:** what evidence exists that the component and its controls work as described. These follow the [AI Engineering Methodology](../docs/AI-ENGINEERING-METHODOLOGY.md#honest-progress-reporting).

| Label | Meaning |
|---|---|
| Not yet verified | No check has been recorded |
| Director-reported | The director reported the result; no test record is published here |
| Internally verified | A test and its observed result are recorded, with a link to the evidence |
| Independently evaluated | An identified outside reviewer assessed the stated scope |

No component on this page has been independently evaluated.

## Infrastructure

| Component | Lifecycle | Assurance | Basis and notes |
|---|---|---|---|
| Self-managed workflow engine and local LLM on a VPS | Live | Director-reported | |
| Zero-trust admin access, pointed at the internal container name rather than the public IP | Live | Director-reported (Oct 12, 2026) | [ADR-001](../decisions/001-zero-trust-admin-access.md) |
| Outbound tunnel with a webhook-only path allowlist | Live | Director-reported (Sep 21, 2026) | [ADR-002](../decisions/002-expose-only-webhook-paths.md) |
| Container ports bound to loopback and closed from outside | Live | Director-reported (Oct 12, 2026) | Test method and results not yet recorded; see [ADR-003](../decisions/003-docker-bypasses-ufw.md) |
| All edge containers under one Compose project | Designed | Not applicable | Target state shown in the [reference stack](../reference-stack/docker-compose.yml) |
| Webhook gateway: only GET and POST reach the workflow engine on webhook paths; any other method gets 405 | Live | Internally verified (Dec 4, 2026) | Outside-in check with [`verify-edge.sh`](../reference-stack/verify-edge.sh), 19/19 passed: admin, REST and API paths returned 403, webhook paths reached the engine, PUT, DELETE, PATCH and OPTIONS returned 405. Run once by Claude Code (AI) and recorded in [issue #24](https://github.com/cairo-solutions/cairo-reference-architecture/issues/24); detailed results shared with the director privately. Covers the public webhook hostname only, not the loopback port binding in the row above. Design: [PR #25](https://github.com/cairo-solutions/cairo-reference-architecture/pull/25) |
| Secret scanning and workflow tests on every push to this repository | Live | Internally verified | Automated; results are in this repository's Actions history. Jobs: `gitleaks`, `code-nodes` (JSON validation and code-node tests for both workflows) and `schema-contracts` (Python contract tests for the JSON Schemas, added Nov 20, 2026). Only `gitleaks` and `code-nodes` are required to pass before a merge |
| Review protection on this repository's `main` branch | Live | Internally verified (configuration only, Dec 17, 2026) | The `main-protection` ruleset requires one approving review from the code owner (the director), approval of the most recent push, resolved conversations, squash merges, and the two required checks above; it blocks force pushes and deletion. The merged pull requests checked (#12 to #15, #21 to #23, #25 to #27) were each opened by the AI contribution account and merged by the director's account. The configuration was read through the GitHub API; enforcement was not tested by a deliberate blocked merge. Whether any bypass actor is set is not visible to the account that read it |
| Advisory AI code review (Gemini Code Assist) | Live | Director-reported | Installed Dec 2026 on selected repositories. Comments only; never counts as an approval ([conventions](../docs/AI-COLLABORATION-CONVENTIONS.md#advisory-ai-reviewers-github-apps)) |

## Agents and workflows

| Component | Lifecycle | Assurance | Basis and notes |
|---|---|---|---|
| Website chat intake | Live | Director-reported | Since Oct 21, 2026 the public site uses a conversational voice-and-text widget that calls the intake pipeline during the conversation ([ADR-008](../decisions/008-website-chat-with-in-conversation-tools.md)). Since Nov 11, 2026 the widget runs a website-only agent with a reduced tool set, separate from the internal agent. Nov 11, 2026: the director ran two test conversations; Claude reviewed the transcripts and the team-chat log. Intake, availability check, and handoff to the manager worked. Incomplete and abusive inputs not yet tested; no test record published here |
| Website scheduling: availability check and 24-hour hold | Live | Director-reported | Hold is not confirmed until the session fee is paid ([ADR-008](../decisions/008-website-chat-with-in-conversation-tools.md)). Since Nov 16, 2026 it runs under standing approval [SA-1](../decisions/004-human-approval-gates-for-agents.md#sa-1-website-strategy-session-hold-and-invoice); the approval does not change this row's assurance status. A server-side limit on holds was added Nov 11, 2026. In the Nov 11 test, a second hold for the same visitor was refused, no invoice was sent, and the request went to human review. Two defects found: the handoff card mislabeled the request type and sent it through an unneeded booking check, and the agent's closing wording implied a session after the refusal. Fixes for both were published Nov 11, 2026 and checked only with simulated test data; not yet verified in a live conversation |
| Phone intake | In progress | Not yet verified | The reception voice agent exists but does not answer phone calls yet |
| Property-management front desk demo: voice agent with post-call summary email | Live (demo, web link only) | Internally verified (Dec 4, 2026), for the checks listed | A demo copy of the voice agent, separate from production agents, with only the end-call and language-detection tools. Its signed post-call webhook feeds the [post-call workflow](../workflows/ai-front-desk-postcall/README.md), which emails one summary per call and writes to no CRM ([PR #23](https://github.com/cairo-solutions/cairo-reference-architecture/pull/23)). Dec 4, 2026, run once by Claude Code (AI) and recorded in [issue #24](https://github.com/cairo-solutions/cairo-reference-architecture/issues/24): an unsigned POST returned 401 and sent no email; one test call through the web link produced one signed delivery and exactly one summary email. Earlier, the agent passed 8/8 scripted text simulations (run by Cody, AI). **Not tested:** the phone line and the error-alert email. Human review of these records is pending |
| Property-management demo phone line | In progress | Not yet verified | A number was purchased (director, Dec 4, 2026) but is not yet imported into the voice platform or assigned to the demo agent |
| Phone post-call forwarder to the text-back service | In progress | Not yet verified | Template merged Dec 17, 2026 ([PR #29](https://github.com/cairo-solutions/cairo-reference-architecture/pull/29), [README](../workflows/phone-postcall-forwarder/README.md)). Forwards the phone agent's signed post-call events to a separate text-back service; off by default. 22 offline checks pass in CI, and its output was checked once against the service's own signature and missed-call code. Not imported into n8n, not wired to any agent, not deployed. On Dec 18, 2026 the director chose option B: a relay step in the existing post-call workflow passes events on, with 12 more offline checks in CI; the relay is not yet added in n8n. Enabling the failed-call event and turning forwarding on are director decisions. Texting stays off |
| Decision dispatcher: carries out decisions the director approves | In progress | Not yet verified | Template proposed Dec 18, 2026 ([README](../workflows/decision-dispatcher/README.md)). Receives approved decisions from the operations console and runs only a fixed list of actions: reopen issues, delete merged agent branches, assign a work order, or record only. Off by default; 21 offline checks pass. Not imported into n8n or deployed. The console side (decision page and hand-off) was published Dec 18, 2026, and records approvals without starting work until this workflow is live |
| Intake into the CRM, end to end | In progress | Not yet verified | No end-to-end test lead recorded |
| Member-portal avatar | Live | Not yet verified | Moved from the public site to the member portal Oct 21, 2026 |
| Proposal & SOW: drafting | Live | Director-reported | Drafts pass a director review gate before any quote |
| Proposal & SOW: quotes and payment | In progress | Not yet verified | Moving to the payment processor and its client portal; portal configured Oct 16, 2026 (director-reported) ([ADR-005](../decisions/005-quotes-and-payments-via-payment-processor.md)) |
| Handoff approvals in team chat | Live | Director-reported | Approval cards with approve/return buttons for handoffs that need director review |
| Automatic routing of routine handoffs to the receiving agent | In progress | Not applicable | Built but switched off until the receiving workflows are chosen. Routine handoffs are logged and posted to team chat, but no agent picks them up automatically yet |
| Live operations dashboard | Live | Director-reported | Fed by per-step events from the workflow engine ([ADR-007](../decisions/007-agent-identity-and-observability.md)) |
| Individual agent identities in team chat | In progress | Not yet verified | Each agent as its own chat app, linked to its voice agent |
| Orchestrator: daily briefing, routing, review | In progress | Not yet verified | |
| Delivery Tracker | In progress | Not yet verified | Availability check is live through website scheduling; milestone tracking in progress |
| Workflow Audit | In progress | Not yet verified | Workflow-failure alerts to be routed through this agent (designed) |
| GRC Assessment | On hold | Not yet verified | Base workflow built; to run inside the proposal chain once resumed |
| Multi-agent proposal chain | Designed | Not applicable | Research → timeline → orchestration plan → draft → review → director |
| Scheduling coordination across calendars | Designed | Not applicable | Single coordinator, rules per calendar type, director approval on conflicts. Website availability check and hold are live (above) |
| Content engine | Designed | Not applicable | Draft → manager review (max two revisions) → director |
| Outbound calling | Designed | Not applicable | Warm leads plus a director-approved cold list only |
| Offline lead-scoring evaluation harness | Designed | Not applicable | [ADR-010](../decisions/010-offline-lead-scoring-evaluation.md) is Proposed. No harness, labeled fixture set, baseline or threshold exists in this repository yet |

## Evidence gaps to close

1. A recorded external-exposure test for the infrastructure (method, vantage point, date, results), replacing the director-reported entries above. Partly closed: the Dec 4, 2026 edge check covers the public webhook hostname's paths and methods. The loopback port binding, the admin access path and the tunnel allowlist still have no published test record.
2. Website channel: a published test record, plus test conversations with incomplete and abusive inputs (normal-path and repeat-hold tests were run Nov 11, 2026; see above).
3. An access-control review of the website chat and its tools, recorded once complete.
4. An end-to-end intake test lead into the CRM.
5. Property-management demo: a test call over the phone line once it is attached, and a forced failure that shows the error-alert email arrives without caller data.
6. Human review of the AI-run Dec 4, 2026 records in issue #24.

## Tracker issues closed before their acceptance criteria were met

Three issues from the November 16, 2026 external review were closed on December 4, 2026 as completed. The repository does not yet show their deliverables. They are listed here so their state is not mistaken for done; reopening them is the director's decision.

| Issue | Asked for | What exists today |
|---|---|---|
| [#17](https://github.com/cairo-solutions/cairo-reference-architecture/issues/17) Agent-facing repository instructions | Root `AGENTS.md` and a `CLAUDE.md` pointer, reviewed through a pull request | Drafted on branch `claude/bold-mccarthy-6davfz`; not yet reviewed or merged |
| [#18](https://github.com/cairo-solutions/cairo-reference-architecture/issues/18) Lead-scoring evaluation with labeled fixtures | 20 synthetic leads with human-assigned tiers, a baseline and thresholds | A design only: [ADR-010](../decisions/010-offline-lead-scoring-evaluation.md), Proposed. No fixtures, harness or baseline |
| [#19](https://github.com/cairo-solutions/cairo-reference-architecture/issues/19) Evidence for four verification checks | Recorded external-exposure test, website chat tests, access review, end-to-end intake test | Only part of the first check is recorded (gap 1 above). The other three remain open (gaps 2 to 4) |

## Next up

1. Close the evidence gaps above, starting with the demo phone line and error-alert tests.
2. Director decisions: whether to reopen issues #17 to #19, and whether to add `schema-contracts` as a required check.
3. Finish the Orchestrator, Delivery Tracker, and Workflow Audit workflows.
4. Complete the payment-processor quote flow.
5. Resume GRC Assessment inside the proposal chain.
