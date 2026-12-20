import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOR_PHASES, slabPct, stageList, stageIndex, currentPhase, nextStage, skipsAhead, sortSlabs, sectionPct } from './workProgress.ts';

const phase = (name, progress = 0, order = 0) => ({ _id: name, name, progress, order });

test('slab % counts the stages not started yet, as the server does', () => {
  assert.equal(slabPct('Slab 1', [phase('Column Work', 100)]), 7);
  assert.equal(slabPct('Foundation', [phase('Excavation', 100)]), 11);
  assert.equal(slabPct('Slab 1', []), 0);
  assert.equal(slabPct('Slab 1', [], true), 100);
});

test('slab % is 100 only when every stage is done', () => {
  const all = FLOOR_PHASES.map((n) => phase(n, 100));
  assert.equal(slabPct('Slab 1', all), 100);
  assert.equal(slabPct('Slab 1', [...all.slice(1), phase('Column Work', 95)]), 99);
});

test('stages follow the standard order, custom ones come last', () => {
  const stages = stageList('Slab 1', [phase('Lift shaft', 0, 2), phase('Brickwork', 50, 1), phase('Column Work', 100, 0)]);
  assert.deepEqual(stages.slice(0, 3).map((s) => [s.name, s.phase?.progress ?? null]), [
    ['Column Work', 100],
    ['Slab Work', null],
    ['Brickwork', 50],
  ]);
  assert.equal(stages.at(-1).name, 'Lift shaft');
  assert.equal(stages.length, FLOOR_PHASES.length + 1);
  assert.equal(stageIndex(stages, 'brickwork'), 2);
});

test('current phase: the chosen one, else the same default the usage label uses', () => {
  const phases = [phase('Slab Work'), phase('Column Work')];
  assert.equal(currentPhase('Slab 1', phases, 'Slab Work').name, 'Slab Work');
  assert.equal(currentPhase('Slab 1', phases).name, 'Column Work');
  assert.equal(currentPhase('Slab 1', phases, 'gone').name, 'Column Work');
  assert.equal(currentPhase('Foundation', [phase('PCC'), phase('Excavation')]).name, 'Excavation');
  assert.equal(currentPhase('Terrace', [phase('Slab Work')]).name, 'Slab Work');
  assert.equal(currentPhase('Slab 1', []), null);
});

test('next stage is the first unfinished one after, else the first unfinished', () => {
  const stages = stageList('Slab 1', [phase('Column Work', 50), phase('Slab Work', 100)]);
  assert.equal(nextStage(stages, 'Slab Work').name, 'Brickwork');
  assert.equal(nextStage(stages, 'Completed').name, 'Column Work');
  assert.equal(nextStage(stageList('Slab 1', FLOOR_PHASES.map((n) => phase(n, 100))), 'Completed'), null);
});

test('warns only when jumping past an unfinished phase that was chosen or begun', () => {
  const stages = stageList('Slab 1', [phase('Column Work', 0)]);
  const current = stages[0].phase;
  assert.equal(skipsAhead(stages, current, 'Brickwork', true), true);
  assert.equal(skipsAhead(stages, current, 'Brickwork', false), false);
  assert.equal(skipsAhead(stages, { ...current, progress: 25 }, 'Brickwork', false), true);
  assert.equal(skipsAhead(stages, { ...current, progress: 100 }, 'Brickwork', true), false);
  assert.equal(skipsAhead(stages, null, 'Brickwork', false), false);
});

test('slabs: Foundation, 1..n, others, Terrace; section % is their average', () => {
  const names = ['Terrace', 'Slab 10', 'Porch', 'Slab 2', 'First Slab', 'Foundation'].map((name) => ({ name }));
  assert.deepEqual(sortSlabs(names).map((s) => s.name), ['Foundation', 'First Slab', 'Slab 2', 'Slab 10', 'Porch', 'Terrace']);
  assert.equal(sectionPct([100, 7]), 54);
  assert.equal(sectionPct([100, 99]), 99);
  assert.equal(sectionPct([]), 0);
});
