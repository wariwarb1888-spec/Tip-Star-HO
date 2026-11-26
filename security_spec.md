# TIPSTARS Firestore Security Specification

## 1. Data Invariants
- Every private user record (`/users_private/{userId}`) is strictly readable and writable only by its owning `request.auth.uid` (with `email_verified == true`) or an explicitly provisioned admin.
- Public user identity records (`/users_public/{userId}`) never store email addresses or secrets, and users cannot self-assign `administrator` role.
- Creator profiles (`/creators/{username}`) and projects (`/projects/{slug}`) enforce `ownerUid == request.auth.uid` on create and update, and forbid changing `ownerUid` or `createdAt` after creation.
- Organisation workspaces (`/organisations/{orgId}`) and their members (`/organisations/{orgId}/members/{memberId}`) are strictly isolated to verified members (`exists(/databases/$(database)/documents/organisations/$(orgId)/members/$(request.auth.uid))`) or the `ownerUid`.

## 2. Adversarial "Dirty Dozen" Payloads
1. Unauthenticated write to `/users_private/user1` -> `PERMISSION_DENIED`.
2. Authenticated user `userA` reading `/users_private/userB` -> `PERMISSION_DENIED`.
3. Self-assigning `accountType: "administrator"` in `/users_public/userA` -> `PERMISSION_DENIED`.
4. Injecting a ghost field `isAdmin: true` into `/users_public/userA` -> `PERMISSION_DENIED`.
5. Spoofing `ownerUid` of another user on `/creators/alice` -> `PERMISSION_DENIED`.
6. Unverified email user (`email_verified: false`) writing `/creators/bob` -> `PERMISSION_DENIED`.
7. Mutating immutable `ownerUid` or `createdAt` during `/projects/my-proj` update -> `PERMISSION_DENIED`.
8. Resource poisoning with >128 char document ID -> `PERMISSION_DENIED`.
9. Non-member reading `/organisations/org1` -> `PERMISSION_DENIED`.
10. Non-owner adding themselves to `/organisations/org1/members/attacker` -> `PERMISSION_DENIED`.
11. Client attempting to write `/admins/attacker` -> `PERMISSION_DENIED`.
12. Blanket list query on `/users_private` -> `PERMISSION_DENIED`.
