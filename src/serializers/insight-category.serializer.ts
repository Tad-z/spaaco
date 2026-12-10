import type { InsightCategoryAdmin } from '../types/api.js';
import type { IInsightCategory } from '../interfaces/insight-category.interface.js';
import { EXCLUDED_FROM_MAIN_LISTING } from '../constants/enums.js';

/** Insight categories (ADR-092). */

/** Where a category's posts are listed: the pro bono stories have a page of their own. */
export const categoryPath = (key: string): string =>
  EXCLUDED_FROM_MAIN_LISTING.includes(key) ? '/responsible-business' : `/insights?category=${key}`;

export const toCategoryAdmin = (
  category: IInsightCategory & { postCount: number }
): InsightCategoryAdmin => ({
  id: category._id.toHexString(),
  key: category.key,
  name: category.name,
  description: category.description ?? null,
  showInMenu: category.showInMenu,
  order: category.order,
  system: EXCLUDED_FROM_MAIN_LISTING.includes(category.key),
  postCount: category.postCount,
  path: categoryPath(category.key),
});
