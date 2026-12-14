export const AccountDeletionConstants = {
  FOLLOW_CLEANUP_BATCH_SIZE: 1000,
} as const;

export const AccountDeletionMessages = {
  SCHEDULED_FOR_DELETION: "This account is scheduled for deletion — log in to restore it.",
  INSUFFICIENT_ROLE_RANK: "Your role is not ranked high enough to delete this user.",
} as const;
