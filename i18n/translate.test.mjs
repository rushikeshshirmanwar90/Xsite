import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STRINGS, UNIT_WORDS } from './strings/index.ts';
import { createTranslator, SLOT_BASE } from './translate.ts';

const t = createTranslator(
  {
    Save: ['सेव करें', 'सेव्ह करा'],
    Loading: ['लोड हो रहा है', 'लोड होत आहे'],
    Home: ['होम', 'होम'],
    Paid: ['दिया', 'दिले'],
    Quantity: ['मात्रा', 'प्रमाण'],
    bags: ['बोरी', 'गोण्या'],
    'Delete {0}': ['{0} हटाएँ', '{0} हटवा'],
    '{0} is required': ['{0*} ज़रूरी है', '{0*} आवश्यक आहे'],
    'Available: {0}': ['उपलब्ध: {0}', 'उपलब्ध: {0}'],
    '{0} (floor|floors)': ['{0} मंज़िल', '{0} मजले'],
    '{0} worker(s)': ['{0} मज़दूर', '{0} मजूर'],
    '{0} of {1} done': ['{1} में से {0} पूरे', '{1} पैकी {0} पूर्ण'],
    '{0} of {1}': ['{1} में से {0}', '{1} पैकी {0}'],
    'Material saved': ['सामग्री सेव हुई', 'साहित्य सेव्ह झाले'],
  },
  ['bags'],
);

test('English and unknown text come back unchanged', () => {
  assert.equal(t('Save', 'en'), 'Save');
  assert.equal(t('Not in the dictionary', 'hi'), 'Not in the dictionary');
});

test('letter case, dots, emoji and end punctuation do not matter', () => {
  assert.equal(t('SAVE', 'hi'), 'सेव करें');
  assert.equal(t('Loading…', 'mr'), 'लोड होत आहे...');
  assert.equal(t('✅ Material saved', 'hi'), '✅ सामग्री सेव हुई');
  assert.equal(t('Material saved.', 'hi'), 'सामग्री सेव हुई।');
  assert.equal(t('Material saved.', 'mr'), 'साहित्य सेव्ह झाले.');
});

test('names people type stay as typed inside a sentence', () => {
  assert.equal(t('Delete Home?', 'hi'), 'Home हटाएँ?');
  assert.equal(t('Delete Flat 3?', 'mr'), 'Flat 3 हटवा?');
});

test("the app's own labels, counts and dates inside a sentence are translated", () => {
  assert.equal(t('Quantity is required', 'hi'), 'मात्रा ज़रूरी है');
  assert.equal(t('Available: 12 bags', 'mr'), 'उपलब्ध: 12 गोण्या');
  assert.equal(t('Available: 24 Dec 2026', 'hi'), 'उपलब्ध: 24 दिस 2026');
});

test('one entry covers singular and plural', () => {
  assert.equal(t('1 floor', 'hi'), '1 मंज़िल');
  assert.equal(t('4 floors', 'hi'), '4 मंज़िल');
  assert.equal(t('4 workers', 'mr'), '4 मजूर');
});

test('parts can change order, and nested elements keep their place', () => {
  const slot = String.fromCharCode(SLOT_BASE);
  assert.equal(t('2 of 5 done', 'hi'), '5 में से 2 पूरे');
  assert.equal(t(`Delete ${slot}`, 'hi'), `${slot} हटाएँ`);
});

test('a short pattern like "{0} of {1}" is for numbers only', () => {
  assert.equal(t('2 of 5', 'hi'), '5 में से 2');
  assert.equal(t('Cannot read properties of undefined', 'hi'), 'Cannot read properties of undefined');
});

test('pieces joined with a dot are translated one by one', () => {
  assert.equal(t('4 workers · Paid', 'hi'), '4 मज़दूर · दिया');
});

test('every entry has both languages and keeps all its parts', () => {
  const slots = (s) => [...new Set([...s.matchAll(/\{(\d+)\*?\}/g)].map((m) => m[1]))].sort().join();
  // These say what happened without repeating the server's word for the thing
  const dropsPart = /^Failed to |successfully$/;
  for (const [key, [hi, mr]] of Object.entries(STRINGS)) {
    assert.ok(hi.trim() && mr.trim(), key);
    if (dropsPart.test(key)) continue;
    assert.equal(slots(hi), slots(key), `Hindi for "${key}"`);
    assert.equal(slots(mr), slots(key), `Marathi for "${key}"`);
  }
  for (const word of UNIT_WORDS) assert.ok(STRINGS[word], word);
});
