# Security Specification — Academic Authoring & Research Platform

## 1. Data Invariants
1. Every `UserProfile` document at `/users/{userId}` can only be read, created, or updated by the authenticated owner (`request.auth.uid == userId`) with verified email (`request.auth.token.email_verified == true`), and `uid` is immutable.
2. Every `AcademicProject` at `/projects/{projectId}` MUST have `ownerId == request.auth.uid`. Once `status == 'finalized'`, no further mutations are allowed on the project or its child subcollections (`chapters`, `pages`, `sources`).
3. Every `Chapter`, `ManuscriptPage`, and `AcademicSource` inside `/projects/{projectId}/...` MUST verify via `get()` that the parent `/projects/{projectId}` exists, belongs to `request.auth.uid`, and is not `'finalized'`. Furthermore, `projectId` and `ownerId` inside the subcollection document must match the path and authenticated UID and remain immutable.
4. Every `CodeDiagnostic` at `/codeDiagnostics/{diagId}` MUST have `ownerId == request.auth.uid`, immutable `ownerId` and `createdAt`, and server-enforced timestamps (`createdAt == request.time`, `updatedAt == request.time`).
5. All IDs (`userId`, `projectId`, `chapterId`, `pageId`, `sourceId`, `diagId`) must satisfy `^[a-zA-Z0-9_\-]+$` and max length 128 on single-document paths.
6. All strings have explicit `.size()` bounds; all lists (`footnotes` <= 30, `keyQuotes` <= 20) validate element structure when non-empty.
7. List queries (`allow list`) NEVER delegate security to the client: every `allow list` explicitly asserts `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on Project Create**: `{ ownerId: uid, title: "Test", ..., isAdmin: true }` -> Rejected by `keys().hasOnly(...)`.
2. **Identity Spoofing on Project Create**: `{ ownerId: "other_user_uid", title: "Test", ... }` -> Rejected by `incoming().ownerId == request.auth.uid`.
3. **Unverified Email Write**: Auth token with `email_verified: false` attempting project write -> Rejected by `isVerifiedUser()`.
4. **Orphan Subcollection Create**: Creating `/projects/nonexistent/pages/p1` -> Rejected by Master Gate `get(/databases/$(database)/documents/projects/$(projectId))` check.
5. **Cross-Tenant Subcollection Read/Write**: User B reading `/projects/userA_project/sources/s1` -> Rejected by parent project `ownerId == request.auth.uid`.
6. **ID Poisoning**: Document ID of 500 characters or containing `../` or `$` -> Rejected by `isValidId()`.
7. **Timestamp Forgery**: Sending `createdAt: Timestamp(2020-01-01)` instead of `request.time` -> Rejected by `incoming().createdAt == request.time`.
8. **Immutable Owner Mutation**: Update payload attempting to change `ownerId` or `createdAt` -> Rejected by `affectedKeys().hasOnly(...)` and `incoming().ownerId == existing().ownerId`.
9. **Terminal State Bypass**: Updating a project or page after parent project `status == 'finalized'` -> Rejected by terminal state lock.
10. **PII Blanket Read**: User B calling `get` on `/users/userA_uid` -> Rejected by `request.auth.uid == userId`.
11. **Unbounded Array Exhaustion**: Sending `footnotes` with 100 items or invalid element types -> Rejected by `footnotes.size() <= 30` and `footnotes[0] is map`.
12. **Blanket Collection Scraping**: Calling `list` on `/projects` without `where('ownerId', '==', uid)` -> Rejected by `allow list: if isSignedIn() && resource.data.ownerId == request.auth.uid`.
