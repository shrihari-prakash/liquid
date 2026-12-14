import * as chai from "chai";
import { request } from "chai-http";

import app from "../../../src/index";
import UserModel from "../../../src/model/mongo/user";
import { Configuration } from "../../../src/singleton/configuration";

import MemoryStore from "../store";
import { setupUsers } from "../utils/records";

describe("me.delete", () => {
  beforeEach(setupUsers);

  it("should soft-delete account, revoke token, hide from queries/followers/following, block re-signup, and restore on login", async () => {
    const user1 = MemoryStore.users.user1 as any;
    const user2 = MemoryStore.users.user2 as any;

    // user1 and user2 follow each other
    const f1 = await request
      .execute(app)
      .post("/user/follow")
      .set({ Authorization: "Bearer john_doe_access_token" })
      .send({ target: user2._id });
    chai.expect(f1.status).to.eql(200);

    const f2 = await request
      .execute(app)
      .post("/user/follow")
      .set({ Authorization: "Bearer rick_asthley_access_token" })
      .send({ target: user1._id });
    chai.expect(f2.status).to.eql(200);

    // user1 deletes their account (soft delete)
    const delRes = await request
      .execute(app)
      .delete("/user/me")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(delRes.status).to.eql(200);
    chai.expect(delRes.body.data.permanent).to.eql(false);

    // Revoked token can no longer access /user/me
    const meAfterDelete = await request
      .execute(app)
      .get("/user/me")
      .set({ Authorization: "Bearer john_doe_access_token" });
    chai.expect(meAfterDelete.status).to.eql(401);

    // Hidden from GET /user/:userId
    const profileRes = await request
      .execute(app)
      .get(`/user/${user1._id}`)
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(profileRes.status).to.eql(404);

    // Hidden from GET /user/admin-api/list and POST /user/search
    const listRes = await request
      .execute(app)
      .get("/user/admin-api/list")
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(listRes.status).to.eql(200);
    chai.expect(listRes.body.data.users.some((u: any) => u._id.toString() === user1._id.toString())).to.eql(false);
    chai.expect(listRes.body.data.totalUsers).to.eql(2);

    const searchRes = await request
      .execute(app)
      .post("/user/search")
      .set({ Authorization: "Bearer rick_asthley_access_token" })
      .send({ query: user1.username });
    chai.expect(searchRes.status).to.eql(200);
    chai.expect(searchRes.body.data.results.some((u: any) => u._id.toString() === user1._id.toString())).to.eql(false);

    // Hidden from user2's followers and following lists
    const followersRes = await request
      .execute(app)
      .get("/user/followers")
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(followersRes.status).to.eql(200);
    chai.expect(followersRes.body.data.records).to.have.length(0);

    const followingRes = await request
      .execute(app)
      .get("/user/following")
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(followingRes.status).to.eql(200);
    chai.expect(followingRes.body.data.records).to.have.length(0);

    // Re-signup with the same email is blocked
    const signupRes = await request.execute(app).post("/user/create").send({
      username: "new_john_doe",
      firstName: "John",
      lastName: "Doe",
      email: user1.email,
      password: "Password@123",
    });
    chai.expect(signupRes.status).to.eql(409);
    chai.expect(signupRes.body.error).to.eql("AccountScheduledForDeletion");

    // Logging in restores the account
    const loginRes = await request.execute(app).post("/user/login").send({
      email: user1.email,
      password: user1.password,
      userAgent: "Mozilla/5.0",
    });
    chai.expect(loginRes.status).to.eql(200);

    // Account is visible again
    const restoredProfileRes = await request
      .execute(app)
      .get(`/user/${user1._id}`)
      .set({ Authorization: "Bearer rick_asthley_access_token" });
    chai.expect(restoredProfileRes.status).to.eql(200);
    chai.expect(restoredProfileRes.body.data.user.username).to.eql(user1.username);
  });

  it("should permanently delete user record when permanent-delete option is enabled", async () => {
    const user1 = MemoryStore.users.user1 as any;
    const originalSetting = Configuration.get("user.account-deletion.permanent-delete");
    Configuration.set("user.account-deletion.permanent-delete", "true");

    try {
      const delRes = await request
        .execute(app)
        .delete("/user/me")
        .set({ Authorization: "Bearer john_doe_access_token" });
      chai.expect(delRes.status).to.eql(200);
      chai.expect(delRes.body.data.permanent).to.eql(true);

      const dbUser = await UserModel.findById(user1._id).setOptions({ includeDeleted: true }).lean().exec();
      chai.expect(dbUser).to.eql(null);
    } finally {
      Configuration.set("user.account-deletion.permanent-delete", String(originalSetting));
    }
  });
});
