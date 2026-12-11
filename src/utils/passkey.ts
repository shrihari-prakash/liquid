import { webcrypto } from "crypto";
import { nanoid } from "nanoid";

// @simplewebauthn/server v14 expects WebCrypto globals (added globally in Node 19+)
export function ensureWebCryptoGlobals() {
  if (!(globalThis as any).crypto) {
    Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
  }
  if (!(globalThis as any).SubtleCrypto) {
    const SubtleCtor = (webcrypto.subtle as any)?.constructor || function SubtleCrypto() {};
    Object.defineProperty(globalThis, "SubtleCrypto", { value: SubtleCtor, configurable: true });
  }
}

ensureWebCryptoGlobals();

import { RedisPrefixes } from "../enum/redis.js";
import PasskeyChallengeModel from "../model/mongo/passkey-challenge.js";
import { PasskeyInterface } from "../model/mongo/passkey.js";
import { Configuration } from "../singleton/configuration.js";
import { Redis } from "../singleton/redis.js";

export type PasskeyFlow = "register" | "login";

export interface StoredPasskeyChallenge {
  challenge: string;
  flow: PasskeyFlow;
  userId?: string;
}

const VALID_USER_VERIFICATION = new Set(["required", "preferred", "discouraged"]);

function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      return new URL(trimmed).origin;
    } catch {
      return trimmed.replace(/\/+$/, "");
    }
  }
  return trimmed;
}

export function getPasskeyConfig() {
  const appHost = (Configuration.get("system.app-host") as string) || "http://localhost:2000";
  const appPort = Configuration.get("system.app-port") as number | undefined;
  const configuredRpId = (Configuration.get("passkey.rp-id") as string) || "";
  const configuredRpName = (Configuration.get("passkey.rp-name") as string) || "";
  const configuredOrigins = (Configuration.get("passkey.origins") as string[]) || [];
  const configuredUv = (Configuration.get("passkey.user-verification") as string) || "preferred";

  let defaultRpId = "localhost";
  let defaultOrigins = [normalizeOrigin(appHost)];
  try {
    const parsedHost = new URL(appHost);
    defaultRpId = parsedHost.hostname;
    if (
      appPort &&
      parsedHost.hostname === "localhost" &&
      String(appPort) !== (parsedHost.port || (parsedHost.protocol === "https:" ? "443" : "80"))
    ) {
      defaultOrigins.push(`${parsedHost.protocol}//localhost:${appPort}`);
    }
  } catch {
    defaultRpId = "localhost";
  }

  const origins = configuredOrigins.length > 0 ? configuredOrigins.map(normalizeOrigin) : defaultOrigins;

  return {
    rpID: configuredRpId.trim() || defaultRpId,
    rpName: configuredRpName.trim() || (Configuration.get("system.app-name") as string) || "Liquid",
    origins,
    challengeLifetime: (Configuration.get("passkey.challenge-lifetime") as number) || 300,
    maxPerUser: (Configuration.get("passkey.max-per-user") as number) || 10,
    userVerification: (VALID_USER_VERIFICATION.has(configuredUv) ? configuredUv : "preferred") as
      | "required"
      | "preferred"
      | "discouraged",
  };
}

export async function savePasskeyChallenge(payload: StoredPasskeyChallenge): Promise<string> {
  const challengeId = nanoid(32);
  const ttl = (Configuration.get("passkey.challenge-lifetime") as number) || 300;

  if (Configuration.get("privilege.can-use-cache")) {
    await Redis.setEx(`${RedisPrefixes.PASSKEY_CHALLENGE}${challengeId}`, JSON.stringify(payload), ttl);
    return challengeId;
  }

  await new PasskeyChallengeModel({
    challengeId,
    challenge: payload.challenge,
    flow: payload.flow,
    ...(payload.userId ? { userId: payload.userId } : {}),
  }).save();

  return challengeId;
}

export async function consumePasskeyChallenge(
  challengeId: string,
  expectedFlow: PasskeyFlow,
  expectedUserId?: string,
): Promise<StoredPasskeyChallenge | null> {
  if (!challengeId) return null;

  let record: StoredPasskeyChallenge | null = null;

  if (Configuration.get("privilege.can-use-cache")) {
    const key = `${RedisPrefixes.PASSKEY_CHALLENGE}${challengeId}`;
    const raw = await Redis.getAndDel(key);
    if (raw) {
      record = JSON.parse(raw) as StoredPasskeyChallenge;
    }
  } else {
    const doc = await PasskeyChallengeModel.findOneAndDelete({
      challengeId,
      flow: expectedFlow,
    }).lean();
    if (doc) {
      record = {
        challenge: doc.challenge,
        flow: doc.flow as PasskeyFlow,
        userId: doc.userId ? doc.userId.toString() : undefined,
      };
    }
  }

  if (!record || record.flow !== expectedFlow) {
    return null;
  }
  if (expectedUserId && record.userId !== expectedUserId) {
    return null;
  }
  return record;
}

export function toPublicPasskey(passkey: PasskeyInterface) {
  return {
    _id: passkey._id,
    name: passkey.name,
    deviceType: passkey.deviceType,
    backedUp: passkey.backedUp,
    transports: passkey.transports || [],
    lastUsedAt: passkey.lastUsedAt || null,
    createdAt: passkey.createdAt || null,
  };
}
