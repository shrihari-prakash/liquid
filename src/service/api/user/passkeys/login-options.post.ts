import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/login-options.post" });

import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { Request, Response } from "express";
import { body } from "express-validator";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import UserModel from "../../../../model/mongo/user.js";
import { hasErrors } from "../../../../utils/api.js";
import { sanitizeEmailAddress } from "../../../../utils/email.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { getPasskeyConfig, savePasskeyChallenge } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import UserValidator from "../../../../validator/user.js";

const userValidator = new UserValidator(body);

export const POST_PasskeyLoginOptionsValidator = [userValidator.username(), userValidator.email()];

const POST_PasskeyLoginOptions = async (req: Request, res: Response): Promise<void> => {
  try {
    if (hasErrors(req, res)) return;

    const { username, email } = req.body || {};
    const config = getPasskeyConfig();

    let allowCredentials: { id: string; transports?: string[] }[] | undefined;

    if (email || username) {
      const query = email
        ? { $or: [{ email }, { sanitizedEmail: sanitizeEmailAddress(email) }] }
        : { username: username.toLowerCase() };
      const user = await UserModel.findOne(query)
        .setOptions({ includeDeleted: true })
        .select("_id")
        .lean()
        .exec();
      if (user) {
        const userPasskeys = (await PasskeyModel.find({ userId: user._id })
          .select("credentialId transports")
          .lean()
          .exec()) as unknown as Pick<PasskeyInterface, "credentialId" | "transports">[];
        if (userPasskeys.length > 0) {
          allowCredentials = userPasskeys.map((pk) => ({
            id: pk.credentialId,
            transports: pk.transports,
          }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID: config.rpID,
      userVerification: config.userVerification,
      ...(allowCredentials ? { allowCredentials } : {}),
    });

    const challengeId = await savePasskeyChallenge({
      challenge: options.challenge,
      flow: "login",
    });

    res.status(statusCodes.success).json(new SuccessResponse({ options, challengeId }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default POST_PasskeyLoginOptions;
