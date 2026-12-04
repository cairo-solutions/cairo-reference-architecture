// Runs the workflow's Code-node logic outside n8n with stubbed globals.
// Usage: node workflows/ai-front-desk-postcall/tests/code-nodes.test.js
// All values below are test fixtures. None is a real secret, agent, or caller.
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');

const wf = require(path.join(__dirname, '..', 'workflow.json'));
const errWf = require(path.join(__dirname, '..', 'error-workflow.json'));
const sample = require(path.join(__dirname, '..', 'samples', 'post-call-transcription.json'));

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const code = (w, name) => w.nodes.find((n) => n.name === name).parameters.jsCode;

const TEST_SECRET = 'test-secret-not-real';
const TEST_AGENT = 'agent_test_placeholder';
const ENV = {
  FRONTDESK_DEMO_WEBHOOK_SECRET: TEST_SECRET,
  FRONTDESK_DEMO_AGENT_ID: TEST_AGENT,
  FRONTDESK_DEMO_PROSPECT_NAME: 'Example Property Co',
};

const runVerify = (headers, rawBody, env = ENV) => {
  const fn = new AsyncFunction('$input', '$env', 'require', code(wf, 'Verify HMAC Signature'));
  const ctx = {
    helpers: {
      getBinaryDataBuffer: async () => {
        if (rawBody === undefined) throw new Error('no binary');
        return Buffer.from(rawBody, 'utf8');
      },
    },
  };
  const $input = { first: () => ({ json: { headers } }) };
  return fn.call(ctx, $input, env, require).then((r) => r[0].json);
};

const sign = (body, t = Math.floor(Date.now() / 1000), secret = TEST_SECRET) =>
  `t=${t},v0=` + crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

const runSync = (w, name, json, env = ENV) =>
  new Function('$input', '$env', code(w, name))({ first: () => ({ json }) }, env)[0].json;

(async () => {
  const body = JSON.stringify(sample);
  let passed = 0;
  const ok = (msg) => { passed += 1; console.log('  ok', passed, '-', msg); };

  // --- Signature verification -------------------------------------------
  let r = await runVerify({ 'elevenlabs-signature': sign(body) }, body);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.sendEmail, true);
  assert.strictEqual(r.payload.data.conversation_id, 'conv_test_0001');
  ok('valid signature from the demo agent is accepted and flagged for email');

  r = await runVerify({}, body);
  assert.deepStrictEqual(r, { valid: false, reason: 'missing_signature' });
  ok('unsigned request is rejected');

  r = await runVerify({ 'elevenlabs-signature': sign(body, undefined, 'wrong-secret') }, body);
  assert.deepStrictEqual(r, { valid: false, reason: 'bad_signature' });
  ok('signature made with the wrong secret is rejected');

  r = await runVerify({ 'elevenlabs-signature': sign(body) }, body.replace('Pat Example', 'Mallory'));
  assert.deepStrictEqual(r, { valid: false, reason: 'bad_signature' });
  ok('tampered body is rejected');

  r = await runVerify({ 'elevenlabs-signature': sign(body, Math.floor(Date.now() / 1000) - 3600) }, body);
  assert.deepStrictEqual(r, { valid: false, reason: 'stale_timestamp' });
  ok('replayed request older than 30 minutes is rejected');

  for (const h of ['garbage', 't=abc,v0=123', 'v0=' + 'a'.repeat(64), 't=1,v0=zz']) {
    r = await runVerify({ 'elevenlabs-signature': h }, body);
    assert.strictEqual(r.valid, false);
    assert.strictEqual(r.payload, undefined);
  }
  ok('malformed signature headers are rejected without exposing a payload');

  r = await runVerify({ 'elevenlabs-signature': sign('') }, undefined);
  assert.deepStrictEqual(r, { valid: false, reason: 'missing_body' });
  ok('missing body is rejected');

  r = await runVerify({ 'elevenlabs-signature': sign('not json') }, 'not json');
  assert.deepStrictEqual(r, { valid: false, reason: 'malformed_json' });
  ok('signed but malformed JSON is rejected');

  const other = JSON.stringify({ ...sample, data: { ...sample.data, agent_id: 'agent_someone_else' } });
  r = await runVerify({ 'elevenlabs-signature': sign(other) }, other);
  assert.strictEqual(r.valid, true);
  assert.strictEqual(r.sendEmail, false);
  ok('signed call from a different agent is acknowledged but not emailed');

  const audio = JSON.stringify({ ...sample, type: 'post_call_audio' });
  r = await runVerify({ 'elevenlabs-signature': sign(audio) }, audio);
  assert.strictEqual(r.sendEmail, false);
  ok('non-transcription events are acknowledged but not emailed');

  await assert.rejects(runVerify({ 'elevenlabs-signature': sign(body) }, body, {}), /not configured/);
  ok('missing secret fails closed by throwing (routes to the error workflow)');

  // --- Summary email ------------------------------------------------------
  const mail = runSync(wf, 'Build Summary Email', { payload: sample });
  assert.match(mail.subject, /^\[DEMO\] \[EMERGENCY\] EMERGENCY · tenant/);
  assert.ok(mail.html.indexOf('DEMO') < mail.html.indexOf('Emergency: YES'), 'DEMO banner comes first');
  assert.ok(mail.html.includes('Caller intent:</strong> Active ceiling leak'));
  const firstH2 = mail.html.indexOf('Urgency: EMERGENCY');
  const callerType = mail.html.indexOf('Caller type: tenant');
  const details = mail.html.indexOf('Details captured');
  assert.ok(firstH2 > -1 && callerType > firstH2 && details > callerType, 'urgency and caller type come first');
  for (const v of ['Pat Example', '555-0100', 'Fictional Apartments, Unit 4', 'Active ceiling leak', 'Confirm a vendor was dispatched']) {
    assert.ok(mail.html.includes(v), `email includes ${v}`);
  }
  assert.ok(mail.html.includes('https://elevenlabs.io/app/agents/history/conv_test_0001'));
  assert.ok(mail.html.includes('Demo by CAIRO Solutions LLC. Not affiliated with or operated by Example Property Co.'));
  ok('summary email is marked DEMO, flags emergency, shows intent, all fields, transcript link and footer');

  const xss = JSON.parse(body);
  xss.data.analysis.data_collection_results.caller_name.value = '<script>alert(1)</script>';
  xss.data.conversation_id = 'bad id"><img src=x>';
  const xmail = runSync(wf, 'Build Summary Email', { payload: xss });
  assert.ok(!xmail.html.includes('<script>'));
  assert.ok(xmail.html.includes('&lt;script&gt;'));
  assert.ok(!xmail.html.includes('<img'));
  assert.ok(xmail.html.includes('Not available'));
  ok('caller-supplied text is HTML-escaped and unsafe conversation IDs get no link');

  const empty = runSync(wf, 'Build Summary Email', { payload: { data: {} } });
  assert.match(empty.subject, /^\[DEMO\] UNKNOWN/);
  assert.ok(empty.html.includes('Emergency: NO'));
  assert.ok(empty.html.includes('Not captured'));
  ok('missing analysis fields degrade to "Not captured" without throwing');

  const subjInject = JSON.parse(body);
  subjInject.data.analysis.data_collection_results.urgency.value = 'low\r\nBcc: attacker@example.com';
  assert.ok(!/[\r\n]/.test(runSync(wf, 'Build Summary Email', { payload: subjInject }).subject));
  ok('line breaks are stripped from the subject');

  // --- Error alert --------------------------------------------------------
  const alert = runSync(errWf, 'Build Error-only Alert', {
    execution: {
      id: '4821',
      lastNodeExecuted: 'Email Summary to Director',
      error: { message: 'Send failed for caller Pat at 555-555-0100 / pat@example.com', stack: 'SECRET STACK' },
    },
    workflow: { name: 'AI Front Desk Demo — Post-call Summary' },
  });
  assert.ok(!alert.html.includes('555-555-0100'));
  assert.ok(!alert.html.includes('pat@example.com'));
  assert.ok(!alert.html.includes('SECRET STACK'));
  assert.ok(alert.html.includes('4821'));
  assert.ok(alert.html.includes('Email Summary to Director'));
  assert.match(alert.subject, /^\[DEMO\] /);
  ok('error alert carries node, execution ID and scrubbed message only');

  // --- Export hygiene -----------------------------------------------------
  const ALLOWED_NODE_TYPES = new Set([
    'n8n-nodes-base.webhook', 'n8n-nodes-base.code', 'n8n-nodes-base.if',
    'n8n-nodes-base.respondToWebhook', 'n8n-nodes-base.microsoftOutlook', 'n8n-nodes-base.errorTrigger',
  ]);
  for (const w of [wf, errWf]) {
    assert.strictEqual(w.settings.saveDataSuccessExecution, 'none');
    assert.strictEqual(w.settings.saveDataErrorExecution, 'none');
    for (const n of w.nodes) {
      for (const c of Object.values(n.credentials || {})) assert.strictEqual(c.id, 'REPLACE_ME');
      assert.ok(ALLOWED_NODE_TYPES.has(n.type), `unexpected node type (CRM, HTTP, SMS?): ${n.type}`);
    }
  }
  const hook = wf.nodes.find((n) => n.type === 'n8n-nodes-base.webhook');
  assert.strictEqual(hook.parameters.path, 'frontdesk-demo-postcall');
  assert.strictEqual(hook.parameters.options.rawBody, true);
  ok('exports keep no execution data, carry placeholder credentials only, and use only allowlisted node types (no CRM, HTTP or SMS)');

  console.log(`\nAll ${passed} checks passed.`);
})().catch((e) => { console.error(e); process.exit(1); });
