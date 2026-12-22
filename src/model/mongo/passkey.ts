import mongoose, { Types, Schema } from "mongoose";

const passkeySchema = {
  userId: {
    type: Schema.Types.ObjectId,
    ref: "user",
    required: true,
    index: true,
  },
  credentialId: {
    type: String,
    required: true,
    unique: true,
  },
  publicKey: {
    type: String,
    required: true,
    select: false,
  },
  counter: {
    type: Number,
    required: true,
    default: 0,
  },
  transports: {
    type: [String],
    default: [],
  },
  deviceType: {
    type: String,
    enum: ["singleDevice", "multiDevice"],
    required: true,
    default: "singleDevice",
  },
  backedUp: {
    type: Boolean,
    required: true,
    default: false,
  },
  aaguid: {
    type: String,
    default: "",
  },
  name: {
    type: String,
    required: true,
    default: "Passkey",
    maxlength: 64,
  },
  lastUsedAt: {
    type: Date,
  },
};

const schemaInstance = new mongoose.Schema(passkeySchema, {
  timestamps: true,
});

const PasskeyModel = mongoose.model("passkey", schemaInstance);

export default PasskeyModel;

export type PasskeyInterface = {
  _id: Types.ObjectId;
  userId: Types.ObjectId | string;
  credentialId: string;
  publicKey: string;
  counter: number;
  transports: string[];
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
  aaguid?: string;
  name: string;
  lastUsedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
};
