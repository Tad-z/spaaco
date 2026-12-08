import { describe, expect, it } from 'vitest';
import { MP4_MIME, sniffVideoType } from '../../../src/helpers/video-type.helper.js';

/** The check that decides whether an uploaded "video" reaches public storage (ADR-072). */

const isoFile = (brand: string): Buffer =>
  Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from(`ftyp${brand}`, 'latin1'),
    Buffer.alloc(64),
  ]);

describe('sniffVideoType', () => {
  it('recognises an MP4 by its ftyp box, whatever the brand a phone wrote', () => {
    expect(sniffVideoType(isoFile('isom'))).toBe(MP4_MIME);
    expect(sniffVideoType(isoFile('mp42'))).toBe(MP4_MIME);
  });

  it('refuses QuickTime, which shares the box layout but not every browser plays', () => {
    expect(sniffVideoType(isoFile('qt  '))).toBeUndefined();
  });

  it('refuses a picture or random bytes named .mp4', () => {
    expect(sniffVideoType(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))).toBeUndefined();
    expect(sniffVideoType(Buffer.from('MZ\x90\x00 not a video at all', 'latin1'))).toBeUndefined();
  });

  it('refuses a file too short to hold the box', () => {
    expect(sniffVideoType(Buffer.from('\0\0\0\x18ftyp', 'latin1'))).toBeUndefined();
  });
});
