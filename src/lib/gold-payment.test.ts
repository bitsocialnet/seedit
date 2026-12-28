// @vitest-environment jsdom

import { sepolia } from 'viem/chains';
import { expect, it, vi } from 'vitest';
import { parseGoldPayment, readGoldPayment, removeGoldPayment, storeGoldPayment, subscribeToGoldPayments } from './gold-payment';

const deployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512' } as const;
const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const UNSTORED = { hash: `0x${'ab'.repeat(32)}`, expiryBefore: 0 } as const;
const OTHER_TAB = { hash: `0x${'cd'.repeat(32)}`, expiryBefore: 0 } as const;

it("gives way to another tab's payment when the browser refused to store this tab's, and keeps it when that tab only clears its own", () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('storage is full');
  });
  storeGoldPayment(deployment, HOLDER, UNSTORED);
  setItem.mockRestore();
  const listener = vi.fn();
  const unsubscribe = subscribeToGoldPayments(listener);
  const read = () => parseGoldPayment(readGoldPayment(deployment, HOLDER));
  const key = `seedit-gold-payment:${sepolia.id}:${deployment.address}:${HOLDER}`;

  window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }));
  expect(read()).toEqual(UNSTORED);

  // What the other tab does: it writes the shared storage, and this tab is sent the event.
  const newValue = `${OTHER_TAB.hash}:0`;
  localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  expect(listener).toHaveBeenCalledTimes(2);
  expect(read()).toEqual(OTHER_TAB);
  removeGoldPayment(deployment, HOLDER, UNSTORED.hash);
  expect(read()).toEqual(OTHER_TAB);
  expect(localStorage.getItem(key)).toBe(newValue);
  unsubscribe();
});

it('keeps the payment the browser refused to store when another tab only gives up on its own older one', () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('storage is full');
  });
  storeGoldPayment(deployment, HOLDER, UNSTORED);
  setItem.mockRestore();
  const unsubscribe = subscribeToGoldPayments(() => {});
  const key = `seedit-gold-payment:${sepolia.id}:${deployment.address}:${HOLDER}`;

  const newValue = `${OTHER_TAB.hash}:0:given-up`;
  localStorage.setItem(key, newValue);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  expect(parseGoldPayment(readGoldPayment(deployment, HOLDER))).toEqual(UNSTORED);

  // Settling the payment kept here leaves the other tab's record: its older payment can still land, and the next
  // purchase has to look for it first.
  removeGoldPayment(deployment, HOLDER, UNSTORED.hash);
  expect(localStorage.getItem(key)).toBe(newValue);
  expect(parseGoldPayment(readGoldPayment(deployment, HOLDER))).toEqual({ ...OTHER_TAB, isGivenUp: true });
  unsubscribe();
});
