import { AppError } from '../middleware/errors.js';
import { decryptSecret, encryptSecret } from '../lib/encryptedSecret.js';
import { safeError } from '../lib/logger.js';

function serializeSettings(record, fallback, encryptionKeyConfigured) {
  const source = record ? 'dashboard' : 'environment';
  const settings = record ?? fallback;
  return {
    enabled: Boolean(record ? record.enabled : fallback),
    host: settings?.host ?? '',
    port: settings?.port ?? 587,
    secure: Boolean(settings?.secure),
    from: settings?.from ?? '',
    authEnabled: record ? Boolean(record.authEnabled) : Boolean(settings?.user),
    user: settings?.user ?? '',
    hasPassword: record
      ? Boolean(record.encryptedPassword)
      : Boolean(settings?.password),
    source,
    canSave: encryptionKeyConfigured,
    updatedAt: record?.updatedAt ?? null
  };
}

export class SmtpSettingsService {
  constructor({ repository, emailService, authService, encryptionKey, environmentSettings, logger }) {
    this.repository = repository;
    this.emailService = emailService;
    this.authService = authService;
    this.encryptionKey = encryptionKey || '';
    this.environmentSettings = environmentSettings;
    this.logger = logger;
  }

  async storedConfiguration(record) {
    if (!record) return null;
    return {
      host: record.host,
      port: record.port,
      secure: record.secure,
      from: record.from,
      user: record.authEnabled ? record.user : undefined,
      password: record.encryptedPassword
        ? decryptSecret(record.encryptedPassword, this.encryptionKey)
        : undefined
    };
  }

  async getActiveConfiguration() {
    const record = await this.repository.getSettings();
    if (!record) return this.environmentSettings;
    if (!record.enabled) return null;
    return this.storedConfiguration(record);
  }

  async getAdminSettings() {
    const record = await this.repository.getSettings();
    return serializeSettings(record, this.environmentSettings, Boolean(this.encryptionKey));
  }

  async updateSettings(actor, input) {
    if (!this.encryptionKey) {
      throw new AppError(503, 'SMTP_ENCRYPTION_KEY_UNAVAILABLE', 'SMTP settings cannot be saved until the server encryption key is configured.');
    }

    const existing = await this.repository.getSettings();
    let encryptedPassword = null;
    if (input.authEnabled) {
      let password = input.password;
      const previousUsername = existing
        ? existing.authEnabled ? existing.user : ''
        : this.environmentSettings?.user;
      if (!password && previousUsername === input.user) {
        const previous = existing
          ? await this.storedConfiguration(existing)
          : this.environmentSettings;
        password = previous?.password ?? '';
      }
      if (!password) {
        throw new AppError(400, 'SMTP_PASSWORD_REQUIRED', 'Enter the SMTP password for this username.');
      }
      encryptedPassword = encryptSecret(password, this.encryptionKey);
    }

    const record = await this.repository.updateSettings({
      enabled: input.enabled,
      host: input.host,
      port: input.port,
      secure: input.secure,
      from: input.from,
      authEnabled: input.authEnabled,
      user: input.authEnabled ? input.user : null,
      encryptedPassword
    }, actor._id ?? actor.id);
    await this.authService?.recordAudit('admin.smtp_settings_updated', {
      actorUserId: actor._id ?? actor.id,
      metadata: {
        changedFields: ['enabled', 'host', 'port', 'secure', 'from', 'authEnabled', 'user']
      }
    });
    return serializeSettings(record, this.environmentSettings, true);
  }

  async sendTestEmail(actor) {
    const smtp = await this.getActiveConfiguration();
    if (!smtp) {
      throw new AppError(409, 'SMTP_NOT_CONFIGURED', 'Configure and enable SMTP before sending a test email.');
    }
    try {
      await this.emailService.verify();
      await this.emailService.sendTest({ email: actor.email });
      await this.authService?.recordAudit('admin.smtp_test_sent', {
        actorUserId: actor._id ?? actor.id,
        targetUserId: actor._id ?? actor.id
      });
    } catch (error) {
      this.logger?.error({ error: safeError(error) }, 'SMTP connection test failed.');
      await this.authService?.recordAudit('admin.smtp_test_failed', {
        actorUserId: actor._id ?? actor.id,
        success: false
      });
      throw new AppError(502, 'SMTP_TEST_FAILED', 'The SMTP test failed. Check the server logs and mail provider settings.');
    }
  }
}
