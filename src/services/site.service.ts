import { CustomPage, Faq, Office, Page, PracticeArea, Settings } from '../models/index.js';
import { ABOUT_MENU_SECTIONS } from '../constants/navigation.js';
import { NotFoundError } from '../core/errors.js';
import { listMenuCategories } from './insight-category.service.js';
import { publishedFilter } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import type {
  ISiteFaq,
  ISiteOffice,
  ISiteAboutPage,
  ISiteCustomPage,
  ISitePracticeArea,
  ISiteSources,
} from '../interfaces/site.interface.js';
import type { ISettings } from '../interfaces/settings.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';

type SettingsWithMedia = Omit<ISettings, 'logo' | 'favicon' | 'shareImage'> & {
  logo?: IMedia | null;
  favicon?: IMedia | null;
  shareImage?: IMedia | null;
};

/**
 * Loads everything the global shell needs.
 *
 * The queries are independent, so they run in parallel: this endpoint is
 * on the critical path of every page load. Each projects only the fields the
 * shell actually renders.
 */
export async function getSite(options: PreviewOptions = {}): Promise<ISiteSources> {
  const filter = publishedFilter(options);

  const aboutMenuFields = ABOUT_MENU_SECTIONS.flatMap(({ section }) => [
    `${section}.menuName`,
    `${section}.showInMenu`,
  ]);

  const [settings, practiceAreas, offices, faqs, aboutPage, menuCategories, customPages] =
    await Promise.all([
      Settings.findOne({ key: 'site' })
        .populate(['logo', 'favicon', 'shareImage'])
        .lean<SettingsWithMedia | null>(),
      PracticeArea.find(filter)
        .select('slug title shortLabel showInFooter')
        .sort({ order: 1, title: 1 })
        .lean<ISitePracticeArea[]>(),
      Office.find(filter)
        .select('slug name address hours phone email location directionsUrl')
        .sort({ order: 1, name: 1 })
        .lean<ISiteOffice[]>(),
      Faq.find(filter).select('question answer showOn').sort({ order: 1 }).lean<ISiteFaq[]>(),
      Page.findOne({ key: 'about' })
        .select(['layout', ...aboutMenuFields].join(' '))
        .lean<ISiteAboutPage | null>(),
      listMenuCategories(),
      CustomPage.find({ ...filter, menuPlacement: { $ne: 'none' } })
        .select('name slug menuPlacement menuParent')
        .sort({ order: 1, name: 1 })
        .lean<ISiteCustomPage[]>(),
    ]);

  if (!settings) {
    // An unseeded database rather than a client error, but "there is no site
    // configuration" is honestly a 404.
    throw new NotFoundError('Site settings');
  }

  // The populated images go apart, so `settings` keeps its stored shape.
  const { logo, favicon, shareImage, ...rest } = settings;

  return {
    settings: rest,
    settingsMedia: { logo: logo ?? null, favicon: favicon ?? null, shareImage: shareImage ?? null },
    practiceAreas,
    offices,
    faqs,
    aboutPage,
    menuCategories,
    customPages,
    now: new Date(),
  };
}
