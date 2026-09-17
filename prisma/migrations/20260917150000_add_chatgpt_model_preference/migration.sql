ALTER TABLE `user_preferences`
  ADD COLUMN `chatgptModel` VARCHAR(191) NULL,
  ADD COLUMN `chatgptReasoningEffort` VARCHAR(16) NULL;
