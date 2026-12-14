import mongoose, { Schema } from "mongoose";

const deletionCleanupJobSchema = {
  userId: {
    type: Schema.Types.ObjectId,
    required: true,
    unique: true,
  },
};

const schemaInstance = new mongoose.Schema(deletionCleanupJobSchema, {
  timestamps: true,
});

const DeletionCleanupJobModel = mongoose.model("deletion-cleanup-job", schemaInstance);

export default DeletionCleanupJobModel;
