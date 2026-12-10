import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { ConflictError, ValidationError } from '../core/errors.js';
import { Media, MediaFolder } from '../models/index.js';
import type { IMediaFolder } from '../interfaces/media-folder.interface.js';

/**
 * Media library folders (ADR-096): make one, list them with their counts, and
 * check a folder exists before a file is put in it. Renaming, moving and
 * deleting folders are not on the design's screens, so they wait.
 */

export type FolderWithCount = IMediaFolder & { count: number };

/** A folder id an editor sent, which must name a real folder. */
export async function assertFolder(id: string | null | undefined, path = 'folder'): Promise<void> {
  if (id === undefined || id === null) return;
  if (!(await MediaFolder.exists({ _id: id }))) {
    throw new ValidationError('That folder does not exist', [{ path, message: 'no such folder' }]);
  }
}

export async function listFolders(): Promise<FolderWithCount[]> {
  const [folders, counts] = await Promise.all([
    MediaFolder.find({})
      .collation({ locale: 'en', strength: 2 })
      .sort({ name: 1 })
      .lean<IMediaFolder[]>(),
    Media.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { folder: { $type: 'objectId' } } },
      { $group: { _id: '$folder', count: { $sum: 1 } } },
    ]),
  ]);

  const byId = new Map(counts.map((row) => [row._id.toHexString(), row.count]));
  return folders.map((folder) => ({ ...folder, count: byId.get(folder._id.toHexString()) ?? 0 }));
}

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

export async function createFolder(
  input: { name: string; parent?: string | null },
  context: { actorId?: Types.ObjectId } = {}
): Promise<FolderWithCount> {
  await assertFolder(input.parent, 'parent');

  try {
    const created = await MediaFolder.create({
      name: input.name,
      parent: input.parent == null ? null : new mongoose.Types.ObjectId(input.parent),
      createdBy: context.actorId ?? null,
    });
    return { ...created.toObject<IMediaFolder>(), count: 0 };
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ConflictError('A folder with that name is already there', [
        { path: 'name', message: 'choose another name, or use the existing folder' },
      ]);
    }
    throw error;
  }
}
