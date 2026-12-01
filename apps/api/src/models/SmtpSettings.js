import mongoose from 'mongoose';

const smtpSettingsSchema = new mongoose.Schema({
  key: { type: String, enum: ['smtp'], unique: true, required: true, default: 'smtp' },
  enabled: { type: Boolean, required: true, default: true },
  host: { type: String, trim: true, default: '', maxlength: 253 },
  port: { type: Number, required: true, min: 1, max: 65535, default: 587 },
  secure: { type: Boolean, required: true, default: false },
  from: { type: String, trim: true, default: '', maxlength: 254 },
  authEnabled: { type: Boolean, required: true, default: false },
  user: { type: String, trim: true, default: null, maxlength: 254 },
  encryptedPassword: { type: String, select: false, default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true, versionKey: false, strict: 'throw' });

export const SmtpSettings = mongoose.models.SmtpSettings
  ?? mongoose.model('SmtpSettings', smtpSettingsSchema);
