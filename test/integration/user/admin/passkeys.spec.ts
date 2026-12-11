import * as chai from "chai";
import { request } from "chai-http";

import app from "../../../../src/index";
import PasskeyModel from "../../../../src/model/mongo/passkey";
import TokenModel from "../../../../src/model/mongo/token";
import UserModel from "../../../../src/model/mongo/user";
import MemoryStore from "../../store";
import { setupUsers } from "../../utils/records";

describe("admin-api.passkeys", () => {
  before(setupUsers);

  beforeEach(async () => {
    await PasskeyModel.deleteMany({});
    await TokenModel.updateOne({ accessToken: "john_doe_access_token" }, { $set: { scope: ["*"] } });
    await UserModel.updateOne({ _id: MemoryStore.users.user1._id }, { $set: { role: "super_admin" } });
  });

  after(async () => {
    await PasskeyModel.deleteMany({});
    await TokenModel.updateOne({ accessToken: "john_doe_access_token" }, { $set: { scope: ["*"] } });
    await UserModel.updateOne({ _id: MemoryStore.users.user1._id }, { $set: { role: "user" } });
    await UserModel.updateOne({ _id: MemoryStore.users.user2._id }, { $set: { role: "user" } });
  });

  it("should list and revoke another user's passkeys via admin API", async () => {
    const passkey = await new PasskeyModel({
      userId: MemoryStore.users.user2._id,
      credentialId: "admin_test_cred_1",
      publicKey: "cHVibGljX2tleQ",
      counter: 1,
      transports: ["internal"],
      deviceType: "multiDevice",
      backedUp: true,
      name: "Rick MacBook",
    }).save();

    const listRes = await request
      .execute(app)
      .get("/user/admin-api/passkeys")
      .query({ target: String(MemoryStore.users.user2._id) })
      .set({ Authorization: "Bearer john_doe_access_token" });

    chai.expect(listRes.status).to.eql(200);
    chai.expect(listRes.body.data.passkeys).to.have.lengthOf(1);
    chai.expect(listRes.body.data.passkeys[0].name).to.eql("Rick MacBook");
    chai.expect(listRes.body.data.passkeys[0].publicKey).to.be.undefined;
    chai.expect(listRes.body.data.passkeys[0].credentialId).to.be.undefined;

    const delRes = await request
      .execute(app)
      .delete(`/user/admin-api/passkeys/${passkey._id}`)
      .set({ Authorization: "Bearer john_doe_access_token" });

    chai.expect(delRes.status).to.eql(200);
    chai.expect(delRes.body.data.deleted).to.be.true;
    chai.expect(await PasskeyModel.findById(passkey._id)).to.be.null;
  });

  it("should reject missing target or insufficient scope", async () => {
    const badQuery = await request
      .execute(app)
      .get("/user/admin-api/passkeys")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(badQuery.status).to.eql(400);

    await TokenModel.updateOne(
      { accessToken: "john_doe_access_token" },
      { $set: { scope: ["delegated:all"] } },
    );
    const forbiddenList = await request
      .execute(app)
      .get("/user/admin-api/passkeys")
      .query({ target: String(MemoryStore.users.user2._id) })
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(forbiddenList.status).to.eql(401);
  });

  it("should prevent a lower-ranked admin from revoking a higher-ranked user's passkey", async () => {
    await UserModel.updateOne({ _id: MemoryStore.users.user1._id }, { $set: { role: "admin" } });
    await UserModel.updateOne({ _id: MemoryStore.users.user2._id }, { $set: { role: "super_admin" } });

    const passkey = await new PasskeyModel({
      userId: MemoryStore.users.user2._id,
      credentialId: "super_admin_cred",
      publicKey: "cHVibGljX2tleQ",
      counter: 0,
      transports: ["internal"],
      deviceType: "singleDevice",
      backedUp: false,
      name: "Super Admin Key",
    }).save();

    const delRes = await request
      .execute(app)
      .delete(`/user/admin-api/passkeys/${passkey._id}`)
      .set({ Authorization: "Bearer john_doe_access_token" });

    chai.expect(delRes.status).to.eql(401);
    chai.expect(await PasskeyModel.findById(passkey._id)).to.not.be.null;
  });
});
