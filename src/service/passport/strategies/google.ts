import { Logger } from "../../../singleton/logger.js";
const log = Logger.getLogger().child({ from: "google-strategy" });

import { Strategy as googleStrategy, Profile } from "passport-google-oauth20";
import { generateFromEmail, generateUsername } from "unique-username-generator";
import * as express from "express";

import { Configuration } from "../../../singleton/configuration.js";
import UserModel from "../../../model/mongo/user.js";
import { Pusher } from "../../../singleton/pusher.js";
import { PushEvent } from "../../pusher/pusher.js";
import { PushEventList } from "../../../enum/push-events.js";
import { GoogleLoginType } from "../../../enum/google-login-type.js";
import { AccountDeletionMessages } from "../../../enum/account-deletion.js";
import { sanitizeEmailAddress } from "../../../utils/email.js";

const MIN_USERNAME_LENGTH = 6;
const MAX_USERNAME_LENGTH = 32;
const MAX_USERNAME_ATTEMPTS = 5;

interface ValidatedGoogleProfile {
  email: string;
  firstName: string;
  lastName: string;
  username?: string;
}

class GoogleStrategy {
  strategy: googleStrategy | null = null;
  constructor() {
    if (Configuration.get("user.account-creation.sso.google.enabled")) {
      this.strategy = new googleStrategy(
        {
          clientID: Configuration.get("user.account-creation.sso.google.client-id"),
          clientSecret: Configuration.get("user.account-creation.sso.google.client-secret"),
          callbackURL: `${Configuration.get("system.app-host")}/sso/google/callback`,
          scope: ["profile"],
          passReqToCallback: true,
        },
        this.onVerify,
      );
    }
  }

  private parseLoginType(req: express.Request): (typeof GoogleLoginType)[keyof typeof GoogleLoginType] {
    try {
      const state = JSON.parse(req.query.state as string) as { type?: string };
      if (state?.type === GoogleLoginType.LOGIN) {
        return GoogleLoginType.LOGIN;
      }
    } catch { }
    return GoogleLoginType.SIGNUP;
  }

  private extractValidatedProfile(profile: Profile): ValidatedGoogleProfile {
    if (!profile.emails || !profile.emails[0]) {
      throw new Error("Google profile does not contain a primary email address.");
    }
    if (!profile.name) {
      throw new Error("Google profile does not contain name information.");
    }
    if (!profile.name.givenName) {
      throw new Error("Google profile does not contain a given name.");
    }

    const firstName = profile.name.givenName;
    let lastName = profile.name.familyName;

    if (!lastName || lastName.trim() === "") {
      const useGivenNameAsLastName = Configuration.get(
        "user.account-creation.sso.google.use-given-name-as-last-name",
      );
      if (useGivenNameAsLastName) {
        lastName = profile.name.givenName;
        log.info("Family name not available, using given name as last name for Google profile: %s", profile.id);
      } else {
        throw new Error("Google profile does not contain a family name.");
      }
    }

    return {
      email: profile.emails[0].value,
      firstName,
      lastName,
      username: profile.username,
    };
  }

  private async resolveUsername(preferredUsername: string | undefined, email: string): Promise<string> {
    let candidate = preferredUsername || generateFromEmail(email);
    if (!preferredUsername) {
      log.debug("Generated username from email: %s", candidate);
    }

    const isValidLength =
      candidate.length >= MIN_USERNAME_LENGTH && candidate.length <= MAX_USERNAME_LENGTH;
    if (isValidLength && !(await UserModel.exists({ username: candidate }))) {
      return candidate;
    }

    for (let attempt = 0; attempt < MAX_USERNAME_ATTEMPTS; attempt++) {
      candidate = generateUsername("", 3);
      if (!(await UserModel.exists({ username: candidate }))) {
        log.debug("Generated unique username: %s", candidate);
        return candidate;
      }
    }

    throw new Error("Failed to generate a unique username.");
  }

  private async publishEventSafely(event: PushEvent): Promise<void> {
    try {
      await Pusher.publish(event);
    } catch (err) {
      log.error("Failed to publish push event: %o", err);
    }
  }

  private async handleExistingUser(
    existingUser: any,
    profileId: string,
    email: string,
    type: (typeof GoogleLoginType)[keyof typeof GoogleLoginType],
  ) {
    if (existingUser.isDeleted && type !== GoogleLoginType.LOGIN) {
      throw new Error(AccountDeletionMessages.SCHEDULED_FOR_DELETION);
    }

    log.info("User found from Google profile: %s", profileId);
    const updateFields: Record<string, any> = {
      ssoEnabled: true,
      ssoProvider: "google",
      googleProfileId: profileId,
      email,
    };
    if (existingUser.isDeleted) {
      updateFields.isDeleted = false;
      updateFields.deletedDate = null;
    }

    const updatedUser = await UserModel.findOneAndUpdate(
      { _id: existingUser._id },
      { $set: updateFields },
      { returnDocument: "after" },
    )
      .setOptions({ includeDeleted: true })
      .lean();

    const userToReturn = updatedUser ?? { ...existingUser, ...updateFields };
    await this.publishEventSafely(new PushEvent(PushEventList.USER_LOGIN, { user: userToReturn }));
    return userToReturn;
  }

  private async createUserFromProfile(profileId: string, profile: ValidatedGoogleProfile) {
    if (!Configuration.get("privilege.can-create-account")) {
      log.warn("Account creation is disabled.");
      throw new Error("Account creation is disabled.");
    }

    log.info("Creating user from Google profile: %s", profileId);
    const username = await this.resolveUsername(profile.username, profile.email);
    const newUser = new UserModel({
      email: profile.email,
      sanitizedEmail: sanitizeEmailAddress(profile.email),
      firstName: profile.firstName,
      lastName: profile.lastName,
      username,
      emailVerified: true,
      ssoEnabled: true,
      ssoProvider: "google",
      googleProfileId: profileId,
      scope: Configuration.get("user.account-creation.default-scope"),
      creationIp: "0.0.0.0",
      role: Configuration.get("system.role.default"),
      credits: Configuration.get("user.account-creation.initial-credit-count"),
    });

    const savedUser = await newUser.save();
    await this.publishEventSafely(new PushEvent(PushEventList.USER_CREATE, { user: savedUser }));
    return savedUser;
  }

  private onVerify = async (
    req: express.Request,
    _: string,
    __: string,
    profile: Profile,
    cb: (err: Error | null, user: any) => void,
  ) => {
    try {
      const type = this.parseLoginType(req);
      log.info("Google profile received: %s", profile.id);
      const validatedProfile = this.extractValidatedProfile(profile);

      const existingUser = await UserModel.findOne({
        $or: [{ googleProfileId: profile.id }, { email: validatedProfile.email }],
      })
        .setOptions({ includeDeleted: true })
        .lean();

      if (existingUser) {
        const user = await this.handleExistingUser(existingUser, profile.id, validatedProfile.email, type);
        return cb(null, user);
      }

      if (type === GoogleLoginType.LOGIN) {
        return cb(null, {});
      }

      const savedUser = await this.createUserFromProfile(profile.id, validatedProfile);
      return cb(null, savedUser);
    } catch (err) {
      log.error("Error in GoogleStrategy.onVerify (profile %s): %o", profile?.id, err);
      return cb(err instanceof Error ? err : new Error("Google authentication failed."), undefined);
    }
  };
}

export default GoogleStrategy;
