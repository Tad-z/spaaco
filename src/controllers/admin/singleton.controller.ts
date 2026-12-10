import type { Request, Response } from 'express';
import { UnauthenticatedError, ValidationError } from '../../core/errors.js';
import {
  cancelSingletonSchedule,
  discardSingletonDraft,
  getSingleton,
  legalPageConfig,
  pageConfig,
  patchSingleton,
  publishSingleton,
  replaceSingleton,
  settingsConfig,
} from '../../services/singleton.service.js';
import type { ActorContext, SingletonDoc } from '../../services/singleton.service.js';
import { publishBody, publishNote, publishTime } from '../../validators/publish.validator.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectPageExpandTargets,
  toAdminPage,
  toAdminSettings,
} from '../../serializers/admin-singleton.serializer.js';
import { toAdminLegalPage } from '../../serializers/legal-page.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { legalKeyParams } from '../../validators/legal-page.validator.js';
import { pageKeyParams, pageSectionParams } from '../../validators/page.validator.js';
import { deletePageSection } from '../../services/page-section.service.js';
import { assertLegalStatusChangeAllowed } from '../../services/legal-page.service.js';
import { patchBody, replaceBody } from '../../validators/singleton.validator.js';

/**
 * The admin singletons: one page document per key, and site settings.
 *
 * Thin, like every controller here — the merge, validation and locking all
 * live in `services/singleton.service.ts`.
 */

/**
 * The revision the editor read. `ifMatch` runs before every write route and
 * rejects a request without it, so reaching here without one is a wiring bug.
 */
const expectedRevision = (req: Request): number => {
  if (req.ifMatch === undefined) {
    throw new ValidationError('An If-Match header carrying the current revision is required', [
      { path: 'If-Match', message: 'required' },
    ]);
  }

  return req.ifMatch;
};

/** requireAuth guarantees a user; the type does not, so it is checked once. */
const actor = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

async function sendPage(res: Response, doc: SingletonDoc): Promise<void> {
  const { mediaIds, personIds } = collectPageExpandTargets(doc);
  const expanded = await buildExpanded(mediaIds, personIds);

  res.json({ data: toAdminPage(doc, expanded) });
}

export async function getAdminPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);

  await sendPage(res, await getSingleton(pageConfig(key)));
}

export async function replaceAdminPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);
  const body = readBody(req, replaceBody);

  const doc = await replaceSingleton(pageConfig(key), expectedRevision(req), body, actor(req));

  await sendPage(res, doc);
}

export async function patchAdminPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);
  const body = readBody(req, patchBody);

  const doc = await patchSingleton(pageConfig(key), expectedRevision(req), body, actor(req));

  await sendPage(res, doc);
}

export async function getAdminSettingsHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: toAdminSettings(await getSingleton(settingsConfig())) });
}

export async function replaceAdminSettingsHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, replaceBody);

  const doc = await replaceSingleton(settingsConfig(), expectedRevision(req), body, actor(req));

  res.json({ data: toAdminSettings(doc) });
}

export async function patchAdminSettingsHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, patchBody);

  const doc = await patchSingleton(settingsConfig(), expectedRevision(req), body, actor(req));

  res.json({ data: toAdminSettings(doc) });
}

export async function getAdminLegalPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, legalKeyParams);

  res.json({ data: toAdminLegalPage(await getSingleton(legalPageConfig(key))) });
}

export async function replaceAdminLegalPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, legalKeyParams);
  const body = readBody(req, replaceBody);
  await assertLegalStatusChangeAllowed(
    key,
    body.status,
    req.user?.permissions.has('publish_pages') === true
  );

  const doc = await replaceSingleton(legalPageConfig(key), expectedRevision(req), body, actor(req));

  res.json({ data: toAdminLegalPage(doc) });
}

// Drafts and schedules (ADR-075): publish now or at a time, discard, cancel.

export async function publishAdminPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);
  const body = readBody(req, publishBody);

  await sendPage(
    res,
    await publishSingleton(pageConfig(key), publishTime(body), actor(req), publishNote(body))
  );
}

export async function discardAdminPageDraftHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);

  await sendPage(res, await discardSingletonDraft(pageConfig(key), actor(req)));
}

export async function cancelAdminPageScheduleHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, pageKeyParams);

  await sendPage(res, await cancelSingletonSchedule(pageConfig(key), actor(req)));
}

export async function publishAdminSettingsHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, publishBody);

  res.json({
    data: toAdminSettings(
      await publishSingleton(settingsConfig(), publishTime(body), actor(req), publishNote(body))
    ),
  });
}

export async function discardAdminSettingsDraftHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: toAdminSettings(await discardSingletonDraft(settingsConfig(), actor(req))) });
}

export async function cancelAdminSettingsScheduleHandler(
  req: Request,
  res: Response
): Promise<void> {
  res.json({ data: toAdminSettings(await cancelSingletonSchedule(settingsConfig(), actor(req))) });
}

export async function publishAdminLegalPageHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, legalKeyParams);
  const body = readBody(req, publishBody);

  res.json({
    data: toAdminLegalPage(
      await publishSingleton(legalPageConfig(key), publishTime(body), actor(req), publishNote(body))
    ),
  });
}

export async function discardAdminLegalPageDraftHandler(
  req: Request,
  res: Response
): Promise<void> {
  const { key } = readParams(req, legalKeyParams);

  res.json({
    data: toAdminLegalPage(await discardSingletonDraft(legalPageConfig(key), actor(req))),
  });
}

export async function cancelAdminLegalPageScheduleHandler(
  req: Request,
  res: Response
): Promise<void> {
  const { key } = readParams(req, legalKeyParams);

  res.json({
    data: toAdminLegalPage(await cancelSingletonSchedule(legalPageConfig(key), actor(req))),
  });
}

/** "Delete section": hidden in the draft, its content kept in Trash (ADR-078). */
export async function deletePageSectionHandler(req: Request, res: Response): Promise<void> {
  const { key, section } = readParams(req, pageSectionParams);

  await sendPage(res, await deletePageSection(key, section, actor(req)));
}
