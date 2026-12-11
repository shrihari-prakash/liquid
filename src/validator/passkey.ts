import { body } from "express-validator";

export const passkeyVerifyValidators = [
  body("challengeId").exists().isString().isLength({ min: 8, max: 128 }),
  body("credential").exists().isObject(),
  body("credential.id").exists().isString().isLength({ min: 1, max: 1024 }),
  body("credential.rawId").exists().isString().isLength({ min: 1, max: 1024 }),
  body("credential.type").exists().equals("public-key"),
  body("credential.response").exists().isObject(),
];
