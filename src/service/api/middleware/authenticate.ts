import { NextFunction, Request, Response } from "express";
import { Request as OAuthRequest, Response as OAuthResponse } from "@node-oauth/oauth2-server";

import UserModel from "../../../model/mongo/user.js";
import { OAuthServer } from "../../../singleton/oauth-server.js";
import { errorMessages, statusCodes } from "../../../utils/http-status.js";
import { ErrorResponse } from "../../../utils/response.js";
import { Role } from "../../../singleton/role.js";
import { isTokenInvalidated } from "../../../utils/session.js";

const respondUnauthorized = (res: Response) => {
  res.status(statusCodes.unauthorized).json(new ErrorResponse(errorMessages.unauthorized));
};

/** Validates the OAuth Bearer token and attaches token/user context to `res.locals`. */
const verifyBearerToken = async (req: Request, res: Response) => {
  const token = await OAuthServer.server.authenticate(new OAuthRequest(req), new OAuthResponse(res));
  res.locals.oauth = { token };
  res.locals.user = token?.user;
  return token;
};

/** Resolves a verified user from the Express cookie session, returning `null` if invalid or logged out. */
const loadActiveSessionUser = async (req: Request) => {
  const sessionUserId = req.session?.user?._id;
  if (!sessionUserId) return null;

  const user = await UserModel.findById(sessionUserId).lean();
  if (!user || user.isDeleted || !user.isActive) return null;

  if (isTokenInvalidated(user.globalLogoutAt as unknown as string, req.session.loggedInAt as string)) {
    req.session.destroy(() => {});
    return null;
  }
  return user;
};

/** Rejects requests whose authenticated user has been banned. */
const ensureActiveUser = async (_: Request, res: Response, next: NextFunction) => {
  try {
    res.locals.user = res.locals.oauth.token.user;
    if (res.locals.user.isBanned === true) {
      res.status(statusCodes.forbidden).json(new ErrorResponse(errorMessages.banned));
      // Propagate an error so Express skips any remaining route handlers for this request
      return next(new Error(errorMessages.banned));
    }
    return next();
  } catch {
    return respondUnauthorized(res);
  }
};

/** Ensures the OAuth token belongs to an internal or external machine client rather than an end user. */
const ensureOAuthClient = async (_: Request, res: Response, next: NextFunction) => {
  try {
    res.locals.user = res.locals.oauth.token.user;
    if (
      res.locals.user.role !== Role.SystemRoles.INTERNAL_CLIENT &&
      res.locals.user.role !== Role.SystemRoles.EXTERNAL_CLIENT
    ) {
      throw statusCodes.unauthorized;
    }
    res.locals.user.isClient = true;
    res.locals.client = res.locals.oauth.token.client;
    return next();
  } catch {
    return respondUnauthorized(res);
  }
};

/** Strict OAuth middleware: requires a valid Bearer token and rejects with 401 otherwise. */
const requireBearerToken = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyBearerToken(req, res);
    return next();
  } catch {
    return respondUnauthorized(res);
  }
};

/** Optional OAuth middleware: attaches token/user if present, but lets unauthenticated requests continue. */
export const AuthenticateSilent = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyBearerToken(req, res);
  } catch {
    // Endpoints like /logout work with or without an active Bearer token
  }
  return next();
};

/**
 * Dual-auth middleware for endpoints usable by both OAuth clients (Bearer token)
 * and Liquid's hosted UI (Express session cookie, e.g. post-login passkey enrollment).
 */
export const AuthenticateSessionOrDelegated = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.headers.authorization) {
      await verifyBearerToken(req, res);
      res.locals.authMethod = "oauth";
      return ensureActiveUser(req, res, next);
    }

    const user = await loadActiveSessionUser(req);
    if (!user) {
      return respondUnauthorized(res);
    }
    if (user.isBanned) {
      res.status(statusCodes.forbidden).json(new ErrorResponse(errorMessages.banned));
      return;
    }
    res.locals.user = user;
    res.locals.authMethod = "session";
    return next();
  } catch {
    return respondUnauthorized(res);
  }
};

export const DelegatedAuthFlow = [requireBearerToken, ensureActiveUser];
export const ClientAuthFlow = [requireBearerToken, ensureOAuthClient];
