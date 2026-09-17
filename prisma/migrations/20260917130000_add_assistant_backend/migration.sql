-- Keep existing users on the gateway path. ChatGPT subscription mode is
-- selected explicitly after the official account connection is completed.
ALTER TABLE `user_preferences`
  ADD COLUMN `assistantBackend` VARCHAR(16) NOT NULL DEFAULT 'gateway';
