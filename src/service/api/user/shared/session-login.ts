import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/shared/session-login" });

import { Request, Response } from "express";

import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import { Pusher } from "../../../../singleton/pusher.js";
import { PushEvent } from "../../../pusher/pusher.js";
import { PushEventList } from "../../../../enum/push-events.js";
import { Configuration } from "../../../../singleton/configuration.js";
import LoginHistoryModel, { LoginHistoryInterface } from "../../../../model/mongo/login-history.js";
import PasskeyModel from "../../../../model/mongo/passkey.js";
import { Mailer } from "../../../../singleton/mailer.js";
import { VerificationCodeType } from "../../../../enum/verification-code.js";
import { UserInterface } from "../../../../model/mongo/user.js";

/**
 * Finalizes an authenticated browser/API login by writing the Express session,
 * publishing USER_LOGIN, and optionally persisting login history.
 */
export async function completeSessionLogin(
  req: Request,
  res: Response,
  user: any,
  source: LoginHistoryInterface["source"],
): Promise<void> {
  user.password = undefined;
  req.session.user = user;
  req.session.loggedInAt = new Date().toISOString();
  log.debug("Assigned session id %s for user %s", req.session?.id, user._id);
  Pusher.publish(new PushEvent(PushEventList.USER_LOGIN, { user }));

  if (Configuration.get("user.login.record-successful-attempts")) {
    const loginMeta: LoginHistoryInterface = {
      targetId: user._id.toString(),
      userAgent: req.body.userAgent,
      ipAddress: req.ip,
      source,
      success: true,
    };
    await new LoginHistoryModel(loginMeta).save();
    log.debug("Login history saved %o.", loginMeta);
  }

  let hasPasskey = source === "passkey";
  if (!hasPasskey && Configuration.get("passkey.enabled")) {
    hasPasskey = Boolean(await PasskeyModel.exists({ userId: user._id }));
  }

  req.session.save(function (err) {
    if (err) {
      log.error(err);
      return res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
    }
    return res
      .status(statusCodes.success)
      .json(new SuccessResponse({ "2faEnabled": false, hasPasskey, userInfo: user }));
  });
}

/**
 * Initiates email 2FA challenge for logins that require a second factor.
 */
export async function initiateEmail2FA(
  req: Request,
  res: Response,
  user: UserInterface,
  loginMeta: LoginHistoryInterface,
): Promise<void> {
  const code = await Mailer.generateAndSendEmailVerification(user, VerificationCodeType.LOGIN);
  req.session.loginMeta = loginMeta;
  const userInfo = {
    _id: user._id,
    username: user.username,
    email: user.email,
  };
  const sessionHash = code.sessionHash;
  req.session.save(function (err) {
    log.info("Login meta written to session for user %s.", user._id);
    if (err) {
      log.error(err);
      return res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
    }
    return res.status(statusCodes.success).json(new SuccessResponse({ "2faEnabled": true, sessionHash, userInfo }));
  });
}
