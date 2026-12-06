# R.LAND Security Specification (Payload-First TDD)

## 1. Data Invariants
1. **Strict Tenant & PII Isolation**: Every party, transaction, contact, schedule, message, and settings document lives under `/users/{userId}/...` and carries `ownerId == userId`. Only the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) can read or write their own data.
2. **Master Gate**: All subcollection reads/writes require the parent `/users/{userId}` document to exist.
3. **Immutable Opening Balances & Transactions**: Once created, a party's `balance` (opening balance), `type`, `added`, `id`, `ownerId`, and `createdAt` cannot be modified. Transactions and reminder messages cannot be updated after creation.
4. **Referential Integrity**: Creating a transaction or schedule requires the referenced party (`pid`) to exist under `/users/{userId}/parties/{pid}`.
5. **Terminal State Locking**: Once a `ReminderSchedule` enters `'fired'` or `'stopped'`, no further updates are permitted.
6. **Temporal Integrity & Path Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string and list has explicit size bounds, and `createdAt`/`updatedAt` strictly equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-Tenant PII Read**: Authenticated User B attempts `get` on `/users/userA/parties/p1`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a party.
3. **Shadow Field Injection**: Owner attempts to create a party with extra ghost key `isVerified: true`.
4. **Identity Spoofing**: Owner attempts to create a party under `/users/userA/parties/p1` with `ownerId: "userB"`.
5. **Immutable Opening Balance Tampering**: Owner attempts to update `balance` on an existing party.
6. **Transaction Mutation**: Owner attempts to `update` the `amount` of an existing transaction in `/users/userA/transactions/t1`.
7. **Orphaned Transaction**: Owner attempts to create a transaction referencing a non-existent `pid: "ghost-party"`.
8. **Terminal Schedule Re-Open**: Owner attempts to update a `ReminderSchedule` whose `state` is `'stopped'` back to `'scheduled'`.
9. **Path ID Poisoning**: Owner attempts to create a party with a 200-character document ID containing special characters.
10. **Invalid Mobile Format / Resource Exhaustion**: Owner attempts to create a party with `mobile: "12345"` or a 10KB `address`.
11. **Client Timestamp Forgery**: Owner attempts to create a transaction with a backdated `createdAt` instead of `request.time`.
12. **Unbounded Array / Type Poisoning**: Owner attempts to create a schedule with `cids: [12345]` (non-string element) or `cids.size() > 50`.
