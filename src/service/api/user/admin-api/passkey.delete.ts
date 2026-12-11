import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/admin-api/passkey.delete" });

import { Request, Response } from "express";
import { param } from "express-validator";
import { isValidObjectId } from "mongoose";

import PasskeyModel from "../../../../model/mongo/passkey.js";
import UserModel from "../../../../model/mongo/user.js";
import { Role } from "../../../../singleton/role.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import { isRoleRankHigher } from "../../../../utils/role.js";

export const DELETE_AdminPasskeyValidator = [param("passkeyId").exists().isString().custom(isValidObjectId)];

const DELETE_AdminPasskey = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("admin:profile:passkey:write", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const { passkeyId } = req.params;
    const passkey = await PasskeyModel.findById(passkeyId).lean().exec();
    if (!passkey) {
      res.status(statusCodes.notFound).json(new ErrorResponse(errorMessages.notFound));
      return;
    }

    const currentUserRole = res.locals.user.role;
    const targetUser = await UserModel.findById(passkey.userId).select("role").lean().exec();
    if (
      targetUser &&
      !isRoleRankHigher(currentUserRole, targetUser.role) &&
      currentUserRole !== Role.SystemRoles.SUPER_ADMIN
    ) {
      res.status(statusCodes.unauthorized).json(
        new ErrorResponse(errorMessages.insufficientPrivileges, {
          message: "Your role is not ranked high enough to manage passkeys for this user.",
        }),
      );
      return;
    }

    await PasskeyModel.deleteOne({ _id: passkeyId }).exec();
    res.status(statusCodes.success).json(new SuccessResponse({ deleted: true }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default DELETE_AdminPasskey;
