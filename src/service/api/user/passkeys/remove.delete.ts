import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/remove.delete" });

import { Request, Response } from "express";
import { param } from "express-validator";
import { isValidObjectId } from "mongoose";

import PasskeyModel from "../../../../model/mongo/passkey.js";
import UserModel from "../../../../model/mongo/user.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";

export const DELETE_PasskeyValidator = [param("passkeyId").exists().isString().custom(isValidObjectId)];

const DELETE_Passkey = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:passkey:write", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const userId = res.locals.oauth.token.user._id;
    const { passkeyId } = req.params;

    const existing = await PasskeyModel.findOne({ _id: passkeyId, userId }).lean().exec();
    if (!existing) {
      res.status(statusCodes.notFound).json(new ErrorResponse(errorMessages.notFound));
      return;
    }

    const passkeyCount = await PasskeyModel.countDocuments({ userId });
    if (passkeyCount <= 1) {
      const user = await UserModel.findById(userId).select("+password ssoEnabled").lean().exec();
      if (user && !user.password && !user.ssoEnabled) {
        res.status(statusCodes.clientInputError).json(
          new ErrorResponse(errorMessages.clientInputError, {
            reason: "CannotRemoveLastAuthMethod",
          }),
        );
        return;
      }
    }

    await PasskeyModel.deleteOne({ _id: passkeyId, userId }).exec();
    res.status(statusCodes.success).json(new SuccessResponse({ deleted: true }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default DELETE_Passkey;
