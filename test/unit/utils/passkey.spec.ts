import { expect } from "chai";
import sinon from "sinon";
import { generateRegistrationOptions } from "@simplewebauthn/server";

import { RedisPrefixes } from "../../../src/enum/redis.js";
import { Configuration } from "../../../src/singleton/configuration.js";
import { Redis } from "../../../src/singleton/redis.js";
import {
  consumePasskeyChallenge,
  ensureWebCryptoGlobals,
  getPasskeyConfig,
  savePasskeyChallenge,
  toPublicPasskey,
} from "../../../src/utils/passkey.js";

describe("Passkey Utils", () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe("getPasskeyConfig", () => {
    it("should derive rpID, rpName, and origins from system settings when passkey overrides are empty", () => {
      const configStub = sandbox.stub(Configuration, "get");
      configStub.withArgs("system.app-host").returns("https://auth.example.com:8443/");
      configStub.withArgs("system.app-port").returns(8443);
      configStub.withArgs("system.app-name").returns("Acme Auth");
      configStub.withArgs("passkey.rp-id").returns("");
      configStub.withArgs("passkey.rp-name").returns("");
      configStub.withArgs("passkey.origins").returns([]);
      configStub.withArgs("passkey.user-verification").returns("preferred");
      configStub.withArgs("passkey.challenge-lifetime").returns(300);
      configStub.withArgs("passkey.max-per-user").returns(10);

      const cfg = getPasskeyConfig();
      expect(cfg.rpID).to.equal("auth.example.com");
      expect(cfg.rpName).to.equal("Acme Auth");
      expect(cfg.origins).to.deep.equal(["https://auth.example.com:8443"]);
      expect(cfg.userVerification).to.equal("preferred");
      expect(cfg.challengeLifetime).to.equal(300);
      expect(cfg.maxPerUser).to.equal(10);
    });

    it("should include localhost with system.app-port when app-host uses default localhost port", () => {
      const configStub = sandbox.stub(Configuration, "get");
      configStub.withArgs("system.app-host").returns("http://localhost:2000");
      configStub.withArgs("system.app-port").returns(8888);
      configStub.withArgs("system.app-name").returns("Liquid");
      configStub.withArgs("passkey.rp-id").returns("");
      configStub.withArgs("passkey.rp-name").returns("");
      configStub.withArgs("passkey.origins").returns([]);
      configStub.withArgs("passkey.user-verification").returns("preferred");
      configStub.withArgs("passkey.challenge-lifetime").returns(300);
      configStub.withArgs("passkey.max-per-user").returns(10);

      const cfg = getPasskeyConfig();
      expect(cfg.rpID).to.equal("localhost");
      expect(cfg.origins).to.deep.equal(["http://localhost:2000", "http://localhost:8888"]);
    });

    it("should respect explicit overrides and fallback invalid userVerification to preferred", () => {
      const configStub = sandbox.stub(Configuration, "get");
      configStub.withArgs("system.app-host").returns("http://localhost:2000");
      configStub.withArgs("system.app-name").returns("Liquid");
      configStub.withArgs("passkey.rp-id").returns("example.com");
      configStub.withArgs("passkey.rp-name").returns("Example");
      configStub.withArgs("passkey.origins").returns(["https://app.example.com/", "android:apk-key-hash:abc"]);
      configStub.withArgs("passkey.user-verification").returns("invalid_value");
      configStub.withArgs("passkey.challenge-lifetime").returns(120);
      configStub.withArgs("passkey.max-per-user").returns(5);

      const cfg = getPasskeyConfig();
      expect(cfg.rpID).to.equal("example.com");
      expect(cfg.rpName).to.equal("Example");
      expect(cfg.origins).to.deep.equal(["https://app.example.com", "android:apk-key-hash:abc"]);
      expect(cfg.userVerification).to.equal("preferred");
      expect(cfg.challengeLifetime).to.equal(120);
      expect(cfg.maxPerUser).to.equal(5);
    });
  });

  describe("Challenge store (Redis mode)", () => {
    it("should save and atomically consume a matching challenge via Redis", async () => {
      const configStub = sandbox.stub(Configuration, "get");
      configStub.withArgs("privilege.can-use-cache").returns(true);
      configStub.withArgs("passkey.challenge-lifetime").returns(300);

      const setExStub = sandbox.stub(Redis, "setEx").resolves(undefined as any);
      const getAndDelStub = sandbox.stub(Redis, "getAndDel");

      const challengeId = await savePasskeyChallenge({
        challenge: "abc123",
        flow: "register",
        userId: "user-1",
      });

      expect(challengeId).to.be.a("string").with.lengthOf(32);
      expect(setExStub).to.have.been.calledOnceWithExactly(
        `${RedisPrefixes.PASSKEY_CHALLENGE}${challengeId}`,
        JSON.stringify({ challenge: "abc123", flow: "register", userId: "user-1" }),
        300,
      );

      getAndDelStub.resolves(JSON.stringify({ challenge: "abc123", flow: "register", userId: "user-1" }));
      const consumed = await consumePasskeyChallenge(challengeId, "register", "user-1");
      expect(consumed).to.deep.equal({ challenge: "abc123", flow: "register", userId: "user-1" });
      expect(getAndDelStub).to.have.been.calledOnceWithExactly(`${RedisPrefixes.PASSKEY_CHALLENGE}${challengeId}`);
    });

    it("should reject a challenge when flow or userId does not match", async () => {
      const configStub = sandbox.stub(Configuration, "get");
      configStub.withArgs("privilege.can-use-cache").returns(true);

      sandbox.stub(Redis, "getAndDel").resolves(JSON.stringify({ challenge: "abc123", flow: "register", userId: "user-1" }));

      expect(await consumePasskeyChallenge("cid", "login")).to.be.null;
      expect(await consumePasskeyChallenge("cid", "register", "user-2")).to.be.null;
    });
  });

  describe("toPublicPasskey", () => {
    it("should expose only safe metadata and strip publicKey", () => {
      const createdAt = new Date("2026-01-01T00:00:00.000Z");
      const result = toPublicPasskey({
        _id: "pk-1" as any,
        userId: "u-1",
        credentialId: "cred-id",
        publicKey: "secret-cose-bytes",
        counter: 3,
        transports: ["internal"],
        deviceType: "multiDevice",
        backedUp: true,
        aaguid: "0000",
        name: "MacBook Touch ID",
        createdAt,
      });

      expect(result).to.deep.equal({
        _id: "pk-1",
        name: "MacBook Touch ID",
        deviceType: "multiDevice",
        backedUp: true,
        transports: ["internal"],
        lastUsedAt: null,
        createdAt,
      });
      expect((result as any).publicKey).to.be.undefined;
      expect((result as any).credentialId).to.be.undefined;
    });
  });

  describe("ensureWebCryptoGlobals", () => {
    it("should polyfill missing SubtleCrypto so generateRegistrationOptions succeeds on Node 18", async () => {
      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "SubtleCrypto");
      Object.defineProperty(globalThis, "SubtleCrypto", { value: undefined, configurable: true });

      try {
        ensureWebCryptoGlobals();
        expect(globalThis.SubtleCrypto).to.not.be.undefined;
        const opts = await generateRegistrationOptions({
          rpName: "Liquid",
          rpID: "localhost",
          userName: "john_doe",
        });
        expect(opts.challenge).to.be.a("string");
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(globalThis, "SubtleCrypto", originalDescriptor);
        }
      }
    });
  });
});
