import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/register-verify.post" });

import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { Request, Response } from "express";
import { body } from "express-validator";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { consumePasskeyChallenge, getPasskeyConfig, toPublicPasskey } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import { passkeyVerifyValidators } from "../../../../validator/passkey.js";

export const POST_PasskeyRegisterVerifyValidator = [
  ...passkeyVerifyValidators,
  body("name").optional().isString().trim().isLength({ min: 1, max: 64 }),
];

function deriveDefaultPasskeyName(transports: string[], backedUp: boolean): string {
  if (transports.some((t) => t === "usb" || t === "nfc" || t === "ble")) {
    return "Security Key";
  }
  return backedUp ? "Synced Passkey" : "Device Passkey";
}

const POST_PasskeyRegisterVerify = async (req: Request, res: Response): Promise<void> => {
  try {
    if (res.locals.authMethod !== "session" && !ScopeManager.isScopeAllowedForSession("delegated:profile:passkey:write", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const user = res.locals.user || res.locals.oauth?.token?.user;
    const userId = user._id.toString();
    const { challengeId, credential, name } = req.body;
    const config = getPasskeyConfig();

    const stored = await consumePasskeyChallenge(challengeId, "register", userId);
    if (!stored) {
      res.status(statusCodes.clientInputError).json(new ErrorResponse(errorMessages.clientInputError));
      return;
    }

    const existingCount = await PasskeyModel.countDocuments({ userId });
    if (existingCount >= config.maxPerUser) {
      res.status(statusCodes.clientInputError).json(
        new ErrorResponse(errorMessages.clientInputError, {
          reason: "PasskeyLimitReached",
          maxPerUser: config.maxPerUser,
        }),
      );
      return;
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: credential,
        expectedChallenge: stored.challenge,
        expectedOrigin: config.origins,
        expectedRPID: config.rpID,
        requireUserVerification: config.userVerification === "required",
      });
    } catch (verifyErr) {
      log.debug("Passkey registration verification rejected: %o", verifyErr);
      res.status(statusCodes.clientInputError).json(new ErrorResponse(errorMessages.clientInputError));
      return;
    }

    if (!verification.verified || !verification.registrationInfo) {
      res.status(statusCodes.clientInputError).json(new ErrorResponse(errorMessages.clientInputError));
      return;
    }

    const { registrationInfo } = verification;
    const transports: string[] = credential.response?.transports || registrationInfo.credential.transports || [];

    const passkey = (await new PasskeyModel({
      userId,
      credentialId: registrationInfo.credential.id,
      publicKey: Buffer.from(registrationInfo.credential.publicKey).toString("base64url"),
      counter: registrationInfo.credential.counter,
      transports,
      deviceType: registrationInfo.credentialDeviceType,
      backedUp: registrationInfo.credentialBackedUp,
      aaguid: registrationInfo.aaguid,
      name: name || deriveDefaultPasskeyName(transports, registrationInfo.credentialBackedUp),
    }).save()) as unknown as PasskeyInterface;

    res.status(statusCodes.created).json(
      new SuccessResponse({
        passkey: toPublicPasskey(passkey),
      }),
    );
  } catch (err: any) {
    if (err?.name === "MongoServerError" && err?.code === 11000) {
      res.status(statusCodes.conflict).json(new ErrorResponse(errorMessages.conflict));
      return;
    }
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default POST_PasskeyRegisterVerify;
