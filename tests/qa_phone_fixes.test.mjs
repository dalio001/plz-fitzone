// tests/qa_phone_fixes.test.mjs — fixes from the phone test sweep (2026-11-05).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, loadIndexHtml } from './harness.mjs';

describe('phone test sweep fixes', () => {
  it('typing a too-big weight never falls back to the shorter value it passed through', () => {
    const app = createApp();
    app.api.startEmptyWorkout();
    app.api.addExerciseToWorkout('ex2');
    ['2', '20', '200', '2000'].forEach((v) => app.api.updateSetVal(0, 0, 'weight', v));
    app.api.updateSetVal(0, 0, 'reps', '8');
    const s = app.api.activeWorkout.exercises[0].sets[0];
    assert.equal(s.weight, '', '2000 kg is not kept as 200');
    assert.equal(app.api.toggleSetDone(0, 0), false, 'cannot be ticked');
    assert.ok(!/Enter weight/.test(app.api.setInputErrors['0:0'].weight), 'keeps the real reason: ' + app.api.setInputErrors['0:0'].weight);
    app.api.updateSetVal(0, 0, 'reps', '5000');
    assert.equal(app.api.activeWorkout.exercises[0].sets[0].reps, '');
  });

  it('a timed exercise asks for a comfortable time, not a weight', () => {
    const app = createApp();
    app.api.startEmptyWorkout();
    app.api.addExerciseToWorkout('ex60');
    const html = app.api.targetLineHtml(0);
    assert.ok(html.includes('comfortable time'));
    assert.ok(!html.includes('comfortable weight'));
  });

  it('profile tabs wrap at big text sizes instead of being cut off', () => {
    assert.ok(/\.profile-section-control \{[^}]*flex-wrap: wrap/.test(loadIndexHtml()));
  });
});

// Owner 2026-12-08: "Sometimes when I open it, there is no toolbar ... At the bottom
// it doesn't show. I need to go out from the app and open it again."
import { readFileSync as readFileSync2 } from 'node:fs';
describe('bottom bar always visible', () => {
  it('the bar is pinned to the screen and the app height follows the real window height', () => {
    const html = readFileSync2(new URL('../index.html', import.meta.url), 'utf8');
    assert.ok(/nav\.bottom-nav \{\s*position: fixed;\s*left: 0;\s*right: 0;\s*bottom: 0;/.test(html), 'nav pinned');
    assert.ok(html.includes('height: var(--app-h, 100dvh);'), 'body uses the measured height');
    const app = createApp();
    assert.equal(typeof app.api.fitAppHeight, 'function');
  });
});
