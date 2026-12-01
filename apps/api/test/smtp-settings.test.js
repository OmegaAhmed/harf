import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptSecret, encryptSecret } from '../src/lib/encryptedSecret.js';
import { SmtpSettingsService } from '../src/services/smtpSettingsService.js';
import { smtpSettingsSchema } from '../src/validation/smtpSettings.js';

const encryptionKey = 'a'.repeat(64);

test('SMTP secrets are authenticated and encrypted with AES-GCM', () => {
  const encrypted = encryptSecret('smtp-password', encryptionKey);
  assert.notEqual(encrypted, 'smtp-password');
  assert.equal(decryptSecret(encrypted, encryptionKey), 'smtp-password');
  assert.throws(() => decryptSecret(encrypted, 'b'.repeat(64)));
});

test('SMTP validation rejects URL-based hosts and credentials without authentication enabled', () => {
  const validSettings = {
    enabled: true,
    host: 'smtp.example.com',
    port: 587,
    secure: false,
    from: 'noreply@example.com',
    authEnabled: false,
    user: '',
    password: ''
  };
  assert.equal(smtpSettingsSchema.safeParse(validSettings).success, true);
  assert.equal(smtpSettingsSchema.safeParse({ ...validSettings, host: 'https://smtp.example.com' }).success, false);
  assert.equal(smtpSettingsSchema.safeParse({ ...validSettings, password: 'secret' }).success, false);
});

test('SMTP settings never serialize credentials and test email uses the active configuration', async () => {
  let storedSettings = null;
  const auditEvents = [];
  const testEmails = [];
  let verified = 0;
  const service = new SmtpSettingsService({
    repository: {
      async getSettings() { return storedSettings; },
      async updateSettings(updates, updatedBy) {
        storedSettings = { ...updates, updatedBy, updatedAt: new Date() };
        return storedSettings;
      }
    },
    emailService: {
      async verify() { verified += 1; },
      async sendTest(email) { testEmails.push(email); }
    },
    authService: {
      async recordAudit(action, data) { auditEvents.push({ action, ...data }); }
    },
    encryptionKey,
    environmentSettings: null
  });
  const settings = await service.updateSettings({ _id: 'admin-1' }, {
    enabled: true,
    host: 'smtp.example.com',
    port: 465,
    secure: true,
    from: 'noreply@example.com',
    authEnabled: true,
    user: 'smtp-user',
    password: 'smtp-password'
  });

  assert.equal(storedSettings.encryptedPassword.includes('smtp-password'), false);
  assert.equal(settings.hasPassword, true);
  assert.equal(settings.password, undefined);
  assert.equal(JSON.stringify(settings).includes('smtp-password'), false);
  assert.deepEqual(await service.getActiveConfiguration(), {
    host: 'smtp.example.com',
    port: 465,
    secure: true,
    from: 'noreply@example.com',
    user: 'smtp-user',
    password: 'smtp-password'
  });

  await service.sendTestEmail({ _id: 'admin-1', email: 'admin@example.com' });
  assert.equal(verified, 1);
  assert.deepEqual(testEmails, [{ email: 'admin@example.com' }]);
  assert.ok(auditEvents.some(({ action }) => action === 'admin.smtp_test_sent'));
});

test('SMTP credentials may be kept while disabling delivery, but disabled settings cannot send tests', async () => {
  let storedSettings = null;
  const service = new SmtpSettingsService({
    repository: {
      async getSettings() { return storedSettings; },
      async updateSettings(updates) {
        storedSettings = { ...updates, updatedAt: new Date() };
        return storedSettings;
      }
    },
    emailService: { async verify() {}, async sendTest() {} },
    encryptionKey,
    environmentSettings: null
  });
  const baseSettings = {
    enabled: true,
    host: 'smtp.example.com',
    port: 587,
    secure: false,
    from: 'noreply@example.com',
    authEnabled: true,
    user: 'smtp-user',
    password: 'smtp-password'
  };
  await service.updateSettings({ id: 'admin-1' }, baseSettings);
  const disabled = await service.updateSettings({ id: 'admin-1' }, {
    ...baseSettings,
    enabled: false,
    password: ''
  });

  assert.equal(disabled.hasPassword, true);
  assert.equal(storedSettings.encryptedPassword.includes('smtp-password'), false);
  assert.equal(await service.getActiveConfiguration(), null);
  await assert.rejects(
    service.sendTestEmail({ id: 'admin-1', email: 'admin@example.com' }),
    { code: 'SMTP_NOT_CONFIGURED' }
  );
});
