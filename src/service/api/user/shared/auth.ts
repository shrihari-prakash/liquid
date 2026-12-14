import bcrypt from "bcrypt";
import UserModel from "../../../../model/mongo/user.js";
import { flushUserInfoFromRedis } from "../../../../model/oauth/cache.js";

export const checkPassword = async (password: string, hash: string): Promise<boolean> => {
  return bcrypt.compare(password, hash);
};

export const restoreDeletedAccount = async (user: any): Promise<void> => {
  if (!user?.isDeleted) return;
  await UserModel.updateOne(
    { _id: user._id },
    { $set: { isDeleted: false, deletedDate: null } },
  ).exec();
  user.isDeleted = false;
  user.deletedDate = null;
  await flushUserInfoFromRedis([user._id.toString()]);
};

