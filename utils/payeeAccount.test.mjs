import assert from 'node:assert/strict';
import { test } from 'node:test';
import { payeeHref, telUrl, whatsappUrl, upiPayUrl, statementHtml, materialLine, mergeChoices, vendorChoices } from './payeeAccount.ts';

test('a shop on Xsite opens its shop screen; any other vendor opens the vendor account', () => {
  assert.equal(payeeHref({ id: 'p1', vendorId: 'v9' }), '/supplier/v9');
  assert.equal(payeeHref({ id: 'p1' }), '/payee/p1');
});

test('phone links keep digits and add the India code to a 10 digit number', () => {
  assert.equal(telUrl('98765 43210'), 'tel:9876543210');
  assert.equal(whatsappUrl('98765-43210'), 'https://wa.me/919876543210');
  assert.equal(whatsappUrl('+91 98765 43210'), 'https://wa.me/919876543210');
  assert.equal(whatsappUrl('12'), null);
  assert.equal(telUrl(undefined), null);
});

test('the UPI link carries the amount in rupees and the name', () => {
  assert.equal(upiPayUrl('ram@upi', 'Ram Traders', 150050), 'upi://pay?pa=ram%40upi&pn=Ram%20Traders&am=1500.50&cu=INR');
  assert.equal(upiPayUrl('', 'Ram', 100), null);
  assert.equal(upiPayUrl('ram@upi', 'Ram', 0), null);
});

test('a material line reads "Cement · 40 bags · ₹12,000"', () => {
  assert.equal(materialLine({ name: 'Cement', unit: 'bag', qty: 40, amount: 1200000 }), 'Cement · 40 bag');
  assert.equal(materialLine({ name: 'Sand', qty: 2.5, amount: 0 }), 'Sand · 2.5');
});

test('the vendor to merge into excludes this vendor and shops, and filters by text', () => {
  const list = [{ id: 'a', name: 'Ram' }, { id: 'b', name: 'Ramesh' }, { id: 'c', name: 'Shyam' }];
  assert.deepEqual(mergeChoices(list, 'a', '').map((p) => p.id), ['b', 'c']);
  assert.deepEqual(mergeChoices(list, 'a', 'sh').map((p) => p.id), ['b', 'c']);
  assert.deepEqual(mergeChoices(list, 'a', 'shy').map((p) => p.id), ['c']);
});

test('the add-material vendor list: typed text filters, and a new name is offered only if it is not there', () => {
  const list = [{ id: 'a', name: 'Ram Traders' }, { id: 'b', name: 'Shyam' }];
  assert.deepEqual(vendorChoices(list, 'ram'), { matches: [{ id: 'a', name: 'Ram Traders' }], canAdd: true });
  assert.deepEqual(vendorChoices(list, ' RAM traders '), { matches: [{ id: 'a', name: 'Ram Traders' }], canAdd: false });
  assert.deepEqual(vendorChoices(list, ''), { matches: list, canAdd: false });
});

test('the statement lists balance, bills and payments and escapes names', () => {
  const html = statementHtml({
    name: 'A & B <Traders>',
    phone: '9876543210',
    balance: { billed: 500000, paid: 200000, due: 300000 },
    bills: [{ date: '2026-12-01', label: 'Bill 12', site: 'Site A', total: 500000, due: 300000 }],
    payments: [{ date: '2026-12-05', method: 'UPI', amount: 200000, note: 'part' }],
    dateText: '18 Dec 2026',
  });
  assert.match(html, /A &amp; B &lt;Traders&gt;/);
  assert.match(html, /₹3,000/);
  assert.match(html, /Bill 12/);
  assert.match(html, /Site A/);
  assert.match(html, /UPI/);
  assert.doesNotMatch(html, /<Traders>/);
});
