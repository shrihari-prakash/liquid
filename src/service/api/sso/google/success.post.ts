import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "sso/google/success.get" });

import { Request, Response } from "express";
import { body } from "express-validator";

import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse } from "../../../../utils/response.js";
import UserModel from "../../../../model/mongo/user.js";
import { Configuration } from "../../../../singleton/configuration.js";
import { hasErrors } from "../../../../utils/api.js";
import SSOTokenModel from "../../../../model/mongo/sso-token.js";
import { completeSessionLogin } from "../../user/shared/session-login.js";

export const POST_GoogleSuccessValidator = [
  body("ssoToken").exists().isString().isLength({ max: 512 }),
  body("userAgent")
    .if(() => Configuration.get("user.login.require-user-agent"))
    .exists()
    .isString()
    .isLength({ max: 1024 }),
];

const POST_GoogleSuccess = async (req: Request, res: Response): Promise<void> => {
  if (hasErrors(req, res)) return;
  const userId = await SSOTokenModel.findOne({ token: req.body.ssoToken }).lean();
  if (!userId) {
    log.warn("SSO token not found %s.", req.query.ssoToken);
    res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
    return;
  }
  await SSOTokenModel.deleteOne({ token: req.query.ssoToken }).exec();
  log.info("SSO token found %s.", req.query.ssoToken);
  const user = await UserModel.findById(userId.userId).lean();
  if (!user) {
    log.warn("User not found %s.", userId.userId);
    res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
    return;
  }
  log.info("User found %s.", userId.userId);
  await completeSessionLogin(req, res, user, "google");
};

export default POST_GoogleSuccess;

