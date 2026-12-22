# Changelog

## 2.1.1

- Upgraded outdated npm dependencies (including major upgrades for `mongoose` v9, `typescript` v7, `babel` v8, `express-rate-limit` v8, `rate-limit-redis` v6, `ioredis` v6, `pino` v10, `nodemailer` v11, `amqplib` v2, `multer` v2, `uuid` v14, `nanoid` v6, `dotenv` v18, `chai` v6, `esmock` v3, `mongodb-memory-server` v12) and resolved breaking changes.
- Pinned `connect-redis` to `^8.1.0` for `ioredis` compatibility and `mocha` to `^10.8.2` for `tsx` + `esmock` compatibility.
- Fixed Babel 8 JSX runtime by explicitly configuring `runtime: "classic"` in `gulpfile.js` and `babel.config.json`.

## 2.1.0

- Added Passkey (WebAuthn / FIDO2) authentication and credential management support:
  - Added `PasskeyModel` and dual-mode WebAuthn challenge storage (atomic Redis with TTL-indexed MongoDB fallback).
  - Added user passkey APIs under `/user/passkeys` (`GET /`, `POST /register/options`, `POST /register/verify`, `PATCH /:passkeyId`, `DELETE /:passkeyId`, `POST /login/options`, `POST /login/verify`) with replay protection, rate limiting, and last-auth-method lockout guard.
  - Added admin passkey APIs (`GET /user/admin-api/passkeys` and `DELETE /user/admin-api/passkeys/:passkeyId`) with role-rank enforcement.
  - Added `delegated:profile:passkey:*` and `admin:profile:passkey:*` scopes, `passkey.*` configuration options, and `passkey` login history tracking.
  - Added built-in passkey login (auto-prompt, Conditional UI autofill, and **Continue with Passkey** button), post-login `/register-passkey` enrollment prompt, and localized UI strings.
  - Added Passkeys feature guide and Delegated/Admin API documentation, plus unit and integration tests.

## 2.0.4

- Added configuration options for user search filtering and privileges in `options.json`:
  - `admin-api.user.search.search-fields` and `admin-api.user.search.strict-match-fields`.
  - `admin-api.privilege.user.search.can-use-id` and `admin-api.privilege.user.search.can-use-fullname`.
  - `admin-api.user.search-results.limit`.
  - `user.search.search-fields` and `user.search.strict-match-fields`.
  - `privilege.user.search.can-use-id` and `privilege.user.search.can-use-fullname`.
- Added interactive `ScopesViewer` and `OptionsViewer` components with configuration reference pages in documentation.
- Documented dynamic scope lifecycle, token refreshing, and client-specific permission handling.

## 2.0.3

- Implemented OAuth scope validation and recalculation utilities.
- Updated Redis adapter token handling and cache invalidation.

## 2.0.2

- Refactored OTP input to interactive slotted UI component.
- Modernized verification code email template.

## 2.0.1

- Updated verification email subject line and simplified template styling.

## 2.0.0

- Added PKCE default public client support, automatic secret clearing on public clients, and `OAuthGrant` enum.
