import type { Types } from 'mongoose';
import type { ISettings } from './settings.interface.js';
import type { IMedia } from './media.interface.js';
import type { FaqPlace } from './faq.interface.js';
import type { IGeoPoint } from './office.interface.js';
import type { IAboutMenuEntry, IPageLayoutItem } from './page.interface.js';

/**
 * What the site shell needs from the database.
 *
 * Deliberately narrow: `/site` is on the critical path of every page load, so
 * each query projects only the fields the shell renders rather than pulling
 * whole documents.
 */

export interface ISitePracticeArea {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  shortLabel: string;
  showInFooter: boolean;
}

export interface ISiteOffice {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  address: string;
  hours: string;
  phone?: string | null;
  email?: string | null;
  location?: IGeoPoint | null;
  directionsUrl?: string | null;
}

export interface ISiteCustomPage {
  name: string;
  slug: string;
  menuPlacement: 'none' | 'dropdown' | 'topBar';
  menuParent?: string | null;
}

export interface ISiteFaq {
  _id: Types.ObjectId;
  question: string;
  answer: string;
  showOn?: FaqPlace[] | null;
}

/** T1's images, populated (ADR-143). */
export interface ISiteSettingsMedia {
  logo: IMedia | null;
  favicon: IMedia | null;
  shareImage: IMedia | null;
}

export interface ISiteSources {
  settings: ISettings;
  settingsMedia: ISiteSettingsMedia;
  /** Every published area: the nav dropdown lists them all. */
  practiceAreas: ISitePracticeArea[];
  offices: ISiteOffice[];
  faqs: ISiteFaq[];
  /** The About page's layout and menu settings, for the About Us menu (ADR-085). */
  aboutPage: ISiteAboutPage | null;
  /** The Insights & News dropdown: categories shown in the menu, in order (ADR-092). */
  menuCategories: { key: string; name: string }[];
  /** Live custom pages placed in a dropdown or the top bar (ADR-103). */
  customPages: ISiteCustomPage[];
  /** When the shell is composed: what the announcement bar's dates are judged against. */
  now: Date;
}

export interface ISiteAboutPage {
  layout?: IPageLayoutItem[];
  story?: IAboutMenuEntry | null;
  stats?: IAboutMenuEntry | null;
  missionSection?: IAboutMenuEntry | null;
  principles?: IAboutMenuEntry | null;
  awardsList?: IAboutMenuEntry | null;
}
