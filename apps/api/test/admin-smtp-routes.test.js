import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { errorHandler } from '../src/middleware/errors.js';
import { createAdminRouter } from '../src/routes/admin.js';

const csrfToken = 'admin-csrf-token';
const sentTests = [];
const app = express();
const logger = { error() {}, warn() {} };
const admin = {
  _id: 'admin-1',
  email: 'admin@example.com',
  role: 'admin',
  emailVerifiedAt: new Date(),
  accountStatus: 'active',
  approvalStatus: 'approved',
  adminRoleId: { key: 'admin', isActive: true, permissions: ['settings.manage'] }
};
let smtpSettings = {
  enabled: true,
  host: 'smtp.example.com',
  port: 587,
  secure: false,
  from: 'noreply@example.com',
  authEnabled: true,
  user: 'smtp-user',
  hasPassword: true,
  canSave: true,
  source: 'dashboard'
};

app.use(express.json());
app.use((request, _response, next) => {
  request.log = logger;
  next();
});
app.use(createAdminRouter({
  authenticationMiddleware(request, _response, next) {
    const user = request.get('x-test-permission') === 'denied'
      ? { ...admin, adminRoleId: { key: 'custom', isActive: true, permissions: [] } }
      : admin;
    request.authenticated = { user, session: { csrfToken } };
    next();
  },
  smtpSettingsService: {
    async getAdminSettings() { return smtpSettings; },
    async updateSettings(_actor, input) {
      smtpSettings = { ...input, hasPassword: true, canSave: true, source: 'dashboard' };
      delete smtpSettings.password;
      return smtpSettings;
    },
    async sendTestEmail(actor) { sentTests.push(actor.email); }
  }
}));
app.use(errorHandler);

const server = createServer(app);
let baseUrl;

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await once(server, 'close');
});

test('SMTP settings endpoints require settings permission and never return a password', async () => {
  const denied = await fetch(`${baseUrl}/smtp-settings`, {
    headers: { 'X-Test-Permission': 'denied' }
  });
  assert.equal(denied.status, 403);

  const settingsResponse = await fetch(`${baseUrl}/smtp-settings`);
  assert.equal(settingsResponse.status, 200);
  const { settings } = await settingsResponse.json();
  assert.equal(settings.hasPassword, true);
  assert.equal(Object.hasOwn(settings, 'password'), false);

  const updated = await fetch(`${baseUrl}/smtp-settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({
      enabled: true,
      host: 'smtp.example.com',
      port: 465,
      secure: true,
      from: 'noreply@example.com',
      authEnabled: true,
      user: 'smtp-user',
      password: 'new-password'
    })
  });
  assert.equal(updated.status, 200);
  const updatedSettings = (await updated.json()).settings;
  assert.equal(Object.hasOwn(updatedSettings, 'password'), false);
  assert.equal(JSON.stringify(updatedSettings).includes('new-password'), false);

  const testResponse = await fetch(`${baseUrl}/smtp-settings/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: '{}'
  });
  assert.equal(testResponse.status, 200);
  assert.deepEqual(await testResponse.json(), { sent: true });
  assert.deepEqual(sentTests, ['admin@example.com']);
});
