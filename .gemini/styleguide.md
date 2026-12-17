# CAIRO Reference Architecture: Review Rules for Gemini Code Assist

This repository publishes sanitized reference templates for an AI automation stack (n8n, a local LLM, an outbound tunnel and a webhook proxy). Review every pull request against the rules below, in addition to general code quality. Severity guidance is in brackets.

You are an advisory reviewer. Your comments never count as approval. The director approves every merge.

## 1. Zero secrets [CRITICAL]

- Flag any hardcoded API key, token, password, private key, webhook secret, signing secret, or real connection string, in any file type, including JSON workflow exports, samples and test fixtures.
- `.env` files must never be committed. `reference-stack/.env.example` may contain only obvious placeholders, never real values.
- Flag internal-only IP addresses, hostnames, account or tenant IDs, and real phone numbers or email addresses that are not documented placeholders.
- Secret scanning also runs in CI (gitleaks); still flag what you see. Report suspected real secrets without repeating the value.

## 2. Container and network isolation [HIGH]

Applies to `reference-stack/` (Docker Compose, nginx, cloudflared). See `architecture/overview.md` and decisions 001 to 003.

- No service may publish a port on all interfaces. A debug port, if any, binds to `127.0.0.1` only. Docker-published ports bypass the host firewall (decision 003).
- Public traffic enters only through the outbound Cloudflare tunnel and then the nginx path allowlist. Only webhook paths are exposed (decision 002). Flag any new public route, widened allowlist, or proxy rule that reaches n8n's editor or API.
- Admin access stays behind the zero-trust connector (decision 001).
- The local LLM (Ollama) stays on the `internal` `llm` network with no ports and no internet route.
- Flag `privileged: true`, host networking, Docker socket mounts, and new capabilities.

## 3. Deterministic guardrails for workflows [HIGH]

Applies to `workflows/` and `tests/`.

- Inbound payloads and LLM output must be validated against a JSON schema before use. Flag workflow paths that trust unvalidated input or free-form model output.
- Errors must be handled explicitly (error workflow or error branch), not silently dropped.
- Any external or binding side effect (payments and quotes, outbound SMS, calls or email, publishing, CRM writes of outbound lists, production deploys) must sit behind a human approval gate, unless a standing approval in decision 004 covers exactly that action.
- Workflow or schema changes should come with updated samples and tests.

## 4. No production or governance bypass [HIGH]

- Changes to deployment configuration, infrastructure templates, CI, `.github/CODEOWNERS` or this `.gemini/` folder need the director's explicit approval. Call them out in your summary.
- Flag anything that weakens a required check, approval rule or security control.

## 5. Publication and evidence [MEDIUM]

See `docs/PUBLICATION-AND-EVIDENCE-POLICY.md`.

- No client or prospect names or data, live system details, or unlicensed material.
- Flag unsupported claims of compliance, certification, security assurance, independent review or production readiness. "Designed" is not "implemented"; "implemented" is not "tested".
- Governance material (NIST AI RMF mapping, FAIR examples) must be labeled as examples or mappings, not attestations.

## 6. PR disclosure [MEDIUM]

- The PR description should follow `.github/PULL_REQUEST_TEMPLATE.md`, including which AI assistants contributed and which checks actually ran. Flag a description that claims tests passed without evidence.
