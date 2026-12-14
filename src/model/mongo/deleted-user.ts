import mongoose, { Schema } from "mongoose";

const deletedUserSchema = {
  userId: {
    type: Schema.Types.ObjectId,
    required: true,
    unique: true,
  },
  deletedAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
};

const schemaInstance = new mongoose.Schema(deletedUserSchema, {
  timestamps: false,
});

const DeletedUserModel = mongoose.model("deleted-user", schemaInstance);

export default DeletedUserModel;
