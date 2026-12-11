import type {
  Announcement,
  Link,
  NavItem,
  Site,
  SiteFaqSection,
  SiteFooter,
  SiteSettings,
  Socials,
  SystemPages,
} from '../types/api.js';
import type { ILink } from '../interfaces/common.interface.js';
import type { ISettings } from '../interfaces/settings.interface.js';
import type {
  ISiteAboutPage,
  ISiteCustomPage,
  ISiteFaq,
  ISiteSettingsMedia,
  ISiteSources,
} from '../interfaces/site.interface.js';
import { toNullableImage } from './image.serializer.js';
import { ABOUT_MENU_SECTIONS, NAV_ENTRIES } from '../constants/navigation.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import type { NavEntry } from '../constants/navigation.js';
import { MANDATE_FIELDS } from '../constants/enums.js';
import type { NAV_DROPDOWNS } from '../constants/enums.js';

type NavDropdown = (typeof NAV_DROPDOWNS)[number];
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

const toSettings = (settings: ISettings, media: ISiteSettingsMedia): SiteSettings => ({
  firmName: settings.firmName,
  legalDescriptor: settings.legalDescriptor,
  tagline: settings.tagline,
  foundedYear: settings.foundedYear,
  phone: settings.phone ?? null,
  email: settings.email ?? null,
  socials: toSocials(settings.socials),
  copyright: settings.copyright,
  // T1 General and Search defaults (ADR-143).
  logo: toNullableImage(media.logo),
  favicon: toNullableImage(media.favicon),
  shareImage: toNullableImage(media.shareImage),
  seoDefaults: settings.seoDefaults
    ? { title: settings.seoDefaults.title, description: settings.seoDefaults.description }
    : null,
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
function dropdownFor(
  dropdown: NavEntry['dropdown'] | NavDropdown | null | undefined,
  sources: ISiteSources
): Link[] {
  if (dropdown === 'aboutAnchors' || dropdown === 'about') {
    return aboutMenu(sources.aboutPage) ?? toLinks(sources.settings.aboutAnchors);
  }

  // The firm's categories shown in the menu, in their order (ADR-092).
  if (dropdown === 'insightCategories') {
    return sources.menuCategories.map((category) => ({
      label: category.name,
      href: `/insights?category=${category.key}`,
      kind: 'internal' as const,
    }));
  }

  return [];
}

/**
 * The header menu: the editor's items once set (ADR-102), each with its
 * automatic dropdown first and its own links after; until then the built-in
 * entries (ADR-050).
 */
function toNav(sources: ISiteSources): NavItem[] {
  const menu = sources.settings.menu;

  const items: NavItem[] = menu
    ? menu.items.map((item) => ({
        label: item.label,
        href: item.href,
        kind: item.kind,
        children: [...dropdownFor(item.dropdown, sources), ...toLinks(item.children)],
      }))
    : NAV_ENTRIES.map((entry) => ({
        label: entry.label,
        href: entry.href,
        kind: entry.kind,
        children: dropdownFor(entry.dropdown, sources),
      }));

  // Live custom pages placed in a dropdown go last under their item (ADR-103).
  return items.map((item) => ({
    ...item,
    children: [
      ...item.children,
      ...sources.customPages
        .filter(
          (page) =>
            page.menuPlacement === 'dropdown' &&
            page.menuParent !== undefined &&
            page.menuParent !== null &&
            samePath(page.menuParent, item.href)
        )
        .map(customPageLink),
    ],
  }));
}

const samePath = (a: string, b: string): boolean =>
  a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

const customPageLink = (page: ISiteCustomPage): Link => ({
  label: page.name,
  href: `/${page.slug}`,
  kind: 'internal',
});

/** The announcement bar, while it is switched on and inside its dates (ADR-102). */
function toAnnouncement(settings: ISettings, now: Date): Announcement | null {
  const bar = settings.announcement;
  if (!bar?.show) return null;
  if (bar.startsAt && bar.startsAt > now) return null;
  if (bar.endsAt && bar.endsAt <= now) return null;

  return {
    text: bar.text,
    link: bar.link ? { label: bar.link.label, href: bar.link.href, kind: bar.link.kind } : null,
    colour: bar.colour,
    dismissible: bar.dismissible,
    endsAt: bar.endsAt ? bar.endsAt.toISOString() : null,
  };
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
      successMessage: settings.newsletter.successMessage ?? null,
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

/** The system pages' text (ADR-101), each null until the firm sets it. */
function toSystemPages(settings: ISettings): SystemPages {
  const { notFoundPage, unsubscribePage, searchPage, mandatePage } = settings;

  return {
    notFound: notFoundPage
      ? {
          heading: notFoundPage.heading,
          text: notFoundPage.text,
          links: toLinks(notFoundPage.links),
        }
      : null,
    unsubscribe: unsubscribePage
      ? {
          heading: unsubscribePage.heading,
          text: unsubscribePage.text,
          fieldLabel: unsubscribePage.fieldLabel,
          buttonLabel: unsubscribePage.buttonLabel,
          successMessage: unsubscribePage.successMessage,
        }
      : null,
    search: searchPage
      ? {
          helperText: searchPage.helperText,
          noResultsMessage: searchPage.noResultsMessage,
          links: toLinks(searchPage.links),
        }
      : null,
    mandate: mandatePage
      ? {
          stepNames: [...mandatePage.stepNames],
          fieldLabels: Object.fromEntries(
            MANDATE_FIELDS.map((field) => [field, mandatePage.fieldLabels[field] ?? null])
          ),
          consentText: mandatePage.consentText,
          confirmationTitle: mandatePage.confirmationTitle,
          confirmationText: mandatePage.confirmationText,
        }
      : null,
  };
}

export function toSite(sources: ISiteSources): Site {
  const { settings, faqs } = sources;

  return {
    settings: toSettings(settings, sources.settingsMedia),
    nav: toNav(sources),
    footer: toFooter(sources),
    faqSection: toFaqSection(settings, faqs),
    contactCallout: {
      title: settings.contactCallout.title,
      text: settings.contactCallout.text,
      primaryCta: settings.contactCallout.primaryCta ?? null,
      secondaryCta: settings.contactCallout.secondaryCta ?? null,
    },
    systemPages: toSystemPages(settings),
    menuButton: settings.menu?.button
      ? {
          label: settings.menu.button.label,
          href: settings.menu.button.href,
          kind: settings.menu.button.kind,
        }
      : null,
    announcement: toAnnouncement(settings, sources.now),
    topBarLinks: sources.customPages
      .filter((page) => page.menuPlacement === 'topBar')
      .map(customPageLink),
  };
}
