import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/register-options.post" });

import { generateRegistrationOptions } from "@simplewebauthn/server";
import { Request, Response } from "express";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { getPasskeyConfig, savePasskeyChallenge } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";

const POST_PasskeyRegisterOptions = async (_: Request, res: Response): Promise<void> => {
  try {
    if (res.locals.authMethod !== "session" && !ScopeManager.isScopeAllowedForSession("delegated:profile:passkey:write", res)) {
      return;
    }

    const user = res.locals.user || res.locals.oauth?.token?.user;
    const userId = user._id.toString();
    const config = getPasskeyConfig();

    const existingPasskeys = (await PasskeyModel.find({ userId })
      .select("credentialId transports")
      .lean()
      .exec()) as unknown as Pick<PasskeyInterface, "credentialId" | "transports">[];

    if (existingPasskeys.length >= config.maxPerUser) {
      res.status(statusCodes.clientInputError).json(
        new ErrorResponse(errorMessages.clientInputError, {
          reason: "PasskeyLimitReached",
          maxPerUser: config.maxPerUser,
        }),
      );
      return;
    }

    const displayName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username;

    const options = await generateRegistrationOptions({
      rpName: config.rpName,
      rpID: config.rpID,
      userName: user.username,
      userDisplayName: displayName,
      userID: new Uint8Array(Buffer.from(userId, "utf8")),
      attestationType: "none",
      excludeCredentials: existingPasskeys.map((pk) => ({
        id: pk.credentialId,
        transports: pk.transports,
      })),
      authenticatorSelection: {
        residentKey: "required",
        userVerification: config.userVerification,
      },
    });

    const challengeId = await savePasskeyChallenge({
      challenge: options.challenge,
      flow: "register",
      userId,
    });

    res.status(statusCodes.success).json(new SuccessResponse({ options, challengeId }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default POST_PasskeyRegisterOptions;
