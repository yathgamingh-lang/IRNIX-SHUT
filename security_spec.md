# IRNIX SHUT AI — Firestore Security Specification

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read, created, updated, or deleted by the authenticated owner whose `request.auth.uid == userId` with a verified email (`request.auth.token.email_verified == true`), and `data.uid == request.auth.uid`.
2. A `SyncedCustomAgent` document at `/users/{userId}/agents/{agentId}` cannot exist without a valid parent `/users/{userId}` profile owned by `request.auth.uid`, and `data.ownerId == request.auth.uid`.
3. `createdAt` and `ownerId`/`uid` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
4. No unauthenticated reads, no blanket `allow read: if isSignedIn()`, and no extra shadow fields are permitted (`hasOnly` + strict field size bounds).

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read on `/users/u1` -> PERMISSION_DENIED.
2. Cross-user read on `/users/u2` while signed in as `u1` -> PERMISSION_DENIED.
3. Unverified email user writing `/users/u1` -> PERMISSION_DENIED.
4. Identity spoofing: `u1` creating `/users/u1` with `uid: "u2"` -> PERMISSION_DENIED.
5. Shadow field injection: `u1` creating `/users/u1` with extra `isAdmin: true` -> PERMISSION_DENIED.
6. Junk ID poisoning: `agentId` of length > 128 or containing `..`/`$` -> PERMISSION_DENIED.
7. Client-forged `createdAt` timestamp not equal to `request.time` -> PERMISSION_DENIED.
8. Client-forged `updatedAt` timestamp not equal to `request.time` on update -> PERMISSION_DENIED.
9. Immutable field tampering: updating `uid` or `createdAt` on `/users/u1` -> PERMISSION_DENIED.
10. Orphaned subcollection write: creating `/users/u1/agents/a1` when parent `/users/u1` does not exist -> PERMISSION_DENIED.
11. Cross-user subcollection list on `/users/u2/agents` as `u1` -> PERMISSION_DENIED.
12. Value poisoning: setting `riskLevel: "CRITICAL"` (not in enum) or `name` > 80 chars on `/users/u1/agents/a1` -> PERMISSION_DENIED.
