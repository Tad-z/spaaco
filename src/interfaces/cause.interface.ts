import type { IContentFields } from './common.interface.js';

/** A cause the Responsible Business stories are filtered by (ADR-121). */
export interface ICause extends IContentFields {
  name: string;
  /** An icon key from the dashboard's set, such as `leaf`. */
  icon?: string | null;
  description?: string | null;
}
