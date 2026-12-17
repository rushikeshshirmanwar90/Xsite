// Run: npm test (node --test utils/*.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractAmountsHidden, mayManageContracts, canManageContract, contractAmountText } from './contractAccess.ts';

const owner = { isAdmin: true, isPartnerOnProject: false, permissions: [], staffId: null };
const staff = (extra = {}) => ({ isAdmin: false, isPartnerOnProject: false, permissions: ['contractor'], staffId: 'me', ...extra });
const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;

test('amounts are hidden when the server says so, or sends none', () => {
  assert.equal(contractAmountsHidden({ totalAmount: 5000, amountsHidden: false }), false);
  assert.equal(contractAmountsHidden({ amountsHidden: true }), true);
  assert.equal(contractAmountsHidden({ contractType: 'Civil' }), true);
  assert.equal(contractAmountsHidden({ totalAmount: 0 }), false);
  assert.equal(contractAmountsHidden(null), true);
});

test('hidden amounts give no text at all, never ₹0 or ₹NaN', () => {
  assert.equal(contractAmountText({ amountsHidden: true }, undefined, rupees), null);
  assert.equal(contractAmountText({ contractType: 'Civil' }, undefined, rupees), null);
  assert.equal(contractAmountText({ totalAmount: 150000 }, 150000, rupees), '₹1,50,000');
  assert.equal(contractAmountText({ totalAmount: 150000 }, undefined, rupees), '₹0');
});

test('who may add contracts on a site', () => {
  assert.equal(mayManageContracts(owner), true);
  assert.equal(mayManageContracts(staff({ isPartnerOnProject: true })), true);
  assert.equal(mayManageContracts(staff({ permissions: ['manageContractors'] })), true);
  assert.equal(mayManageContracts(staff()), false, 'the contractor permission is not enough');
});

test("the server's canManage wins", () => {
  assert.equal(canManageContract({ canManage: false }, owner), false);
  assert.equal(canManageContract({ canManage: true }, staff()), true);
});

test('older server: worked out from the user, never for your own contract', () => {
  assert.equal(canManageContract({ staffId: { _id: 'ravi' } }, owner), true);
  assert.equal(canManageContract({ staffId: { _id: 'ravi' } }, staff({ permissions: ['manageContractors'] })), true);
  assert.equal(canManageContract({ staffId: { _id: 'me' } }, staff({ permissions: ['manageContractors'] })), false);
  assert.equal(canManageContract({ staffId: 'me' }, staff({ isPartnerOnProject: true })), false);
  assert.equal(canManageContract({ staffId: 'ravi' }, staff()), false);
  assert.equal(canManageContract(null, owner), false);
});
