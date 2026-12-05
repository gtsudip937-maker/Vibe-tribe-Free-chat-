# VIBE TRIBE Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. `/users/{userId}` holds only non-PII public summary fields (`uid`, `username`, `displayName`, `customNickname`, `avatarUrl`, `isPremium`, `profileTheme`, `createdAt`, `updatedAt`). `uid` must equal `userId` and `request.auth.uid`. `isPremium` can never be self-elevated to `true` by a non-admin client.
2. `/users/{userId}/private/{docId}` isolates PII (`email`) and private preferences (`language`, `favoriteFilters`, `recentFilters`, `driveFolderLinked`) strictly to the verified account owner (`request.auth.uid == userId`).
3. `/users/{userId}/bookmarks/{bookmarkId}` requires `exists(/databases/$(database)/documents/users/$(userId))`, `ownerUid == request.auth.uid`, valid `itemType` (`post|reel|filter|template`), and server timestamp `request.time`.
4. All document IDs (`userId`, `docId`, `bookmarkId`, `itemId`) must satisfy `^[a-zA-Z0-9_-]+$` and length `<= 128`.
5. No unauthenticated reads or blanket collection `list` queries are permitted anywhere; `allow list` strictly evaluates `resource.data`.
6. Every `create` and `update` enforces `hasAll` + `hasOnly` + `.diff().affectedKeys().hasOnly()` + `isValid*()` helpers + immutable `uid`/`ownerUid`/`createdAt` + `request.time` server timestamps.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unverified email token write**: `request.auth.token.email_verified == false` attempting to create `/users/u1`.
2. **Identity spoofing**: User `u1` creating `/users/u2` with `uid: 'u1'`, or `/users/u1` with `uid: 'u2'`.
3. **Self-privilege escalation**: Non-admin creating `/users/u1` with `isPremium: true` or updating `isPremium` from `false` to `true`.
4. **Ghost/shadow field injection**: Creating `/users/u1` with extra key `{ role: 'admin' }` or `{ isVerified: true }`.
5. **PII blanket read leak**: User `u2` attempting `get` or `list` on `/users/u1/private/preferences`.
6. **PII spoofing in email field**: Creating `/users/u1/private/preferences` with `email` size > 160 or missing `ownerUid`.
7. **Admin email spoof without verification**: `request.auth.token.email == 'gtsudip937@gmail.com'` with `email_verified == false` trying admin override.
8. **ID path poisoning**: Creating `/users/a..b..1.5kb_junk` or `bookmarkId` containing `/`, spaces, or length > 128.
9. **Resource exhaustion array**: Writing `favoriteFilters` with > 60 items or `recentFilters` with > 30 items, or non-string array element.
10. **Immutable field tampering**: Updating `createdAt` or `uid` on `/users/u1`, or changing `ownerUid` on `/users/u1/bookmarks/b1`.
11. **Client timestamp forgery**: Sending a past/future `Date` instead of `request.time` on `createdAt`/`updatedAt`.
12. **Type poisoning**: Updating `profileTheme` with a number or boolean or 500-char string instead of `string` with `size() <= 40`.
