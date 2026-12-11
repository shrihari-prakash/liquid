import mongoose, { Schema } from "mongoose";
import { Configuration } from "../../singleton/configuration.js";

const passkeyChallengeSchema = {
  challengeId: {
    type: String,
    required: true,
    unique: true,
  },
  challenge: {
    type: String,
    required: true,
  },
  flow: {
    type: String,
    enum: ["register", "login"],
    required: true,
  },
  userId: {
    type: Schema.Types.ObjectId,
    ref: "user",
    required: false,
  },
};

const schemaInstance = new mongoose.Schema(passkeyChallengeSchema, {
  timestamps: true,
});

schemaInstance.index(
  { createdAt: 1 },
  {
    expireAfterSeconds: Configuration.get("passkey.challenge-lifetime") || 300,
  },
);

const PasskeyChallengeModel = mongoose.model("passkey-challenge", schemaInstance);

export default PasskeyChallengeModel;
