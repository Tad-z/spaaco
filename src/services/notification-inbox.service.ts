import type { Types } from 'mongoose';
import { NotFoundError } from '../core/errors.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { Notification, Settings, User } from '../models/index.js';
import { record } from './audit.service.js';
import { fieldChanges } from '../helpers/audit-diff.helper.js';
import type {
  INotification,
  INotificationPreferences,
  ISettingsNotifications,
} from '../interfaces/notification.interface.js';
import type { SettingsNotificationsBody } from '../validators/notification.validator.js';

/**
 * A user's own bell and "Notify me about" choices (ADR-081). Every query is
 * scoped to the caller, so one user can never read or mark another's.
 */

export interface InboxPage {
  readonly items: INotification[];
  readonly total: number;
  readonly unreadCount: number;
}

export async function listNotifications(
  userId: Types.ObjectId,
  options: { page: number; pageSize: number; unread: boolean }
): Promise<InboxPage> {
  const filter = options.unread ? { user: userId, readAt: null } : { user: userId };

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<INotification[]>(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: userId, readAt: null }),
  ]);

  return { items, total, unreadCount };
}

/** Idempotent: an already-read notification keeps its first `readAt`. */
export async function markRead(userId: Types.ObjectId, id: string): Promise<INotification> {
  await Notification.updateOne({ _id: id, user: userId, readAt: null }, { readAt: new Date() });

  const doc = await Notification.findOne({ _id: id, user: userId }).lean<INotification | null>();
  if (!doc) throw new NotFoundError('Notification');
  return doc;
}

export async function markAllRead(userId: Types.ObjectId): Promise<number> {
  const result = await Notification.updateMany(
    { user: userId, readAt: null },
    { readAt: new Date() }
  );
  return result.modifiedCount;
}

export async function getPreferences(
  userId: Types.ObjectId
): Promise<Partial<INotificationPreferences> | undefined> {
  const user = await User.findById(userId)
    .select('notificationPreferences')
    .lean<{ notificationPreferences?: Partial<INotificationPreferences> } | null>();
  if (!user) throw new NotFoundError('User');
  return user.notificationPreferences;
}

export async function savePreferences(
  userId: Types.ObjectId,
  preferences: INotificationPreferences
): Promise<Partial<INotificationPreferences> | undefined> {
  const updated = await User.findByIdAndUpdate(
    userId,
    { $set: { notificationPreferences: preferences } },
    { new: true, runValidators: true }
  )
    .select('notificationPreferences')
    .lean<{ notificationPreferences?: Partial<INotificationPreferences> } | null>();
  if (!updated) throw new NotFoundError('User');
  return updated.notificationPreferences;
}

/** Who hears about what (T1-2), as it is live. */
export async function getRouting(): Promise<unknown> {
  const settings = await Settings.findOne({ key: 'site' })
    .select('notifications')
    .lean<{ notifications?: ISettingsNotifications } | null>();
  if (!settings) throw new NotFoundError('Site settings');
  return settings.notifications;
}

/**
 * Save the routing live at once: the design's Save (T1-3) has no draft or
 * publish step (ADR-131). It is not part of the settings draft, so publishing
 * the settings never touches it.
 */
export async function saveRouting(
  routing: SettingsNotificationsBody,
  actor: Types.ObjectId
): Promise<unknown> {
  const before = await Settings.findOneAndUpdate(
    { key: 'site' },
    { $set: { notifications: routing } },
    { new: false, runValidators: true }
  )
    .select('notifications')
    .lean<{ notifications?: ISettingsNotifications } | null>();
  if (!before) throw new NotFoundError('Site settings');

  const updated = await Settings.findOne({ key: 'site' })
    .select('notifications')
    .lean<{ notifications?: ISettingsNotifications } | null>();
  await record({
    actor,
    action: 'settings.notifications.update',
    entity: 'Settings',
    // Old and new routing per kind of alert (ADR-149).
    changes: fieldChanges(
      { ...(before.notifications ?? {}) },
      { ...(updated?.notifications ?? {}) }
    ),
  });
  return updated?.notifications;
}
