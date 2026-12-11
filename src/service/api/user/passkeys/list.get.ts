import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/passkeys/list.get" });

import { Request, Response } from "express";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { toPublicPasskey } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";

const GET_Passkeys = async (_: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("delegated:profile:passkey:read", res)) {
      return;
    }
    const userId = res.locals.oauth.token.user._id;
    const passkeys = (await PasskeyModel.find({ userId })
      .sort({ createdAt: -1 })
      .lean()
      .exec()) as unknown as PasskeyInterface[];

    res.status(statusCodes.success).json(
      new SuccessResponse({
        passkeys: passkeys.map(toPublicPasskey),
      }),
    );
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default GET_Passkeys;
