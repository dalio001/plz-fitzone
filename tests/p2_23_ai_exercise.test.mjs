// tests/p2_23_ai_exercise.test.mjs — P2-23 describe a move, the app makes the entry.
// Owner, 2026-12-08: "describe a custom or improvised exercise using my available
// equipment ... real name ... or generate a name ... description/instructions and a
// generated image, powered by a user-supplied OpenRouter API key".
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './harness.mjs';

const PIC = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const ANSWER = {
  known: true, name: 'Backpack Heel-Elevated Goblet Squat', same_as: '', equipment: 'Other', primary: 'Quads',
  secondary: ['Glutes', 'Nonsense', 'Quads'], type: 'weight_reps',
  setup: 'Hold a loaded backpack at the chest, heels on two books.', move: 'Squat down with the knees forward, then stand up.',
  avoid: 'Letting the heels slide off the books.', image_start: 'standing with a backpack at the chest', image_end: 'deep squat'
};

function fakeFetch(calls, { imageOk = false, textStatus = 200 } = {}) {
  return async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (String(url).startsWith('./assets/')) return { ok: false, status: 404, blob: async () => { throw new Error('x'); } };
    const body = JSON.parse(opts.body);
    if (body.modalities) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: imageOk ? { images: [{ image_url: { url: PIC } }] } : { content: 'sorry' } }] }) };
    }
    if (textStatus !== 200) return { ok: false, status: textStatus, json: async () => ({ error: { message: 'bad key' } }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '```json\n' + JSON.stringify(ANSWER) + '\n```' } }] }) };
  };
}

describe('P2-23 reading the model answer', () => {
  it('keeps only known values', () => {
    const api = createApp().api;
    const d = api.aiExSanitize(api.aiExParseJson('Here: ' + JSON.stringify(ANSWER)));
    assert.equal(d.name, ANSWER.name);
    assert.deepEqual([...d.secondary], ['Glutes']);
    assert.equal(d.type, 'weight_reps');
    assert.equal(api.aiExSanitize({ ...ANSWER, equipment: 'Spaceship', type: 'x', primary: 'Toes' }).equipment, 'Other');
    assert.equal(api.aiExSanitize({ ...ANSWER, setup: '' }), null, 'no how-to, no entry');
    assert.equal(api.aiExParseJson('no json'), null);
  });
});

describe('P2-23 the key stays on the phone', () => {
  it('is stored outside state and never in a backup', () => {
    const app = createApp();
    const api = app.api;
    app.el('aiExKey').value = 'sk-or-test-123';
    app.el('aiExTextModel').value = 'google/gemini-3.8-flash';
    app.el('aiExImageModel').value = 'bad model id with spaces';
    api.aiExSaveKeys();
    assert.equal(api.aiExGetKey(), 'sk-or-test-123');
    assert.equal(api.aiExGetModels().image, 'google/gemini-nano-banana-2.1', 'invalid model falls back');
    assert.equal(app.el('aiExKey').value, '', 'the field is cleared after saving');
    assert.ok(!JSON.stringify(api.state).includes('sk-or-test-123'));
    api.aiExForgetKey();
    assert.equal(api.aiExGetKey(), '');
  });
});

describe('P2-23 describe a move', () => {
  it('fills the form, keeps the steps and saves them with the picture', async () => {
    const calls = [];
    const app = createApp({ fetch: fakeFetch(calls), navigator: { onLine: true } });
    const api = app.api;
    api.openCustomExModal();
    app.el('aiExKey').value = 'sk-or-test-123';
    api.aiExSaveKeys();
    app.el('aiExDesc').value = 'I hold a backpack at my chest and squat with heels on books';
    await api.aiExGenerate();
    const text = calls.find((c) => c.url.includes('openrouter.ai') && !JSON.parse(c.opts.body).modalities);
    assert.ok(text, 'text model called');
    assert.equal(text.opts.headers.Authorization, 'Bearer sk-or-test-123');
    const sent = JSON.parse(text.opts.body);
    assert.ok(sent.messages[1].content.includes('Equipment I have: Bodyweight only'), 'the chosen equipment is sent');
    assert.ok(sent.messages[0].content.includes('Bench Press (Barbell)'), 'catalogue names sent for the same-as check');
    assert.ok(!text.opts.body.includes('history'), 'no workout history');
    const img = calls.find((c) => c.url.includes('openrouter.ai') && JSON.parse(c.opts.body).modalities);
    assert.ok(img && /SAME person/.test(JSON.parse(img.opts.body).messages[0].content[0].text), 'image prompt keeps the person and room');
    assert.equal(app.el('newExName').value, ANSWER.name);
    assert.equal(app.el('newExMuscle').value, 'Quads');
    assert.ok(api.aiExDraft.picError, 'no picture came back: the steps are still kept');
    api.aiExDraft.pic = PIC; // as if the retry worked
    assert.equal(api.saveCustomExercise(), true);
    const ex = api.state.exercises[0];
    assert.equal(ex.name, ANSWER.name);
    assert.equal(ex.howto.move, ANSWER.move);
    assert.equal(ex.pic, PIC);
    assert.ok(api.exerciseHowtoHtml(ex).includes('How to do it'));
    assert.ok(api.exercisePictureHtml(ex).includes(PIC));
  });

  it('asks for the key first and explains a refused key', async () => {
    const calls = [];
    const app = createApp({ fetch: fakeFetch(calls, { textStatus: 401 }), navigator: { onLine: true } });
    const api = app.api;
    api.openCustomExModal();
    app.el('aiExDesc').value = 'a squat with a towel';
    await api.aiExGenerate();
    assert.equal(calls.length, 0);
    assert.ok(/key first/.test(app.el('aiExStatus').textContent));
    app.el('aiExKey').value = 'sk-or-bad';
    api.aiExSaveKeys();
    await api.aiExGenerate();
    assert.ok(/refused/.test(app.el('aiExStatus').textContent));
  });
});

describe('P2-23 saved data stays safe', () => {
  it('normalisation keeps a valid how-to and picture on custom exercises only', () => {
    const api = createApp().api;
    const custom = { id: 'ex_1', name: 'Towel Row', custom: true, howto: { setup: 'a', move: 'b', avoid: 'c' }, pic: PIC };
    api.normalizeExerciseRecord(custom);
    assert.equal(custom.pic, PIC);
    assert.equal(custom.howto.move, 'b');
    const bad = { id: 'ex_2', name: 'X', custom: true, howto: { setup: 'a' }, pic: 'javascript:alert(1)' };
    api.normalizeExerciseRecord(bad);
    assert.ok(!('pic' in bad) && !('howto' in bad));
    const builtin = { id: 'ex1', name: 'Bench Press (Barbell)', pic: PIC, howto: { setup: 'a', move: 'b', avoid: 'c' } };
    api.normalizeExerciseRecord(builtin);
    assert.ok(!('pic' in builtin) && !('howto' in builtin), 'built-ins keep their own picture and steps');
    assert.equal(api.isCustomPic('data:image/svg+xml;base64,AAAA'), false);
  });
});

describe('P2-23 a photo or video of the move', () => {
  it('sends the frames as pictures with the text, and the text alone without them', () => {
    const api = createApp().api;
    const plain = api.aiExUserContent('a squat', ['Backpack']);
    assert.equal(typeof plain, 'string');
    api.setAiExMedia(['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB', 'data:image/jpeg;base64,CCCC', 'data:image/jpeg;base64,DDDD']);
    const parts = api.aiExUserContent('', ['Backpack']);
    assert.equal(parts.length, 5);
    assert.ok(/4 pictures are frames from a video/.test(parts[0].text));
    assert.equal(parts[1].image_url.url, 'data:image/jpeg;base64,AAAA');
    api.aiExClearMedia();
    assert.equal(typeof api.aiExUserContent('x', []), 'string');
  });
});

describe('P2-23 owner rule: every picture is checked, a wrong one is drawn again', () => {
  it('the check sends the picture with the move and reads ok or the problem', async () => {
    const replies = [{ ok: false, problem: 'head below the bars' }, { ok: true, problem: '' }, 'garbage'];
    const sent = [];
    const fetch = async (url, opts) => { sent.push(JSON.parse(opts.body)); const r = replies.shift(); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: typeof r === 'string' ? r : JSON.stringify(r) } }] }) }; };
    const app = createApp({ fetch });
    const api = app.api;
    app.el('aiExKey').value = 'sk-or-test';
    api.aiExSaveKeys();
    const d = { name: 'L-Sit to Handstand', start: 'L-sit', end: 'handstand', howto: { setup: 'a', move: 'b', avoid: 'c' }, pic: PIC };
    const first = await api.aiExCheckPicture(d);
    assert.equal(first.ok, false);
    assert.equal(first.problem, 'head below the bars');
    assert.equal(sent[0].messages[1].content[1].image_url.url, PIC, 'the picture itself is checked');
    assert.ok(/facing the same way/.test(sent[0].messages[0].content));
    assert.equal((await api.aiExCheckPicture(d)).ok, true);
    assert.equal((await api.aiExCheckPicture(d)).ok, false, 'an unreadable check never passes');
    assert.equal(api.AI_EX_PIC_TRIES, 3);
  });
});
