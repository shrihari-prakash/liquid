import { Logger } from "../../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "user/shared/deleted-status" });

import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { body, oneOf, param, query } from "express-validator";

import { errorMessages, statusCodes } from "../../../../utils/http-status.js";
import { ErrorResponse, SuccessResponse } from "../../../../utils/response.js";
import { hasErrors } from "../../../../utils/api.js";
import { ScopeManager } from "../../../../singleton/scope-manager.js";
import DeletedUserModel from "../../../../model/mongo/deleted-user.js";

export const GET_DeletedStatusValidator = [
  oneOf([
    param("userId").exists().isString().isLength({ max: 64 }).custom(isValidObjectId),
    query("userId").exists().isString().isLength({ max: 64 }).custom(isValidObjectId),
  ]),
];

export const POST_DeletedStatusValidator = [
  body("targets").isArray({ min: 1, max: 100 }),
  body("targets.*").isString().isLength({ max: 64 }).custom(isValidObjectId),
];

export const GET_DeletedStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSharedSession("<ENTITY>:profile:read", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const userId = (req.params?.userId || req.query?.userId) as string;
    const record = (await DeletedUserModel.findOne({ userId }).lean().exec()) as {
      deletedAt?: Date;
    } | null;

    res.status(statusCodes.success).json(
      new SuccessResponse({
        permanentlyDeleted: Boolean(record),
        deletedAt: record?.deletedAt ?? null,
      }),
    );
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};

export const POST_DeletedStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!ScopeManager.isScopeAllowedForSharedSession("<ENTITY>:profile:read", res)) {
      return;
    }
    if (hasErrors(req, res)) return;

    const targets: string[] = req.body.targets;
    const records = (await DeletedUserModel.find({ userId: { $in: targets } }).lean().exec()) as Array<{
      userId: any;
      deletedAt: Date;
    }>;

    const deletedById = new Map(records.map((r) => [r.userId.toString(), r.deletedAt]));
    const results: Record<string, { permanentlyDeleted: boolean; deletedAt: Date | null }> = {};
    for (const id of targets) {
      const deletedAt = deletedById.get(id) ?? null;
      results[id] = {
        permanentlyDeleted: deletedAt !== null,
        deletedAt,
      };
    }

    res.status(statusCodes.success).json(new SuccessResponse({ results }));
  } catch (err) {
    log.error(err);
    res.status(statusCodes.internalError).json(new ErrorResponse(errorMessages.internalError));
  }
};
