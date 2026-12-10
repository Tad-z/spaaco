import type { IContentFields, ISeo } from './common.interface.js';
import type { ILibrarySection } from './section-library.interface.js';
import type { CUSTOM_PAGE_TEMPLATES, MENU_PLACEMENTS } from '../constants/enums.js';

/**
 * A page the firm adds under Other pages (ADR-103), at `/{slug}`, built from
 * the section library in the order of `sections`.
 */
export interface ICustomPage extends IContentFields {
  name: string;
  template: (typeof CUSTOM_PAGE_TEMPLATES)[number];
  /** Not in a menu, in a top-level item's dropdown (last), or in the top bar. */
  menuPlacement: (typeof MENU_PLACEMENTS)[number];
  /** The top-level menu item's href a dropdown placement sits under, such as `/insights`. */
  menuParent?: string | null;
  sections: ILibrarySection[];
  seo: ISeo;
}
