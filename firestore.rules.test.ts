/**
 * Payload-First Security TDD specification for R.LAND Firestore rules.
 * Verifies that all 12 Dirty Dozen adversarial payloads are rejected
 * with PERMISSION_DENIED by firestore.rules.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant PII Read',
    operation: 'get',
    path: '/users/userA/parties/party1',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    operation: 'create',
    path: '/users/userA/parties/party1',
    auth: { uid: 'userA', email_verified: false },
    payload: { id: 'party1', ownerId: 'userA', type: 'individual', name: 'Ramesh', mobile: '9876543210' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    operation: 'create',
    path: '/users/userA/parties/party1',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'party1', ownerId: 'userA', isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity Spoofing',
    operation: 'create',
    path: '/users/userA/parties/party1',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'party1', ownerId: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Immutable Opening Balance Tampering',
    operation: 'update',
    path: '/users/userA/parties/party1',
    auth: { uid: 'userA', email_verified: true },
    payload: { balance: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Transaction Mutation',
    operation: 'update',
    path: '/users/userA/transactions/tx1',
    auth: { uid: 'userA', email_verified: true },
    payload: { amount: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Transaction Creation',
    operation: 'create',
    path: '/users/userA/transactions/tx2',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'tx2', ownerId: 'userA', pid: 'non-existent-party', kind: 'udhaar', amount: 500 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Terminal Schedule Re-Open',
    operation: 'update',
    path: '/users/userA/schedules/sched1',
    auth: { uid: 'userA', email_verified: true },
    payload: { state: 'scheduled', enabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID Poisoning',
    operation: 'create',
    path: `/users/userA/parties/${'a'.repeat(200)}!`,
    auth: { uid: 'userA', email_verified: true },
    payload: { name: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Invalid Mobile Format & Address Overflow',
    operation: 'create',
    path: '/users/userA/parties/party2',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'party2', ownerId: 'userA', mobile: '12345', address: 'x'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/users/userA/transactions/tx3',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'tx3', ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Schedule Array Element Type Poisoning',
    operation: 'create',
    path: '/users/userA/schedules/sched2',
    auth: { uid: 'userA', email_verified: true },
    payload: { id: 'sched2', ownerId: 'userA', cids: [12345] },
    expected: 'PERMISSION_DENIED',
  },
];
