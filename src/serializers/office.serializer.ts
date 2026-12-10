import type { FooterOffice, Office as OfficePayload, OfficeRef } from '../types/api.js';
import type { IGeoPoint } from '../interfaces/office.interface.js';
import { toNullableImage } from './image.serializer.js';
import type { MediaSource } from './image.serializer.js';

export interface OfficeRefSource {
  _id: { toString: () => string };
  slug: string;
  name: string;
}

export interface OfficeSource extends OfficeRefSource {
  address: string;
  hours: string;
  phone?: string | null;
  email?: string | null;
  location?: IGeoPoint | null;
  directionsUrl?: string | null;
}

/** An office with its photo populated (ADR-101). */
export interface OfficeWithPhotoSource extends OfficeSource {
  photo?: MediaSource;
}

export function toRef(office: OfficeRefSource): OfficeRef {
  return { id: office._id.toString(), slug: office.slug, name: office.name };
}

export function toOffice(office: OfficeWithPhotoSource): OfficePayload {
  return {
    ...toRef(office),
    address: office.address,
    hours: office.hours,
    phone: office.phone ?? null,
    email: office.email ?? null,
    // Stored as GeoJSON [lng, lat]; served as { lat, lng }, because a reversed
    // pair is a classic and silent frontend bug (ADR-020).
    coordinates: office.location
      ? { lng: office.location.coordinates[0], lat: office.location.coordinates[1] }
      : null,
    directionsUrl: office.directionsUrl ?? null,
    photo: toNullableImage(office.photo),
  };
}

/**
 * An office in the footer column: name, address, and the contact details the
 * footer shows. With none of its own, an office falls back to the site-wide
 * phone and email, so the column never renders an empty line.
 */
export function toFooterOffice(
  office: OfficeSource,
  fallback: { phone?: string | null; email?: string | null }
): FooterOffice {
  return {
    ...toRef(office),
    address: office.address,
    phone: office.phone ?? fallback.phone ?? null,
    email: office.email ?? fallback.email ?? null,
  };
}
