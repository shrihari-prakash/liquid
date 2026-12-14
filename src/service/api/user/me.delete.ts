import { Logger } from "../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/me.delete" });

import { Request, Response } from "express";

import { errorMessages, statusCodes } from "../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../utils/response.js";
import { Configuration } from "../../../singleton/configuration.js";
import { ScopeManager } from "../../../singleton/scope-manager.js";
import { deleteUserAccount, revokeExpressSession } from "./shared/account-deletion.js";

const DELETE_Me = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:write", res)) {
      return;
    }
    const token = res.locals.oauth?.token;
    const user = token.user;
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
