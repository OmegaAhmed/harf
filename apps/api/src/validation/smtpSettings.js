import { z } from 'zod';

const hostnamePattern = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)(?:\.(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?))*$/i;

export const smtpSettingsSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(253).refine((value) => !value || hostnamePattern.test(value)),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  from: z.string().trim().max(254).refine((value) => !value || z.email().safeParse(value).success),
  authEnabled: z.boolean(),
  user: z.string().trim().max(254).refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
  password: z.string().max(512).default('')
}).strict().refine(
  (settings) => !settings.enabled || (settings.host.length > 0 && settings.from.length > 0),
  { message: 'Enabled SMTP requires a host and sender email.', path: ['host'] }
).refine(
  (settings) => !settings.authEnabled || settings.user.length > 0,
  { message: 'SMTP authentication requires a username.', path: ['user'] }
).refine(
  (settings) => settings.authEnabled || settings.password.length === 0,
  { message: 'SMTP password requires authentication to be enabled.', path: ['password'] }
);

export const smtpTestSchema = z.object({}).strict();
