import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IMediaFolder } from '../interfaces/media-folder.interface.js';
import { MEDIA_LIBRARY } from '../config/constants.js';

/** Media library folders (ADR-096). */
const mediaFolderSchema = new Schema<IMediaFolder>(
  {
    name: { type: String, required: true, trim: true, maxlength: MEDIA_LIBRARY.folderNameMax },
    parent: { type: Schema.Types.ObjectId, ref: 'MediaFolder', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: 'throw' }
);

// One "Events" per level, whatever its case.
mediaFolderSchema.index(
  { parent: 1, name: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } }
);

export const MediaFolder: Model<IMediaFolder> = model<IMediaFolder>(
  'MediaFolder',
  mediaFolderSchema
);
