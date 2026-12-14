import { expect } from "chai";
import sinon from "sinon";
import mongoose from "mongoose";
import bcrypt from "bcrypt";

import UserModel from "../../../src/model/mongo/user.js";
import TokenModel from "../../../src/model/mongo/token.js";
import AuthorizationCodeModel from "../../../src/model/mongo/authorization-code.js";
import PasskeyModel from "../../../src/model/mongo/passkey.js";
import PasskeyChallengeModel from "../../../src/model/mongo/passkey-challenge.js";
import VerificationCodeModel from "../../../src/model/mongo/verification-code.js";
import SSOTokenModel from "../../../src/model/mongo/sso-token.js";
import FollowModel from "../../../src/model/mongo/follow.js";
import BlockModel from "../../../src/model/mongo/block.js";
import LoginHistoryModel from "../../../src/model/mongo/login-history.js";
import InviteCodeModel from "../../../src/model/mongo/invite-code.js";
import CreditTransactionModel from "../../../src/model/mongo/credit-transaction.js";
import DeletionCleanupJobModel from "../../../src/model/mongo/deletion-cleanup-job.js";
import DeletedUserModel from "../../../src/model/mongo/deleted-user.js";
import OAuthModel from "../../../src/model/oauth/oauth.js";
import { Configuration } from "../../../src/singleton/configuration.js";
import { MongoDB } from "../../../src/singleton/mongo-db.js";
import { ScopeManager } from "../../../src/singleton/scope-manager.js";
import { Redis } from "../../../src/singleton/redis.js";
import { S3 } from "../../../src/singleton/s3.js";
import { Pusher } from "../../../src/singleton/pusher.js";
import { Role } from "../../../src/singleton/role.js";
import DELETE_Me from "../../../src/service/api/user/me.delete.js";
import DELETE_User, { DELETE_UserPermanent } from "../../../src/service/api/user/shared/delete.delete.js";
import { GET_DeletedStatus, POST_DeletedStatus } from "../../../src/service/api/user/shared/deleted-status.js";
import {
  cleanupFollowEdgesInBatches,
  permanentlyDeleteUserRecords,
  resumePendingDeletionCleanups,
} from "../../../src/service/api/user/shared/account-deletion.js";
import { restoreDeletedAccount } from "../../../src/service/api/user/shared/auth.js";
import { useFollowersQuery } from "../../../src/query/followers.js";
import { useFollowingQuery } from "../../../src/query/following.js";
import GET_FollowRequests from "../../../src/service/api/user/follow-requests.get.js";
import GET_Followers from "../../../src/service/api/user/followers.get.js";
import GET_Following from "../../../src/service/api/user/following.get.js";
import POST_Create from "../../../src/service/api/user/create.post.js";
import POST_Do2FA from "../../../src/service/api/user/do-2fa.post.js";

describe("Account Deletion & Soft-Delete Middleware", () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  function createMockRes(user: any = { _id: "507f1f77bcf86cd799439011", username: "alice" }) {
    const res: any = {
      locals: {
        oauth: {
          token: {
            accessToken: "access-123",
            refreshToken: "refresh-123",
            user,
          },
        },
      },
      status: sinon.stub(),
      json: sinon.stub(),
    };
    res.status.returns(res);
    res.json.returns(res);
    return res;
  }

  describe("UserModel central soft-delete query middleware", () => {
    it("should exclude isDeleted users by default on find queries", async () => {
      const findStub = sandbox.stub(mongoose.Query.prototype as any, "_find").resolves([]);
      await UserModel.find({ role: "user" }).exec();
      const queryInstance = findStub.thisValues[0] as mongoose.Query<any, any>;
      expect(queryInstance.getFilter()).to.deep.equal({
        role: "user",
        isDeleted: false,
      });
    });

    it("should exclude isDeleted users by default on countDocuments queries", async () => {
      const countStub = sandbox.stub(mongoose.Query.prototype as any, "_countDocuments").resolves(0);
      await UserModel.countDocuments({}).exec();
      const queryInstance = countStub.thisValues[0] as mongoose.Query<any, any>;
      expect(queryInstance.getFilter()).to.deep.equal({
        isDeleted: false,
      });
    });

    it("should allow opting out with includeDeleted: true", async () => {
      const findOneStub = sandbox.stub(mongoose.Query.prototype as any, "_findOne").resolves(null);
      await UserModel.findOne({ email: "alice@example.com" }).setOptions({ includeDeleted: true }).exec();
      const queryInstance = findOneStub.thisValues[0] as mongoose.Query<any, any>;
      expect(queryInstance.getFilter()).to.deep.equal({
        email: "alice@example.com",
      });
    });

    it("should not override an explicit isDeleted filter", async () => {
      const findStub = sandbox.stub(mongoose.Query.prototype as any, "_find").resolves([]);
      await UserModel.find({ isDeleted: true }).exec();
      const queryInstance = findStub.thisValues[0] as mongoose.Query<any, any>;
      expect(queryInstance.getFilter()).to.deep.equal({
        isDeleted: true,
      });
    });
  });

  describe("DELETE /user/me", () => {
    it("should stop when delegated:profile:delete scope is not allowed", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(false);
      const updateStub = sandbox.stub(UserModel, "updateOne");

      const req: any = {};
      const res = createMockRes();
      await DELETE_Me(req, res);

      expect(updateStub).to.not.have.been.called;
    });

    it("should soft-delete user and revoke all sessions and tokens by default", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.permanent-delete") return false;
        return false;
      });

      const updateStub = sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      const tokenDeleteStub = sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      const revokeTokenStub = sandbox.stub(OAuthModel as any, "revokeToken").resolves(true);
      const redisDelStub = sandbox.stub(Redis, "del").resolves(1 as any);
      const pusherStub = sandbox.stub(Pusher, "publish");

      const destroyStub = sinon.stub().callsFake((cb: () => void) => cb());
      const req: any = {
        session: {
          id: "sess-123",
          destroy: destroyStub,
        },
      };
      const res = createMockRes();

      await DELETE_Me(req, res);

      expect(updateStub).to.have.been.calledOnce;
      const updateArgs = updateStub.firstCall.args;
      expect(updateArgs[0]).to.deep.equal({ _id: "507f1f77bcf86cd799439011" });
      expect((updateArgs[1] as any).$set.isDeleted).to.equal(true);
      expect((updateArgs[1] as any).$set.deletedDate).to.be.instanceOf(Date);
      expect((updateArgs[1] as any).$set.globalLogoutAt).to.be.a("string");

      expect(revokeTokenStub).to.have.been.calledOnce;
      expect(tokenDeleteStub).to.have.been.calledOnce;
      expect(destroyStub).to.have.been.calledOnce;
      expect(redisDelStub).to.have.been.calledWith("session_id:sess-123");
      expect(pusherStub).to.have.been.calledOnce;
      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({ permanent: false });
    });

    it("should permanently delete user and associated records when permanent-delete is enabled", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.permanent-delete") return true;
        if (key === "privilege.can-use-cloud-storage") return true;
        return false;
      });

      sandbox.stub(MongoDB, "startSession").resolves("sess-tx");
      sandbox.stub(MongoDB, "startTransaction");
      sandbox.stub(MongoDB, "getSessionOptions").returns({ session: "sess-tx" } as any);
      const commitStub = sandbox.stub(MongoDB, "commitTransaction").resolves();
      const s3DeleteStub = sandbox.stub(S3, "delete").resolves();
      const userDeleteStub = sandbox.stub(UserModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      const tokenDeleteStub = sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      const authCodeDeleteStub = sandbox
        .stub(AuthorizationCodeModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const passkeyDeleteStub = sandbox.stub(PasskeyModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      const challengeDeleteStub = sandbox
        .stub(PasskeyChallengeModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const verificationDeleteStub = sandbox
        .stub(VerificationCodeModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const ssoDeleteStub = sandbox.stub(SSOTokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      const blockDeleteStub = sandbox.stub(BlockModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      const loginHistoryDeleteStub = sandbox
        .stub(LoginHistoryModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const inviteDeleteStub = sandbox
        .stub(InviteCodeModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const creditDeleteStub = sandbox
        .stub(CreditTransactionModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const deletedUserStub = sandbox
        .stub(DeletedUserModel, "updateOne")
        .returns({ exec: sandbox.stub().resolves({}) } as any);
      const cleanupJobStub = sandbox
        .stub(DeletionCleanupJobModel, "updateOne")
        .returns({ exec: sandbox.stub().resolves({}) } as any);

      sandbox.stub(OAuthModel as any, "revokeToken").resolves(true);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const req: any = {};
      const res = createMockRes({
        _id: "507f1f77bcf86cd799439011",
        username: "alice",
        profilePicturePath: "profile-pictures/507f1f77bcf86cd799439011.png",
      });

      await DELETE_Me(req, res);

      expect(commitStub).to.have.been.calledWith("sess-tx");
      expect(s3DeleteStub).to.have.been.calledWith("profile-pictures/507f1f77bcf86cd799439011.png");
      expect(userDeleteStub).to.have.been.calledOnce;
      expect(tokenDeleteStub).to.have.been.calledTwice;
      expect(authCodeDeleteStub).to.have.been.calledOnce;
      expect(passkeyDeleteStub).to.have.been.calledOnce;
      expect(challengeDeleteStub).to.have.been.calledOnce;
      expect(verificationDeleteStub).to.have.been.calledOnce;
      expect(ssoDeleteStub).to.have.been.calledOnce;
      expect(blockDeleteStub).to.have.been.calledOnce;
      expect(loginHistoryDeleteStub).to.have.been.calledOnce;
      expect(inviteDeleteStub).to.have.been.calledOnce;
      expect(creditDeleteStub).to.have.been.calledOnce;
      expect(deletedUserStub).to.have.been.calledOnce;
      expect(cleanupJobStub).to.have.been.calledOnce;
      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({ permanent: true });
    });
  });

  describe("restoreDeletedAccount", () => {
    it("should clear isDeleted and deletedDate for soft-deleted accounts", async () => {
      const updateStub = sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(Redis, "del").resolves(1 as any);

      const user: any = { _id: "user-1", isDeleted: true, deletedDate: new Date() };
      await restoreDeletedAccount(user);

      expect(updateStub).to.have.been.calledWith(
        { _id: "user-1" },
        { $set: { isDeleted: false, deletedDate: null } },
      );
      expect(user.isDeleted).to.equal(false);
      expect(user.deletedDate).to.equal(null);
    });

    it("should no-op when user is not deleted", async () => {
      const updateStub = sandbox.stub(UserModel, "updateOne");
      const user: any = { _id: "user-1", isDeleted: false };
      await restoreDeletedAccount(user);

      expect(updateStub).to.not.have.been.called;
    });
  });

  describe("Followers, Following, and Follow Requests queries", () => {
    it("should filter out isDeleted users in useFollowersQuery $lookup pipeline", () => {
      const pipeline = useFollowersQuery("507f1f77bcf86cd799439011", 10, "");
      const lookupStage = pipeline.find((s: any) => s.$lookup?.from === "users");
      expect(lookupStage.$lookup.pipeline[0]).to.deep.equal({
        $match: { $expr: { $and: [{ $eq: ["$$sourceId", "$_id"] }, { $ne: ["$isDeleted", true] }] } },
      });
    });

    it("should filter out isDeleted users in useFollowingQuery $lookup pipeline", () => {
      const pipeline = useFollowingQuery("507f1f77bcf86cd799439011", 10, "");
      const lookupStage = pipeline.find((s: any) => s.$lookup?.from === "users");
      expect(lookupStage.$lookup.pipeline[0]).to.deep.equal({
        $match: { $expr: { $and: [{ $eq: ["$$targetId", "$_id"] }, { $ne: ["$isDeleted", true] }] } },
      });
    });

    it("should match out isDeleted users in GET_FollowRequests aggregate", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      const aggregateStub = sandbox.stub(FollowModel, "aggregate").returns({ exec: sandbox.stub().resolves([]) } as any);

      const req: any = {};
      const res = createMockRes();
      await GET_FollowRequests(req, res);

      const pipeline = aggregateStub.firstCall.args[0] as any[];
      expect(pipeline).to.deep.include({ $match: { "source.isDeleted": { $ne: true } } });
      expect(res.status).to.have.been.calledWith(200);
    });
  });

  describe("Re-signup blocking for soft-deleted accounts", () => {
    it("should reject signup with 409 AccountScheduledForDeletion when matching user is soft-deleted", async () => {
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-creation.enable-invite-only") return false;
        if (key === "user.account-creation.enable-ip-based-throttle") return false;
        if (key === "user.account-creation.allow-only-whitelisted-email-domains") return false;
        return false;
      });

      const setOptionsStub = sinon.stub().returns({
        exec: sinon.stub().resolves({
          _id: "507f1f77bcf86cd799439011",
          username: "alice",
          email: "alice@example.com",
          isDeleted: true,
        }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);

      const req: any = {
        body: {
          username: "alice",
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@example.com",
          password: "Password123!",
        },
      };
      const res = createMockRes();

      await POST_Create(req, res);

      expect(setOptionsStub).to.have.been.calledWith({ includeDeleted: true });
      expect(res.status).to.have.been.calledWith(409);
      expect(res.json.firstCall.args[0].error).to.equal("AccountScheduledForDeletion");
      expect(res.json.firstCall.args[0].additionalInfo.message).to.equal(
        "This account is scheduled for deletion — log in to restore it.",
      );
    });
  });

  describe("DELETE /user/admin-api/delete and /user/client-api/delete", () => {
    it("should return 404 when target user does not exist", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      const setOptionsStub = sinon.stub().returns({
        lean: sinon.stub().returns({ exec: sinon.stub().resolves(null) }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);

      const req: any = { body: { target: "507f1f77bcf86cd799439011" } };
      const res = createMockRes();
      res.locals.user = { role: "super_admin" };

      await DELETE_User(req, res);

      expect(res.status).to.have.been.calledWith(404);
    });

    it("should return 401 when caller role is not ranked higher than target role", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      sandbox.stub(Configuration, "get").returns(false);
      sandbox.stub(Role, "getRoleRank").callsFake((role: string) => (role === "admin" ? 1 : 2));
      const setOptionsStub = sinon.stub().returns({
        lean: sinon.stub().returns({
          exec: sinon.stub().resolves({ _id: "507f1f77bcf86cd799439011", role: "admin" }),
        }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);

      const req: any = { body: { target: "507f1f77bcf86cd799439011" } };
      const res = createMockRes();
      res.locals.user = { role: "user" };

      await DELETE_User(req, res);

      expect(res.status).to.have.been.calledWith(401);
      expect(res.json.firstCall.args[0].error).to.equal("InsufficientPrivileges");
    });

    it("should soft-delete target user and revoke their tokens without touching caller session", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.permanent-delete") return false;
        return false;
      });
      const setOptionsStub = sinon.stub().returns({
        lean: sinon.stub().returns({
          exec: sinon.stub().resolves({ _id: "507f1f77bcf86cd799439012", role: "user" }),
        }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);
      const updateStub = sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      const tokenDeleteStub = sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const destroyStub = sinon.stub();
      const req: any = {
        body: { target: "507f1f77bcf86cd799439012" },
        session: { id: "admin-sess", destroy: destroyStub },
      };
      const res = createMockRes();
      res.locals.user = { role: "super_admin" };

      await DELETE_User(req, res);

      expect(updateStub).to.have.been.calledOnce;
      expect(tokenDeleteStub).to.have.been.calledOnce;
      expect(destroyStub).to.not.have.been.called;
      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({ permanent: false });
    });

    it("should permanently delete target user when permanent: true is passed in request body", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake(() => false);
      const setOptionsStub = sinon.stub().returns({
        lean: sinon.stub().returns({
          exec: sinon.stub().resolves({ _id: "507f1f77bcf86cd799439012", role: "user", isDeleted: true }),
        }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);
      sandbox.stub(MongoDB, "startSession").resolves("sess-tx-2");
      sandbox.stub(MongoDB, "startTransaction");
      sandbox.stub(MongoDB, "getSessionOptions").returns({ session: "sess-tx-2" } as any);
      const commitStub = sandbox.stub(MongoDB, "commitTransaction").resolves();
      const userDeleteStub = sandbox.stub(UserModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(AuthorizationCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(PasskeyModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(PasskeyChallengeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(VerificationCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(SSOTokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(FollowModel, "find").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves([]) }),
      } as any);
      sandbox.stub(FollowModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(BlockModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(LoginHistoryModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(InviteCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(CreditTransactionModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(DeletedUserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(DeletionCleanupJobModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const req: any = { body: { target: "507f1f77bcf86cd799439012", permanent: true } };
      const res = createMockRes();
      res.locals.user = { role: "super_admin" };

      await DELETE_User(req, res);

      expect(commitStub).to.have.been.calledWith("sess-tx-2");
      expect(userDeleteStub).to.have.been.calledOnce;
      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({ permanent: true });
    });

    it("should permanently delete target user via DELETE_UserPermanent without permanent flag in body", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake(() => false);
      sandbox.stub(Role, "getRoleRank").callsFake((role: string) => (role === "internal_client" ? 2 : 100));
      const setOptionsStub = sinon.stub().returns({
        lean: sinon.stub().returns({
          exec: sinon.stub().resolves({ _id: "507f1f77bcf86cd799439012", role: "user" }),
        }),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);
      sandbox.stub(MongoDB, "startSession").resolves("sess-tx-perm");
      sandbox.stub(MongoDB, "startTransaction");
      sandbox.stub(MongoDB, "getSessionOptions").returns({ session: "sess-tx-perm" } as any);
      const commitStub = sandbox.stub(MongoDB, "commitTransaction").resolves();
      const userDeleteStub = sandbox.stub(UserModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(AuthorizationCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(PasskeyModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(PasskeyChallengeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(VerificationCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(SSOTokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(FollowModel, "find").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves([]) }),
      } as any);
      sandbox.stub(FollowModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(BlockModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(LoginHistoryModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(InviteCodeModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(CreditTransactionModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(DeletedUserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(DeletionCleanupJobModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const req: any = { body: { target: "507f1f77bcf86cd799439012" } };
      const res = createMockRes();
      res.locals.user = { role: "internal_client" };

      await DELETE_UserPermanent(req, res);

      expect(commitStub).to.have.been.calledWith("sess-tx-perm");
      expect(userDeleteStub).to.have.been.calledOnce;
      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({ permanent: true });
    });
  });

  describe("Transaction rollback on permanent delete failure", () => {
    it("should abort transaction and skip S3 delete when a MongoDB delete fails", async () => {
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "privilege.can-use-cloud-storage") return true;
        return false;
      });
      sandbox.stub(MongoDB, "startSession").resolves("sess-tx-fail");
      sandbox.stub(MongoDB, "startTransaction");
      sandbox.stub(MongoDB, "getSessionOptions").returns({ session: "sess-tx-fail" } as any);
      const commitStub = sandbox.stub(MongoDB, "commitTransaction").resolves();
      const abortStub = sandbox.stub(MongoDB, "abortTransaction").resolves();
      const s3DeleteStub = sandbox.stub(S3, "delete").resolves();

      sandbox.stub(UserModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox
        .stub(TokenModel, "deleteMany")
        .returns({ exec: sandbox.stub().rejects(new Error("Simulated DB failure")) } as any);

      let caughtError: any;
      try {
        await permanentlyDeleteUserRecords("507f1f77bcf86cd799439011", "profile-pictures/user.png");
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).to.be.an("error");
      expect(abortStub).to.have.been.calledWith("sess-tx-fail");
      expect(commitStub).to.not.have.been.called;
      expect(s3DeleteStub).to.not.have.been.called;
    });
  });

  describe("Deleted user 404 guards on :userId followers/following", () => {
    it("should return 404 on GET_Followers when target user does not exist or is deleted", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(UserModel, "findOne").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves(null) }),
      } as any);

      const req: any = { params: { userId: "507f1f77bcf86cd799439099" }, query: {} };
      const res = createMockRes();
      await GET_Followers(req, res);

      expect(res.status).to.have.been.calledWith(404);
    });

    it("should return 404 on GET_Following when target user does not exist or is deleted", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(UserModel, "findOne").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves(null) }),
      } as any);

      const req: any = { params: { userId: "507f1f77bcf86cd799439099" }, query: {} };
      const res = createMockRes();
      await GET_Following(req, res);

      expect(res.status).to.have.been.calledWith(404);
    });
  });

  describe("2FA login restoration", () => {
    it("should restore a soft-deleted user when 2FA verification succeeds", async () => {
      sandbox.stub(Configuration, "get").callsFake(() => false);
      sandbox.stub(VerificationCodeModel, "findOne").returns({
        exec: sandbox.stub().resolves({
          belongsTo: "507f1f77bcf86cd799439011",
          code: "123456",
          type: "login",
          sessionHash: "hash-123",
        }),
      } as any);
      sandbox.stub(VerificationCodeModel, "deleteOne").resolves({} as any);

      const softDeletedUser = { _id: "507f1f77bcf86cd799439011", isDeleted: true, deletedDate: new Date() };
      const setOptionsStub = sinon.stub().returns({
        exec: sinon.stub().resolves(softDeletedUser),
      });
      sandbox.stub(UserModel, "findOne").returns({ setOptions: setOptionsStub } as any);
      const updateStub = sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(Redis, "del").resolves(1 as any);

      const req: any = {
        body: { target: "507f1f77bcf86cd799439011", code: "123456", sessionHash: "hash-123" },
        session: {
          loginMeta: { targetId: "507f1f77bcf86cd799439011" },
          save: sinon.stub().callsFake((cb: (err?: any) => void) => cb()),
        },
      };
      const res = createMockRes();

      await POST_Do2FA(req, res);

      expect(setOptionsStub).to.have.been.calledWith({ includeDeleted: true });
      expect(updateStub).to.have.been.calledWith(
        { _id: "507f1f77bcf86cd799439011" },
        { $set: { isDeleted: false, deletedDate: null } },
      );
      expect(res.status).to.have.been.calledWith(200);
    });
  });

  describe("Follow counter decrements and password confirmation", () => {
    it("should decrement followerCount and followingCount in batches via cleanupFollowEdgesInBatches", async () => {
      const followFindStub = sandbox.stub(FollowModel, "find");
      followFindStub.onCall(0).returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves([
              { _id: "f1", targetId: "target-1", approved: true },
              { _id: "f2", targetId: "target-2", approved: false },
            ]),
          }),
        }),
      } as any);
      followFindStub.onCall(1).returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves([{ _id: "f3", sourceId: "follower-1", approved: true }]),
          }),
        }),
      } as any);

      const userUpdateManyStub = sandbox.stub(UserModel, "updateMany").returns({
        setOptions: sandbox.stub().returns({ exec: sandbox.stub().resolves({}) }),
      } as any);
      const followDeleteStub = sandbox
        .stub(FollowModel, "deleteMany")
        .returns({ exec: sandbox.stub().resolves({ deletedCount: 2 }) } as any);
      const cleanupJobDeleteStub = sandbox
        .stub(DeletionCleanupJobModel, "deleteOne")
        .returns({ exec: sandbox.stub().resolves({}) } as any);

      await cleanupFollowEdgesInBatches("507f1f77bcf86cd799439011");

      expect(cleanupJobDeleteStub).to.have.been.calledWith({ userId: "507f1f77bcf86cd799439011" });

      expect(followFindStub).to.have.been.calledTwice;
      expect(userUpdateManyStub).to.have.been.calledTwice;
      expect(userUpdateManyStub.firstCall.args[0]).to.deep.equal({
        _id: { $in: ["target-1"] },
        followerCount: { $gt: 0 },
      });
      expect(userUpdateManyStub.firstCall.args[1]).to.deep.equal({ $inc: { followerCount: -1 } });
      expect(userUpdateManyStub.secondCall.args[0]).to.deep.equal({
        _id: { $in: ["follower-1"] },
        followingCount: { $gt: 0 },
      });
      expect(userUpdateManyStub.secondCall.args[1]).to.deep.equal({ $inc: { followingCount: -1 } });
      expect(followDeleteStub).to.have.been.calledTwice;
      expect(followDeleteStub.firstCall.args[0]).to.deep.equal({ _id: { $in: ["f1", "f2"] } });
      expect(followDeleteStub.secondCall.args[0]).to.deep.equal({ _id: { $in: ["f3"] } });
    });

    it("should stop loop safely if FollowModel.deleteMany deletes 0 records", async () => {
      const followFindStub = sandbox.stub(FollowModel, "find").returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves([{ _id: "f1", targetId: "target-1", approved: false }]),
          }),
        }),
      } as any);
      sandbox.stub(FollowModel, "deleteMany").returns({
        exec: sandbox.stub().resolves({ deletedCount: 0 }),
      } as any);
      sandbox.stub(DeletionCleanupJobModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);

      await cleanupFollowEdgesInBatches("507f1f77bcf86cd799439011");

      expect(followFindStub).to.have.been.calledTwice; // once for sourceId, once for targetId
    });

    it("should resume pending deletion cleanup jobs on startup", async () => {
      sandbox.stub(DeletionCleanupJobModel, "find").returns({
        lean: sandbox.stub().returns({
          exec: sandbox.stub().resolves([{ userId: "507f1f77bcf86cd799439077" }]),
        }),
      } as any);
      sandbox.stub(FollowModel, "find").returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({ exec: sandbox.stub().resolves([]) }),
        }),
      } as any);
      const jobDeleteStub = sandbox
        .stub(DeletionCleanupJobModel, "deleteOne")
        .returns({ exec: sandbox.stub().resolves({}) } as any);

      const resumedCount = await resumePendingDeletionCleanups();

      expect(resumedCount).to.equal(1);
      expect(jobDeleteStub).to.have.been.calledWith({ userId: "507f1f77bcf86cd799439077" });
    });

    it("should reject DELETE /user/me with 401 when require-current-password is enabled and password is missing", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.require-current-password") return true;
        return false;
      });
      sandbox.stub(UserModel, "findById").returns({
        select: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves({ _id: "507f1f77bcf86cd799439011", password: "hashed-password" }),
          }),
        }),
      } as any);

      const req: any = { body: {} };
      const res = createMockRes();
      await DELETE_Me(req, res);

      expect(res.status).to.have.been.calledWith(401);
    });

    it("should allow DELETE /user/me when require-current-password is enabled and valid currentPassword is provided", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.require-current-password") return true;
        return false;
      });
      const hashedPassword = await bcrypt.hash("MySecret123!", 4);
      sandbox.stub(UserModel, "findById").returns({
        select: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves({ _id: "507f1f77bcf86cd799439011", password: hashedPassword }),
          }),
        }),
      } as any);
      sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(OAuthModel as any, "revokeToken").resolves(true);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const req: any = { body: { currentPassword: "MySecret123!" } };
      const res = createMockRes();
      await DELETE_Me(req, res);

      expect(res.status).to.have.been.calledWith(200);
    });

    it("should allow DELETE /user/me without currentPassword for passwordless SSO/passkey accounts", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSession").returns(true);
      sandbox.stub(Configuration, "get").callsFake((key: string) => {
        if (key === "user.account-deletion.require-current-password") return true;
        return false;
      });
      sandbox.stub(UserModel, "findById").returns({
        select: sandbox.stub().returns({
          lean: sandbox.stub().returns({
            exec: sandbox.stub().resolves({ _id: "507f1f77bcf86cd799439011" }),
          }),
        }),
      } as any);
      sandbox.stub(UserModel, "updateOne").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(TokenModel, "deleteMany").returns({ exec: sandbox.stub().resolves({}) } as any);
      sandbox.stub(OAuthModel as any, "revokeToken").resolves(true);
      sandbox.stub(Redis, "del").resolves(1 as any);
      sandbox.stub(Pusher, "publish");

      const req: any = { body: {} };
      const res = createMockRes();
      await DELETE_Me(req, res);

      expect(res.status).to.have.been.calledWith(200);
    });

    it("should loop across multiple batches when follow count reaches batch size", async () => {
      const fullBatch = Array.from({ length: 1000 }, (_, i) => ({
        _id: `f-${i}`,
        targetId: `target-${i}`,
        approved: true,
      }));
      const secondBatch = [{ _id: "f-1000", targetId: "target-1000", approved: true }];

      const followFindStub = sandbox.stub(FollowModel, "find");
      followFindStub.onCall(0).returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({ exec: sandbox.stub().resolves(fullBatch) }),
        }),
      } as any);
      followFindStub.onCall(1).returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({ exec: sandbox.stub().resolves(secondBatch) }),
        }),
      } as any);
      followFindStub.onCall(2).returns({
        limit: sandbox.stub().returns({
          lean: sandbox.stub().returns({ exec: sandbox.stub().resolves([]) }),
        }),
      } as any);

      const userUpdateManyStub = sandbox.stub(UserModel, "updateMany").returns({
        setOptions: sandbox.stub().returns({ exec: sandbox.stub().resolves({}) }),
      } as any);
      const followDeleteStub = sandbox.stub(FollowModel, "deleteMany");
      followDeleteStub.onCall(0).returns({ exec: sandbox.stub().resolves({ deletedCount: 1000 }) } as any);
      followDeleteStub.onCall(1).returns({ exec: sandbox.stub().resolves({ deletedCount: 1 }) } as any);
      sandbox.stub(DeletionCleanupJobModel, "deleteOne").returns({ exec: sandbox.stub().resolves({}) } as any);

      await cleanupFollowEdgesInBatches("507f1f77bcf86cd799439011");

      expect(followFindStub).to.have.been.calledThrice; // 2 outgoing batches + 1 empty incoming
      expect(userUpdateManyStub).to.have.been.calledTwice;
      expect(followDeleteStub).to.have.been.calledTwice;
    });
  });

  describe("Deleted status check endpoints", () => {
    it("should return permanentlyDeleted: true with deletedAt when userId is in DeletedUserModel", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      const deletedAt = new Date("2026-12-14T18:00:00.000Z");
      sandbox.stub(DeletedUserModel, "findOne").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves({ deletedAt }) }),
      } as any);

      const req: any = { params: { userId: "507f1f77bcf86cd799439011" } };
      const res = createMockRes();
      await GET_DeletedStatus(req, res);

      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({
        permanentlyDeleted: true,
        deletedAt,
      });
    });

    it("should return permanentlyDeleted: false when userId is not in DeletedUserModel", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      sandbox.stub(DeletedUserModel, "findOne").returns({
        lean: sandbox.stub().returns({ exec: sandbox.stub().resolves(null) }),
      } as any);

      const req: any = { query: { userId: "507f1f77bcf86cd799439012" } };
      const res = createMockRes();
      await GET_DeletedStatus(req, res);

      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({
        permanentlyDeleted: false,
        deletedAt: null,
      });
    });

    it("should return bulk permanentlyDeleted status map via POST_DeletedStatus", async () => {
      sandbox.stub(ScopeManager, "isScopeAllowedForSharedSession").returns(true);
      const deletedAt = new Date("2026-12-14T18:00:00.000Z");
      sandbox.stub(DeletedUserModel, "find").returns({
        lean: sandbox.stub().returns({
          exec: sandbox.stub().resolves([{ userId: "507f1f77bcf86cd799439011", deletedAt }]),
        }),
      } as any);

      const req: any = {
        body: { targets: ["507f1f77bcf86cd799439011", "507f1f77bcf86cd799439012"] },
      };
      const res = createMockRes();
      await POST_DeletedStatus(req, res);

      expect(res.status).to.have.been.calledWith(200);
      expect(res.json.firstCall.args[0].data).to.deep.equal({
        results: {
          "507f1f77bcf86cd799439011": { permanentlyDeleted: true, deletedAt },
          "507f1f77bcf86cd799439012": { permanentlyDeleted: false, deletedAt: null },
        },
      });
    });
  });
});
