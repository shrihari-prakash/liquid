import * as chai from "chai";
import { request } from "chai-http";

import app from "../../../../src/index";
import UserModel from "../../../../src/model/mongo/user";
import { flushUserInfoFromRedis } from "../../../../src/model/oauth/cache";
import MemoryStore from "../../store";
import { setupUsers } from "../../utils/records";

describe("admin-api & client-api delete", () => {
  beforeEach(setupUsers);

  it("should soft-delete target user via DELETE /user/admin-api/delete and revoke target token", async () => {
    const user1 = MemoryStore.users.user1 as any;
    const user2 = MemoryStore.users.user2 as any;

    const res = await request
      .execute(app)
      .delete("/user/admin-api/delete")
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({ target: user2._id });

    chai.expect(res.status).to.eql(200);
    chai.expect(res.body.data.permanent).to.eql(false);

    // Target user's token is revoked
    const user2Me = await request
      .execute(app)
      .get("/user/me")
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(user2Me.status).to.eql(401);

    // Admin's own token remains valid
    const adminMe = await request
      .execute(app)
      .get("/user/me")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(adminMe.status).to.eql(200);
    chai.expect(adminMe.body.data.user._id.toString()).to.eql(user1._id.toString());
  });

  it("should reject DELETE /user/admin-api/delete when caller role is ranked lower than target", async () => {
    const user1 = MemoryStore.users.user1 as any;
    const user2 = MemoryStore.users.user2 as any;

    await UserModel.updateOne({ _id: user1._id }, { $set: { role: "super_admin" } });
    await UserModel.updateOne({ _id: user2._id }, { $set: { role: "user" } });
    await flushUserInfoFromRedis([user1._id, user2._id]);

    const res = await request
      .execute(app)
      .delete("/user/admin-api/delete")
      .set({ Authorization: "Bearer rick_asthley_access_token" }) // user role
      .send({ target: user1._id });

    chai.expect(res.status).to.eql(401);
    chai.expect(res.body.error).to.eql("InsufficientPrivileges");
  });

  it("should permanently delete target user via DELETE /user/admin-api/permanent-delete", async () => {
    const user2 = MemoryStore.users.user2 as any;

    const res = await request
      .execute(app)
      .delete("/user/admin-api/permanent-delete")
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({ target: user2._id });

    chai.expect(res.status).to.eql(200);
    chai.expect(res.body.data.permanent).to.eql(true);

    const dbUser = await UserModel.findById(user2._id).setOptions({ includeDeleted: true }).lean().exec();
    chai.expect(dbUser).to.eql(null);

    const statusRes = await request
      .execute(app)
      .get(`/user/admin-api/deleted-status/${user2._id}`)
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(statusRes.status).to.eql(200);
    chai.expect(statusRes.body.data.permanentlyDeleted).to.eql(true);
    chai.expect(statusRes.body.data.deletedAt).to.be.a("string");
  });

  it("should soft-delete and permanently delete target user via client-api endpoints", async () => {
    const user2 = MemoryStore.users.user2 as any;
    const user3 = MemoryStore.users.user3 as any;

    const tokenRes = await request
      .execute(app)
      .post("/oauth/token")
      .set({ "Content-Type": "application/x-www-form-urlencoded" })
      .send({
        grant_type: "client_credentials",
        client_id: MemoryStore.client.client_id,
        client_secret: MemoryStore.client.client_secret,
        scope: "*",
      });
    chai.expect(tokenRes.status).to.eql(200);
    const clientToken = tokenRes.body.access_token;

    const softRes = await request
      .execute(app)
      .delete("/user/client-api/delete")
      .set({ Authorization: `Bearer ${clientToken}` })
      .send({ target: user2._id });
    chai.expect(softRes.status).to.eql(200);
    chai.expect(softRes.body.data.permanent).to.eql(false);

    const softDbUser: any = await UserModel.findById(user2._id).setOptions({ includeDeleted: true }).lean().exec();
    chai.expect(softDbUser.isDeleted).to.eql(true);

    const permRes = await request
      .execute(app)
      .delete("/user/client-api/permanent-delete")
      .set({ Authorization: `Bearer ${clientToken}` })
      .send({ target: user3._id });
    chai.expect(permRes.status).to.eql(200);
    chai.expect(permRes.body.data.permanent).to.eql(true);

    const permDbUser = await UserModel.findById(user3._id).setOptions({ includeDeleted: true }).lean().exec();
    chai.expect(permDbUser).to.eql(null);

    const bulkStatusRes = await request
      .execute(app)
      .post("/user/client-api/deleted-status")
      .set({ Authorization: `Bearer ${clientToken}` })
      .send({ targets: [user2._id, user3._id] });
    chai.expect(bulkStatusRes.status).to.eql(200);
    chai.expect(bulkStatusRes.body.data.results[user2._id].permanentlyDeleted).to.eql(false);
    chai.expect(bulkStatusRes.body.data.results[user3._id].permanentlyDeleted).to.eql(true);
  });
});
