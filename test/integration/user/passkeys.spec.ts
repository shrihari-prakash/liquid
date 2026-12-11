import crypto from "crypto";
import * as chai from "chai";
import { request } from "chai-http";

import app from "../../../src/index";
import LoginHistoryModel from "../../../src/model/mongo/login-history";
import PasskeyChallengeModel from "../../../src/model/mongo/passkey-challenge";
import PasskeyModel from "../../../src/model/mongo/passkey";
import UserModel from "../../../src/model/mongo/user";
import { Configuration } from "../../../src/singleton/configuration";

import MemoryStore from "../store";
import { MockData, setupUsers } from "../utils/records";

const userAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

function createTestAuthenticator() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  const credentialIdBuf = crypto.randomBytes(32);
  const credentialId = credentialIdBuf.toString("base64url");
  let counter = 0;

  // COSE EC2 P-256 ES256 key map: { 1: 2, 3: -7, -1: 1, -2: x, -3: y }
  const cosePublicKey = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);

  function createRegistrationResponse(challenge: string, origin: string, rpId: string, userId: string) {
    counter += 1;
    const rpIdHash = crypto.createHash("sha256").update(rpId).digest();
    const flags = Buffer.from([0x45]); // UP (0x01) + UV (0x04) + AT (0x40)
    const counterBuf = Buffer.alloc(4);
    counterBuf.writeUInt32BE(counter);
    const aaguid = Buffer.alloc(16, 0);
    const credLenBuf = Buffer.alloc(2);
    credLenBuf.writeUInt16BE(credentialIdBuf.length);

    const authData = Buffer.concat([rpIdHash, flags, counterBuf, aaguid, credLenBuf, credentialIdBuf, cosePublicKey]);

    // CBOR map: { "fmt": "none", "attStmt": {}, "authData": authData }
    const authDataHeader =
      authData.length < 256
        ? Buffer.from([0x58, authData.length])
        : Buffer.from([0x59, (authData.length >> 8) & 0xff, authData.length & 0xff]);

    const attestationObject = Buffer.concat([
      Buffer.from([0xa3, 0x63]),
      Buffer.from("fmt"),
      Buffer.from([0x64]),
      Buffer.from("none"),
      Buffer.from([0x67]),
      Buffer.from("attStmt"),
      Buffer.from([0xa0, 0x68]),
      Buffer.from("authData"),
      authDataHeader,
      authData,
    ]);

    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge,
        origin,
        crossOrigin: false,
      }),
    );

    return {
      id: credentialId,
      rawId: credentialId,
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: clientDataJSON.toString("base64url"),
        attestationObject: attestationObject.toString("base64url"),
        transports: ["internal", "hybrid"],
      },
      _userId: userId,
    };
  }

  function createAuthenticationResponse(challenge: string, origin: string, rpId: string, bumpCounter = true) {
    if (bumpCounter) counter += 1;
    const rpIdHash = crypto.createHash("sha256").update(rpId).digest();
    const flags = Buffer.from([0x05]); // UP (0x01) + UV (0x04)
    const counterBuf = Buffer.alloc(4);
    counterBuf.writeUInt32BE(counter);
    const authenticatorData = Buffer.concat([rpIdHash, flags, counterBuf]);

    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge,
        origin,
        crossOrigin: false,
      }),
    );
    const clientDataHash = crypto.createHash("sha256").update(clientDataJSON).digest();
    const signatureBase = Buffer.concat([authenticatorData, clientDataHash]);
    const signature = crypto.sign("sha256", signatureBase, privateKey);

    return {
      id: credentialId,
      rawId: credentialId,
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: clientDataJSON.toString("base64url"),
        authenticatorData: authenticatorData.toString("base64url"),
        signature: signature.toString("base64url"),
      },
    };
  }

  return { credentialId, createRegistrationResponse, createAuthenticationResponse };
}

describe("passkeys", () => {
  const rpId = "localhost";
  const origin = "http://localhost:2000";

  before(async () => {
    Configuration.set("passkey.rp-id", rpId);
    Configuration.set("passkey.origins", origin);
    await setupUsers();
  });

  beforeEach(async () => {
    await PasskeyModel.deleteMany({});
    await PasskeyChallengeModel.deleteMany({});
    await LoginHistoryModel.deleteMany({});
  });

  after(async () => {
    await PasskeyModel.deleteMany({});
    await PasskeyChallengeModel.deleteMany({});
    await LoginHistoryModel.deleteMany({});
  });

  async function registerPasskeyForJohn(name = "MacBook Touch ID") {
    const auth = createTestAuthenticator();
    const optsRes = await request
      .execute(app)
      .post("/user/passkeys/register/options")
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({});

    chai.expect(optsRes.status).to.eql(200);
    const { options, challengeId } = optsRes.body.data;
    const credential = auth.createRegistrationResponse(options.challenge, origin, rpId, MemoryStore.users.user1._id);

    const verifyRes = await request
      .execute(app)
      .post("/user/passkeys/register/verify")
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({ challengeId, credential, name });

    return { auth, optsRes, verifyRes };
  }

  it("should register, list, rename, and remove a passkey", async () => {
    const { verifyRes } = await registerPasskeyForJohn("My Laptop");
    chai.expect(verifyRes.status).to.eql(201);
    const createdPasskey = verifyRes.body.data.passkey;
    chai.expect(createdPasskey.name).to.eql("My Laptop");
    chai.expect(createdPasskey.publicKey).to.be.undefined;

    const listRes = await request
      .execute(app)
      .get("/user/passkeys")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(listRes.status).to.eql(200);
    chai.expect(listRes.body.data.passkeys).to.have.lengthOf(1);
    chai.expect(listRes.body.data.passkeys[0]._id).to.eql(createdPasskey._id);

    const patchRes = await request
      .execute(app)
      .patch(`/user/passkeys/${createdPasskey._id}`)
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({ name: "Work MacBook" });
    chai.expect(patchRes.status).to.eql(200);
    chai.expect(patchRes.body.data.passkey.name).to.eql("Work MacBook");

    // Another user cannot delete john_doe's passkey
    const crossDelete = await request
      .execute(app)
      .delete(`/user/passkeys/${createdPasskey._id}`)
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(crossDelete.status).to.eql(404);

    const delRes = await request
      .execute(app)
      .delete(`/user/passkeys/${createdPasskey._id}`)
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(delRes.status).to.eql(200);
    chai.expect(delRes.body.data.deleted).to.be.true;

    const afterListRes = await request
      .execute(app)
      .get("/user/passkeys")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(afterListRes.body.data.passkeys).to.have.lengthOf(0);
  });

  it("should authenticate via discoverable passkey login, increment counter, and record login history", async () => {
    Configuration.set("user.login.record-successful-attempts", true);
    const { auth, verifyRes } = await registerPasskeyForJohn("Primary Passkey");
    const passkeyId = verifyRes.body.data.passkey._id;

    const loginOptsRes = await request.execute(app).post("/user/passkeys/login/options").send({});
    chai.expect(loginOptsRes.status).to.eql(200);
    const { options, challengeId } = loginOptsRes.body.data;
    chai.expect(options.allowCredentials).to.be.undefined;

    const assertion = auth.createAuthenticationResponse(options.challenge, origin, rpId);
    const loginVerifyRes = await request
      .execute(app)
      .post("/user/passkeys/login/verify")
      .send({ challengeId, credential: assertion, userAgent });

    chai.expect(loginVerifyRes.status).to.eql(200);
    chai.expect(loginVerifyRes.body.data["2faEnabled"]).to.be.false;
    chai.expect(loginVerifyRes.body.data.userInfo.username).to.eql("john_doe");
    chai.expect(loginVerifyRes.body.data.userInfo.password).to.be.undefined;

    const dbPasskey = await PasskeyModel.findById(passkeyId).lean();
    chai.expect(dbPasskey?.counter).to.eql(2);
    chai.expect(dbPasskey?.lastUsedAt).to.not.be.undefined;

    const history = await LoginHistoryModel.findOne({ targetId: MemoryStore.users.user1._id, source: "passkey" });
    chai.expect(history).to.not.be.null;
    chai.expect(history?.success).to.be.true;

    // Replaying the same challengeId must fail
    const replayRes = await request
      .execute(app)
      .post("/user/passkeys/login/verify")
      .send({ challengeId, credential: assertion, userAgent });
    chai.expect(replayRes.status).to.eql(401);

    Configuration.set("user.login.record-successful-attempts", false);
  });

  it("should reject replayed counter on passkey login and record failed attempt", async () => {
    Configuration.set("user.login.record-failed-attempts", true);
    const { auth } = await registerPasskeyForJohn("Counter Test");

    const loginOptsRes = await request
      .execute(app)
      .post("/user/passkeys/login/options")
      .send({ username: "john_doe" });
    chai.expect(loginOptsRes.status).to.eql(200);
    chai.expect(loginOptsRes.body.data.options.allowCredentials).to.have.lengthOf(1);

    // Do NOT bump counter (stays at 1, equal to stored counter 1)
    const staleAssertion = auth.createAuthenticationResponse(loginOptsRes.body.data.options.challenge, origin, rpId, false);
    const res = await request
      .execute(app)
      .post("/user/passkeys/login/verify")
      .send({ challengeId: loginOptsRes.body.data.challengeId, credential: staleAssertion, userAgent });

    chai.expect(res.status).to.eql(401);
    const failedHistory = await LoginHistoryModel.findOne({
      targetId: MemoryStore.users.user1._id,
      source: "passkey",
      success: false,
    });
    chai.expect(failedHistory?.reason).to.eql("passkey_rejected");
    Configuration.set("user.login.record-failed-attempts", false);
  });

  it("should prevent deleting the last passkey if user has no password and no SSO", async () => {
    const { verifyRes } = await registerPasskeyForJohn("Only Auth Method");
    const passkeyId = verifyRes.body.data.passkey._id;

    const originalUser = await UserModel.findById(MemoryStore.users.user1._id).select("+password").lean();
    await UserModel.updateOne({ _id: MemoryStore.users.user1._id }, { $unset: { password: "" } });

    try {
      const delRes = await request
        .execute(app)
        .delete(`/user/passkeys/${passkeyId}`)
        .set({ Authorization: "Bearer john_doe_access_token" });
      chai.expect(delRes.status).to.eql(400);
      chai.expect(delRes.body.additionalInfo.reason).to.eql("CannotRemoveLastAuthMethod");
    } finally {
      if (originalUser?.password) {
        await UserModel.updateOne({ _id: MemoryStore.users.user1._id }, { $set: { password: originalUser.password } });
      }
    }
  });

  it("should enforce max-per-user limit on registration", async () => {
    Configuration.set("passkey.max-per-user", 1);
    try {
      const { verifyRes } = await registerPasskeyForJohn("First Key");
      chai.expect(verifyRes.status).to.eql(201);

      const secondOpts = await request
        .execute(app)
        .post("/user/passkeys/register/options")
        .set({ Authorization: "Bearer john_doe_access_token" })
        .send({});
      chai.expect(secondOpts.status).to.eql(400);
      chai.expect(secondOpts.body.additionalInfo.reason).to.eql("PasskeyLimitReached");
    } finally {
      Configuration.set("passkey.max-per-user", 10);
    }
  });

  it("should report hasPasskey=false before registration and hasPasskey=true after registration on password login", async () => {
    const beforeLoginRes = await request
      .execute(app)
      .post("/user/login")
      .send({ username: MockData.users.user1.username, password: MockData.users.user1.password, userAgent });
    chai.expect(beforeLoginRes.status).to.eql(200);
    chai.expect(beforeLoginRes.body.data.hasPasskey).to.be.false;

    await registerPasskeyForJohn("Seamless Key");

    const afterLoginRes = await request
      .execute(app)
      .post("/user/login")
      .send({ username: MockData.users.user1.username, password: MockData.users.user1.password, userAgent });
    chai.expect(afterLoginRes.status).to.eql(200);
    chai.expect(afterLoginRes.body.data.hasPasskey).to.be.true;
  });
});
