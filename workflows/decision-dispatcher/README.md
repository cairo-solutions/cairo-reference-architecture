# Decision Dispatcher

An n8n workflow that receives a decision the director has **approved** in the operations console, checks it, and carries out the work the decision authorizes. It reports the result back to the console and to team chat.

It is the receiving end of the approval step. Before it, an approval was recorded but nothing picked up the work.

**Status:** Proposed. Built and unit-tested outside n8n. **Not imported or deployed.** Off by default (`DISPATCH_ENABLED` must be exactly `true`). See [Verification](#verification).

## Flow

```mermaid
flowchart LR
    A[Director approves a decision<br/>in the operations console] --> B[Console records the decision,<br/>marks it in progress,<br/>posts it here with a key]
    B --> C[Webhook<br/>header key required]
    C --> D[Validate and plan<br/>fails closed]
    D --> E{Accepted?}
    E -- no --> F[Respond 400:<br/>console reverts to Approved,<br/>work not started]
    E -- yes --> G[Respond 202] --> H{Route}
    H -- github --> I[Carry out GitHub action<br/>check before each change]
    H -- work_order --> J[Assign to the named person or agent]
    H -- record_only --> K[Nothing to do]
    I --> L[Build report]
    J --> L
    K --> L
    L --> M{Fully done?}
    M -- yes --> N[Mark decision done in console]
    M -- no --> O[Leave it open]
    N --> P[Log activity in console] --> Q[Post result to team chat]
    O --> P
```

## What it can do

Each decision folder names one action. The dispatcher runs only the actions in this list. Anything else is refused with a 400, and the console shows the decision as approved but not started.

| Action | What happens | Guards |
|---|---|---|
| `github.reopen_issues` | Posts an explanatory comment on each issue, then reopens it | One repository, set in n8n and never taken from the request. At most 20 issues. Pull requests and missing issues are skipped. An issue is not reopened if its comment fails |
| `github.delete_branches` | Deletes branches that are already merged | Only branches with an allowed prefix (default `claude/`). Never `main`, `master` or `HEAD`. A branch is deleted only if a merged pull request matches its latest commit, so a branch with newer, unmerged work is kept. At most 10 |
| `work_order` | Assigns the decision to the named person or agent and posts it to team chat | Stays open until that person or agent finishes and marks it done |
| `record_only` | Nothing to carry out; the approval is the outcome | Closed at once |

A folder that names no action becomes a work order for the director.

Changes that need repository-admin rights, such as rulesets and repository settings, are not in the list. They stay work orders for the director, so the token in n8n never needs admin rights.

## Controls

| Step | Control | Why |
|---|---|---|
| Inbound | n8n header authentication (`x-n8n-api-key`) on the webhook | Only the console, holding the key, can trigger work |
| Inbound | Only `decision.approved` events with a valid record ID are accepted | Rejected or malformed decisions never run |
| Switch | Nothing runs unless `DISPATCH_ENABLED` is exactly `true` | Off by default; turning it off needs no workflow edit |
| Ordering | The console marks a decision in progress **before** it posts here, and reverts it if this workflow refuses or cannot be reached | A fast completion is never overwritten, and a failed hand-off is visible |
| GitHub | Target repository and token come from n8n's environment only. Fine-grained token for one repository: Issues read/write, Contents read/write, Pull requests read | The request cannot point the workflow at another repository, and the token cannot change settings |
| GitHub | Each change is checked first; anything unsafe is skipped and reported | Nothing is forced |
| Outcome | A decision is marked done only if every step succeeded. Partial results are logged as failed and flagged in team chat | No false "done" |
| Text | Control characters are stripped from text sent to team chat and the console | Prevents formatting or escape-sequence injection |
| Settings | `saveDataSuccessExecution` and `saveDataErrorExecution` set to `none` | Decision contents are not kept in n8n; the console and team chat hold the record |

## Files

```
workflow.json                              Main workflow (import via Workflows → Import from file)
samples/approved-reopen-issues.json        Fictional approved decision: reopen two issues
samples/approved-delete-branches.json      Fictional approved decision: delete merged branches
samples/approved-work-order.json           Fictional approved decision: work order
tests/code-nodes.test.js                   Runs the three Code nodes outside n8n with a fake GitHub
```

## Configuration

Nothing deployment-specific is in this export. Set these in the n8n server's `.env` and pass them to the n8n container:

| Variable | Value | Secret? |
|---|---|---|
| `DISPATCH_ENABLED` | `true` to run; anything else refuses every request | No |
| `DISPATCH_GITHUB_REPO` | `owner/name` of the one repository GitHub actions may touch | No |
| `DISPATCH_GITHUB_TOKEN` | Fine-grained token for that repository only (scopes above) | **Yes** |
| `DISPATCH_BRANCH_PREFIXES` | Comma-separated prefixes of branches that may be deleted; default `claude/` | No |
| `DISPATCH_SLACK_CHANNEL` | Channel ID for results | No |
| `CAIRO_OS_FUNCTIONS_URL` | The console's backend functions base URL, ending in `/functions` | No, but keep it out of public repos |
| `DESK_URL_BASE` | `https` address of the console's decision page, for links | No, but keep it out of public repos |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | No |

Credentials in n8n:

| Credential | Type | Used by |
|---|---|---|
| Decision Dispatch Key | Header Auth, header `x-n8n-api-key` | The webhook. The console holds the same value as its `N8N_DECISION_API_KEY` secret |
| CAIRO OS n8n Key | Header Auth, header `x-n8n-api-key` | Calls back to the console. Same value the existing n8n workflows already use |
| Slack Bot | Slack API | Posting results |

The env-access trade-off described in the [post-call workflow's README](../ai-front-desk-postcall/README.md#configuration) applies here too: the GitHub token is readable by any Code node on this n8n instance.

## Deploy (director)

1. Create the fine-grained GitHub token. Add the variables above to `.env` with `DISPATCH_ENABLED` **unset**, then restart n8n.
2. Create the three credentials. Import `workflow.json` and select them on the webhook, the two console HTTP nodes and the Slack node. In **Settings → Error workflow**, choose the existing error-only alert workflow.
3. Activate the workflow. The production URL is `https://<webhook-host>/webhook/decision-dispatch`.
4. Send one `curl -X POST` without the key and confirm n8n refuses it.
5. In the console, set the secrets `N8N_DECISION_WEBHOOK_URL` (the production URL) and `N8N_DECISION_API_KEY` (the Decision Dispatch Key value).
6. With `DISPATCH_ENABLED` still unset, approve a test decision. Confirm the console shows "Approved" with "Dispatcher refused it (400)", meaning the hand-off works and nothing ran.
7. Set `DISPATCH_ENABLED=true`, restart n8n, and approve a `record_only` test decision. Confirm it closes, is logged, and appears in team chat.

## Rollback

1. Remove `DISPATCH_ENABLED` and restart n8n. Every request is then refused, and approvals are recorded without starting work.
2. Set the workflow inactive, or clear `N8N_DECISION_WEBHOOK_URL` in the console.
3. Revoke the GitHub token.

## Verification

| Check | Status |
|---|---|
| Code-node unit tests (21 checks, fake GitHub) | Run, passing (Node 22) |
| Import into n8n; node versions, header auth and HTTP options accepted | **Not tested** |
| `this.helpers.httpRequest` options (`ignoreHttpStatusErrors`, `returnFullResponse`) behave as the fake assumes | **Not tested** |
| Real GitHub calls with a fine-grained token | **Not tested** |
| Console hand-off: refusal reverts to Approved; acceptance stays in progress; completion closes it | **Not tested** |
| Team-chat post and console activity log | **Not tested** |

## Running the tests

```bash
node workflows/decision-dispatcher/tests/code-nodes.test.js
```

The tests cover the off switch; event, ID and action validation; issue and branch limits; branch-name and prefix rules; the fixed target repository; unknown actions; work orders and record-only decisions; control-character stripping; reopen order and skips; the merged-and-unchanged rule for deleting branches; a missing token; how outcomes become console updates, activity events and chat text; https-only links; and the workflow's wiring and settings. They do not run n8n, GitHub, the console or Slack.
