import type {
  AboutPage,
  CareersPage,
  FaqPage,
  HomePage,
  InsightsPage,
  OfficesPage,
  Page,
  PageKey,
  PeoplePage,
  PracticeAreasPage,
  RecognitionPage,
  ResponsibleBusinessPage,
} from '../types/api.js';
import type { IPageSources } from '../interfaces/populated.interface.js';
import { toImages, toNullableDocument, toNullableImage } from './image.serializer.js';
import {
  toCard as practiceAreaCard,
  toFilterOption,
  toHomeCard,
} from './practice-area.serializer.js';
import { toSummary as personSummary } from './person.serializer.js';
import { toCard as insightCard } from './insight.serializer.js';
import { toAwards, toDirectoryLink } from './recognition.serializer.js';
import { toOffice } from './office.serializer.js';
import { toJob } from './job.serializer.js';
import {
  toCategoryFilters,
  ROLE_FILTERS,
  toHero,
  toIconItem,
  toLink,
  toSectionHeader,
  toSeo,
  toStat,
} from './page.serializer.js';
import { visibleSections } from '../helpers/page-layout.helper.js';
import { toEventFeature, toHomeHero } from './home.serializer.js';
import { toLibrarySections } from './section-library.serializer.js';
import { toCause, toPartner, toProBono, toStoryCard } from './story.serializer.js';

/**
 * One composer per page key.
 *
 * Fetching is the page service's job; this file only shapes what it returns,
 * which keeps the composers pure and the layer rules intact.
 *
 * A section a key requires but the document lacks is an internal fault, not a
 * client error: the per-key Zod schema should have made it impossible, so the
 * response is a generic 500 and the detail goes to the log.
 */

/** A page as its composer builds it; `toPage` adds the layout and library sections. */
type Composed<T> = T extends unknown ? Omit<T, 'layout' | 'sections'> : never;

class MissingSectionError extends Error {
  constructor(key: string, section: string) {
    super(`Page "${key}" is missing its required "${section}" section`);
    this.name = 'MissingSectionError';
  }
}

/** Narrow an optional section to a present one, or fail loudly. */
function required<T>(value: T | null | undefined, key: string, section: string): T {
  if (value === null || value === undefined) throw new MissingSectionError(key, section);
  return value;
}

function composeHome({
  page,
  practiceAreas,
  leadership,
  insights,
  upcomingEvent,
  awards,
  homeStory,
  now,
}: IPageSources): Composed<HomePage> {
  const hero = required(page.hero ? toHomeHero(page.hero, now) : null, 'home', 'hero');
  const aboutFirm = required(page.aboutFirm, 'home', 'aboutFirm');
  const whyChooseUs = required(page.whyChooseUs, 'home', 'whyChooseUs');
  const recognition = required(page.recognitionSection, 'home', 'recognitionSection');

  return {
    key: 'home',
    hero,
    aboutFirm: {
      eyebrow: aboutFirm.eyebrow ?? null,
      title: aboutFirm.title,
      paragraphs: aboutFirm.paragraphs,
      cta: toLink(aboutFirm.cta),
    },
    eventFeature: toEventFeature(page.eventFeature, now),
    upcomingEvent: upcomingEvent ? insightCard(upcomingEvent) : null,
    videoShowcase: {
      videoUrl: page.videoShowcase?.videoUrl ?? null,
      poster: toNullableImage(page.videoShowcase?.poster),
      caption: page.videoShowcase?.caption ?? null,
    },
    recognitionSection: {
      eyebrow: recognition.eyebrow ?? null,
      title: recognition.title,
      image: toNullableImage(recognition.image),
      // The destination is pending (decision 12): both stay null until set.
      cta: {
        label: recognition.cta.label,
        href: recognition.cta.href ?? null,
        kind: recognition.cta.kind ?? null,
      },
      badges: toAwards(awards),
    },
    practiceSection: toSectionHeader(required(page.practiceSection, 'home', 'practiceSection')),
    // Home cards carry the area's Home text, not the grid's (ADR-047).
    practiceAreas: practiceAreas.map(toHomeCard),
    leadershipSection: toSectionHeader(
      required(page.leadershipSection, 'home', 'leadershipSection')
    ),
    leadership: leadership.map(personSummary),
    whyChooseUs: {
      eyebrow: whyChooseUs.eyebrow ?? null,
      title: whyChooseUs.title,
      text: whyChooseUs.text,
      points: whyChooseUs.points.map(toIconItem),
      image: toNullableImage(whyChooseUs.image),
    },
    insightsSection: toSectionHeader(required(page.insightsSection, 'home', 'insightsSection')),
    latestInsights: insights.map(insightCard),
    featuredStory: homeStory ? toStoryCard(homeStory) : null,
    seo: toSeo(page.seo),
  };
}

function composeAbout({ page, counts, directories }: IPageSources): Composed<AboutPage> {
  const hero = required(toHero(page.hero), 'about', 'hero');
  const story = required(page.story, 'about', 'story');
  const stats = required(page.stats, 'about', 'stats');
  const missionSection = required(page.missionSection, 'about', 'missionSection');
  const principles = required(page.principles, 'about', 'principles');
  const awardsList = required(page.awardsList, 'about', 'awardsList');
  const download = story.profileDownload;

  return {
    key: 'about',
    hero,
    story: {
      eyebrow: story.eyebrow ?? null,
      title: story.title,
      paragraphs: story.paragraphs,
      quote: story.quote ?? null,
      // The pull quote shows the Managing Partner's photo and role, so the
      // whole summary is embedded rather than just a name.
      quotePerson: story.quotePerson ? personSummary(story.quotePerson) : null,
      profileDownload: download
        ? {
            leadText: download.leadText,
            linkLabel: download.linkLabel,
            document: toNullableDocument(download.document),
          }
        : null,
    },
    stats: {
      title: stats.title,
      items: stats.items.map((stat) => toStat(stat, counts)),
    },
    missionSection: {
      eyebrow: missionSection.eyebrow ?? null,
      title: missionSection.title,
      image: toNullableImage(missionSection.image),
      items: missionSection.items.map((item) => ({ title: item.title, body: item.body })),
    },
    principles: {
      eyebrow: principles.eyebrow ?? null,
      title: principles.title,
      image: toNullableImage(principles.image),
      items: principles.items.map(toIconItem),
    },
    awardsList: {
      eyebrow: awardsList.eyebrow ?? null,
      title: awardsList.title,
      paragraph: awardsList.paragraph ?? null,
      image: toNullableImage(awardsList.image),
      // One row per published directory, linking to its page (ADR-056).
      items: directories.map(toDirectoryLink),
    },
    seo: toSeo(page.seo),
  };
}

function composePracticeAreas({ page, practiceAreas }: IPageSources): Composed<PracticeAreasPage> {
  const csrBanner = required(page.csrBanner, 'practice-areas', 'csrBanner');

  return {
    key: 'practice-areas',
    hero: required(toHero(page.hero), 'practice-areas', 'hero'),
    gridSection: toSectionHeader(required(page.gridSection, 'practice-areas', 'gridSection')),
    practiceAreas: practiceAreas.map((area) => practiceAreaCard(area)),
    csrBanner: {
      title: csrBanner.title,
      text: csrBanner.text,
      images: toImages(csrBanner.images),
      cta: toLink(csrBanner.cta),
    },
    seo: toSeo(page.seo),
  };
}

function composePeople({ page, filterAreas }: IPageSources): Composed<PeoplePage> {
  const directory = required(page.directorySection, 'people', 'directorySection');

  return {
    key: 'people',
    hero: required(toHero(page.hero), 'people', 'hero'),
    directorySection: toSectionHeader(directory),
    // The firm's names and order when it set them (ADR-087).
    roleFilters: directory.groups?.length
      ? directory.groups.map((group) => ({ value: group.value, label: group.label }))
      : [...ROLE_FILTERS],
    directoryCard: {
      showTitle: directory.card?.showTitle ?? true,
      showPracticeAreas: directory.card?.showPracticeAreas ?? true,
    },
    practiceAreaFilters: filterAreas.map(toFilterOption),
    seo: toSeo(page.seo),
  };
}

function composeInsights({
  page,
  insights,
  filterAreas,
  categories,
}: IPageSources): Composed<InsightsPage> {
  return {
    key: 'insights',
    // Null by design: the page opens with the featured carousel.
    hero: toHero(page.hero),
    featured: insights.map(insightCard),
    categoryFilters: toCategoryFilters(categories),
    practiceAreaFilters: filterAreas.map(toFilterOption),
    listingSection: toSectionHeader(required(page.listingSection, 'insights', 'listingSection')),
    // Twelve a page with every filter, until the firm sets otherwise (ADR-094).
    listing: {
      pageSize: page.listing?.pageSize ?? 12,
      filters: {
        category: page.listing?.filters.category ?? true,
        practiceArea: page.listing?.filters.practiceArea ?? true,
        search: page.listing?.filters.search ?? true,
      },
    },
    seo: toSeo(page.seo),
  };
}

function composeCareers({ page, jobs }: IPageSources): Composed<CareersPage> {
  const jobsSection = required(page.jobsSection, 'careers', 'jobsSection');
  const emptyState = jobsSection.emptyState;

  return {
    key: 'careers',
    hero: required(toHero(page.hero), 'careers', 'hero'),
    jobsSection: {
      eyebrow: jobsSection.eyebrow ?? null,
      title: jobsSection.title,
      cta: toLink(jobsSection.cta),
      // Stored always, served only when there is nothing open to show.
      emptyState:
        jobs.length === 0 && emptyState
          ? {
              title: emptyState.title,
              body: emptyState.body,
              ctaLabel: emptyState.ctaLabel,
              email: emptyState.email ?? null,
            }
          : null,
    },
    jobs: jobs.map((job) => toJob(job, emptyState?.email ?? null)),
    seo: toSeo(page.seo),
  };
}

function composeFaq({ page }: IPageSources): Composed<FaqPage> {
  // The FAQ items themselves come from /site, not from here.
  return {
    key: 'faq',
    hero: required(toHero(page.hero), 'faq', 'hero'),
    seo: toSeo(page.seo),
  };
}

/** Our Offices (ADR-101): the design's display defaults until the editor sets them. */
function composeOffices({ page, offices, contactDirectory }: IPageSources): Composed<OfficesPage> {
  const display = page.officesSection;
  const byKey = new Map(contactDirectory.map((entry) => [entry.key, entry]));

  return {
    key: 'offices',
    hero: required(toHero(page.hero), 'offices', 'hero'),
    offices: offices.map(toOffice),
    officesSection: {
      layout: display?.layout ?? 'cards',
      showMap: display?.showMap ?? true,
      showHours: display?.showHours ?? true,
      showPhoto: display?.showPhoto ?? false,
    },
    // An entry since removed from the directory drops out.
    generalContacts: (page.contactsSection?.contacts ?? []).flatMap((key) => {
      const entry = byKey.get(key);
      return entry
        ? [
            {
              key: entry.key,
              label: entry.label,
              email: entry.email ?? null,
              phone: entry.phone ?? null,
            },
          ]
        : [];
    }),
    seo: toSeo(page.seo),
  };
}

function composeRecognition({ page }: IPageSources): Composed<RecognitionPage> {
  const labels = required(page.directoryPage, 'recognition', 'directoryPage');

  return {
    key: 'recognition',
    directoryPage: {
      awardsEyebrow: labels.awardsEyebrow,
      primaryCta: toLink(labels.primaryCta),
      secondaryCta: toLink(labels.secondaryCta),
    },
    seo: toSeo(page.seo),
  };
}

function composeResponsibleBusiness({
  page,
  responsibleBusiness,
}: IPageSources): Composed<ResponsibleBusinessPage> {
  const backLink = required(toLink(page.backLink), 'responsible-business', 'backLink');
  const partnerWithUs = page.partnerWithUs;

  return {
    key: 'responsible-business',
    title: required(page.title, 'responsible-business', 'title'),
    images: toImages(page.images),
    backLink,
    seo: toSeo(page.seo),
    // ADR-123.
    intro: page.intro ?? null,
    impactSummary: { items: responsibleBusiness?.impactTotals ?? [] },
    causes: (responsibleBusiness?.causes ?? []).map(toCause),
    featuredStory: responsibleBusiness?.featuredStory
      ? toStoryCard(responsibleBusiness.featuredStory)
      : null,
    proBono: (responsibleBusiness?.proBono ?? []).map(toProBono),
    partners: (responsibleBusiness?.partners ?? []).map(toPartner),
    partnerWithUs: partnerWithUs
      ? {
          headline: partnerWithUs.headline,
          text: partnerWithUs.text ?? null,
          cta: toLink(partnerWithUs.cta),
        }
      : null,
  };
}

const COMPOSERS: Record<PageKey, (sources: IPageSources) => Composed<Page>> = {
  home: composeHome,
  about: composeAbout,
  'practice-areas': composePracticeAreas,
  people: composePeople,
  insights: composeInsights,
  careers: composeCareers,
  faq: composeFaq,
  offices: composeOffices,
  recognition: composeRecognition,
  'responsible-business': composeResponsibleBusiness,
};

/**
 * The composed page plus its `layout`: the sections shown, in order (ADR-078).
 * Hidden sections' data stays in the payload, since its shape cannot change
 * under the live site (ADR-074); the frontend renders from `layout`.
 */
export const toPage = (key: PageKey, sources: IPageSources): Page => ({
  ...COMPOSERS[key](sources),
  layout: visibleSections(key, sources.page.layout),
  // Library sections added beside the page's own (ADR-103).
  sections: toLibrarySections(sources.page.sections, sources.library),
});
