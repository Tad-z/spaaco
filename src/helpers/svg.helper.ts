import sanitizeHtml from 'sanitize-html';

/**
 * SVG sanitising for the media library (ADR-096).
 *
 * An SVG is XML that a browser runs like a page when it is opened on its own,
 * so a raw one can carry `<script>`, `onload=`, `javascript:` links and
 * `<foreignObject>` HTML (ADR-016). Rather than look for the bad parts, the
 * file is rebuilt from an allow-list of drawing elements and attributes, and
 * whatever is not on it is dropped. `sanitize-html`, already used for rich
 * text, does the parsing, in XML mode so `viewBox` and `linearGradient` keep
 * their case.
 *
 * References may only point inside the file (`#id`): no external images,
 * fonts or stylesheets, which would load from somewhere the firm does not
 * control.
 */

const ELEMENTS = [
  'svg',
  'g',
  'defs',
  'symbol',
  'use',
  'title',
  'desc',
  'style',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textPath',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
] as const;

const ATTRIBUTES = [
  'xmlns',
  'xmlns:xlink',
  'version',
  'id',
  'class',
  'style',
  'viewBox',
  'preserveAspectRatio',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'fx',
  'fy',
  'd',
  'points',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'color',
  'display',
  'visibility',
  'clip-path',
  'clipPathUnits',
  'mask',
  'maskUnits',
  'maskContentUnits',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'patternUnits',
  'patternContentUnits',
  'patternTransform',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'letter-spacing',
  'dx',
  'dy',
  'href',
  'xlink:href',
  'startOffset',
] as const;

/** An attribute or CSS value that loads or runs something outside the file. */
const UNSAFE_VALUE = /url\(\s*['"]?\s*(?!#)|javascript:|data:|@import|expression\(/i;

/** Keep only in-file references and values that load nothing. */
function scrubAttributes(attribs: sanitizeHtml.Attributes): sanitizeHtml.Attributes {
  const kept: sanitizeHtml.Attributes = {};
  for (const [name, value] of Object.entries(attribs)) {
    if ((name === 'href' || name === 'xlink:href') && !value.trim().startsWith('#')) continue;
    if (UNSAFE_VALUE.test(value)) continue;
    kept[name] = value;
  }
  return kept;
}

/** A `<style>` block's text, without anything that loads from elsewhere. */
const scrubCss = (css: string): string =>
  css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*['"]?\s*(?!#)[^)]*\)/gi, 'none')
    .replace(/expression\(/gi, '');

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...ELEMENTS],
  allowedAttributes: { '*': [...ATTRIBUTES] },
  // `href` is filtered to `#id` in `scrubAttributes`; this is a second line.
  allowedSchemes: [],
  allowedSchemesAppliedToAttributes: ['href', 'xlink:href'],
  allowProtocolRelative: false,
  // `<style>` is allowed for the class-based colours design tools export; its
  // text is scrubbed below, and CSS cannot run script.
  allowVulnerableTags: true,
  disallowedTagsMode: 'discard',
  // The text inside these is dropped with them, not kept as loose text.
  nonTextTags: ['script', 'textarea', 'option', 'noscript', 'foreignObject', 'iframe'],
  transformTags: { '*': (tagName, attribs) => ({ tagName, attribs: scrubAttributes(attribs) }) },
  parser: { xmlMode: true },
};

/**
 * The sanitised SVG, or `null` when no `<svg>` root survives.
 *
 * Everything before the root — the XML declaration, comments and a doctype
 * whose internal subset could declare entities — is cut off first, so the
 * parser never sees it.
 */
export function sanitizeSvg(buffer: Buffer): Buffer | null {
  const text = buffer.toString('utf8');
  const start = text.search(/<svg[\s>/]/i);
  if (start === -1) return null;

  const clean = sanitizeHtml(text.slice(start), OPTIONS).replace(
    /(<style[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_match, open: string, css: string, close: string) => `${open}${scrubCss(css)}${close}`
  );

  if (!/^<svg[\s>/]/i.test(clean.trimStart())) return null;
  return Buffer.from(clean, 'utf8');
}
