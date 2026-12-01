import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

export function createEmailService(initialConfiguration, { getConfiguration } = {}) {
  let transporter = null;
  let transporterConfiguration = '';

  const resolveConfiguration = () => getConfiguration ? getConfiguration() : initialConfiguration;
  const getTransporter = async () => {
    const smtp = await resolveConfiguration();
    if (!smtp) throw new Error('SMTP is not configured.');
    const configurationFingerprint = createHash('sha256').update(JSON.stringify(smtp)).digest('hex');
    if (configurationFingerprint !== transporterConfiguration) {
      transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.password } } : {})
      });
      transporterConfiguration = configurationFingerprint;
    }
    return { smtp, transporter };
  };

  return {
    async isConfigured() {
      return Boolean(await resolveConfiguration());
    },
    async verify() {
      const { transporter: activeTransporter } = await getTransporter();
      return activeTransporter.verify();
    },
    async sendTest({ email }) {
      const { smtp, transporter: activeTransporter } = await getTransporter();
      return activeTransporter.sendMail({
        from: smtp.from,
        to: email,
        subject: 'Harf SMTP test',
        text: 'SMTP is configured and can send email for Harf.'
      });
    },
    async sendNotification({ email, title, message }) {
      const { smtp, transporter: activeTransporter } = await getTransporter();
      const safeTitle = escapeHtml(title);
      const safeMessage = escapeHtml(message);
      return activeTransporter.sendMail({
        from: smtp.from,
        to: email,
        subject: 'Harf notification',
        text: `${title}\n\n${message}`,
        html: `<h1>${safeTitle}</h1><p>${safeMessage}</p>`
      });
    },
    async sendVerification({ email, verificationUrl }) {
      const { smtp, transporter: activeTransporter } = await getTransporter();
      const safeUrl = escapeHtml(verificationUrl);
      return activeTransporter.sendMail({
        from: smtp.from,
        to: email,
        subject: 'Verify your Harf account',
        text: `Verify your email address by opening: ${verificationUrl}`,
        html: `<p>Verify your email address to continue using Harf.</p><p><a href="${safeUrl}">Verify email</a></p>`
      });
    },
    async sendPasswordReset({ email, resetUrl }) {
      const { smtp, transporter: activeTransporter } = await getTransporter();
      const safeUrl = escapeHtml(resetUrl);
      return activeTransporter.sendMail({
        from: smtp.from,
        to: email,
        subject: 'Reset your Harf password',
        text: `Reset your password by opening: ${resetUrl}`,
        html: `<p>We received a request to reset your Harf password.</p><p><a href="${safeUrl}">Reset password</a></p><p>If you did not request this, ignore this message.</p>`
      });
    }
  };
}
