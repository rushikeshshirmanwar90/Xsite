import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterTeam, initialsOf, matchedLetters, phoneDigits, readiness } from './staffSearch.ts';

test('a phone number is read without its country code; anything else is a name', () => {
  assert.equal(phoneDigits('+91 98765 43210'), '9876543210');
  assert.equal(phoneDigits('919876543210'), '9876543210');
  assert.equal(phoneDigits('098765'), '98765');
  assert.equal(phoneDigits('Asha'), null);
});

test('search starts at 2 letters or 10 digits, and says what is missing', () => {
  assert.equal(readiness('A').ready, false);
  assert.equal(readiness('As').ready, true);
  assert.deepEqual(readiness('987654321'), { ready: false, hint: '1 more digit' });
  assert.equal(readiness('9876543210').ready, true);
  assert.equal(readiness('98765432101').ready, false);
  assert.deepEqual(readiness(''), { ready: false, hint: '' });
});

test('the team is filtered by any part of the name, or digits of the number', () => {
  const team = [{ name: 'Ravi Patil', phone: '98765 43210' }, { name: 'Asha Rao', phone: '9000000001' }];
  assert.deepEqual(filterTeam(team, '').length, 2);
  assert.deepEqual(filterTeam(team, 'pat ra').map((p) => p.name), ['Ravi Patil']);
  assert.deepEqual(filterTeam(team, '4321').map((p) => p.name), ['Ravi Patil']);
  assert.deepEqual(filterTeam(team, 'zz'), []);
});

test('initials and the matched letters', () => {
  assert.equal(initialsOf('ravi k patil'), 'RK');
  assert.equal(initialsOf(''), '?');
  assert.equal(matchedLetters('Ravi', 'ra r'), 2);
  assert.equal(matchedLetters('Patil', 'ra'), 0);
});
