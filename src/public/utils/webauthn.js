import { post } from "./api.js";
import { afterLogin } from "./utils.js";

const BROWSER_PASSKEY_HINT_KEY = "liquid.has_passkey";
const PASSKEY_SKIP_PREFIX = "liquid.passkey.skipped.";

export function isWebAuthnSupported() {
  return typeof window !== "undefined" && Boolean(window.PublicKeyCredential);
}

export function hasBrowserPasskeyHint() {
  try {
    return localStorage.getItem(BROWSER_PASSKEY_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setBrowserPasskeyHint(present) {
  try {
    if (present) {
      localStorage.setItem(BROWSER_PASSKEY_HINT_KEY, "1");
    } else {
      localStorage.removeItem(BROWSER_PASSKEY_HINT_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function dismissPasskeyPrompt(userId) {
  if (!userId) return;
  try {
    sessionStorage.setItem(`${PASSKEY_SKIP_PREFIX}${userId}`, "1");
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function isPasskeyPromptDismissed(userId) {
  if (!userId) return false;
  try {
    return sessionStorage.getItem(`${PASSKEY_SKIP_PREFIX}${userId}`) === "1";
  } catch {
    return false;
  }
}

function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBuffer(base64url) {
  const padding = "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function toPublicKeyRequestOptions(optionsJSON) {
  if (typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function") {
    return PublicKeyCredential.parseRequestOptionsFromJSON(optionsJSON);
  }
  const publicKey = {
    ...optionsJSON,
    challenge: base64UrlToBuffer(optionsJSON.challenge),
  };
  if (Array.isArray(optionsJSON.allowCredentials)) {
    publicKey.allowCredentials = optionsJSON.allowCredentials.map((cred) => ({
      ...cred,
      id: base64UrlToBuffer(cred.id),
    }));
  }
  return publicKey;
}

function toPublicKeyCreationOptions(optionsJSON) {
  if (typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function") {
    return PublicKeyCredential.parseCreationOptionsFromJSON(optionsJSON);
  }
  const publicKey = {
    ...optionsJSON,
    challenge: base64UrlToBuffer(optionsJSON.challenge),
    user: {
      ...optionsJSON.user,
      id: base64UrlToBuffer(optionsJSON.user.id),
    },
  };
  if (Array.isArray(optionsJSON.excludeCredentials)) {
    publicKey.excludeCredentials = optionsJSON.excludeCredentials.map((cred) => ({
      ...cred,
      id: base64UrlToBuffer(cred.id),
    }));
  }
  return publicKey;
}

function serializeCredential(credential) {
  if (typeof credential.toJSON === "function") {
    return credential.toJSON();
  }
  const res = credential.response;
  const serialized = {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    clientExtensionResults: credential.getClientExtensionResults ? credential.getClientExtensionResults() : {},
    response: {
      clientDataJSON: bufferToBase64Url(res.clientDataJSON),
    },
  };
  if (credential.authenticatorAttachment) {
    serialized.authenticatorAttachment = credential.authenticatorAttachment;
  }
  if (res.attestationObject) {
    serialized.response.attestationObject = bufferToBase64Url(res.attestationObject);
    if (typeof res.getTransports === "function") {
      serialized.response.transports = res.getTransports();
    }
  } else {
    serialized.response.authenticatorData = bufferToBase64Url(res.authenticatorData);
    serialized.response.signature = bufferToBase64Url(res.signature);
    if (res.userHandle) {
      serialized.response.userHandle = bufferToBase64Url(res.userHandle);
    }
  }
  return serialized;
}

export async function loginWithPasskey({ mediation, signal } = {}) {
  const optionsResult = await post("/user/passkeys/login/options", {}, { json: true });
  if (!optionsResult.ok || !optionsResult.data?.data?.options) {
    return optionsResult;
  }

  const { options, challengeId } = optionsResult.data.data;
  const credential = await navigator.credentials.get({
    publicKey: toPublicKeyRequestOptions(options),
    ...(mediation ? { mediation } : {}),
    ...(signal ? { signal } : {}),
  });

  if (!credential) {
    return { ok: false, status: 400, data: null, error: { error: "PasskeyCancelled" } };
  }

  return await post(
    "/user/passkeys/login/verify",
    {
      challengeId,
      credential: serializeCredential(credential),
      userAgent: window.navigator.userAgent,
    },
    { json: true },
  );
}

export async function registerPasskey() {
  const optionsResult = await post("/user/passkeys/register/options", {}, { json: true });
  if (!optionsResult.ok || !optionsResult.data?.data?.options) {
    return optionsResult;
  }

  const { options, challengeId } = optionsResult.data.data;
  const credential = await navigator.credentials.create({
    publicKey: toPublicKeyCreationOptions(options),
  });

  if (!credential) {
    return { ok: false, status: 400, data: null, error: { error: "PasskeyCancelled" } };
  }

  return await post(
    "/user/passkeys/register/verify",
    {
      challengeId,
      credential: serializeCredential(credential),
    },
    { json: true },
  );
}

export async function completeAuthFlow(data, configuration) {
  if (data?.usedPasskey) {
    setBrowserPasskeyHint(true);
    return afterLogin(configuration);
  }
  const userId = data?.userInfo?._id;
  if (
    configuration["passkey.enabled"] &&
    isWebAuthnSupported() &&
    data?.hasPasskey === false &&
    !isPasskeyPromptDismissed(userId)
  ) {
    window.location = `/register-passkey${window.location.search}`;
    return;
  }
  return afterLogin(configuration);
}
