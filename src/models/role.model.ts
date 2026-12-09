import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IRole } from '../interfaces/role.interface.js';
import { PERMISSIONS, ROLE_KEY_PATTERN } from '../constants/permissions.js';

const roleSchema = new Schema<IRole>(
  {
    key: { type: String, required: true, unique: true, match: ROLE_KEY_PATTERN },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    permissions: { type: [{ type: String, enum: PERMISSIONS.values }], default: [] },
  },
  { timestamps: true, strict: 'throw' }
);

export const Role: Model<IRole> = model<IRole>('Role', roleSchema);
