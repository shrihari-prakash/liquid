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
import DeletionCleanupJobModel from "../../../../model/mongo/deletion-cleanup-job.js";
import DeletedUserModel from "../../../../model/mongo/deleted-user.js";
import OAuthModel from "../../../../model/oauth/oauth.js";
import { flushUserInfoFromRedis } from "../../../../model/oauth/cache.js";
import { Configuration } from "../../../../singleton/configuration.js";
import { MongoDB } from "../../../../singleton/mongo-db.js";
import { Redis } from "../../../../singleton/redis.js";
import { S3 } from "../../../../singleton/s3.js";
import { Pusher } from "../../../../singleton/pusher.js";
import { PushEvent } from "../../../pusher/pusher.js";
import { PushEventList } from "../../../../enum/push-events.js";
import { AccountDeletionConstants } from "../../../../enum/account-deletion.js";

const buildUserObjectIdFilters = (userId: string) => {
  const filters: any[] = [{ "user._id": userId }];
  if (mongo.ObjectId.isValid(userId)) {
    filters.push({ "user._id": new mongo.ObjectId(userId) });
  }
  return filters;
};

const cleanupFollowDirection = async (
  filterField: "sourceId" | "targetId",
  peerField: "targetId" | "sourceId",
  counterField: "followerCount" | "followingCount",
  userId: string,
): Promise<void> => {
  while (true) {
    const batch = await FollowModel.find({ [filterField]: userId }, `_id ${peerField} approved`)
      .limit(AccountDeletionConstants.FOLLOW_CLEANUP_BATCH_SIZE)
      .lean()
      .exec();
    if (batch.length === 0) break;

    const approvedPeerIds = batch.filter((f: any) => f.approved).map((f: any) => f[peerField]);
    if (approvedPeerIds.length > 0) {
      await UserModel.updateMany(
        { _id: { $in: approvedPeerIds }, [counterField]: { $gt: 0 } },
        { $inc: { [counterField]: -1 } },
      )
        .setOptions({ includeDeleted: true })
        .exec();
    }

    const deleteResult = await FollowModel.deleteMany({ _id: { $in: batch.map((f: any) => f._id) } }).exec();
    if (!deleteResult?.deletedCount || batch.length < AccountDeletionConstants.FOLLOW_CLEANUP_BATCH_SIZE) {
      break;
    }
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

export const cleanupFollowEdgesInBatches = async (userId: string): Promise<void> => {
  await cleanupFollowDirection("sourceId", "targetId", "followerCount", userId);
  await cleanupFollowDirection("targetId", "sourceId", "followingCount", userId);
  await DeletionCleanupJobModel.deleteOne({ userId }).exec();
};

export const resumePendingDeletionCleanups = async (): Promise<number> => {
  const pendingJobs = await DeletionCleanupJobModel.find({}, "userId").lean().exec();
  for (const job of pendingJobs) {
    try {
      await cleanupFollowEdgesInBatches(job.userId.toString());
    } catch (err) {
      log.error("Failed to resume follow cleanup for deleted user %s: %o", job.userId, err);
    }
  }
  return pendingJobs.length;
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
    await BlockModel.deleteMany({ $or: [{ sourceId: userId }, { targetId: userId }] }, sessionOptions).exec();
    await LoginHistoryModel.deleteMany({ targetId: userId }, sessionOptions).exec();
    await InviteCodeModel.deleteMany({ sourceId: userId }, sessionOptions).exec();
    await CreditTransactionModel.deleteMany({ targetId: userId }, sessionOptions).exec();
    await DeletedUserModel.updateOne(
      { userId },
      { $setOnInsert: { userId, deletedAt: new Date() } },
      { ...sessionOptions, upsert: true },
    ).exec();
    await DeletionCleanupJobModel.updateOne(
      { userId },
      { $setOnInsert: { userId } },
      { ...sessionOptions, upsert: true },
    ).exec();

    await MongoDB.commitTransaction(session);
  } catch (err) {
    await MongoDB.abortTransaction(session);
    throw err;
  }

  // Offload potentially large follow graph cleanup + counter decrements outside the transaction/request.
  if (process.env.NODE_ENV !== "test") {
    setImmediate(() => {
      cleanupFollowEdgesInBatches(userId).catch((err) => {
        log.error("Async follow cleanup failed for deleted user %s: %o", userId, err);
      });
    });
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
