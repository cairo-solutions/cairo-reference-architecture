// Runs the option B relay Code node outside n8n with stubbed globals, then feeds
// what it sends into the forwarder's own signature check.
// Usage: node workflows/phone-postcall-forwarder/tests/relay.test.js
// All values below are test fixtures. None is a real secret, agent, number, URL or caller.
const assert = require('node:assert');
const crypto = require('node:crypto');
const path = require('node:path');

const dir = path.join(__dirname, '..');
const snippet = require(path.join(dir, 'relay', 'relay-node.json'));
const wf = require(path.join(dir, 'workflow.json'));
const phoneSample = require(path.join(dir, 'samples', 'phone-post-call-transcription.json'));
const failureSample = require(path.join(dir, 'samples', 'phone-call-initiation-failure.json'));
const webSample = require(path.join(dir, 'samples', 'web-post-call-transcription.json'));

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const relayCode = snippet.nodes[0].parameters.jsCode;
const verifyCode = wf.nodes.find((n) => n.name === 'Verify Signature and Select').parameters.jsCode;

const TEST_SECRET = 'test-webhook-secret-not-real';
const TEST_AGENT = 'agent_test_placeholder';
const ENV = {
  PHONE_RELAY_ENABLED: 'true',
  PHONE_RELAY_URL: 'http://127.0.0.1:5678/webhook/phone-postcall-forward',
  PHONE_FORWARD_AGENT_ID: TEST_AGENT,
};
const FORWARDER_ENV = {
  PHONE_FORWARD_WEBHOOK_SECRET: TEST_SECRET,
  PHONE_FORWARD_AGENT_ID: TEST_AGENT,
  PHONE_FORWARD_ENABLED: 'true',
};

const elevenSign = (body, t = Math.floor(Date.now() / 1000), secret = TEST_SECRET) =>
  `t=${t},v0=` + crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');

// respond: function(options) -> response, or throws. Returns { out, calls }.
const runRelay = async ({ headers, rawBody, env = ENV, respond = () => ({ statusCode: 200 }) }) => {
  const calls = [];
  const ctx = {
    helpers: {
      getBinaryDataBuffer: async () => {
        if (rawBody === undefined) throw new Error('no binary');
        return Buffer.from(rawBody, 'utf8');
      },
      httpRequest: async (options) => {
        calls.push(options);
        return respond(options);
      },
    },
  };
  const fn = new AsyncFunction('$input', '$env', 'require', relayCode);
  const r = await fn.call(ctx, { first: () => ({ json: { headers } }) }, env, require);
  return { out: r[0].json, calls };
};

const runForwarderVerify = async (headers, rawBody) => {
  const fn = new AsyncFunction('$input', '$env', 'require', verifyCode);
  const ctx = { helpers: { getBinaryDataBuffer: async () => Buffer.from(rawBody, 'utf8') } };
  const r = await fn.call(ctx, { first: () => ({ json: { headers } }) }, FORWARDER_ENV, require);
  return r[0].json;
};

(async () => {
  let passed = 0;
  const ok = (msg) => { passed += 1; console.log('  ok', passed, '-', msg); };
  const phone = JSON.stringify(phoneSample);
  const failure = JSON.stringify(failureSample);
  const web = JSON.stringify(webSample);
  const signed = (body) => ({ 'elevenlabs-signature': elevenSign(body) });

  console.log('Phone post-call forwarder: option B relay');

  // Snippet hygiene
  assert.strictEqual(snippet.nodes.length, 1);
  assert.strictEqual(snippet.nodes[0].type, 'n8n-nodes-base.code');
  const text = JSON.stringify(snippet);
  assert.ok(!/agent_[0-9a-z]{16,}/.test(text), 'no real agent ID');
  assert.ok(!/https?:\/\/(?!localhost|127\.0\.0\.1)[a-z0-9.-]+\.[a-z]{2,}/i.test(text), 'no external host');
  assert.ok(!/\+1\d{10}/.test(text), 'no phone number');
  ok('snippet is one Code node with no hosts, agent IDs or numbers in it');

  // Switch and configuration
  let r = await runRelay({ headers: signed(phone), rawBody: phone, env: { ...ENV, PHONE_RELAY_ENABLED: 'TRUE' } });
  assert.deepStrictEqual([r.out.relayed, r.out.reason, r.calls.length], [false, 'relay_disabled', 0]);
  ok('relays nothing unless PHONE_RELAY_ENABLED is exactly "true"');

  r = await runRelay({ headers: signed(phone), rawBody: phone, env: { ...ENV, PHONE_RELAY_URL: '' } });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['relay_not_configured', 0]);
  r = await runRelay({ headers: signed(phone), rawBody: phone, env: { ...ENV, PHONE_FORWARD_AGENT_ID: '' } });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['relay_not_configured', 0]);
  ok('missing URL or agent ID: no request, no throw');

  for (const bad of ['not a url', 'http://forwarder.example.invalid/webhook/x', 'https://user:pw@forwarder.example.invalid/x', 'ftp://127.0.0.1/x']) {
    r = await runRelay({ headers: signed(phone), rawBody: phone, env: { ...ENV, PHONE_RELAY_URL: bad } });
    assert.strictEqual(r.out.relayed, false);
    assert.ok(['relay_url_invalid', 'relay_url_refused'].includes(r.out.reason), bad);
    assert.strictEqual(r.calls.length, 0);
  }
  ok('refuses plain http to other hosts, embedded credentials and other schemes');

  r = await runRelay({ headers: signed(phone), rawBody: phone, env: { ...ENV, PHONE_RELAY_URL: 'https://forwarder.example.invalid/webhook/phone-postcall-forward' } });
  assert.strictEqual(r.out.relayed, true);
  ok('accepts https to another host');

  // Inputs
  r = await runRelay({ headers: {}, rawBody: phone });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['missing_signature', 0]);
  r = await runRelay({ headers: signed(phone), rawBody: undefined });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['missing_body', 0]);
  r = await runRelay({ headers: signed('{'), rawBody: '{' });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['malformed_json', 0]);
  ok('missing signature, missing body, malformed JSON: no request, no throw');

  // Selection
  r = await runRelay({ headers: signed(web), rawBody: web });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['not_phone_call', 0]);
  const other = JSON.stringify({ ...phoneSample, data: { ...phoneSample.data, agent_id: 'agent_someone_else' } });
  r = await runRelay({ headers: signed(other), rawBody: other });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['other_agent', 0]);
  const audio = JSON.stringify({ type: 'post_call_audio', data: { agent_id: TEST_AGENT } });
  r = await runRelay({ headers: signed(audio), rawBody: audio });
  assert.deepStrictEqual([r.out.reason, r.calls.length], ['unsupported_event', 0]);
  ok('web conversations, other agents and other event types are not relayed');

  // The request itself
  const sig = elevenSign(phone);
  r = await runRelay({ headers: { 'elevenlabs-signature': sig }, rawBody: phone });
  assert.strictEqual(r.calls.length, 1);
  const call = r.calls[0];
  assert.strictEqual(call.method, 'POST');
  assert.strictEqual(call.url, ENV.PHONE_RELAY_URL);
  assert.strictEqual(call.body, phone);
  assert.strictEqual(call.json, false);
  assert.strictEqual(call.headers['ElevenLabs-Signature'], sig);
  assert.strictEqual(call.disableFollowRedirect, true);
  assert.ok(call.timeout > 0 && call.timeout <= 5000);
  assert.strictEqual(call.ignoreHttpStatusErrors, true);
  assert.deepStrictEqual(r.out, { relayed: true, reason: 'relayed', status: 200 });
  ok('phone call: exact bytes and original signature sent once, no redirects, 5 s timeout');

  r = await runRelay({ headers: signed(failure), rawBody: failure });
  assert.strictEqual(r.out.relayed, true);
  ok('failed phone call (call_initiation_failure) is relayed');

  // Forwarder answers and network faults never throw
  r = await runRelay({ headers: signed(phone), rawBody: phone, respond: () => ({ statusCode: 401 }) });
  assert.deepStrictEqual(r.out, { relayed: false, reason: 'forwarder_refused', status: 401 });
  r = await runRelay({ headers: signed(phone), rawBody: phone, respond: () => { throw new Error('ECONNREFUSED'); } });
  assert.deepStrictEqual(r.out, { relayed: false, reason: 'relay_failed', status: null });
  assert.ok(!JSON.stringify(r.out).includes('ECONNREFUSED'));
  ok('forwarder refusal and network failure are reported, not thrown');

  // End to end with the forwarder's own check
  for (const body of [phone, failure]) {
    r = await runRelay({ headers: signed(body), rawBody: body });
    const sent = r.calls[0];
    const lower = Object.fromEntries(Object.entries(sent.headers).map(([k, v]) => [k.toLowerCase(), v]));
    const v = await runForwarderVerify(lower, sent.body);
    assert.deepStrictEqual([v.valid, v.forward, v.rawBody], [true, true, body]);
  }
  ok("what the relay sends passes the forwarder's ElevenLabs signature check and is selected for forwarding");

  const tampered = (await runRelay({ headers: signed(phone), rawBody: phone })).calls[0];
  const v = await runForwarderVerify({ 'elevenlabs-signature': tampered.headers['ElevenLabs-Signature'] }, tampered.body.replace('}', ' }'));
  assert.deepStrictEqual([v.valid, v.reason], [false, 'bad_signature']);
  ok('a changed byte after the relay is rejected by the forwarder');

  console.log(`\n${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
