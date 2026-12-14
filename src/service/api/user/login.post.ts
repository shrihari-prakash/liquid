import { Logger } from "../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/login.post" });

import { Request, Response } from "express";
import { body } from "express-validator";

import UserModel, { UserInterface } from "../../../model/mongo/user.js";
import { errorMessages, statusCodes } from "../../../utils/http-status.js";
import { ErrorResponse } from "../../../utils/response.js";
import { hasErrors } from "../../../utils/api.js";
import { sanitizeEmailAddress } from "../../../utils/email.js";
import UserValidator from "../../../validator/user.js";
import { Configuration } from "../../../singleton/configuration.js";
import LoginHistoryModel, { LoginHistoryInterface } from "../../../model/mongo/login-history.js";
import { isEmail2FA } from "../../../utils/2fa.js";
import { LoginFailure } from "../../../enum/login-failure.js";
import { checkPassword, restoreDeletedAccount } from "./shared/auth.js";
import { completeSessionLogin, initiateEmail2FA } from "./shared/session-login.js";

const userValidator = new UserValidator(body);

export const POST_LoginValidator = [
  userValidator.username(),
  userValidator.email(),
  userValidator.password(true),
  body("userAgent")
    .if(() => Configuration.get("user.login.require-user-agent"))
    .exists()
    .isString()
    .isLength({ max: 1024 }),
];

const POST_Login = async (req: Request, res: Response): Promise<void> => {
  try {
    if (hasErrors(req, res)) return;
    const { username, email, password } = req.body;
    const select = "+password";
    const query: any = {};
    if (email) {
      query.$or = [{ email: email }, { sanitizedEmail: sanitizeEmailAddress(email) }];
    } else {
      query.username = username.toLowerCase();
    }
    log.debug("Login query %o", query);
    const user = (await UserModel.findOne(query, select)
      .setOptions({ includeDeleted: true })
      .exec()) as unknown as UserInterface;
    if (!user || !user.password) {
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }
    if (!user.emailVerified) {
      res.status(statusCodes.resourceNotActive).json(new ErrorResponse(errorMessages.resourceNotActive));
      return;
    }
    let loginMeta: LoginHistoryInterface = {
      targetId: user._id,
      userAgent: req.body.userAgent,
      source: "password",
      ipAddress: req.ip,
    };
    const isPasswordValid = await checkPassword(password, user.password || "");
    if (!isPasswordValid) {
      loginMeta = { ...loginMeta, success: false, reason: LoginFailure.PASSWORD_REJECTED };
      if (Configuration.get("user.login.record-failed-attempts")) {
        await new LoginHistoryModel(loginMeta).save();
        log.debug("Login history saved %o.", loginMeta);
      }
      res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
      return;
    }
    loginMeta = { ...loginMeta, success: true };
    log.debug("Login metadata %o", loginMeta);
    if (isEmail2FA(user)) {
      await initiateEmail2FA(req, res, user, loginMeta);
    } else {
      await restoreDeletedAccount(user);
      await completeSessionLogin(req, res, user, "password");
    }
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export default POST_Login;

