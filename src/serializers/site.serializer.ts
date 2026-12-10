import type {
  Link,
  NavItem,
  Site,
  SiteFaqSection,
  SiteFooter,
  SiteSettings,
  Socials,
} from '../types/api.js';
import type { ILink } from '../interfaces/common.interface.js';
import type { ISettings } from '../interfaces/settings.interface.js';
import type { ISiteAboutPage, ISiteFaq, ISiteSources } from '../interfaces/site.interface.js';
import { ABOUT_MENU_SECTIONS, NAV_ENTRIES } from '../constants/navigation.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import type { NavEntry } from '../constants/navigation.js';
import { INSIGHT_CATEGORIES, PUBLIC_INSIGHT_CATEGORIES } from '../constants/enums.js';
import { toFaq } from './faq.serializer.js';
import { toRef as practiceAreaRef } from './practice-area.serializer.js';
import { toFooterOffice } from './office.serializer.js';

/**
 * The global shell.
 *
 * The frontend fetches this once and reuses it on every page, which is why the
 * FAQ section, contact callout and footer are deliberately absent from page
 * payloads.
 */

const toSocials = (socials: ISettings['socials']): Socials => ({
  instagram: socials.instagram ?? null,
  facebook: socials.facebook ?? null,
  x: socials.x ?? null,
  linkedin: socials.linkedin ?? null,
  youtube: socials.youtube ?? null,
});

const toSettings = (settings: ISettings): SiteSettings => ({
  firmName: settings.firmName,
  legalDescriptor: settings.legalDescriptor,
  tagline: settings.tagline,
  foundedYear: settings.foundedYear,
  phone: settings.phone ?? null,
  email: settings.email ?? null,
  socials: toSocials(settings.socials),
  copyright: settings.copyright,
});

const toLinks = (links: readonly ILink[] | undefined): Link[] =>
  (links ?? []).map((link) => ({ label: link.label, href: link.href, kind: link.kind }));

/**
 * The About Us menu from the About page (ADR-085): its shown sections in page
 * order, each under its menu name. Null until an editor has set any section's
 * menu name or switch, so the settings anchors (ADR-050) still apply until then.
 */
function aboutMenu(page: ISiteAboutPage | null): Link[] | null {
  if (!page) return null;
  const entries = ABOUT_MENU_SECTIONS.map((item) => ({ ...item, set: page[item.section] }));
  const edited = entries.some(
    ({ set }) =>
      (set?.menuName !== undefined && set.menuName !== null) ||
      (set?.showInMenu !== undefined && set.showInMenu !== null)
  );
  if (!edited) return null;

  const byName = new Map(entries.map((entry) => [entry.section as string, entry]));
  return resolveLayout('about', page.layout)
    .filter((item) => !item.hidden)
    .flatMap((item) => {
      const entry = byName.get(item.section);
      if (!entry || !(entry.set?.showInMenu ?? entry.show)) return [];
      return [
        {
          label: entry.set?.menuName ?? entry.name,
          href: `/about#${entry.anchor}`,
          kind: 'internal' as const,
        },
      ];
    });
}

/** A dropdown's items (ADR-050): the About menu, or the public categories. */
function dropdownFor(entry: NavEntry, sources: ISiteSources): Link[] {
  if (entry.dropdown === 'aboutAnchors') {
    return aboutMenu(sources.aboutPage) ?? toLinks(sources.settings.aboutAnchors);
  }

  if (entry.dropdown === 'insightCategories') {
    return PUBLIC_INSIGHT_CATEGORIES.map((category) => ({
      label: INSIGHT_CATEGORIES.labels[category],
      href: `/insights?category=${category}`,
      kind: 'internal' as const,
    }));
  }

  return [];
}

function toNav(sources: ISiteSources): NavItem[] {
  return NAV_ENTRIES.map((entry) => ({
    label: entry.label,
    href: entry.href,
    kind: entry.kind,
    children: dropdownFor(entry, sources),
  }));
}

function toFooter(sources: ISiteSources): SiteFooter {
  const { settings, practiceAreas, offices } = sources;

  return {
    tagline: settings.tagline,
    links: toLinks(settings.footerLinks),
    // Only the areas the firm flagged for the footer: all nine in v2.
    practiceAreas: practiceAreas.filter((area) => area.showInFooter).map(practiceAreaRef),
    offices: offices.map((office) => toFooterOffice(office, settings)),
    legalLinks: toLinks(settings.legalLinks),
    newsletter: {
      title: settings.newsletter.title,
      note: settings.newsletter.note,
    },
    socials: toSocials(settings.socials),
    copyright: settings.copyright,
  };
}

function toFaqSection(settings: ISettings, faqs: ISiteFaq[]): SiteFaqSection {
  return {
    eyebrow: settings.faqSection.eyebrow ?? null,
    title: settings.faqSection.title,
    items: faqs.map(toFaq),
    stillHaveQuestions: {
      title: settings.stillHaveQuestions.title,
      text: settings.stillHaveQuestions.text,
      actions: settings.stillHaveQuestions.actions.map((action) => ({
        label: action.label,
        href: action.href,
        kind: action.kind,
      })),
    },
  };
}

export function toSite(sources: ISiteSources): Site {
  const { settings, faqs } = sources;

  return {
    settings: toSettings(settings),
    nav: toNav(sources),
    footer: toFooter(sources),
    faqSection: toFaqSection(settings, faqs),
    contactCallout: {
      title: settings.contactCallout.title,
      text: settings.contactCallout.text,
      primaryCta: settings.contactCallout.primaryCta ?? null,
      secondaryCta: settings.contactCallout.secondaryCta ?? null,
    },
  };
}
