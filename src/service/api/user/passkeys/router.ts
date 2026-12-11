import express from "express";

import { AuthenticateSessionOrDelegated, DelegatedAuthFlow } from "../../middleware/authenticate.js";
import GET_Passkeys from "./list.get.js";
import POST_PasskeyLoginOptions, { POST_PasskeyLoginOptionsValidator } from "./login-options.post.js";
import POST_PasskeyLoginVerify, { POST_PasskeyLoginVerifyValidator } from "./login-verify.post.js";
import POST_PasskeyRegisterOptions from "./register-options.post.js";
import POST_PasskeyRegisterVerify, { POST_PasskeyRegisterVerifyValidator } from "./register-verify.post.js";
import DELETE_Passkey, { DELETE_PasskeyValidator } from "./remove.delete.js";
import PATCH_Passkey, { PATCH_PasskeyValidator } from "./update.patch.js";

const PasskeyRouter = express.Router();

PasskeyRouter.get("/", ...DelegatedAuthFlow, GET_Passkeys);
PasskeyRouter.post("/register/options", AuthenticateSessionOrDelegated, POST_PasskeyRegisterOptions);
PasskeyRouter.post(
  "/register/verify",
  AuthenticateSessionOrDelegated,
  ...POST_PasskeyRegisterVerifyValidator,
  POST_PasskeyRegisterVerify,
);
PasskeyRouter.patch("/:passkeyId", ...DelegatedAuthFlow, ...PATCH_PasskeyValidator, PATCH_Passkey);
PasskeyRouter.delete("/:passkeyId", ...DelegatedAuthFlow, ...DELETE_PasskeyValidator, DELETE_Passkey);

PasskeyRouter.post("/login/options", ...POST_PasskeyLoginOptionsValidator, POST_PasskeyLoginOptions);
PasskeyRouter.post("/login/verify", ...POST_PasskeyLoginVerifyValidator, POST_PasskeyLoginVerify);

export default PasskeyRouter;
