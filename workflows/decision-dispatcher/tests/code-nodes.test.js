// Runs the dispatcher's Code-node logic outside n8n with stubbed globals and a fake GitHub.
// Usage: node workflows/decision-dispatcher/tests/code-nodes.test.js
// All values below are test fixtures. None is a real secret, repository, person or record.
const assert = require('node:assert');
const path = require('node:path');

const wf = require(path.join(__dirname, '..', 'workflow.json'));
const reopenSample = require(path.join(__dirname, '..', 'samples', 'approved-reopen-issues.json'));
const deleteSample = require(path.join(__dirname, '..', 'samples', 'approved-delete-branches.json'));
const workSample = require(path.join(__dirname, '..', 'samples', 'approved-work-order.json'));

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const node = (name) => wf.nodes.find((n) => n.name === name);
const code = (name) => node(name).parameters.jsCode;
const clone = (o) => JSON.parse(JSON.stringify(o));

const ENV = {
  DISPATCH_ENABLED: 'true',
  DISPATCH_GITHUB_REPO: 'example-org/example-repo',
  DISPATCH_GITHUB_TOKEN: 'test-token-not-real',
  DISPATCH_BRANCH_PREFIXES: 'claude/',
  DESK_URL_BASE: 'https://desk.example.invalid/my-desk',
};

const runSync = (name, json, env = ENV) =>
  new Function('$input', '$env', code(name))({ first: () => ({ json }) }, env)[0].json;
const validate = (body, env = ENV) => runSync('Validate and Plan', { body }, env);

// Fake GitHub: routes keyed by "METHOD path"; records every call.
const fakeGithub = (routes) => {
  const calls = [];
  const httpRequest = async (opts) => {
    const prefix = 'https://api.github.com/repos/example-org/example-repo';
    assert.ok(opts.url.startsWith(prefix), `call outside the configured repo: ${opts.url}`);
    assert.strictEqual(opts.headers.Authorization, 'Bearer test-token-not-real');
    const key = `${opts.method} ${opts.url.slice(prefix.length)}`;
    calls.push({ key, body: opts.body });
    const r = routes[key];
    return r ? { statusCode: r[0], body: r[1] } : { statusCode: 404, body: {} };
  };
  return { calls, ctx: { helpers: { httpRequest } } };
};
const runGithub = (planned, gh, env = ENV) =>
  new AsyncFunction('$input', '$env', code('Carry Out GitHub Action'))
    .call(gh.ctx, { first: () => ({ json: planned }) }, env)
    .then((r) => r[0].json);

(async () => {
  let passed = 0;
  const ok = (msg) => { passed += 1; console.log('  ok', passed, '-', msg); };

  // --- Validate and Plan -------------------------------------------------
  assert.strictEqual(validate(reopenSample, { ...ENV, DISPATCH_ENABLED: 'yes' }).ok, false);
  assert.strictEqual(validate(reopenSample, { ...ENV, DISPATCH_ENABLED: undefined }).ok, false);
  ok('refuses everything unless DISPATCH_ENABLED is exactly "true"');

  assert.strictEqual(validate({ ...reopenSample, event: 'decision.rejected' }).ok, false);
  assert.strictEqual(validate({ ...reopenSample, handoff_id: 'not-an-id' }).ok, false);
  assert.strictEqual(validate({}).ok, false);
  ok('refuses other events, malformed ids and empty bodies');

  const reopen = validate({ ...reopenSample, action: { type: 'github.reopen_issues', params: { issues: [101, '101', 102] } } });
  assert.strictEqual(reopen.ok, true);
  assert.strictEqual(reopen.route, 'github');
  assert.deepStrictEqual(reopen.issues, [101, 102]);
  assert.strictEqual(reopen.repo, 'example-org/example-repo');
  ok('plans an issue reopen, removing duplicates, against the configured repo only');

  for (const issues of [[], [0], [1.5], ['abc'], Array.from({ length: 21 }, (_, i) => i + 1), 'not-a-list']) {
    assert.strictEqual(validate({ ...reopenSample, action: { type: 'github.reopen_issues', params: { issues } } }).ok, false);
  }
  ok('refuses empty, non-integer, non-list and oversized issue lists');

  const del = validate(deleteSample);
  assert.strictEqual(del.ok, true);
  assert.deepStrictEqual(del.branches, ['claude/example-merged', 'claude/example-new-commits']);
  for (const b of ['main', 'master', 'HEAD', 'feature/x', 'claude/../main', 'claude/x/', '-claude/x', 'claude/x y']) {
    assert.strictEqual(validate({ ...deleteSample, action: { type: 'github.delete_branches', params: { branches: [b] } } }).ok, false, b);
  }
  ok('deletes only branches with an allowed prefix; never main, master, HEAD or odd names');

  assert.strictEqual(validate(reopenSample, { ...ENV, DISPATCH_GITHUB_REPO: '' }).ok, false);
  assert.strictEqual(validate(reopenSample, { ...ENV, DISPATCH_GITHUB_REPO: 'https://evil.example/x' }).ok, false);
  ok('GitHub actions refuse to run without a valid configured repository');

  assert.strictEqual(validate({ ...reopenSample, action: { type: 'shell.run' } }).ok, false);
  assert.match(validate({ ...reopenSample, action: { type: 'shell.run' } }).reason, /Unknown action type/);
  ok('unknown action types are refused, not guessed');

  const wo = validate(workSample);
  assert.strictEqual(wo.route, 'work_order');
  assert.strictEqual(wo.assignee, 'Claude Code');
  const noAction = validate({ ...workSample, action: null });
  assert.strictEqual(noAction.route, 'work_order');
  assert.strictEqual(noAction.assignee, 'Director');
  ok('work orders go to the named assignee; a folder with no action goes to the Director');

  assert.strictEqual(validate({ ...workSample, action: { type: 'record_only' } }).route, 'record_only');
  ok('record-only decisions are accepted');

  const dirty = validate({ ...workSample, payload_summary: 'line1\u0000\u001b[31mline2' });
  assert.ok(!/[\u0000-\u001f]/.test(dirty.summary));
  ok('control characters are stripped from text that reaches Slack and CAIRO OS');

  // --- Carry Out GitHub Action: reopen ------------------------------------
  {
    const gh = fakeGithub({
      'GET /issues/101': [200, { state: 'closed' }],
      'POST /issues/101/comments': [201, {}],
      'PATCH /issues/101': [200, { state: 'open' }],
      'GET /issues/102': [200, { state: 'open' }],
    });
    const r = await runGithub(reopen, gh);
    assert.strictEqual(r.outcome, 'completed');
    assert.deepStrictEqual(gh.calls.map((c) => c.key), ['GET /issues/101', 'POST /issues/101/comments', 'PATCH /issues/101', 'GET /issues/102']);
    assert.deepStrictEqual(gh.calls[2].body, { state: 'open' });
    ok('reopens a closed issue (comment first, then reopen) and leaves an open one alone');
  }
  {
    const gh = fakeGithub({ 'GET /issues/101': [200, { state: 'closed', pull_request: {} }], 'GET /issues/102': [404, {}] });
    const r = await runGithub(reopen, gh);
    assert.strictEqual(r.outcome, 'needs_attention');
    assert.ok(!gh.calls.some((c) => c.key.startsWith('PATCH')));
    ok('never reopens pull requests or missing issues; reports them instead');
  }
  {
    const gh = fakeGithub({ 'GET /issues/101': [200, { state: 'closed' }], 'POST /issues/101/comments': [403, {}], 'GET /issues/102': [200, { state: 'open' }] });
    const r = await runGithub(reopen, gh);
    assert.strictEqual(r.outcome, 'needs_attention');
    assert.ok(!gh.calls.some((c) => c.key === 'PATCH /issues/101'));
    ok('does not reopen silently when the explanatory comment fails');
  }

  // --- Carry Out GitHub Action: delete branches ----------------------------
  {
    const gh = fakeGithub({
      'GET /git/ref/heads/claude/example-merged': [200, { object: { sha: 'aaa111' } }],
      'GET /pulls?state=closed&per_page=20&head=example-org%3Aclaude%2Fexample-merged': [200, [{ number: 7, merged_at: '2026-12-17T00:00:00Z', head: { sha: 'aaa111' } }]],
      'DELETE /git/refs/heads/claude/example-merged': [204, null],
      'GET /git/ref/heads/claude/example-new-commits': [200, { object: { sha: 'bbb222' } }],
      'GET /pulls?state=closed&per_page=20&head=example-org%3Aclaude%2Fexample-new-commits': [200, [{ number: 8, merged_at: '2026-12-17T00:00:00Z', head: { sha: 'old000' } }]],
    });
    const r = await runGithub(del, gh);
    assert.ok(gh.calls.some((c) => c.key === 'DELETE /git/refs/heads/claude/example-merged'));
    assert.ok(!gh.calls.some((c) => c.key === 'DELETE /git/refs/heads/claude/example-new-commits'));
    assert.strictEqual(r.outcome, 'needs_attention');
    assert.match(r.results[1].result, /kept/);
    ok('deletes a branch only when a merged pull request matches its latest commit; keeps one with newer commits');
  }
  {
    const gh = fakeGithub({
      'GET /git/ref/heads/claude/example-merged': [404, {}],
      'GET /git/ref/heads/claude/example-new-commits': [200, { object: { sha: 'ccc333' } }],
      'GET /pulls?state=closed&per_page=20&head=example-org%3Aclaude%2Fexample-new-commits': [200, [{ number: 9, merged_at: null, head: { sha: 'ccc333' } }]],
    });
    const r = await runGithub(del, gh);
    assert.strictEqual(r.results[0].ok, true);
    assert.match(r.results[0].result, /already deleted/);
    assert.strictEqual(r.results[1].ok, false);
    assert.ok(!gh.calls.some((c) => c.key.startsWith('DELETE')));
    ok('treats an already-deleted branch as done; never deletes an unmerged one');
  }
  {
    const gh = fakeGithub({});
    const r = await runGithub(reopen, gh, { ...ENV, DISPATCH_GITHUB_TOKEN: '' });
    assert.strictEqual(r.outcome, 'needs_attention');
    assert.strictEqual(gh.calls.length, 0);
    ok('without a GitHub token nothing is called and the folder is flagged');
  }

  // --- Build Report ---------------------------------------------------------
  {
    const r = runSync('Build Report', { ...reopen, outcome: 'completed', results: [{ target: 'issue #101', result: 'reopened', ok: true }] });
    assert.strictEqual(r.complete, true);
    assert.strictEqual(r.event.status, 'completed');
    assert.strictEqual(r.event.agent_id, 'CAIRO');
    assert.strictEqual(r.event.external_url, 'https://desk.example.invalid/my-desk?id=aaaaaaaaaaaaaaaaaaaaaaaa');
    assert.match(r.slack_text, /Done/);
    ok('a fully successful action marks the folder done, logs completed, and links the folder');
  }
  {
    const r = runSync('Build Report', { ...reopen, outcome: 'needs_attention', results: [{ target: 'issue #102', result: 'not found (404)', ok: false }] });
    assert.strictEqual(r.complete, false);
    assert.strictEqual(r.event.status, 'failed');
    assert.match(r.slack_text, /Needs attention/);
    ok('a partial or failed action is not marked done; it is logged as failed and flagged');
  }
  {
    const r = runSync('Build Report', wo);
    assert.strictEqual(r.complete, false);
    assert.strictEqual(r.event.status, 'running');
    assert.match(r.slack_text, /Assigned to Claude Code/);
    const rec = runSync('Build Report', { ...wo, route: 'record_only' });
    assert.strictEqual(rec.complete, true);
    ok('work orders stay open until the assignee finishes; record-only folders close at once');
  }
  {
    const r = runSync('Build Report', wo, { ...ENV, DESK_URL_BASE: 'http://insecure.example/desk' });
    assert.strictEqual(r.event.external_url, '');
    assert.ok(!/insecure/.test(r.slack_text));
    ok('folder links are included only when the desk address is https');
  }

  // --- Workflow wiring --------------------------------------------------------
  {
    const hook = node('Approved Decision Webhook');
    assert.strictEqual(hook.parameters.authentication, 'headerAuth');
    assert.strictEqual(hook.parameters.responseMode, 'responseNode');
    assert.deepStrictEqual(wf.connections['Accepted?'].main.map((o) => o.map((x) => x.node)), [['Respond 202 \u2014 Accepted'], ['Respond 400 \u2014 Refused']]);
    assert.deepStrictEqual(wf.connections['Respond 202 \u2014 Accepted'].main[0].map((x) => x.node), ['Route']);
    assert.deepStrictEqual(wf.connections['Completed?'].main.map((o) => o.map((x) => x.node)), [['Mark Decision Done in CAIRO OS'], ['Log Activity in CAIRO OS']]);
    assert.strictEqual(wf.settings.saveDataSuccessExecution, 'none');
    assert.strictEqual(wf.settings.saveDataErrorExecution, 'none');
    for (const n of wf.nodes) {
      for (const cred of Object.values(n.credentials || {})) assert.match(cred.id, /^REPLACE_WITH_/);
    }
    ok('webhook needs a header key; work starts only after a 202; only finished work is marked done; no real credentials');
  }

  console.log(`All ${passed} checks passed.`);
})().catch((e) => { console.error(e); process.exit(1); });
