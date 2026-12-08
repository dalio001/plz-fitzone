// tests/p2_22_exercise_kinds.test.mjs — P2-22 three exercise kinds everywhere,
// foam-roller mobility and parallette moves.
// Owner, 2026-12-08: "dividing the exercise to mobility, calisthenics, and
// bodybuilding ... foam roller for the mobility ... calisthenics exercise with
// the parallettes ... like L-sit to handstand".
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './harness.mjs';

describe('P2-22 every exercise has exactly one kind', () => {
  it('Bodybuilding, Calisthenics or Mobility, never two', () => {
    const api = createApp().api;
    assert.deepEqual([...api.EX_KINDS.map((k) => k[1])], ['🏋️ Bodybuilding', '🤸 Calisthenics', '🧘 Mobility']);
    for (const e of api.state.exercises) assert.equal(api.exKinds(e).length, 1, e.id);
    assert.deepEqual([...api.exKinds({ id: 'ex1' })], ['gym']);
    assert.deepEqual([...api.exKinds({ id: 'ex17' })], ['cali'], 'push-up is calisthenics, not bodybuilding');
    assert.deepEqual([...api.exKinds({ id: 'ex44' })], ['mobility'], 'band pull-apart sits in a mobility area');
    assert.deepEqual([...api.exKinds({ id: 'cx_roll_quads' })], ['mobility']);
    assert.deepEqual([...api.exKinds({ id: 'cx_lsit_to_handstand' })], ['cali']);
    assert.deepEqual([...api.exKinds({ id: 'custom_123' })], ['gym'], 'custom exercises go to bodybuilding');
  });

  it('the Exercises tab Bodybuilding filter hides push-ups', () => {
    const app = createApp();
    app.api.setExSection('gym');
    const html = app.el('exercisesDirectory').innerHTML;
    assert.ok(html.includes('Bench Press') && !html.includes('>Push-Up<'));
    assert.ok(app.el('exTypeChips').innerHTML.includes('Bodybuilding'));
  });
});

describe('P2-22 the routine picker has the kind row', () => {
  it('filters by kind and, for Mobility, by body area', () => {
    const app = createApp();
    const api = app.api;
    api.openExercisePicker('routine');
    assert.ok(app.el('pickerKindChips').innerHTML.includes('🤸 Calisthenics'));
    api.setPickerKind('cali');
    let ids = api.getPickerSections().list.map((e) => e.id);
    assert.ok(ids.includes('cx_pbar_pushup') && ids.includes('ex17') && !ids.includes('ex1') && !ids.includes('cx_pigeon'));
    api.setPickerKind('mobility');
    assert.equal(app.el('pickerMuscleChips').style.display, 'none');
    assert.ok(app.el('pickerMobChips').innerHTML.includes('Foam roller'));
    api.setPickerMobArea('foam_roller');
    ids = api.getPickerSections().list.map((e) => e.id);
    assert.equal(ids.length, 9);
    assert.ok(ids.every((id) => id.startsWith('cx_roll')));
    api.setPickerKind('gym');
    ids = api.getPickerSections().list.map((e) => e.id);
    assert.ok(ids.includes('ex1') && !ids.includes('ex17'));
    api.openExercisePicker('routine');
    assert.equal(api.getPickerSections().list.length, api.state.exercises.filter((e) => !e.hidden).length, 'a new picker starts on All');
  });
});

describe('P2-22 new moves', () => {
  it('the foam roller is a gear item and a mobility area that needs it', () => {
    const app = createApp();
    const api = app.api;
    assert.ok(api.CALI_GEAR.includes('roller') && api.CALI_GEAR_INFO.roller[1] === 'Foam roller');
    api.state.cali = { gear: ['floor'], gearSet: true, pos: {} };
    assert.equal(api.caliMobilityMoves('foam_roller').length, 0, 'no roller, no rolling');
    api.state.cali = { gear: ['floor', 'roller'], gearSet: true, pos: {} };
    assert.equal(api.caliMobilityMoves('foam_roller').length, 9);
  });

  it('parallette moves are drills or alternatives in their ladders', () => {
    const api = createApp().api;
    const drill = (lid, ex) => api.CALI_LADDERS.find((l) => l.id === lid).drills.some((d) => d.ex === ex);
    assert.ok(drill('lsit', 'cx_lsit_to_handstand') && drill('handstand', 'cx_pbar_tuck_press') && drill('push', 'cx_pbar_pushup'));
    const planche = api.CALI_LADDERS.find((l) => l.id === 'planche');
    assert.ok(planche.steps.find((s) => s.ex === 'cx_planche_lean').alts.some((a) => a.ex === 'cx_pbar_planche_lean'));
    for (const id of api.PICTURE_PENDING) assert.ok(api.CALI_HOWTO[id], id + ' how-to');
  });
});

describe('P2-22 Parallettes in the equipment filter', () => {
  it('a Parallettes chip after Bodyweight finds the parallette moves', () => {
    const app = createApp();
    const api = app.api;
    const f = [...api.EQUIPMENT_FILTERS];
    assert.equal(f[f.indexOf('Bodyweight') + 1], 'Parallettes');
    assert.ok(!api.EQUIPMENT.includes('Parallettes'), 'stored equipment values unchanged');
    const list = api.getFilteredExercises('', '', 'Parallettes', false).map((e) => e.id);
    for (const id of ['cx_lsit', 'cx_tuck_planche', 'cx_pbar_pushup', 'cx_lsit_to_handstand', 'cx_pbar_planche_lean']) assert.ok(list.includes(id), id);
    assert.ok(!list.includes('ex1') && !list.includes('ex17'));
    api.renderExercisesTab();
    assert.ok(app.el('exEquipChips').innerHTML.includes('Parallettes'));
    api.openExercisePicker('routine');
    assert.ok(app.el('pickerEquipChips').innerHTML.includes('Parallettes'));
  });
});

describe('P2-22 negatives (owner 2026-12-08: "Many exercises have negative version")', () => {
  it('each hard pulling, pushing, dipping and squatting move has a slow-lowering version', () => {
    const api = createApp().api;
    const drill = (lid, ex) => api.CALI_LADDERS.find((l) => l.id === lid).drills.find((d) => d.ex === ex);
    for (const [lid, ex] of [['push', 'cx_negative_pushup'], ['pull', 'cx_negative_chinup'], ['pull', 'cx_archer_negative'], ['dip', 'cx_negative_ring_dip'], ['legs', 'cx_negative_pistol'], ['hspu', 'cx_deficit_hspu_negative']]) {
      const d = drill(lid, ex);
      assert.ok(d && /down/.test(d.tempo), ex + ' is a drill with a lowering tempo');
    }
    const steps = new Set(api.CALI_LADDERS.flatMap((l) => l.steps.map((s) => s.ex)));
    for (const ex of ['cx_negative_pullup', 'cx_negative_dip', 'cx_wall_hspu_negative', 'cx_free_hspu_negative', 'cx_one_arm_negative']) assert.ok(steps.has(ex), ex + ' stays a ladder step');
    assert.ok(drill('hspu', 'cx_deficit_hspu_negative').gear.includes('parallettes'));
  });
});
