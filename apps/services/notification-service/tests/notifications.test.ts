import { describe, expect, it, vi } from 'vitest';
import { Notifications, notificationEvent } from '../src/application/notifications.js';
const event = { eventId: 'e', category: 'stock.low', occurredAt: '2026-12-18T10:00:00Z', sourceService: 'STK', sourceRecordId: 'p' };
describe('notifications', () => {
  it('accepts a business event with a stable reference', () => expect(notificationEvent.parse(event)).toEqual(event));
  it('rejects incomplete events', () => expect(notificationEvent.safeParse({ ...event, eventId: '' }).success).toBe(false));
  it('passes the recipient and read time to storage', async () => {
    const markRead = vi.fn().mockResolvedValue(null);
    const service = new Notifications({ createForEvent: vi.fn(), listForRecipient: vi.fn(), markRead });
    await service.markRead('n', 'recipient');
    expect(markRead).toHaveBeenCalledWith('n', 'recipient', expect.any(Date));
  });
});
