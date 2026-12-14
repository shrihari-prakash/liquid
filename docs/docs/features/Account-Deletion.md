---
title: Account Deletion
---

# Account Deletion

Liquid supports user-initiated account deletion via `DELETE /user/me`, as well as admin/client account deletion via `DELETE /user/admin-api/delete`, `DELETE /user/admin-api/permanent-delete`, `DELETE /user/client-api/delete`, and `DELETE /user/client-api/permanent-delete`, with configurable **soft-delete** (default) and **immediate permanent-delete** modes.

---

## Behavior Modes

### 1. Soft-Delete Mode (Default)

When `user.account-deletion.permanent-delete` is `false` (default):

- **Account Flagging:** Sets `isDeleted: true`, `deletedDate` to the current timestamp, and `globalLogoutAt` to revoke all sessions.
- **Central Query Filtering:** Mongoose `pre(/^find/)` and `pre("countDocuments")` middleware on `UserModel` automatically excludes users with `isDeleted: true` across queries (including profile lookups, search, user lists, and counts). Follow/follower aggregation `$lookup` pipelines also filter out deleted users.
  - Internal or admin queries can opt out by passing `.setOptions({ includeDeleted: true })` or specifying `isDeleted` explicitly in the query filter.
- **Session & Token Revocation:** Revokes the active OAuth token, deletes all MongoDB OAuth tokens for the user, flushes the Redis user cache, and destroys the Express session cookie and Redis session key.
- **Re-Signup Blocking:** Attempts to sign up again (`POST /user/create` or Google SSO signup) with the same email or username are rejected with `409 Conflict` (`AccountScheduledForDeletion`):
  ```json
  {
    "ok": 0,
    "error": "AccountScheduledForDeletion",
    "additionalInfo": {
      "duplicateFields": ["email"],
      "message": "This account is scheduled for deletion — log in to restore it."
    }
  }
  ```
- **Login to Restore:** If the user logs back in with valid credentials (password, 2FA, passkey, or Google SSO login), `isDeleted` is cleared back to `false` (`deletedDate: null`), the Redis cache is flushed, and the account is immediately restored.

### 2. Permanent-Delete Mode

When `user.account-deletion.permanent-delete` is `true`:

- Immediately and permanently deletes the user document and associated records from MongoDB:
  - User record (`UserModel`)
  - OAuth tokens & authorization codes (`TokenModel`, `AuthorizationCodeModel`)
  - Passkeys & challenges (`PasskeyModel`, `PasskeyChallengeModel`)
  - Verification codes & SSO tokens (`VerificationCodeModel`, `SSOTokenModel`)
  - Follow & block edges (`FollowModel`, `BlockModel`)
  - Login history, invite codes, and credit transactions (`LoginHistoryModel`, `InviteCodeModel`, `CreditTransactionModel`)
  - Profile picture in S3 (when `privilege.can-use-cloud-storage` is enabled)
- Revokes all active sessions/tokens and flushes Redis caches.
- Stores a PII-free tombstone (`{ userId, deletedAt }`) in `DeletedUserModel` so downstream services can check whether an ID was permanently deleted via `GET/POST /user/admin-api/deleted-status` or `GET/POST /user/client-api/deleted-status`.
- Because the user record is removed, the email and username are immediately free for new signups.

---

## Configuration

| Option Name | Env Variable | Default | Description |
| --- | --- | --- | --- |
| `privilege.can-delete-account` | `CAN_DELETE_ACCOUNT` | `true` | Enables `DELETE /user/me` (requires `delegated:profile:delete` scope) for authenticated users. |
| `user.account-deletion.permanent-delete` | `USER_ACCOUNT_DELETION_PERMANENT_DELETE` | `false` | If `true`, `DELETE /user/me` permanently deletes the user record and associated data immediately instead of soft-deleting. |
| `user.account-deletion.require-current-password` | `USER_ACCOUNT_DELETION_REQUIRE_CURRENT_PASSWORD` | `false` | If `true`, `DELETE /user/me` requires `currentPassword` verification for password-based accounts. |

---

## Push Events

When `privilege.can-use-push-events` is enabled, `DELETE /user/me` publishes a `user.delete` event with `{ user, permanent }`.
