import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { getVersion, listVersions } from '../../services/version.service.js';
import {
  restoreContentVersion,
  restoreSingletonVersion,
} from '../../services/version-restore.service.js';
import { legalPageConfig, pageConfig, settingsConfig } from '../../services/singleton.service.js';
import type {
  ActorContext,
  SingletonConfig,
  SingletonDoc,
} from '../../services/singleton.service.js';
import type { ActorContext as ContentActorContext } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectPageExpandTargets,
  toAdminPage,
  toAdminSettings,
} from '../../serializers/admin-singleton.serializer.js';
import { toAdminLegalPage } from '../../serializers/legal-page.serializer.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import { toVersionDetail, toVersionSummary } from '../../serializers/version.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { pageKeyParams } from '../../validators/page.validator.js';
import { legalKeyParams } from '../../validators/legal-page.validator.js';
import { adminItemParams } from '../../validators/content.validator.js';
import {
  contentVersionParams,
  legalVersionParams,
  listVersionsQuery,
  pageVersionParams,
  restoreVersionBody,
  versionNumberParams,
} from '../../validators/version.validator.js';
import type { AdminCollection } from '../../constants/content-collections.js';

/**
 * Version history for pages, settings, legal pages and content (ADR-076):
 * list, fetch one to compare, restore. Never public.
 */

const actor = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

const contentActor = (req: Request): ContentActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, roles: req.user.roles };
};

// --- the singletons: one handler set, chosen by what the path names ---

type Kind = 'page' | 'settings' | 'legal';

function singletonFor(req: Request, kind: Kind): SingletonConfig {
  if (kind === 'page') return pageConfig(readParams(req, pageKeyParams).key);
  if (kind === 'legal') return legalPageConfig(readParams(req, legalKeyParams).key);
  return settingsConfig();
}

const numberFor = (req: Request, kind: Kind): number =>
  kind === 'page'
    ? readParams(req, pageVersionParams).number
    : kind === 'legal'
      ? readParams(req, legalVersionParams).number
      : readParams(req, versionNumberParams).number;

async function shapeSingleton(kind: Kind, doc: SingletonDoc): Promise<unknown> {
  if (kind === 'settings') return toAdminSettings(doc);
  if (kind === 'legal') return toAdminLegalPage(doc);
  const { mediaIds, personIds } = collectPageExpandTargets(doc);
  return toAdminPage(doc, await buildExpanded(mediaIds, personIds));
}

export const listSingletonVersionsHandler =
  (kind: Kind) =>
  async (req: Request, res: Response): Promise<void> => {
    const config = singletonFor(req, kind);
    const { page, pageSize } = readQuery(req, listVersionsQuery);
    const { items, total } = await listVersions(
      config.draft.entity,
      config.draft.key,
      page,
      pageSize
    );

    res.json({ data: items.map(toVersionSummary), meta: toMeta(page, pageSize, total) });
  };

export const getSingletonVersionHandler =
  (kind: Kind) =>
  async (req: Request, res: Response): Promise<void> => {
    const config = singletonFor(req, kind);
    const version = await getVersion(config.draft.entity, config.draft.key, numberFor(req, kind));

    const data = await shapeSingleton(kind, version.data as SingletonDoc);
    res.json({ data: toVersionDetail(version, data) });
  };

export const restoreSingletonVersionHandler =
  (kind: Kind) =>
  async (req: Request, res: Response): Promise<void> => {
    const config = singletonFor(req, kind);
    const { publish } = readBody(req, restoreVersionBody);

    const doc = await restoreSingletonVersion(
      config,
      numberFor(req, kind),
      publish === true,
      actor(req)
    );
    res.json({ data: await shapeSingleton(kind, doc) });
  };

// --- content ---

async function shapeContent(
  collection: AdminCollection,
  doc: Record<string, unknown>
): Promise<unknown> {
  const { mediaIds, personIds } = collectExpandTargets(collection, [doc]);
  return toAdminContent(collection, doc, await buildExpanded(mediaIds, personIds));
}

export async function listContentVersionsHandler(req: Request, res: Response): Promise<void> {
  const { collection, id } = readParams(req, adminItemParams);
  const { page, pageSize } = readQuery(req, listVersionsQuery);
  const { items, total } = await listVersions(collection, id, page, pageSize);

  res.json({ data: items.map(toVersionSummary), meta: toMeta(page, pageSize, total) });
}

export async function getContentVersionHandler(req: Request, res: Response): Promise<void> {
  const { collection, id, number } = readParams(req, contentVersionParams);
  const version = await getVersion(collection, id, number);

  res.json({ data: toVersionDetail(version, await shapeContent(collection, version.data)) });
}

export async function restoreContentVersionHandler(req: Request, res: Response): Promise<void> {
  const { collection, id, number } = readParams(req, contentVersionParams);
  const { publish } = readBody(req, restoreVersionBody);

  const doc = await restoreContentVersion(
    collection,
    id,
    number,
    publish === true,
    contentActor(req)
  );
  res.json({ data: await shapeContent(collection, doc) });
}
