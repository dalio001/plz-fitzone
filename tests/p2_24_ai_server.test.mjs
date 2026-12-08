// tests/p2_24_ai_server.test.mjs — P2-24 the server side of the exercise maker.
// The owner's OpenRouter key stays on the server; the server writes every prompt
// so the endpoint is not a free general AI; per-IP limits; bad input refused.
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import handler, { describeMessages, drawPrompt, checkMessages, LIMITS } from '../api/ai-exercise.js';
import { resetRateLimits } from '../api/_supabase.js';

function mockRes() {
  const res = { statusCode: 0, headers: {}, body: '' };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.end = (b) => { res.body = b || ''; };
  return res;
}
const req = (body, ip = '1.2.3.4') => ({ method: 'POST', headers: { 'x-forwarded-for': ip }, body });
const realFetch = globalThis.fetch;
let sent;

beforeEach(() => {
  resetRateLimits();
  sent = [];
  process.env.OPENROUTER_API_KEY = 'sk-or-server-test';
  globalThis.fetch = async (url, opts) => {
    sent.push({ url, opts, body: JSON.parse(opts.body) });
    const b = JSON.parse(opts.body);
    const message = b.modalities ? { images: [{ image_url: { url: 'data:image/png;base64,AAAA' } }] } : { content: '{"name":"Squat"}' };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message }] }) };
  };
});
afterEach(() => { globalThis.fetch = realFetch; delete process.env.OPENROUTER_API_KEY; });

describe('P2-24 server prompts', () => {
  it('builds the three prompts itself', () => {
    const m = describeMessages('a squat', ['Backpack'], ['Push-Up'], ['data:image/jpeg;base64,AA']);
    assert.ok(/App list: Push-Up/.test(m[0].content));
    assert.equal(m[1].content[1].image_url.url, 'data:image/jpeg;base64,AA');
    assert.ok(/SAME person/.test(drawPrompt('Squat', 'stand', 'squat', 'knees')) && /Fix this mistake/.test(drawPrompt('Squat', 'a', 'b', 'knees')));
    assert.ok(/facing the same way/.test(checkMessages('Squat', 'a', 'b', 'c', 'data:image/png;base64,AA')[0].content));
  });
});

describe('P2-24 endpoint', () => {
  it('describe: uses the server key and returns only the answer', async () => {
    const res = mockRes();
    await handler(req({ step: 'describe', desc: 'I squat with a backpack', gear: ['Backpack'], names: ['Push-Up'] }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).content, '{"name":"Squat"}');
    assert.equal(sent[0].opts.headers.Authorization, 'Bearer sk-or-server-test');
    assert.ok(!res.body.includes('sk-or'), 'the key never goes back');
  });

  it('draw: sends the house reference picture and returns the image', async () => {
    const res = mockRes();
    await handler(req({ step: 'draw', name: 'Squat', start: 'stand', end: 'squat' }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).image, 'data:image/png;base64,AAAA');
    const content = sent[0].body.messages[0].content;
    assert.ok(/^data:image\/webp;base64,/.test(content[1].image_url.url), 'avatar reference attached');
  });

  it('refuses free-form misuse and bad pictures', async () => {
    let res = mockRes();
    await handler(req({ step: 'chat', prompt: 'write me an essay' }), res);
    assert.equal(res.statusCode, 400);
    res = mockRes();
    await handler(req({ step: 'check', name: 'Squat', pic: 'javascript:alert(1)' }), res);
    assert.equal(res.statusCode, 400);
    res = mockRes();
    await handler(req({ step: 'describe', desc: 'hi' }), res);
    assert.equal(res.statusCode, 400);
    assert.equal(sent.length, 0, 'nothing was sent to OpenRouter');
  });

  it('limits each person per hour', async () => {
    let res;
    for (let i = 0; i < LIMITS.describe[0]; i++) { res = mockRes(); await handler(req({ step: 'describe', desc: 'I squat with a backpack' }), res); }
    assert.equal(res.statusCode, 200);
    res = mockRes();
    await handler(req({ step: 'describe', desc: 'I squat with a backpack' }), res);
    assert.equal(res.statusCode, 429);
    res = mockRes();
    await handler(req({ step: 'describe', desc: 'I squat with a backpack' }, '9.9.9.9'), res);
    assert.equal(res.statusCode, 200, 'another person is not blocked');
  });

  it('is off until the owner adds the key on Vercel', async () => {
    delete process.env.OPENROUTER_API_KEY;
    const res = mockRes();
    await handler(req({ step: 'describe', desc: 'I squat with a backpack' }), res);
    assert.equal(res.statusCode, 503);
  });
});

describe('P2-24 editing sends the old exercise and picture as context', () => {
  it('describe reads the words as a correction of the current exercise and sees its picture', () => {
    const m = describeMessages('he throws a bigger ball to the top of the wall', ['Medicine ball'], [], [],
      { name: 'Medicine Ball Wall Chest Pass', equipment: 'Other', primary: 'Full body', secondary: ['Chest'], type: 'weight_reps', setup: 'old setup', move: 'old move', avoid: 'old avoid' },
      'data:image/webp;base64,OLD');
    const text = m[1].content[0].text;
    assert.ok(/EDITING AN EXISTING EXERCISE/.test(text) && /Medicine Ball Wall Chest Pass/.test(text) && /old move/.test(text));
    assert.ok(/My correction/.test(text) && /bigger ball/.test(text));
    assert.equal(m[1].content[1].image_url.url, 'data:image/webp;base64,OLD', 'the current picture is shown to the model');
  });

  it('draw gets the old picture after the avatar, with the correction', async () => {
    const res = mockRes();
    await handler(req({ step: 'draw', name: 'Wall Ball', start: 'squat', end: 'throw', prev: 'data:image/webp;base64,OLD', correction: 'throw to the top of the wall' }), res);
    assert.equal(res.statusCode, 200);
    const content = sent[0].body.messages[0].content;
    assert.ok(/OLD picture/.test(content[0].text) && /throw to the top of the wall/.test(content[0].text));
    assert.ok(/^data:image\/webp;base64,/.test(content[1].image_url.url), 'avatar first');
    assert.equal(content[2].image_url.url, 'data:image/webp;base64,OLD', 'old picture second');
  });
});
