---
title: Passkeys (WebAuthn)
---

# Passkeys (WebAuthn / FIDO2)

Liquid supports passwordless authentication with **Passkeys** (WebAuthn / FIDO2), enabling users to sign in with Touch ID, Face ID, Windows Hello, synced password-manager passkeys, or hardware security keys.

---

## Key Capabilities

- **Passwordless & Discoverable Login**: Users can sign in from `/login` with zero typing via **Continue with Passkey**, automatic browser passkey prompts (when a passkey has been used on that browser), or **Passkey Autofill (Conditional UI)** on the username field.
- **Automatic Post-Login Enrollment**: After signing in with a password, 2FA, or Google SSO, users without a passkey are automatically prompted on `/register-passkey` to add one (or skip for now) before continuing to OAuth authorization.
- **Delegated Management APIs**: Client applications can list, add, rename, and remove passkeys on behalf of users using standard OAuth scopes (`delegated:profile:passkey:read` and `delegated:profile:passkey:write`).
- **Redis & MongoDB Dual-Mode Challenges**: Ephemeral registration/authentication challenges are stored atomically in Redis when `privilege.can-use-cache` is enabled, and automatically fall back to a TTL-indexed MongoDB collection when caching is disabled.
- **2FA & Audit Integration**: Verified passkeys with User Verification (`uv`) satisfy MFA directly without triggering a redundant email OTP. All successful and rejected passkey logins are recorded in login history (`source: "passkey"`).

---

## Setup & Configuration

### Minimal Configuration (`.env` or `app-config.service.json`)

Enable passkeys with a single flag:

```env
PASSKEY_ENABLED=true
```

Restart the Liquid server whenever `.env` values change.

### All Passkey Options

| Option Name | Env Variable | Default | Description |
| --- | --- | --- | --- |
| `passkey.enabled` | `PASSKEY_ENABLED` | `false` | Enables `/user/passkeys/*` APIs and the passkey UI on `/login` and `/register-passkey`. |
| `passkey.rp-id` | `PASSKEY_RP_ID` | Hostname of `system.app-host` | Relying Party ID (domain) bound to credentials. Must match or be a registrable suffix of your auth origin. |
| `passkey.rp-name` | `PASSKEY_RP_NAME` | `system.app-name` | Human-readable service name shown in browser passkey prompts. |
| `passkey.origins` | `PASSKEY_ORIGINS` | `[system.app-host]` (plus `http://localhost:<system.app-port>` if `system.app-host` uses `localhost`) | Comma-separated list of allowed WebAuthn origins (e.g. `https://auth.example.com`). |
| `passkey.challenge-lifetime` | `PASSKEY_CHALLENGE_LIFETIME` | `300` | Challenge expiry in seconds. |
| `passkey.max-per-user` | `PASSKEY_MAX_PER_USER` | `10` | Maximum number of passkeys a single user account can register. |
| `passkey.user-verification` | `PASSKEY_USER_VERIFICATION` | `preferred` | WebAuthn user verification requirement: `required`, `preferred`, or `discouraged`. |

:::info

`passkey.enabled` is included in `system.exposed-options.insecure`, so Liquid's built-in UI automatically detects when passkeys are enabled.

:::

---

## Built-in UI Flow

### 1. First Login & Automatic Passkey Prompt

1. User signs in via username/password, 2FA, or Google SSO.
2. Liquid returns `hasPasskey: false` if the account has no registered passkeys.
3. The UI redirects to `/register-passkey` (preserving OAuth parameters such as `client_id`, `redirect_uri`, `scope`, `state`, and `code_challenge`).
4. Clicking **Create Passkey** calls `POST /user/passkeys/register/options` → `navigator.credentials.create()` → `POST /user/passkeys/register/verify` using the active login session cookie, marks a local browser hint (`liquid.has_passkey`), and forwards the user to `/oauth/authorize` or `/consent`.
5. Clicking **Skip for now** skips the prompt for the current browser tab session and continues to `/oauth/authorize` or `/consent`.

### 2. Subsequent Logins

- **Auto-prompt**: If the browser has previously registered or logged in with a passkey (`liquid.has_passkey`), `/login` automatically prompts for passkey authentication on page load (falling back cleanly if dismissed).
- **Autofill (Conditional UI)**: On any browser supporting Conditional Mediation, clicking the **Username or Email** field surfaces saved passkeys in the browser's autofill menu.
- **One-click button**: Clicking **Continue with Passkey** triggers discoverable WebAuthn login (`POST /user/passkeys/login/options` → `navigator.credentials.get()` → `POST /user/passkeys/login/verify`), establishes the Liquid session, and redirects to `/oauth/authorize` or `/consent`.

---

## Client App Passkey Management

Consuming applications can build their own "Security / Passkeys" settings screen using Liquid's OAuth-protected APIs (see [Delegated API Documentation](/api-documentation/API-Documentation-Delegated#list-passkeys)):

- `GET /user/passkeys` — List registered passkeys (`delegated:profile:passkey:read`)
- `POST /user/passkeys/register/options` + `POST /user/passkeys/register/verify` — Add another passkey (`delegated:profile:passkey:write`)
- `PATCH /user/passkeys/:passkeyId` — Rename a passkey (`delegated:profile:passkey:write`)
- `DELETE /user/passkeys/:passkeyId` — Remove a passkey (`delegated:profile:passkey:write`)

### What Works From Any Domain vs. Same-Domain Rules

| Action | Same Root Domain (`app.example.com` + `auth.example.com`) | Different Root Domain (`myapp.com` + `auth.vendor.com`) |
| --- | --- | --- |
| **List passkeys** (`GET /user/passkeys`) | Works directly from client app | Works directly from client app |
| **Rename passkey** (`PATCH /user/passkeys/:passkeyId`) | Works directly from client app | Works directly from client app |
| **Remove passkey** (`DELETE /user/passkeys/:passkeyId`) | Works directly from client app | Works directly from client app |
| **Add passkey** (`POST /user/passkeys/register/*`) | Works directly from client app when `PASSKEY_RP_ID=example.com` and `PASSKEY_ORIGINS` includes both origins | Must run on Liquid's origin (`/register-passkey` after login or via redirect from your Settings page) |

Why this distinction exists:
- **List, rename, and remove** are plain JSON REST endpoints authenticated with an OAuth `Bearer` token (`delegated:profile:passkey:read` / `write`). They do not invoke WebAuthn in the browser, so there is no `rpId` restriction. Liquid's CORS configuration automatically allows the origin of every registered client's `redirectUris` (or origins added to `CORS_ALLOWED_ORIGINS`).
- **Adding or signing in with a passkey** uses the browser WebAuthn API (`navigator.credentials`), which browsers restrict to the relying party's own domain (`rpId`). From a completely different domain (`myapp.com`), users enroll passkeys on Liquid (`/register-passkey`) — either automatically right after login or by linking from your Settings page to Liquid's `/register-passkey` with your OAuth parameters.

:::tip Lockout Protection

`DELETE /user/passkeys/:passkeyId` automatically rejects removing a user's last passkey if the account has neither a password nor Google SSO enabled (`CannotRemoveLastAuthMethod`).

:::

## Admin Passkey Management

Admins can inspect or revoke a user's passkeys for support or account recovery using the [Admin Passkey APIs](/api-documentation/API-Documentation-Admin#list-user-passkeys):

- `GET /user/admin-api/passkeys?target=<userId>` — List a user's passkeys (`admin:profile:passkey:read`)
- `DELETE /user/admin-api/passkeys/:passkeyId` — Revoke a user's passkey (`admin:profile:passkey:write`)

---

## Production & Local Testing Guide

### Subdomains & Cross-Origin Setup

- **Client app only redirects to Liquid `/login` (standard OAuth flow)**: The default `PASSKEY_RP_ID` (derived from `system.app-host`) works with no extra configuration.
- **Sibling subdomains calling `/user/passkeys/register/*` directly** (e.g. Liquid at `https://auth.example.com`, client at `https://app.example.com`): Set `PASSKEY_RP_ID=example.com`, list all permitted origins in `PASSKEY_ORIGINS` (`https://auth.example.com,https://app.example.com`), and ensure `https://app.example.com` is allowed by CORS (`redirectUris` or `CORS_ALLOWED_ORIGINS`). Passkeys bound to `example.com` then work across both subdomains.
- **Separate root domains** (e.g. Liquid at `https://auth.vendor.com`, client at `https://myapp.com`): Keep WebAuthn login and enrollment on Liquid's hosted pages, or host/proxy Liquid under a subdomain of your app (`https://auth.myapp.com` with `PASSKEY_RP_ID=myapp.com`).

### Production Checklist

- **HTTPS required**: Browsers require HTTPS for WebAuthn in production (`localhost` is the only plain-HTTP exception).
- **Reverse proxy**: Set `SYSTEM_REVERSE_PROXY_MODE=true`, `SYSTEM_APP_HOST=https://auth.example.com`, and `COOKIE_SECURE=true`.

### Local Development Tips

- Always access the UI via `http://localhost:<port>` rather than `http://127.0.0.1:<port>` (WebAuthn rejects IP addresses as RP IDs).
- Set `COOKIE_SECURE=false` in `.env` during local plain-HTTP development so `express-session` sets session cookies across `/login`, `/register-passkey`, and `/oauth/authorize`.
- If testing with a public OAuth client (default), include PKCE parameters when opening `/login` directly:
  `http://localhost:8888/login?code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256`
- In Chrome DevTools, open **More tools → WebAuthn** to emulate a virtual platform authenticator without touching your OS keychain.
