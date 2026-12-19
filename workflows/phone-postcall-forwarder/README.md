# Phone Agent: Post-call Forwarder to the Text-back Service

An n8n workflow that receives the voice agent's post-call webhook, verifies the ElevenLabs HMAC signature, and forwards **phone-call events for one configured agent** to a separate text-back service. It re-signs each event for that service. The service, not this workflow, decides whether a call was missed and whether a text may be sent; every one of its own live gates still applies.

**Status:** Proposed. Built and unit-tested outside n8n. **Not imported, deployed or attached to any agent.** Forwarding is off by default (`PHONE_FORWARD_ENABLED` must be exactly `true`). On December 18, 2026 the director chose [option B](#option-b-relay-from-the-existing-post-call-workflow): events reach this workflow through a relay step in the existing post-call workflow, and the voice platform's webhook settings stay as they are. See [Verification](#verification).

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
relay/relay-node.json                          Option B: one Code node to paste into the existing post-call workflow
tests/relay.test.js                            Runs the relay node outside n8n and checks its output against this workflow's signature check
```

For error alerts it reuses the error-only alert workflow from [`ai-front-desk-postcall`](../ai-front-desk-postcall/README.md), which sends no input data.

## Configuration

Nothing deployment-specific is in this export. Set these in the n8n server's `.env` (master copies in the password manager) and pass them to the n8n container:

| Variable | Value | Secret? |
|---|---|---|
| `PHONE_FORWARD_WEBHOOK_SECRET` | HMAC secret of the ElevenLabs webhook whose events arrive here. With option B this is the **existing** workspace post-call webhook's secret, because the relay passes ElevenLabs' own signature through | **Yes** |
| `PHONE_FORWARD_AGENT_ID` | The phone agent's ElevenLabs ID | No, but keep it out of public repos |
| `PHONE_FORWARD_APP_SECRET` | Shared secret for `X-Mira-Signature`; the text-back service holds the same value | **Yes** |
| `PHONE_FORWARD_TARGET_URL` | The text-back service's `https` post-call URL | No, but keep it out of public repos |
| `PHONE_FORWARD_ENABLED` | `true` to forward; anything else forwards nothing | No |
| `PHONE_RELAY_ENABLED` | Option B only. `true` to relay; anything else relays nothing | No |
| `PHONE_RELAY_URL` | Option B only. This workflow's production URL. `https`, or `http` to `localhost` / `127.0.0.1` when both workflows run on the same n8n | No, but keep it out of public repos |
| `NODE_FUNCTION_ALLOW_BUILTIN` | Must include `crypto` | No |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | No |

The env-access trade-off described in the [post-call workflow's README](../ai-front-desk-postcall/README.md#configuration) applies here too.

## Open questions before deployment (director)

1. **How events reach this workflow. Decided December 18, 2026: option B.** A read-only check that day found that the phone agent has no webhook of its own: it uses the workspace post-call webhook, which feeds an existing n8n post-call workflow that was answering at the time. Only transcript events are sent. Option B keeps that workflow working. The original options were: ElevenLabs sends a post-call webhook to one URL per agent or workspace, and an existing workflow may already consume the phone agent's events. Two options:
   - **A.** Attach this webhook to the phone agent as its post-call webhook. Only safe if nothing else depends on that agent's current webhook.
   - **B.** Keep the current consumer. Have it relay the raw body and the original `ElevenLabs-Signature` header unchanged to this workflow's URL, so the inbound check still verifies ElevenLabs' signature.

2. **Whether to enable the failed-call event** on the voice platform. Without it, the "agent unavailable" case is not reliably caught.
3. **Delivery time.** The service sends only within 60 seconds of the call ending. How long the post-call event takes to arrive is not measured yet.

## Option B: relay from the existing post-call workflow

[`relay/relay-node.json`](relay/relay-node.json) holds one Code node, **Relay to Phone Forwarder**. It goes into the existing workflow that receives the workspace post-call webhook. Nothing in the voice platform changes.

```mermaid
flowchart LR
    A[Existing workflow's<br/>Webhook node, raw body on] --> B[Existing steps,<br/>unchanged]
    A --> C[Relay to Phone Forwarder<br/>second branch, runs last]
    C -- "phone agent, phone call:<br/>exact bytes + original<br/>ElevenLabs-Signature" --> D[This workflow<br/>verifies ElevenLabs' signature]
```

| Control | Why |
|---|---|
| Connected straight from the existing Webhook node as a second branch, placed **below** the existing branch on the canvas | n8n runs the upper branch first, so the existing steps and their response are not delayed. The node needs the Webhook node's raw body and headers, which later nodes do not carry |
| Sends the exact received bytes with the original `ElevenLabs-Signature` header | This workflow verifies ElevenLabs' own signature; the relay adds no trust of its own |
| Relays only `post_call_transcription` and `call_initiation_failure` events for `PHONE_FORWARD_AGENT_ID` that are phone calls; nothing without a signature | Web conversations and other agents' calls do not move |
| Off unless `PHONE_RELAY_ENABLED` is exactly `true` | Turning it off needs no workflow edit |
| `https` only, or `http` to `localhost` / `127.0.0.1`; no embedded credentials; no redirects; 5-second timeout | The body carries caller data |
| **Never throws.** Returns `relayed`, `reason` and the forwarder's status code, never the body or an error message | A relay problem cannot break the workflow it is added to. The trade-off is that a failed relay raises no alert; while in test mode, compare test calls against what the text-back service received |

The existing workflow must keep raw-body capture on in its Webhook node, and the n8n `crypto` builtin is not needed by the relay.

## Deploy (director, after the questions above)

1. Add the variables above to `.env` with `PHONE_FORWARD_ENABLED` **unset**, then restart n8n.
2. Import `workflow.json`. In **Settings → Error workflow**, choose the existing error-only alert workflow (replaces `REPLACE_WITH_ERROR_WORKFLOW_ID`). Confirm both execution-saving settings show *Do not save*.
3. Activate the workflow. The production URL is `https://<webhook-host>/webhook/phone-postcall-forward`. The proxy already forwards every path under `/webhook/`, so no proxy change is needed.
4. Send one unsigned `curl -X POST` to the URL and confirm 401.
5. Wire events in by option B:
   1. In n8n, open the existing workflow that receives the workspace post-call webhook and **download a copy first** (rollback point).
   2. Set `PHONE_RELAY_URL` to this workflow's production URL, leave `PHONE_RELAY_ENABLED` unset, and restart n8n.
   3. Copy the contents of `relay/relay-node.json`, paste them onto that workflow's canvas below the existing branch, and connect its Webhook node's output to **Relay to Phone Forwarder**. Save.
   4. Set `PHONE_RELAY_ENABLED=true` and restart n8n. Place a test call to the phone line. With `PHONE_FORWARD_ENABLED` still unset, this workflow answers 200 and forwards nothing, and the existing workflow behaves as before.
6. Point `PHONE_FORWARD_TARGET_URL` at the text-back service while it is in **test mode**, set `PHONE_FORWARD_ENABLED=true`, restart n8n, and place test calls. The service answers `not_live_mode` and sends nothing.

Live texting is a separate decision. It needs the service's own gates and the A2P and compliance approvals.

## Rollback

1. Remove `PHONE_FORWARD_ENABLED` (or set it to anything but `true`) and restart n8n. Forwarding stops at once.
2. In n8n, set the workflow inactive. The URL then returns 404.
3. Remove `PHONE_RELAY_ENABLED` and restart n8n; the relay stops at once. To remove it fully, delete the **Relay to Phone Forwarder** node from the existing workflow, or restore the copy saved in deploy step 5. Option B created no ElevenLabs webhook, so there is none to delete.

## Verification

| Check | Status |
|---|---|
| Code-node unit tests (22 checks) | Run, passing (Node 22) |
| Option B relay tests (12 checks), including what the relay sends passing this workflow's signature check | Run, passing (Node 22) |
| Relay node pasted into the existing workflow; `this.helpers.httpRequest` options accepted by n8n | **Not tested** |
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

```bash
node workflows/phone-postcall-forwarder/tests/relay.test.js
```

The tests sign the fictional samples with test-only secrets and check acceptance; rejection of unsigned, wrong-secret, tampered, stale, malformed, empty and non-JSON requests; the off switch; agent, channel and event filtering; fail-closed configuration; the outbound signature against the service's algorithm and 5-minute window; target URL rules; response handling without copying the response body; and export hygiene. They do not run n8n, ElevenLabs or the text-back service.
