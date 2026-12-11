import type { Request, Response } from 'express';
import { getPracticeAreaBySlug, listPracticeAreas } from '../../services/practice-area.service.js';
import { listOffices } from '../../services/office.service.js';
import { listFaqs } from '../../services/faq.service.js';
import { careersHrEmail, getJobById, listJobs } from '../../services/job.service.js';
import {
  toCard as practiceAreaCard,
  toDetail as practiceAreaDetail,
  toLink as practiceAreaLink,
} from '../../serializers/practice-area.serializer.js';
import { toOffice } from '../../serializers/office.serializer.js';
import { toFaq } from '../../serializers/faq.serializer.js';
import { toJob } from '../../serializers/job.serializer.js';
import { toCard as insightCard } from '../../serializers/insight.serializer.js';
import { toLead } from '../../serializers/person.serializer.js';
import { readParams } from '../../middlewares/validate.middleware.js';
import { idParams, slugParams } from '../../validators/common.validator.js';

/**
 * The four straightforward collections: practice areas, offices, FAQs and jobs.
 *
 * They share a file because each handler is a few lines with no distinct
 * logic; four separate files would be boilerplate. People and insights have
 * their own controllers, because filtering, sorting and pagination give them
 * real behaviour worth keeping apart.
 */

export async function listPracticeAreasHandler(req: Request, res: Response): Promise<void> {
  const areas = await listPracticeAreas({ preview: req.preview });
  res.json({ data: areas.map((area) => practiceAreaCard(area)) });
}

export async function getPracticeAreaHandler(req: Request, res: Response): Promise<void> {
  const { slug } = readParams(req, slugParams);
  const { area, siblings, publications } = await getPracticeAreaBySlug(slug, {
    preview: req.preview,
  });

  // The first key contact is the lead card; until any are set, the assigned lead (ADR-086).
  const keyContacts = (area.keyContacts ?? []).map(toLead);
  const lead = keyContacts[0] ?? (area.lead ? toLead(area.lead) : null);

  res.json({
    data: practiceAreaDetail(
      area,
      lead,
      siblings.map(practiceAreaLink),
      publications.map(insightCard),
      keyContacts
    ),
  });
}

export async function listOfficesHandler(req: Request, res: Response): Promise<void> {
  const offices = await listOffices({ preview: req.preview });
  res.json({ data: offices.map(toOffice) });
}

export async function listFaqsHandler(req: Request, res: Response): Promise<void> {
  const faqs = await listFaqs({ preview: req.preview });
  res.json({ data: faqs.map(toFaq) });
}

export async function listJobsHandler(req: Request, res: Response): Promise<void> {
  const [jobs, hrEmail] = await Promise.all([listJobs({ preview: req.preview }), careersHrEmail()]);
  res.json({ data: jobs.map((job) => toJob(job, hrEmail)) });
}

export async function getJobHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const [job, hrEmail] = await Promise.all([
    getJobById(id, { preview: req.preview }),
    careersHrEmail(),
  ]);
  res.json({ data: toJob(job, hrEmail) });
}
