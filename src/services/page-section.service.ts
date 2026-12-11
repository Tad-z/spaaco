import { PAGE_KEYS } from '../constants/enums.js';
import { PAGE_SECTIONS, SHARED_SECTIONS } from '../constants/page-sections.js';
import { ConflictError, NotFoundError } from '../core/errors.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import type { LayoutItem } from '../helpers/page-layout.helper.js';
import { record } from './audit.service.js';
import { moveToTrash } from './trash.service.js';
import type { TrashDoc } from './trash.service.js';
import { getSingleton, pageConfig, patchSingleton, publishSingleton } from './singleton.service.js';
import type { ActorContext, SingletonDoc } from './singleton.service.js';
import type { PageKey } from '../types/api.js';

/**
 * "Delete section" (ADR-078). A page has a fixed set of sections that its
 * composer needs, so deleting one hides it in the page's draft and keeps a
 * copy of its content in Trash; restoring shows it again with that content.
 * Both go through the page's own save path, so they are drafts like any edit.
 */

const isPageKey = (value: unknown): value is PageKey =>
  PAGE_KEYS.values.some((key) => key === value);

/** `whyChooseUs` → `Why choose us`, for the Trash list. */
const sectionLabel = (section: string): string => {
  const words = section.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const withHidden = (layout: LayoutItem[], section: string, hidden: boolean): LayoutItem[] =>
  layout.map((item) => (item.section === section ? { ...item, hidden } : item));

export async function deletePageSection(
  key: PageKey,
  section: string,
  context: ActorContext = {}
): Promise<SingletonDoc> {
  if (SHARED_SECTIONS.some((shared) => shared === section)) {
    throw new ConflictError('A shared section is edited in Shared blocks; hide it here instead', [
      { path: 'section', message: 'shared sections cannot be deleted from a page' },
    ]);
  }
  if (!PAGE_SECTIONS[key].includes(section)) throw new NotFoundError(`Section "${section}"`);

  const config = pageConfig(key);
  const current = await getSingleton(config);
  const layout = resolveLayout(key, current.layout);

  await patchSingleton(
    config,
    current.revision,
    { layout: withHidden(layout, section, true) },
    context
  );
  await moveToTrash({
    entity: 'pageSection',
    originalId: `${key}:${section}`,
    label: `${PAGE_KEYS.labels[key]}: ${sectionLabel(section)}`,
    data: { key, section, value: current[section] ?? null },
    actorId: context.actorId ?? null,
  });
  await record({
    actor: context.actorId ?? null,
    action: 'page.section.delete',
    entity: 'Page',
    meta: { key, section },
  });

  return getSingleton(config);
}

/** Show the section again with its trashed content, as a draft or published. */
export async function restorePageSection(
  item: TrashDoc,
  as: 'draft' | 'live',
  context: ActorContext = {}
): Promise<void> {
  const { key, section, value } = item.data as {
    key?: unknown;
    section?: unknown;
    value?: unknown;
  };
  if (!isPageKey(key) || typeof section !== 'string' || !PAGE_SECTIONS[key].includes(section)) {
    throw new ConflictError('This section no longer exists on its page');
  }

  const config = pageConfig(key);
  const current = await getSingleton(config);
  const layout = withHidden(resolveLayout(key, current.layout), section, false);

  await patchSingleton(config, current.revision, { [section]: value, layout }, context);
  if (as === 'live') {
    await publishSingleton(config, null, context, `Restored the ${sectionLabel(section)} section`);
  }
}
