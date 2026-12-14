import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/login-verify.post" });

import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import { Request, Response } from "express";
import { body } from "express-validator";

import { LoginFailure } from "../../../../enum/login-failure.js";
import LoginHistoryModel, { LoginHistoryInterface } from "../../../../model/mongo/login-history.js";
import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import UserModel, { UserInterface } from "../../../../model/mongo/user.js";
import { Configuration } from "../../../../singleton/configuration.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { consumePasskeyChallenge, getPasskeyConfig } from "../../../../utils/passkey.js";
import { ErrorResponse } from "../../../../utils/response.js";
import { passkeyVerifyValidators } from "../../../../validator/passkey.js";
import { completeSessionLogin, initiateEmail2FA } from "../shared/session-login.js";
import { restoreDeletedAccount } from "../shared/auth.js";

export const POST_PasskeyLoginVerifyValidator = [
  ...passkeyVerifyValidators,
  body("userAgent")
    .if(() => Configuration.get("user.login.require-user-agent"))
    .exists()
    .isString()
    .isLength({ max: 1024 }),
];

async function recordPasskeyFailure(req: Request, targetId: string) {
  if (!Configuration.get("user.login.record-failed-attempts")) {
    return;
  }
  const loginMeta: LoginHistoryInterface = {
    targetId,
    userAgent: req.body.userAgent,
    source: "passkey",
    ipAddress: req.ip,
    success: false,
    reason: LoginFailure.PASSKEY_REJECTED,
  };
  await new LoginHistoryModel(loginMeta).save();
  log.debug("Login history saved %o.", loginMeta);
}

const POST_PasskeyLoginVerify = async (req: Request, res: Response): Promise<void> => {
  try {
    if (hasErrors(req, res)) return;

    const { challengeId, credential } = req.body;
    const config = getPasskeyConfig();

    const stored = await consumePasskeyChallenge(challengeId, "login");
    if (!stored) {
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }

    const passkey = (await PasskeyModel.findOne({ credentialId: credential.id })
      .select("+publicKey")
      .lean()
      .exec()) as unknown as PasskeyInterface | null;
    if (!passkey) {
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }

    const user = (await UserModel.findById(passkey.userId)
      .setOptions({ includeDeleted: true })
      .lean()
      .exec()) as unknown as UserInterface | null;
    if (!user || !user.isActive) {
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }
    if (user.isBanned) {
      res.status(statusCodes.forbidden).json(new ErrorResponse(errorMessages.banned));
      return;
    }
    if (!user.emailVerified) {
      res.status(statusCodes.resourceNotActive).json(new ErrorResponse(errorMessages.resourceNotActive));
      return;
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: credential,
        expectedChallenge: stored.challenge,
        expectedOrigin: config.origins,
        expectedRPID: config.rpID,
        requireUserVerification: config.userVerification === "required",
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(Buffer.from(passkey.publicKey, "base64url")),
          counter: passkey.counter,
          transports: passkey.transports,
        },
      });
    } catch (verifyErr) {
      log.debug("Passkey login verification rejected: %o", verifyErr);
      await recordPasskeyFailure(req, user._id.toString());
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }

    if (!verification.verified) {
      await recordPasskeyFailure(req, user._id.toString());
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }

    await PasskeyModel.updateOne(
      { _id: passkey._id },
      {
        $set: {
          counter: verification.authenticationInfo.newCounter,
          backedUp: verification.authenticationInfo.credentialBackedUp,
          lastUsedAt: new Date(),
        },
      },
    ).exec();

    if (Configuration.get("2fa.email.enforce") && !verification.authenticationInfo.userVerified) {
      await initiateEmail2FA(req, res, user, {
        targetId: user._id,
        userAgent: req.body.userAgent,
        source: "passkey",
        ipAddress: req.ip,
        success: true,
      });
      return;
    }

    await restoreDeletedAccount(user);

    await completeSessionLogin(req, res, user, "passkey");
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default POST_PasskeyLoginVerify;
