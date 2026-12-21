import { z } from 'zod';

const id = z.string().trim().min(1).max(128);
export const notificationEvent = z.object({
  eventId: id, category: id, occurredAt: z.string().datetime({ offset: true }),
  sourceService: id, sourceRecordId: id,
}).strict();
export type NotificationEvent = z.infer<typeof notificationEvent>;
export interface Notification { id: string; recipientId: string; eventId: string; readAt: string | null }
export interface NotificationRepository {
  // Resolve approved recipient rules and persist notifications and delivery work atomically.
  createForEvent(event: NotificationEvent): Promise<Notification[]>;
  listForRecipient(recipientId: string): Promise<Notification[]>;
  markRead(notificationId: string, recipientId: string, readAt: Date): Promise<Notification | null>;
}
export class Notifications {
  constructor(private readonly repository: NotificationRepository) {}
  receive(input: unknown): Promise<Notification[]> { return this.repository.createForEvent(notificationEvent.parse(input)); }
  list(recipientId: string): Promise<Notification[]> { return this.repository.listForRecipient(id.parse(recipientId)); }
  markRead(notificationId: string, recipientId: string): Promise<Notification | null> {
    return this.repository.markRead(id.parse(notificationId), id.parse(recipientId), new Date());
  }
}
