import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/admin-api/passkeys.get" });

import { Request, Response } from "express";
import { query } from "express-validator";
import { isValidObjectId } from "mongoose";

import PasskeyModel, { PasskeyInterface } from "../../../../model/mongo/passkey.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import { hasErrors } from "../../../../utils/api.js";
import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { toPublicPasskey } from "../../../../utils/passkey.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";

export const GET_AdminPasskeysValidator = [
  query("target").exists().isString().isLength({ max: 64 }).custom(isValidObjectId),
];

const GET_AdminPasskeys = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSession("admin:profile:passkey:read", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const target = req.query.target as string;
    const passkeys = (await PasskeyModel.find({ userId: target })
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

export default GET_AdminPasskeys;
