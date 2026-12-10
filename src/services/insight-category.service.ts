import type { Types } from 'mongoose';
import { Insight, InsightCategory } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import {
  EXCLUDED_FROM_MAIN_LISTING,
  INSIGHT_CATEGORIES,
  defaultCategoryLabel,
} from '../constants/enums.js';
import type { IInsightCategory } from '../interfaces/insight-category.interface.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import type { ActorContext } from './content.service.js';

/**
 * Insight categories as an editable list (ADR-092).
 *
 * A post stores its category's `key`, which never changes, so renaming a
 * category is one write here and every post follows. Until the migration has
 * seeded the list, the built-in six stand in, so a deploy without it still
 * serves the menu and the labels it did before.
 */

export type CategoryWithCount = IInsightCategory & { postCount: number };

/** A category as the site reads it: stored, or one of the built-in six. */
export type CategoryRow = Omit<IInsightCategory, '_id'> & { _id?: Types.ObjectId };

/** The categories as they stand before any are stored: the built-in six. */
const builtIn = (): CategoryRow[] =>
  INSIGHT_CATEGORIES.values.map((key, order) => ({
    key,
    name: INSIGHT_CATEGORIES.labels[key],
    description: null,
    showInMenu: !EXCLUDED_FROM_MAIN_LISTING.includes(key),
    order,
  }));

/** Every category in menu order; the built-in six until the list is seeded. */
export async function loadCategories(): Promise<CategoryRow[]> {
  const stored = await InsightCategory.find()
    .sort({ order: 1, name: 1 })
    .lean<IInsightCategory[]>();
  return stored.length > 0 ? stored : builtIn();
}

/** Key to name, for the labels on cards. */
export async function categoryNames(): Promise<Map<string, string>> {
  return new Map((await loadCategories()).map((category) => [category.key, category.name]));
}

/** The menu and the listing tabs: shown categories, never the pro bono stories. */
export async function listMenuCategories(): Promise<CategoryRow[]> {
  return (await loadCategories()).filter(
    (category) => category.showInMenu && !EXCLUDED_FROM_MAIN_LISTING.includes(category.key)
  );
}

/** A post may only be filed under a category that exists. */
export async function assertCategoriesExist(keys: unknown): Promise<void> {
  if (!Array.isArray(keys) || keys.length === 0) return;
  const known = new Set((await loadCategories()).map((category) => category.key));
  const unknown = keys.filter((key) => !known.has(String(key)));
  if (unknown.length > 0) {
    throw new ValidationError('There is no such category', [
      { path: 'categories', message: `unknown category: ${unknown.join(', ')}` },
    ]);
  }
}

/**
 * Seeds the built-in six when they are missing (ADR-092's migration).
 * Idempotent: an existing key is left exactly as the firm has it.
 */
export async function ensureDefaultCategories(): Promise<{ created: number }> {
  let created = 0;
  for (const category of builtIn()) {
    const result = await InsightCategory.updateOne(
      { key: category.key },
      {
        $setOnInsert: {
          key: category.key,
          name: category.name,
          description: null,
          showInMenu: category.showInMenu,
          order: category.order,
        },
      },
      { upsert: true }
    );
    created += result.upsertedCount;
  }
  return { created };
}

const withCount = async (category: IInsightCategory): Promise<CategoryWithCount> => ({
  ...category,
  postCount: await Insight.countDocuments({ categories: category.key }),
});

export async function listCategoriesForAdmin(): Promise<CategoryWithCount[]> {
  // The admin list is the stored one; seeding it first means the firm edits
  // real records even on a database the migration has not reached.
  await ensureDefaultCategories();
  const categories = await InsightCategory.find()
    .sort({ order: 1, name: 1 })
    .lean<IInsightCategory[]>();
  return Promise.all(categories.map(withCount));
}

async function findCategory(id: string): Promise<IInsightCategory> {
  const category = await InsightCategory.findById(id).lean<IInsightCategory | null>();
  if (!category) throw new NotFoundError('Category');
  return category;
}

const nameTaken = (): ConflictError =>
  new ConflictError('A category with that name already exists', [
    { path: 'name', message: 'category names must be unique' },
  ]);

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

/** `Client alerts` → `client_alerts`, with a number added if the key is taken. */
async function keyFor(name: string): Promise<string> {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^(\d)/, 'c_$1')
      .slice(0, 36) || 'category';
  const padded = base.length < 2 ? `${base}_category` : base;

  for (let n = 1; ; n += 1) {
    const key = n === 1 ? padded : `${padded}_${String(n)}`;
    if (!(await InsightCategory.exists({ key }))) return key;
  }
}

/** Something about the menu or a label changed: the shell and every card. */
function invalidate(): void {
  invalidateEntity('settings');
  invalidateEntity('insight');
}

export interface CategoryInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly showInMenu?: boolean;
}

export async function createCategory(
  input: CategoryInput & { name: string },
  context: ActorContext = {}
): Promise<CategoryWithCount> {
  await ensureDefaultCategories();
  const last = await InsightCategory.findOne().sort({ order: -1 }).select('order').lean();

  try {
    const created = await InsightCategory.create({
      key: await keyFor(input.name),
      name: input.name,
      description: input.description ?? null,
      showInMenu: input.showInMenu ?? true,
      order: (last?.order ?? -1) + 1,
      createdBy: context.actorId ?? null,
    });
    const category = created.toObject<IInsightCategory>();
    invalidate();
    await record({
      actor: context.actorId ?? null,
      action: 'insightCategory.create',
      entity: 'InsightCategory',
      entityId: category._id,
      meta: { key: category.key },
    });
    return await withCount(category);
  } catch (error) {
    if (isDuplicateKey(error)) throw nameTaken();
    throw error;
  }
}

export async function updateCategory(
  id: string,
  input: CategoryInput,
  context: ActorContext = {}
): Promise<CategoryWithCount> {
  await findCategory(id);
  try {
    const updated = await InsightCategory.findByIdAndUpdate(
      id,
      { $set: input },
      { new: true, runValidators: true }
    ).lean<IInsightCategory | null>();
    if (!updated) throw new NotFoundError('Category');
    invalidate();
    await record({
      actor: context.actorId ?? null,
      action: 'insightCategory.update',
      entity: 'InsightCategory',
      entityId: updated._id,
      meta: { key: updated.key, changes: Object.keys(input) },
    });
    return await withCount(updated);
  } catch (error) {
    if (isDuplicateKey(error)) throw nameTaken();
    throw error;
  }
}

export async function deleteCategory(id: string, context: ActorContext = {}): Promise<void> {
  const category = await findCategory(id);

  if (EXCLUDED_FROM_MAIN_LISTING.includes(category.key)) {
    throw new ConflictError(`${defaultCategoryLabel(category.key)} is built in`, [
      { path: 'key', message: 'the Responsible Business stories use it' },
    ]);
  }
  const posts = await Insight.countDocuments({ categories: category.key });
  if (posts > 0) {
    throw new ConflictError('Move this category’s posts to another first', [
      { path: 'postCount', message: `${String(posts)} posts use it` },
    ]);
  }

  await InsightCategory.deleteOne({ _id: category._id });
  invalidate();
  await record({
    actor: context.actorId ?? null,
    action: 'insightCategory.delete',
    entity: 'InsightCategory',
    entityId: category._id,
    meta: { key: category.key },
  });
}

/** Set `order` from each id's position. Ids not listed keep their order. */
export async function reorderCategories(ids: string[], context: ActorContext = {}): Promise<void> {
  const found = await InsightCategory.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length) throw new NotFoundError('One or more categories');

  await InsightCategory.bulkWrite(
    ids.map((id, order) => ({ updateOne: { filter: { _id: id }, update: { $set: { order } } } }))
  );
  invalidate();
  await record({
    actor: context.actorId ?? null,
    action: 'insightCategory.reorder',
    entity: 'InsightCategory',
    meta: { count: ids.length },
  });
}
