import { Logger } from "../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/me.delete" });

import { Request, Response } from "express";
import { mongo } from "mongoose";
import { Token } from "@node-oauth/oauth2-server";

import { errorMessages, statusCodes } from "../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../utils/response.js";
import UserModel from "../../../model/mongo/user.js";
import TokenModel from "../../../model/mongo/token.js";
import AuthorizationCodeModel from "../../../model/mongo/authorization-code.js";
import PasskeyModel from "../../../model/mongo/passkey.js";
import PasskeyChallengeModel from "../../../model/mongo/passkey-challenge.js";
import VerificationCodeModel from "../../../model/mongo/verification-code.js";
import SSOTokenModel from "../../../model/mongo/sso-token.js";
import FollowModel from "../../../model/mongo/follow.js";
import BlockModel from "../../../model/mongo/block.js";
import LoginHistoryModel from "../../../model/mongo/login-history.js";
import InviteCodeModel from "../../../model/mongo/invite-code.js";
import CreditTransactionModel from "../../../model/mongo/credit-transaction.js";
import OAuthModel from "../../../model/oauth/oauth.js";
import { flushUserInfoFromRedis } from "../../../model/oauth/cache.js";
import { Configuration } from "../../../singleton/configuration.js";
import { ScopeManager } from "../../../singleton/scope-manager.js";
import { Redis } from "../../../singleton/redis.js";
import { S3 } from "../../../singleton/s3.js";
import { Pusher } from "../../../singleton/pusher.js";
import { PushEvent } from "../../pusher/pusher.js";
import { PushEventList } from "../../../enum/push-events.js";

const buildUserObjectIdFilters = (userId: string) => {
  const filters: any[] = [{ "user._id": userId }];
  if (mongo.ObjectId.isValid(userId)) {
    filters.push({ "user._id": new mongo.ObjectId(userId) });
  }
  return filters;
};

const permanentlyDeleteUserRecords = async (userId: string, profilePicturePath?: string | null) => {
  if (profilePicturePath && Configuration.get("privilege.can-use-cloud-storage")) {
    try {
      await S3.delete(profilePicturePath);
    } catch (err) {
      log.warn("Failed to delete profile picture for user %s during permanent deletion: %o", userId, err);
    }
  }

  const userTokenFilter = { $or: buildUserObjectIdFilters(userId) };

  await Promise.all([
    UserModel.deleteOne({ _id: userId }).exec(),
    TokenModel.deleteMany(userTokenFilter).exec(),
    AuthorizationCodeModel.deleteMany(userTokenFilter).exec(),
    PasskeyModel.deleteMany({ userId }).exec(),
    PasskeyChallengeModel.deleteMany({ userId }).exec(),
    VerificationCodeModel.deleteMany({ belongsTo: userId }).exec(),
    SSOTokenModel.deleteMany({ userId }).exec(),
    FollowModel.deleteMany({ $or: [{ sourceId: userId }, { targetId: userId }] }).exec(),
    BlockModel.deleteMany({ $or: [{ sourceId: userId }, { targetId: userId }] }).exec(),
    LoginHistoryModel.deleteMany({ targetId: userId }).exec(),
    InviteCodeModel.deleteMany({ sourceId: userId }).exec(),
    CreditTransactionModel.deleteMany({ userId }).exec(),
  ]);
};

const revokeAllSessionsAndTokens = async (req: Request, userId: string, token?: any): Promise<void> => {
  if (token) {
    await (OAuthModel as any).revokeToken(token as Token);
  }
  await TokenModel.deleteMany({ $or: buildUserObjectIdFilters(userId) }).exec();
  await flushUserInfoFromRedis([userId]);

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

const DELETE_Me = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:write", res)) {
      return;
    }
    const token = res.locals.oauth?.token;
    const user = token.user;
    const userId = user._id.toString();
    const permanentDelete = Boolean(Configuration.get("user.account-deletion.permanent-delete"));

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

    await revokeAllSessionsAndTokens(req, userId, token);
    Pusher.publish(new PushEvent(PushEventList.USER_DELETE, { user, permanent: permanentDelete }));
    res.status(statusCodes.success).json(new SuccessResponse({ permanent: permanentDelete }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default DELETE_Me;
