import { SmtpSettings } from '../models/SmtpSettings.js';

export async function ensureSmtpSettingsIndexes() {
  await SmtpSettings.createIndexes();
}

export function createSmtpSettingsRepository() {
  return {
    getSettings() {
      return SmtpSettings.findOne({ key: 'smtp' }).select('+encryptedPassword').lean();
    },
    updateSettings(updates, updatedBy) {
      const { encryptedPassword, ...settings } = updates;
      return SmtpSettings.findOneAndUpdate(
        { key: 'smtp' },
        {
          $set: {
            ...settings,
            ...(encryptedPassword ? { encryptedPassword } : {}),
            updatedBy
          },
          ...(!encryptedPassword ? { $unset: { encryptedPassword: 1 } } : {})
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      ).select('+encryptedPassword').lean();
    }
  };
}
