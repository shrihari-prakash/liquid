import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/shared/delete.delete" });

import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { body } from "express-validator";

import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import UserModel, { UserInterface } from "../../../../model/mongo/user.js";
import { hasErrors } from "../../../../utils/api.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { Configuration } from "../../../../singleton/configuration.js";
import { isRoleRankHigher } from "../../../../utils/role.js";
import { Role } from "../../../../singleton/role.js";
import { AccountDeletionMessages } from "../../../../enum/account-deletion.js";
import { deleteUserAccount } from "./account-deletion.js";

export const DELETE_UserValidator = [
  body("target").exists().isString().isLength({ max: 64 }).custom(isValidObjectId),
  body("permanent").optional().isBoolean(),
];

export const DELETE_UserPermanentValidator = [
  body("target").exists().isString().isLength({ max: 64 }).custom(isValidObjectId),
];

const DELETE_User = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSharedSession("<ENTITY>:profile:delete", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const targetId = req.body.target;
    const target = (await UserModel.findOne({ _id: targetId })
      .setOptions({ includeDeleted: true })
      .lean()
      .exec()) as unknown as UserInterface | null;

    if (!target) {
      res.status(statusCodes.notFound).json(new ErrorResponse(errorMessages.notFound));
      return;
    }

    const currentUserRole = res.locals.user.role;
    if (!isRoleRankHigher(currentUserRole, target.role) && currentUserRole !== Role.SystemRoles.SUPER_ADMIN) {
      res.status(statusCodes.unauthorized).json(
        new ErrorResponse(errorMessages.insufficientPrivileges, {
          message: AccountDeletionMessages.INSUFFICIENT_ROLE_RANK,
        }),
      );
      return;
    }

    const permanentDelete =
      req.body.permanent !== undefined
        ? Boolean(req.body.permanent)
        : Boolean(Configuration.get("user.account-deletion.permanent-delete"));

    await deleteUserAccount({ user: target, permanentDelete });
    res.status(statusCodes.success).json(new SuccessResponse({ permanent: permanentDelete }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export const DELETE_UserPermanent = async (req: Request, res: Response): Promise<void> => {
  req.body = { ...req.body, permanent: true };
  return DELETE_User(req, res);
};

export default DELETE_User;
