import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/shared/account-deletion" });

import { Request } from "express";
import { mongo } from "mongoose";
import { Token } from "@node-oauth/oauth2-server";

import UserModel from "../../../../model/mongo/user.js";
import TokenModel from "../../../../model/mongo/token.js";
import AuthorizationCodeModel from "../../../../model/mongo/authorization-code.js";
import PasskeyModel from "../../../../model/mongo/passkey.js";
import PasskeyChallengeModel from "../../../../model/mongo/passkey-challenge.js";
import VerificationCodeModel from "../../../../model/mongo/verification-code.js";
import SSOTokenModel from "../../../../model/mongo/sso-token.js";
import FollowModel from "../../../../model/mongo/follow.js";
import BlockModel from "../../../../model/mongo/block.js";
import LoginHistoryModel from "../../../../model/mongo/login-history.js";
import InviteCodeModel from "../../../../model/mongo/invite-code.js";
import CreditTransactionModel from "../../../../model/mongo/credit-transaction.js";
import OAuthModel from "../../../../model/oauth/oauth.js";
import { flushUserInfoFromRedis } from "../../../../model/oauth/cache.js";
import { Configuration } from "../../../../singleton/configuration.js";
import { MongoDB } from "../../../../singleton/mongo-db.js";
import { Redis } from "../../../../singleton/redis.js";
import { S3 } from "../../../../singleton/s3.js";
import { Pusher } from "../../../../singleton/pusher.js";
import { PushEvent } from "../../../pusher/pusher.js";
import { PushEventList } from "../../../../enum/push-events.js";

const buildUserObjectIdFilters = (userId: string) => {
  const filters: any[] = [{ "user._id": userId }];
  if (mongo.ObjectId.isValid(userId)) {
    filters.push({ "user._id": new mongo.ObjectId(userId) });
  }
  return filters;
};

export const permanentlyDeleteUserRecords = async (userId: string, profilePicturePath?: string | null) => {
  const userTokenFilter = { $or: buildUserObjectIdFilters(userId) };
  let session = "";

  try {
    session = await MongoDB.startSession();
    MongoDB.startTransaction(session);
    const sessionOptions = MongoDB.getSessionOptions(session);

    // Run sequentially on a single ClientSession; MongoDB does not allow concurrent ops per session.
    await UserModel.deleteOne({ _id: userId }, sessionOptions).exec();
    await TokenModel.deleteMany(userTokenFilter, sessionOptions).exec();
    await AuthorizationCodeModel.deleteMany(userTokenFilter, sessionOptions).exec();
    await PasskeyModel.deleteMany({ userId }, sessionOptions).exec();
    await PasskeyChallengeModel.deleteMany({ userId }, sessionOptions).exec();
    await VerificationCodeModel.deleteMany({ belongsTo: userId }, sessionOptions).exec();
    await SSOTokenModel.deleteMany({ userId }, sessionOptions).exec();

    const approvedFollowing = await FollowModel.find({ sourceId: userId, approved: true }, "targetId", sessionOptions)
      .lean()
      .exec();
    if (approvedFollowing.length > 0) {
      await UserModel.updateMany(
        { _id: { $in: approvedFollowing.map((f: any) => f.targetId) }, followerCount: { $gt: 0 } },
        { $inc: { followerCount: -1 } },
        sessionOptions,
      )
        .setOptions({ includeDeleted: true })
        .exec();
    }

    const approvedFollowers = await FollowModel.find({ targetId: userId, approved: true }, "sourceId", sessionOptions)
      .lean()
      .exec();
    if (approvedFollowers.length > 0) {
      await UserModel.updateMany(
        { _id: { $in: approvedFollowers.map((f: any) => f.sourceId) }, followingCount: { $gt: 0 } },
        { $inc: { followingCount: -1 } },
        sessionOptions,
      )
        .setOptions({ includeDeleted: true })
        .exec();
    }

    await FollowModel.deleteMany({ $or: [{ sourceId: userId }, { targetId: userId }] }, sessionOptions).exec();
    await BlockModel.deleteMany({ $or: [{ sourceId: userId }, { targetId: userId }] }, sessionOptions).exec();
    await LoginHistoryModel.deleteMany({ targetId: userId }, sessionOptions).exec();
    await InviteCodeModel.deleteMany({ sourceId: userId }, sessionOptions).exec();
    await CreditTransactionModel.deleteMany({ targetId: userId }, sessionOptions).exec();

    await MongoDB.commitTransaction(session);
  } catch (err) {
    await MongoDB.abortTransaction(session);
    throw err;
  }

  if (profilePicturePath && Configuration.get("privilege.can-use-cloud-storage")) {
    try {
      await S3.delete(profilePicturePath);
    } catch (err) {
      log.warn("Failed to delete profile picture for user %s during permanent deletion: %o", userId, err);
    }
  }
};

export const revokeUserTokensAndCache = async (userId: string, activeToken?: any): Promise<void> => {
  if (activeToken) {
    await (OAuthModel as any).revokeToken(activeToken as Token);
  }
  await TokenModel.deleteMany({ $or: buildUserObjectIdFilters(userId) }).exec();
  await flushUserInfoFromRedis([userId]);
};

export const revokeExpressSession = async (req: Request): Promise<void> => {
  const sessionId = req.session?.id;
  if (req.session && req.session.destroy) {
    await new Promise<void>((resolve) => {
      req.session.destroy(async () => {
        if (sessionId) {
          await Redis.del(`session_id:${sessionId}`);
          log.debug("Deleted session id %s from Redis.", sessionId);
        }
        resolve();
      });
    });
    // @ts-ignore
    delete req.session;
  }
};

export const deleteUserAccount = async ({
  user,
  permanentDelete,
  activeToken,
}: {
  user: any;
  permanentDelete: boolean;
  activeToken?: any;
}): Promise<void> => {
  const userId = user._id.toString();

  if (permanentDelete) {
    await permanentlyDeleteUserRecords(userId, user.profilePicturePath);
  } else {
    await UserModel.updateOne(
      { _id: userId },
      {
        $set: {
          isDeleted: true,
          deletedDate: new Date(),
          globalLogoutAt: new Date().toISOString(),
        },
      },
    ).exec();
  }

  await revokeUserTokensAndCache(userId, activeToken);
  Pusher.publish(new PushEvent(PushEventList.USER_DELETE, { user, permanent: permanentDelete }));
};
