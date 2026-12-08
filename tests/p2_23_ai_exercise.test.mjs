// tests/p2_23_ai_exercise.test.mjs — P2-23/P2-24 describe a move, the app makes the entry.
// Owner, 2026-12-08: "describe a custom or improvised exercise ... real name ... or
// generate a name ... instructions and a generated image"; then "I want everyone to
// have access to it. No one will buy a key": the app calls its own server, which
// holds the owner's OpenRouter key. Every picture is checked, a wrong one redrawn.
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

function serverFetch(calls, { draw = 'fail', describe = 200 } = {}) {
  return async (url, opts = {}) => {
    const body = JSON.parse(opts.body);
    calls.push({ url: String(url), body });
    const reply = (status, data) => ({ ok: status === 200, status, json: async () => data });
    if (body.step === 'describe') {
      if (describe !== 200) return reply(describe, { error: 'You made a lot of exercises in the last hour. Try again in about 20 min.' });
      return reply(200, { ok: true, content: '```json\n' + JSON.stringify(ANSWER) + '\n```' });
    }
    if (body.step === 'draw') return draw === 'fail' ? reply(502, { error: 'No picture came back.' }) : reply(200, { ok: true, image: PIC });
    return reply(200, { ok: true, content: '{"ok": true, "problem": ""}' });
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
    assert.equal(api.aiExSanitize({ name: '' }), null, 'not an exercise');
    assert.equal(api.aiExParseJson('no json'), null);
  });
});

describe('P2-24 everyone can use it: no key in the app', () => {
  it('calls only the app server, never OpenRouter, and keeps no key', async () => {
    const calls = [];
    const store = new Map([['plz_openrouter_key', 'sk-or-old']]);
    const app = createApp({ store, fetch: serverFetch(calls), navigator: { onLine: true } });
    const api = app.api;
    api.openCustomExModal();
    assert.ok(!store.has('plz_openrouter_key'), 'an old personal key is removed');
    app.el('aiExDesc').value = 'I hold a backpack at my chest and squat with heels on books';
    await api.aiExGenerate();
    assert.ok(calls.length >= 2 && calls.every((c) => c.url === '/api/ai-exercise'), 'only the app server');
    const d = calls[0].body;
    assert.equal(d.step, 'describe');
    assert.ok(d.gear.includes('Bodyweight only'));
    assert.ok(d.names.includes('Bench Press (Barbell)'), 'catalogue names for the same-as check');
    assert.ok(!JSON.stringify(d).includes('history'), 'no workout history');
    assert.equal(calls[1].body.step, 'draw');
    assert.equal(app.el('newExName').value, ANSWER.name);
    assert.equal(app.el('newExMuscle').value, 'Quads');
    assert.ok(api.aiExDraft.picError, 'no picture came back: the steps are still kept');
    api.aiExDraft.pic = PIC;
    assert.equal(api.saveCustomExercise(), true);
    const ex = api.state.exercises[0];
    assert.equal(ex.howto.move, ANSWER.move);
    assert.equal(ex.pic, PIC);
    assert.ok(api.exerciseHowtoHtml(ex).includes('How to do it'));
    assert.ok(api.exercisePictureHtml(ex).includes(PIC));
  });

  it('shows the server limit message', async () => {
    const calls = [];
    const app = createApp({ fetch: serverFetch(calls, { describe: 429 }), navigator: { onLine: true } });
    app.api.openCustomExModal();
    app.el('aiExDesc').value = 'a squat with a towel';
    await app.api.aiExGenerate();
    assert.ok(/Try again in about 20 min/.test(app.el('aiExStatus').textContent));
  });
});

describe('P2-23 owner rule: every picture is checked', () => {
  it('reads ok or the problem; an unreadable check never passes', async () => {
    const replies = ['{"ok": false, "problem": "head below the bars"}', '{"ok": true}', 'garbage'];
    const sent = [];
    const fetch = async (url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({ ok: true, content: replies.shift() }) }; };
    const api = createApp({ fetch }).api;
    const d = { name: 'L-Sit to Handstand', start: 'L-sit', end: 'handstand', howto: { setup: 'a', move: 'b', avoid: 'c' }, pic: PIC };
    const first = await api.aiExCheckPicture(d);
    assert.equal(first.ok, false);
    assert.equal(first.problem, 'head below the bars');
    assert.equal(sent[0].step, 'check');
    assert.equal(sent[0].pic, PIC, 'the picture itself is checked');
    assert.equal((await api.aiExCheckPicture(d)).ok, true);
    assert.equal((await api.aiExCheckPicture(d)).ok, false);
    assert.equal(api.AI_EX_PIC_TRIES, 3);
  });
});

describe('P2-23 a photo or video of the move', () => {
  it('sends the frames with the description', async () => {
    const calls = [];
    const app = createApp({ fetch: serverFetch(calls), navigator: { onLine: true } });
    const api = app.api;
    api.openCustomExModal();
    api.setAiExMedia(['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB']);
    app.el('aiExDesc').value = '';
    await api.aiExGenerate();
    assert.equal(calls[0].body.media.length, 2, 'a photo or video alone is enough');
  });
});

describe('P2-23 saved data stays safe', () => {
  it('normalisation keeps a valid how-to and picture on custom exercises only', () => {
    const api = createApp().api;
    const custom = { id: 'ex_1', name: 'Towel Row', custom: true, howto: { setup: 'a', move: 'b', avoid: 'c' }, pic: PIC };
    api.normalizeExerciseRecord(custom);
    assert.equal(custom.pic, PIC);
    const bad = { id: 'ex_2', name: 'X', custom: true, howto: { setup: 'a' }, pic: 'javascript:alert(1)' };
    api.normalizeExerciseRecord(bad);
    assert.ok(!('pic' in bad) && !('howto' in bad));
    const builtin = { id: 'ex1', name: 'Bench Press (Barbell)', pic: PIC, howto: { setup: 'a', move: 'b', avoid: 'c' } };
    api.normalizeExerciseRecord(builtin);
    assert.ok(!('pic' in builtin) && !('howto' in builtin), 'built-ins keep their own picture and steps');
    assert.equal(api.isCustomPic('data:image/svg+xml;base64,AAAA'), false);
  });
});

describe('P2-23 a picture that finishes after Save still reaches the exercise', () => {
  it('Save during drawing remembers the exercise; the late picture is put on it', () => {
    const app = createApp({ fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
    const api = app.api;
    api.openCustomExModal();
    app.el('newExName').value = 'Wall Ball Chest Pass';
    const d = api.aiExSanitize(ANSWER);
    // the draft exists, the picture is still being drawn (no pic yet)
    api.setAiExDraftForTest(d);
    assert.equal(api.saveCustomExercise(), true);
    const ex = api.state.exercises[0];
    assert.ok(!ex.pic, 'saved without a picture for now');
    assert.equal(d.savedId, ex.id, 'the draft remembers the saved exercise');
    d.pic = PIC; // the picture finishes and passes the check
    assert.equal(api.aiExPutLatePicture(d), true);
    assert.equal(api.state.exercises[0].pic, PIC);
  });

  it('a custom exercise with steps but no picture offers Make picture in its detail sheet', () => {
    const app = createApp();
    const api = app.api;
    api.state.exercises.unshift({ id: 'ex_77', name: 'Wall Ball', equipment: 'Other', muscle: 'Full body', primary: 'Full body', secondary: [], type: 'weight_reps', custom: true, fav: false, hidden: false, howto: { setup: 'a', move: 'b', avoid: 'c' } });
    api.openExerciseDetail('ex_77');
    assert.ok(app.el('exDetailBody').innerHTML.includes('Make picture'));
    api.state.exercises[0].pic = PIC;
    api.openExerciseDetail('ex_77');
    assert.ok(!app.el('exDetailBody').innerHTML.includes('Make picture'));
  });
});

describe('P2-23 describe it again when editing ("this is not what I meant")', () => {
  it('the box shows in Edit and the new name, steps replace the old; the old picture goes', async () => {
    const calls = [];
    const app = createApp({ fetch: serverFetch(calls), navigator: { onLine: true } });
    const api = app.api;
    api.state.exercises.unshift({ id: 'ex_mb', name: 'Medicine Ball Wall Chest Pass', equipment: 'Other', muscle: 'Full body', primary: 'Full body', secondary: [], type: 'weight_reps', custom: true, fav: false, hidden: false, howto: { setup: 'old', move: 'old', avoid: 'old' }, pic: PIC });
    api.openCustomExModal('ex_mb');
    assert.notEqual(app.el('aiExBox').style.display, 'none', 'box visible when editing');
    assert.ok(/Describe it again/.test(app.el('aiExTitle').textContent));
    app.el('aiExDesc').value = 'squat with a medicine ball and throw it up to the top of the wall, catch, squat again';
    await api.aiExGenerate();
    assert.equal(api.saveCustomExercise(), true);
    const ex = api.state.exercises.find((e) => e.id === 'ex_mb');
    assert.equal(ex.name, ANSWER.name);
    assert.equal(ex.howto.move, ANSWER.move);
    assert.ok(!ex.pic, 'the old picture of the old move is removed (a new one is added when ready)');
  });
});

describe('P2-23 Edit sends the context', () => {
  it('the app sends the current exercise, its picture and the correction', async () => {
    const calls = [];
    const app = createApp({ fetch: serverFetch(calls), navigator: { onLine: true } });
    const api = app.api;
    api.state.exercises.unshift({ id: 'ex_wb', name: 'Medicine Ball Wall Chest Pass', equipment: 'Other', muscle: 'Full body', primary: 'Full body', secondary: ['Chest'], type: 'weight_reps', custom: true, fav: false, hidden: false, howto: { setup: 'old setup', move: 'old move', avoid: 'old avoid' }, pic: PIC });
    api.openCustomExModal('ex_wb');
    app.el('aiExDesc').value = 'he throws a bigger ball to the top of the wall';
    await api.aiExGenerate();
    const d = calls[0].body;
    assert.equal(d.current.name, 'Medicine Ball Wall Chest Pass');
    assert.equal(d.current.move, 'old move');
    assert.equal(d.currentPic, PIC);
    const draw = calls.find((c) => c.body.step === 'draw').body;
    assert.equal(draw.prev, PIC, 'the old picture goes to the drawing step');
    assert.ok(/bigger ball/.test(draw.correction));
  });
});
