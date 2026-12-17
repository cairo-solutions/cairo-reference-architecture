# Phone Agent: Post-call Forwarder to the Text-back Service

An n8n workflow that receives the voice agent's post-call webhook, verifies the ElevenLabs HMAC signature, and forwards **phone-call events for one configured agent** to a separate text-back service. It re-signs each event for that service. The service, not this workflow, decides whether a call was missed and whether a text may be sent; every one of its own live gates still applies.

**Status:** Proposed. Built and unit-tested outside n8n. **Not imported, deployed or attached to any agent.** Forwarding is off by default (`PHONE_FORWARD_ENABLED` must be exactly `true`). See [Verification](#verification).

## Flow

```mermaid
flowchart LR
    A[ElevenLabs Post-call Webhook<br/>raw body kept] --> B[Verify signature and select<br/>fails closed]
    B --> C{Signature valid?}
    C -- no --> D[Respond 401]
    C -- yes --> E[Respond 200]
    E --> F{Forward?<br/>switch on, configured agent,<br/>phone call}
    F -- no --> G[Stop]
    F -- yes --> H[Sign for text-back service] --> I[HTTPS POST, 10 s timeout,<br/>no redirects] --> J{200 or 201?}
    J -- no --> K[Fail: error workflow alerts]
    X[Any node fails] -.-> Y[Error workflow:<br/>error-only alert]
```

## What is forwarded

| Event | Forwarded when | Why |
|---|---|---|
| `post_call_transcription` | `data.agent_id` equals `PHONE_FORWARD_AGENT_ID` and `data.metadata.phone_call` is present | Phone calls only; web conversations are never sent |
| `call_initiation_failure` | Same agent, and `data.metadata.type` is `twilio` | Catches the "agent unavailable" case. Arrives only if the failed-call event is enabled on the voice platform, which is a separate director decision |
| Anything else (audio events, other agents, web chats) | Never | Answered 200 and dropped |

The **exact bytes** ElevenLabs sent are forwarded, so the service parses the same payload. The service then decides, using its own rules, whether the call was missed.

## Controls

| Step | Control | Why |
|---|---|---|
| Inbound | HMAC-SHA256 over `"<t>.<raw body>"`, constant-time compare, 30-minute timestamp window; unsigned, malformed, tampered or stale requests get **401** | Only ElevenLabs, holding the webhook secret, can trigger a forward |
| Inbound | Missing webhook secret or agent ID throws, so the error workflow alerts | Misconfiguration fails closed and is visible |
| Switch | Nothing is forwarded unless `PHONE_FORWARD_ENABLED` is exactly `true` | Off by default; turning it off needs no workflow edit |
| Outbound | Header `X-Mira-Signature: t=<s>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">` with a separate secret, created immediately before the request | Matches the service's check, which refuses signatures older than 5 minutes |
| Outbound | Target must be `https` with no embedded credentials; redirects are not followed; 10-second timeout | The event carries caller data and must reach only the configured service |
| Outbound | Only 200 and 201 count as delivered. Any other answer fails the run; the error message carries the status code only | The service answers 200 or 201 to every event it processes, so anything else is a fault worth an alert |
| Retries | None | The service has a 60-second send budget from call end, and its send ledger blocks duplicates. A late retry would not produce a text |
| Settings | `saveDataSuccessExecution` and `saveDataErrorExecution` set to `none`; manual runs not saved | Transcripts and caller numbers are not retained in n8n |
| Scope | One HTTP request node to the configured target. No CRM, SMS, email or call nodes | This workflow only relays |

## Files

```
workflow.json                                  Main workflow (import via Workflows → Import from file)
samples/phone-post-call-transcription.json     Fictional phone call: caller hung up without speaking
samples/phone-call-initiation-failure.json     Fictional failed phone call
samples/web-post-call-transcription.json       Fictional web conversation (never forwarded)
tests/code-nodes.test.js                       Runs the three Code nodes outside n8n
```

For error alerts it reuses the error-only alert workflow from [`ai-front-desk-postcall`](../ai-front-desk-postcall/README.md), which sends no input data.

## Configuration

Nothing deployment-specific is in this export. Set these in the n8n server's `.env` (master copies in the password manager) and pass them to the n8n container:

| Variable | Value | Secret? |
|---|---|---|
| `PHONE_FORWARD_WEBHOOK_SECRET` | HMAC secret ElevenLabs shows when this webhook is created | **Yes** |
| `PHONE_FORWARD_AGENT_ID` | The phone agent's ElevenLabs ID | No, but keep it out of public repos |
| `PHONE_FORWARD_APP_SECRET` | Shared secret for `X-Mira-Signature`; the text-back service holds the same value | **Yes** |
| `PHONE_FORWARD_TARGET_URL` | The text-back service's `https` post-call URL | No, but keep it out of public repos |
| `PHONE_FORWARD_ENABLED` | `true` to forward; anything else forwards nothing | No |
| `NODE_FUNCTION_ALLOW_BUILTIN` | Must include `crypto` | No |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | No |

The env-access trade-off described in the [post-call workflow's README](../ai-front-desk-postcall/README.md#configuration) applies here too.

## Open questions before deployment (director)

1. **How events reach this workflow.** ElevenLabs sends a post-call webhook to one URL per agent or workspace, and an existing workflow may already consume the phone agent's events. Two options:
   - **A.** Attach this webhook to the phone agent as its post-call webhook. Only safe if nothing else depends on that agent's current webhook.
   - **B.** Keep the current consumer. Have it relay the raw body and the original `ElevenLabs-Signature` header unchanged to this workflow's URL, so the inbound check still verifies ElevenLabs' signature.

   The current routing is not settled: one report says a workspace-level webhook feeds n8n; the December 4, 2026 record says only the demo agent had a webhook. Confirm before choosing.
2. **Whether to enable the failed-call event** on the voice platform. Without it, the "agent unavailable" case is not reliably caught.
3. **Delivery time.** The service sends only within 60 seconds of the call ending. How long the post-call event takes to arrive is not measured yet.

## Deploy (director, after the questions above)

1. Add the variables above to `.env` with `PHONE_FORWARD_ENABLED` **unset**, then restart n8n.
2. Import `workflow.json`. In **Settings → Error workflow**, choose the existing error-only alert workflow (replaces `REPLACE_WITH_ERROR_WORKFLOW_ID`). Confirm both execution-saving settings show *Do not save*.
3. Activate the workflow. The production URL is `https://<webhook-host>/webhook/phone-postcall-forward`. The proxy already forwards every path under `/webhook/`, so no proxy change is needed.
4. Send one unsigned `curl -X POST` to the URL and confirm 401.
5. Wire events in by option A or B. With the switch still off, confirm signed events are answered 200 and nothing is forwarded.
6. Point `PHONE_FORWARD_TARGET_URL` at the text-back service while it is in **test mode**, set `PHONE_FORWARD_ENABLED=true`, restart n8n, and place test calls. The service answers `not_live_mode` and sends nothing.

Live texting is a separate decision. It needs the service's own gates and the A2P and compliance approvals.

## Rollback

1. Remove `PHONE_FORWARD_ENABLED` (or set it to anything but `true`) and restart n8n. Forwarding stops at once.
2. In n8n, set the workflow inactive. The URL then returns 404.
3. Undo the wiring from step 5 (agent webhook or relay), then delete the ElevenLabs webhook.

## Verification

| Check | Status |
|---|---|
| Code-node unit tests (22 checks) | Run, passing (Node 22) |
| Forwarded output accepted by the text-back service's own signature check and classified by its own missed-call rules (three fictional samples) | Run once on December 17, 2026 against the service's code at its draft pull request, outside this repository; not repeatable from this repository's CI |
| Import into n8n; node versions and HTTP Request options accepted | **Not tested** |
| HTTP Request node sends the raw body unchanged | **Not tested.** The signature covers the exact bytes, so any change would show as a 401 from the service |
| Real ElevenLabs phone event, and the `call_initiation_failure` shape | **Not tested.** The failure-event fields follow the service's parser, not a recorded delivery |
| Unsigned POST to the live URL returns 401 | **Not tested** |
| Error alert on a non-200/201 answer | **Not tested** |
| Event delivery time against the 60-second budget | **Not measured** |

## Running the tests

```bash
node workflows/phone-postcall-forwarder/tests/code-nodes.test.js
```

The tests sign the fictional samples with test-only secrets and check acceptance; rejection of unsigned, wrong-secret, tampered, stale, malformed, empty and non-JSON requests; the off switch; agent, channel and event filtering; fail-closed configuration; the outbound signature against the service's algorithm and 5-minute window; target URL rules; response handling without copying the response body; and export hygiene. They do not run n8n, ElevenLabs or the text-back service.
