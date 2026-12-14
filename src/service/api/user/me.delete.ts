import { Logger } from "../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/me.delete" });

import { Request, Response } from "express";
import { body } from "express-validator";

import { errorMessages, statusCodes } from "../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../utils/response.js";
import { hasErrors } from "../../../utils/api.js";
import UserModel from "../../../model/mongo/user.js";
import { Configuration } from "../../../singleton/configuration.js";
import { ScopeManager } from "../../../singleton/scope-manager.js";
import { checkPassword } from "./shared/auth.js";
import { deleteUserAccount, revokeExpressSession } from "./shared/account-deletion.js";

export const DELETE_MeValidator = [
  body("currentPassword").optional().isString().isLength({ min: 8, max: 128 }),
];

const DELETE_Me = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:delete", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const token = res.locals.oauth?.token;
    const user = token.user;

    if (Configuration.get("user.account-deletion.require-current-password")) {
      const dbUser = await UserModel.findById(user._id).select("+password").lean().exec();
      if (dbUser?.password) {
        const currentPassword = req.body?.currentPassword;
        if (!currentPassword || !(await checkPassword(currentPassword, dbUser.password))) {
          res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
          return;
        }
      }
    }

    const permanentDelete = Boolean(Configuration.get("user.account-deletion.permanent-delete"));

    await deleteUserAccount({ user, permanentDelete, activeToken: token });
    await revokeExpressSession(req);
    res.status(statusCodes.success).json(new SuccessResponse({ permanent: permanentDelete }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default DELETE_Me;
