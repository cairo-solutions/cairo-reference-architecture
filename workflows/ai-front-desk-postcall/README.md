# AI Front Desk Demo: Post-call Summary

An n8n workflow that receives an ElevenLabs voice agent's post-call webhook, verifies its HMAC signature, and emails one call summary to the director. It is built for a **prospect demo**: it writes nothing to a CRM, keeps no execution data in n8n, and its error path never carries caller data.

**Status:** Live for the demo since December 4, 2026, on the web-link path only. Deployed and checked end to end by Claude Code (AI) on that date; human review of the record is pending. The phone line and the error-alert email are not yet tested. See [Verification](#verification).

## Flow

```mermaid
flowchart LR
    A[ElevenLabs Post-call Webhook<br/>raw body kept] --> B[Verify HMAC Signature<br/>fails closed]
    B --> C{Signature valid?}
    C -- no --> D[Respond 401]
    C -- yes --> E[Respond 200]
    E --> F{Transcript event<br/>from demo agent?}
    F -- no --> G[Stop]
    F -- yes --> H[Build Summary Email] --> I[Outlook: email director]
    X[Any node fails] -.-> Y[Error workflow:<br/>error-only email]
```

## Controls

| Step | Control | Why |
|---|---|---|
| Webhook | Raw body captured (`rawBody: true`) | The signature covers the exact bytes sent |
| Verify | HMAC-SHA256 over `"<t>.<raw body>"`, constant-time compare | Only ElevenLabs, holding the shared secret, can trigger an email |
| Verify | Timestamp must be within 30 minutes | Limits replay of a captured request |
| Verify | Unsigned, malformed, tampered or stale requests return **401** with a generic body | Callers learn nothing about why |
| Verify | Missing secret or agent ID throws, so the request gets an error response and the error workflow alerts | Misconfiguration fails closed and is visible |
| Filter | Only `post_call_transcription` events whose `agent_id` matches `FRONTDESK_DEMO_AGENT_ID` are emailed | Other agents in the workspace never trigger demo emails |
| Respond | 200 is returned before the email is sent | ElevenLabs is not kept waiting on Microsoft 365 |
| Email | Every caller-supplied value is HTML-escaped and length-capped; line breaks are stripped from the subject | Caller speech is untrusted input |
| Email | Transcript is linked (ElevenLabs sign-in required), not pasted | Keeps full transcripts out of the mailbox |
| Error workflow | Sends workflow name, failed node, execution ID, time and a scrubbed, truncated error message; no input data or stack | Errors never leak caller data |
| Settings | `saveDataSuccessExecution` and `saveDataErrorExecution` set to `none`; manual runs not saved | Transcripts are not retained in n8n |
| Scope | No CRM, property-management system, SMS or outbound-call nodes | Demo stays disconnected from real systems |

## Files

```
workflow.json                          Main workflow (import via Workflows → Import from file)
error-workflow.json                    Error-only alert workflow
samples/post-call-transcription.json   Fictional post-call payload
tests/code-nodes.test.js               Runs the three Code nodes outside n8n
```

## Configuration

Nothing deployment-specific is in this export. Set these in the n8n server's `.env` (master copies in Bitwarden) and pass them to the n8n container:

| Variable | Value | Secret? |
|---|---|---|
| `FRONTDESK_DEMO_WEBHOOK_SECRET` | HMAC secret ElevenLabs shows when the webhook is created | **Yes** |
| `FRONTDESK_DEMO_AGENT_ID` | The demo agent's ElevenLabs ID | No |
| `FRONTDESK_DEMO_PROSPECT_NAME` | Prospect name for the "not affiliated" footer | No, but keep it out of public repos |
| `FRONTDESK_DEMO_SUMMARY_TO` | Director's mailbox | No |
| `NODE_FUNCTION_ALLOW_BUILTIN` | Must include `crypto` | No |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | No |

**Trade-off:** allowing env access in nodes means anyone who can edit workflows can read these variables. On this stack the editor is reachable only through the zero-trust client and only by the director, so the exposure is limited to people who can already read `.env`. If more editors are added, move the secret into an n8n credential and verify with a sub-workflow instead.

## Deploy (director)

1. Add the variables above to `.env`, then `docker compose up -d n8n` to restart n8n with them.
2. Import `error-workflow.json`. Select the Microsoft 365 (cairosol.com) Outlook credential on its email node. Save, and note its workflow ID.
3. Import `workflow.json`. Select the same Outlook credential. In **Settings → Error workflow**, choose the error workflow (replaces `REPLACE_WITH_ERROR_WORKFLOW_ID`). Confirm **Save successful production executions** and **Save failed production executions** both show *Do not save*.
4. Activate the workflow. The production URL is `https://<webhook-host>/webhook/frontdesk-demo-postcall`.
5. **Demo clone only.** Attach the webhook and phone number only to the duplicated demo agent, never to a production agent. Before attaching, and again before any test call, confirm the demo agent has **no** tools, MCP servers, built-in transfer tools, procedures or workflow tool nodes that reach real systems (calendar or holds, payments or invoices, CRM, chat, email). If any remain, stop.
6. In ElevenLabs, create a webhook with HMAC auth pointing at that URL. Copy the signing secret straight into Bitwarden and `.env`, never into chat or the repo. Attach it as the post-call webhook **on the demo agent only** (agent settings → workspace override), with transcript events on and audio events off.
7. Send one unsigned `curl -X POST` to the URL and confirm it returns 401 and no email arrives. Then place one test call.

## Rollback

1. In n8n, toggle **AI Front Desk Demo: Post-call Summary** to inactive. The URL then returns 404 and nothing is emailed.
2. In ElevenLabs, remove the post-call webhook from the demo agent, then delete the webhook.
3. Optionally remove the `FRONTDESK_DEMO_*` variables from `.env` and restart n8n.

## Running the tests

```bash
node workflows/ai-front-desk-postcall/tests/code-nodes.test.js
```

The tests sign the fictional sample with a test-only secret and check acceptance, rejection of unsigned, wrong-secret, tampered, stale, malformed and empty requests, agent and event filtering, fail-closed configuration, email field order and escaping, error-alert scrubbing, and export hygiene. They do not run n8n, ElevenLabs or Microsoft 365.

## Verification

| Check | Status |
|---|---|
| Code-node unit tests (17 checks) | Run, passing (Node 22); runs in CI on every push (`code-nodes`) |
| Import into n8n, node versions accepted | Passed, December 4, 2026: both workflows imported and active |
| Signature scheme against a real ElevenLabs delivery | Passed, December 4, 2026: one end-to-end test call through the web link produced one signed delivery |
| Outlook node sends from the cairosol.com tenant | Passed, December 4, 2026: the same test call produced exactly one summary email |
| Error workflow fires with execution saving set to `none` | **Not tested.** No failure was forced |
| Unsigned POST to the live URL returns 401 | Passed, December 4, 2026; no email was sent |
| Call over the demo phone line | **Not tested.** The phone number is not yet imported into the voice platform or assigned to the demo agent |

The December 4 results were run and reported by Claude Code (AI) in [issue #24](https://github.com/cairo-solutions/cairo-reference-architecture/issues/24). They are a single run each, not repeated, and no human has yet reviewed the record.
