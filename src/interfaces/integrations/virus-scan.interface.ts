/**
 * Malware scanning for uploaded files.
 *
 * A PDF in the media library is served to the public, so it is scanned
 * before it is stored.
 */

export type ScanVerdict = 'clean' | 'infected';

export interface IVirusScanner {
  readonly name: string;
  /** Throws only when the scanner itself fails; a verdict is never an error. */
  scan(buffer: Buffer): Promise<ScanVerdict>;
}
