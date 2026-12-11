import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/update.patch" });

import { Request, Response } from "express";
import { body, param } from "express-validator";
import { isValidObjectId } from "mongoose";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { toPublicPasskey } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";

export const PATCH_PasskeyValidator = [
  param("passkeyId").exists().isString().custom(isValidObjectId),
  body("name").exists().isString().trim().isLength({ min: 1, max: 64 }),
];

const PATCH_Passkey = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:passkey:write", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const userId = res.locals.oauth.token.user._id;
    const { passkeyId } = req.params;
    const { name } = req.body;

    const updated = (await PasskeyModel.findOneAndUpdate(
      { _id: passkeyId, userId },
      { $set: { name } },
      { new: true },
    )
      .lean()
      .exec()) as unknown as PasskeyInterface | null;

    if (!updated) {
      res.status(statusCodes.notFound).json(new ErrorResponse(errorMessages.notFound));
      return;
    }

    res.status(statusCodes.success).json(
      new SuccessResponse({
        passkey: toPublicPasskey(updated),
      }),
    );
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default PATCH_Passkey;
