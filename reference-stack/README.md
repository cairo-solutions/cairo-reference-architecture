# Reference Stack

A hardened Docker Compose template implementing [the architecture overview](../architecture/overview.md).

## Files

| File | Purpose |
|---|---|
| `docker-compose.yml` | All five services under one Compose project, segmented across three networks |
| `.env.example` | Every variable the stack needs, with no values. Copy to `.env` locally. |
| `nginx/webhook-allowlist.conf` | Forwards only n8n webhook paths; returns 403 for everything else |
| `verify-edge.sh` | Outside-in check of the public webhook hostname: path allowlist, and 405 for any method but GET and POST |
| `cloudflared/config.yml.example` | Tunnel ingress rules for a locally-managed tunnel: webhook host to nginx, everything else refused |

## Deploying

1. Copy `.env.example` to `.env` and fill in values from your password manager.
2. In the Cloudflare dashboard, route the tunnel's public hostname to `http://nginx-webhooks:80`.
3. In your zero-trust console, create a resource pointing at `n8n` on port `5678` (the container name on the Docker network, not the server's public IP).
4. `docker compose up -d`

## Verifying from the outside

Do not trust the configuration. Test it from a machine that is **not** on the zero-trust network:

```bash
# Should time out or be refused: n8n is not published
curl -m 5 http://<server-public-ip>:5678

# Should time out or be refused: Ollama is not published
curl -m 5 http://<server-public-ip>:11434

# Should return 403: admin UI blocked at the proxy
curl -i https://<webhook-host>/

# Should return 404 from n8n (unknown webhook) — proves the allowlist path works
curl -i https://<webhook-host>/webhook/does-not-exist
```

Then confirm admin access works **only** with the zero-trust client connected.

### Scripted check

`verify-edge.sh` runs the edge checks above, plus path-traversal attempts and a method check, and exits non-zero on any failure:

```bash
./reference-stack/verify-edge.sh <webhook-host>
```

Run it after every proxy or tunnel change and before any client demo.

### If a check fails

| Failure | Likely cause | Fix |
|---|---|---|
| A non-webhook path returns anything but 403 | The tunnel routes to n8n directly, or the proxy config isn't the allowlist | Point the tunnel's public hostname at `http://nginx-webhooks:80`, not `n8n:5678` |
| `PUT`, `DELETE`, `PATCH` or `OPTIONS` does not return 405 (for example, 404 with an n8n JSON body) | The running proxy config is missing the GET/POST method check | See steps below |
| `/webhook/` returns 403 | The allowlist location blocks are missing or mistyped | Restore `nginx/webhook-allowlist.conf` |

To re-apply the allowlist on the server:

```bash
diff -u <running-config-path> reference-stack/nginx/webhook-allowlist.conf
docker compose exec nginx-webhooks nginx -t
docker compose exec nginx-webhooks nginx -s reload
```

Copy the reference file over the running one first if the diff shows drift. Then re-run `verify-edge.sh`. `nginx -t` must pass before the reload; a failed test leaves the old config running.

`/webhook-test/` only answers while someone is listening in the n8n editor. **After a demo**, remove its location block, reload nginx, and confirm `GET /webhook-test/anything` returns 403.

## Not included

- Backups (back up the `n8n_data` volume and the encryption key separately)
- Monitoring and alerting
- Host hardening (SSH key-only auth, automatic security updates, fail2ban)

These are covered in client engagements and are environment-specific.
