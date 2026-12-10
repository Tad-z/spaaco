import type { HeroButton, HeroCarousel, HomeEventFeature, HomeHero } from '../types/api.js';
import type { IHeroButton, IHeroCarousel } from '../interfaces/common.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';
import type { IPageDoc } from '../interfaces/populated.interface.js';
import { toNullableImage } from './image.serializer.js';
import { toHero, toLink } from './page.serializer.js';

/**
 * The parts of Home that ADR-084 added: per-slide hero copy, the carousel
 * settings and the event card. Dated content is judged against `now`, which
 * the page service passes in, so these stay pure.
 */

/** The carousel as it played before anyone set it: the design's defaults. */
const DEFAULT_CAROUSEL: HeroCarousel = {
  autoplay: true,
  intervalSeconds: 6,
  pauseOnHover: true,
  showArrows: true,
  showDots: true,
};

const toButton = (button: IHeroButton | null | undefined): HeroButton | null =>
  button
    ? { label: button.label, href: button.href, kind: button.kind, style: button.style }
    : null;

const toCarousel = (carousel: IHeroCarousel | null | undefined): HeroCarousel =>
  carousel
    ? {
        autoplay: carousel.autoplay,
        intervalSeconds: carousel.intervalSeconds,
        pauseOnHover: carousel.pauseOnHover,
        showArrows: carousel.showArrows,
        showDots: carousel.showDots,
      }
    : DEFAULT_CAROUSEL;

/** Shown now: not hidden, and inside its dates when it has any. */
const isShown = (
  item: { hidden?: boolean; showFrom?: Date | null; hideAfter?: Date | null },
  now: Date
): boolean =>
  item.hidden !== true &&
  (item.showFrom === null || item.showFrom === undefined || item.showFrom <= now) &&
  (item.hideAfter === null || item.hideAfter === undefined || item.hideAfter > now);

/** The slide's own alt text wins over the library's. */
const withAlt = (
  image: IMedia | null | undefined,
  alt: string | null | undefined
): IMedia | null => (image && alt ? { ...image, alt } : (image ?? null));

export function toHomeHero(hero: NonNullable<IPageDoc['hero']>, now: Date): HomeHero | null {
  const base = toHero(hero);
  if (base === null) return null;

  return {
    ...base,
    slides: (hero.slides ?? [])
      .filter((slide) => isShown(slide, now))
      .map((slide) => ({
        image: toNullableImage(withAlt(slide.image, slide.alt)),
        headline: slide.headline,
        paragraph: slide.paragraph ?? null,
        primaryButton: toButton(slide.primaryButton),
        secondaryButton: toButton(slide.secondaryButton),
      })),
    carousel: toCarousel(hero.carousel),
  };
}

/** Null when there is none, or once its hide-after date has passed. */
export function toEventFeature(
  event: IPageDoc['eventFeature'],
  now: Date
): HomeEventFeature | null {
  if (!event || !isShown(event, now)) return null;

  return {
    flyer: toNullableImage(event.flyer),
    label: event.label ?? null,
    title: event.title,
    caption: event.caption ?? null,
    cta: toLink(event.cta),
  };
}
