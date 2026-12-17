// Runs the forwarder's Code-node logic outside n8n with stubbed globals.
// Usage: node workflows/phone-postcall-forwarder/tests/code-nodes.test.js
// All values below are test fixtures. None is a real secret, agent, number, or caller.
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');

const wf = require(path.join(__dirname, '..', 'workflow.json'));
const phoneSample = require(path.join(__dirname, '..', 'samples', 'phone-post-call-transcription.json'));
const failureSample = require(path.join(__dirname, '..', 'samples', 'phone-call-initiation-failure.json'));
const webSample = require(path.join(__dirname, '..', 'samples', 'web-post-call-transcription.json'));

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;

const TEST_SECRET = 'test-webhook-secret-not-real';
const TEST_APP_SECRET = 'test-app-secret-not-real';
const TEST_AGENT = 'agent_test_placeholder';
const ENV = {
  PHONE_FORWARD_WEBHOOK_SECRET: TEST_SECRET,
  PHONE_FORWARD_AGENT_ID: TEST_AGENT,
  PHONE_FORWARD_ENABLED: 'true',
  PHONE_FORWARD_APP_SECRET: TEST_APP_SECRET,
  PHONE_FORWARD_TARGET_URL: 'https://textback.example.invalid/api/mira/post-call',
};

const runVerify = (headers, rawBody, env = ENV) => {
  const fn = new AsyncFunction('$input', '$env', 'require', code('Verify Signature and Select'));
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

const runSync = (name, json, env = ENV) =>
  new Function('$input', '$env', 'require', code(name))({ first: () => ({ json }) }, env, require)[0].json;

const elevenSign = (body, t = Math.floor(Date.now() / 1000), secret = TEST_SECRET) =>
  `t=${t},v0=` + crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

// Same check the text-back service applies to X-Mira-Signature (t=<s>,v1=<hex>, 5-minute window).
const serviceAccepts = (header, rawBody, secret = TEST_APP_SECRET, nowMs = Date.now()) => {
  const parts = Object.fromEntries(header.split(',').map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]));
  const t = Number.parseInt(parts.t, 10);
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/.test(parts.v1 || '')) return false;
  if (Math.abs(nowMs / 1000 - t) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
};

(async () => {
  let passed = 0;
  const ok = (msg) => { passed += 1; console.log('  ok', passed, '-', msg); };
  const phone = JSON.stringify(phoneSample);
  const failure = JSON.stringify(failureSample);
  const web = JSON.stringify(webSample);

  // --- Inbound signature ---------------------------------------------------
  let r = await runVerify({ 'elevenlabs-signature': elevenSign(phone) }, phone);
  assert.deepStrictEqual(r, { valid: true, forward: true, reason: 'forward', rawBody: phone });
  ok('signed phone transcription for the configured agent is forwarded byte for byte');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(failure) }, failure);
  assert.strictEqual(r.forward, true);
  ok('signed call_initiation_failure for a Twilio call is forwarded');

  r = await runVerify({}, phone);
  assert.deepStrictEqual(r, { valid: false, forward: false, reason: 'missing_signature' });
  ok('unsigned request is rejected');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(phone, undefined, 'wrong-secret') }, phone);
  assert.strictEqual(r.reason, 'bad_signature');
  ok('wrong secret is rejected');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(phone) }, phone.replace('0142', '0199'));
  assert.strictEqual(r.reason, 'bad_signature');
  ok('tampered body is rejected');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(phone, Math.floor(Date.now() / 1000) - 3600) }, phone);
  assert.strictEqual(r.reason, 'stale_timestamp');
  ok('stale timestamp is rejected');

  r = await runVerify({ 'elevenlabs-signature': 't=abc,v0=xyz' }, phone);
  assert.strictEqual(r.reason, 'malformed_signature');
  ok('malformed signature header is rejected');

  r = await runVerify({ 'elevenlabs-signature': elevenSign('') }, undefined);
  assert.strictEqual(r.reason, 'missing_body');
  ok('missing body is rejected');

  r = await runVerify({ 'elevenlabs-signature': elevenSign('not json') }, 'not json');
  assert.strictEqual(r.reason, 'malformed_json');
  ok('signed but non-JSON body is rejected');

  // --- Selection -----------------------------------------------------------
  r = await runVerify({ 'elevenlabs-signature': elevenSign(phone) }, phone, { ...ENV, PHONE_FORWARD_ENABLED: undefined });
  assert.deepStrictEqual(r, { valid: true, forward: false, reason: 'forwarding_disabled' });
  ok('forwarding is off unless PHONE_FORWARD_ENABLED is exactly "true"');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(phone) }, phone, { ...ENV, PHONE_FORWARD_ENABLED: 'TRUE' });
  assert.strictEqual(r.reason, 'forwarding_disabled');
  ok('any other value of the switch also keeps forwarding off');

  const other = JSON.stringify({ ...phoneSample, data: { ...phoneSample.data, agent_id: 'agent_other' } });
  r = await runVerify({ 'elevenlabs-signature': elevenSign(other) }, other);
  assert.deepStrictEqual(r, { valid: true, forward: false, reason: 'other_agent' });
  ok('events from other agents are not forwarded');

  r = await runVerify({ 'elevenlabs-signature': elevenSign(web) }, web);
  assert.strictEqual(r.reason, 'not_phone_call');
  ok('web conversations are not forwarded');

  const audio = JSON.stringify({ ...phoneSample, type: 'post_call_audio' });
  r = await runVerify({ 'elevenlabs-signature': elevenSign(audio) }, audio);
  assert.strictEqual(r.reason, 'unsupported_event');
  ok('audio and other event types are not forwarded');

  const nonTwilioFailure = JSON.stringify({ ...failureSample, data: { ...failureSample.data, metadata: { type: 'sip_trunking' } } });
  r = await runVerify({ 'elevenlabs-signature': elevenSign(nonTwilioFailure) }, nonTwilioFailure);
  assert.strictEqual(r.reason, 'not_phone_call');
  ok('initiation failures that are not Twilio calls are not forwarded');

  await assert.rejects(runVerify({ 'elevenlabs-signature': elevenSign(phone) }, phone, { ...ENV, PHONE_FORWARD_AGENT_ID: '' }), /not configured/);
  await assert.rejects(runVerify({}, phone, { ...ENV, PHONE_FORWARD_WEBHOOK_SECRET: undefined }), /not configured/);
  ok('missing webhook secret or agent ID fails closed with an error');

  // --- Outbound signature --------------------------------------------------
  const signed = runSync('Sign for Text-back Service', { rawBody: phone });
  assert.strictEqual(signed.rawBody, phone);
  assert.strictEqual(signed.url, ENV.PHONE_FORWARD_TARGET_URL);
  assert.ok(serviceAccepts(signed.signature, phone));
  ok("outbound signature passes the text-back service's check");

  assert.ok(!serviceAccepts(signed.signature, phone, 'some-other-secret'));
  assert.ok(!serviceAccepts(signed.signature, phone.replace('0142', '0199')));
  assert.ok(!serviceAccepts(signed.signature, phone, TEST_APP_SECRET, Date.now() + 10 * 60 * 1000));
  ok('the service would refuse the same signature with another secret, another body, or after 5 minutes');

  for (const bad of ['http://textback.example.invalid/x', 'https://user:pw@textback.example.invalid/x', 'not a url', '']) {
    assert.throws(() => runSync('Sign for Text-back Service', { rawBody: phone }, { ...ENV, PHONE_FORWARD_TARGET_URL: bad }), /not configured/);
  }
  assert.throws(() => runSync('Sign for Text-back Service', { rawBody: phone }, { ...ENV, PHONE_FORWARD_APP_SECRET: '' }), /not configured/);
  ok('target must be https with no credentials, and the app secret must be set');

  // --- Service response ----------------------------------------------------
  assert.deepStrictEqual(runSync('Check Service Response', { statusCode: 200, body: { missed: false } }), { forwarded: true, status: 200 });
  assert.deepStrictEqual(runSync('Check Service Response', { statusCode: 201 }), { forwarded: true, status: 201 });
  ok('200 and 201 from the service count as delivered');

  for (const status of [400, 401, 404, 500, 502, undefined]) {
    assert.throws(() => runSync('Check Service Response', { statusCode: status, body: { caller: '+19165550142' } }), (e) => {
      assert.ok(!e.message.includes('555'));
      return /Text-back service answered HTTP/.test(e.message);
    });
  }
  ok('any other answer fails the run for the error alert, without copying the response body');

  // --- Export hygiene ------------------------------------------------------
  assert.strictEqual(wf.settings.saveDataSuccessExecution, 'none');
  assert.strictEqual(wf.settings.saveDataErrorExecution, 'none');
  assert.strictEqual(wf.settings.saveManualExecutions, false);
  assert.strictEqual(wf.settings.errorWorkflow, 'REPLACE_WITH_ERROR_WORKFLOW_ID');
  assert.deepStrictEqual(wf.pinData, {});
  const allowed = new Set(['n8n-nodes-base.webhook', 'n8n-nodes-base.code', 'n8n-nodes-base.if', 'n8n-nodes-base.respondToWebhook', 'n8n-nodes-base.httpRequest']);
  for (const n of wf.nodes) {
    assert.ok(allowed.has(n.type), `unexpected node type ${n.type}`);
    assert.ok(!n.credentials, `node ${n.name} carries credentials`);
  }
  assert.strictEqual(wf.nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest').length, 1);
  const http = wf.nodes.find((n) => n.type === 'n8n-nodes-base.httpRequest');
  assert.strictEqual(http.parameters.url, '={{ $json.url }}');
  assert.strictEqual(http.parameters.options.redirect.redirect.followRedirects, false);
  const text = JSON.stringify(wf);
  assert.ok(!/https?:\/\/(?!docs\.)/.test(text.replace(/\$json\.url/g, '')), 'a URL is hard-coded in the export');
  assert.ok(!/\+1\d{10}/.test(text), 'a phone number is hard-coded in the export');
  ok('export keeps no execution data or credentials, has one HTTP request to the configured https target, and hard-codes no URL or number');

  console.log(`\nAll ${passed} checks passed.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
