/**
 * What an uploaded video actually is, read from its bytes (ADR-072).
 *
 * Same rule as images and documents: the filename and the declared
 * `Content-Type` come from whoever is uploading, so neither is evidence.
 *
 * An MP4 is an ISO base media file: its first box is `ftyp`, whose type sits
 * at bytes 4–7 and whose major brand follows at bytes 8–11. QuickTime (`qt  `)
 * shares the box layout but is not accepted, because browsers do not all play
 * it.
 */

const FTYP = Buffer.from('ftyp');

/** Major brands of the MP4 family that every current browser plays. */
const MP4_BRANDS: ReadonlySet<string> = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'dash',
]);

export const MP4_MIME = 'video/mp4';

/** `video/mp4`, or `undefined` when the bytes are not an MP4 we accept. */
export function sniffVideoType(buffer: Buffer): typeof MP4_MIME | undefined {
  if (buffer.length < 12 || !buffer.subarray(4, 8).equals(FTYP)) return undefined;
  return MP4_BRANDS.has(buffer.subarray(8, 12).toString('latin1')) ? MP4_MIME : undefined;
}
