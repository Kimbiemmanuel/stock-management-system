import { describe, expect, it, vi } from 'vitest';
import pino from 'pino';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { ConsumeAccountingFact, type AccountingFactRepository } from '../src/application/consume-accounting-fact.js';
import { handleAccountingDelivery, type RabbitConsumerOptions } from '../src/infrastructure/broker/rabbit-accounting-consumer.js';

const options: RabbitConsumerOptions = {
  url: 'amqp://guest:guest@localhost', exchange: 'business.events.v1', queue: 'acc.facts',
  retryExchange: 'business.events.retry.v1', deadLetterExchange: 'business.events.dead.v1',
  maxRetries: 2, retryDelayMs: 100,
};

function message(body: string, headers: Record<string, unknown> = {}): ConsumeMessage {
  return {
    content: Buffer.from(body),
    fields: { routingKey: 'stock.position.snapshot.v1' } as ConsumeMessage['fields'],
    properties: { headers } as ConsumeMessage['properties'],
  } as ConsumeMessage;
}

function fakeChannel(publishCallback: Error | null = null) {
  const ackMock = vi.fn();
  const rejectMock = vi.fn();
  const nackMock = vi.fn();
  const publishMock = vi.fn((_exchange: string, _routingKey: string, _content: Buffer, _properties: unknown, callback: (error: Error | null) => void) => callback(publishCallback));
  const channel = {
    ack: ackMock, reject: rejectMock, nack: nackMock, publish: publishMock,
  };
  return Object.assign(channel as unknown as ConfirmChannel, { ackMock, rejectMock, nackMock, publishMock });
}

function snapshotRepository(record: () => Promise<never>): AccountingFactRepository {
  return {
    recordStockSnapshot: vi.fn(record),
    recordStockMovement: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
    recordInvoicePosted: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
    recordCreditNote: vi.fn(async () => ({ duplicate: false, status: 'CURRENT' as const })),
  };
}

const validSnapshot = JSON.stringify({
  schemaVersion: '1.0.0', eventId: 'evt-snapshot', snapshotId: 'snapshot-1', aggregateVersion: '0',
  asOf: '2026-12-14T10:00:00Z', siteId: 'site-1', productId: 'product-1', quantity: '1', inventoryValue: '4', currency: 'USD',
});

describe('ACC RabbitMQ delivery handling', () => {
  it('acks only after durable processing succeeds', async () => {
    const channel = fakeChannel();
    const repo = snapshotRepository(async () => ({ duplicate: false, status: 'CURRENT' as const } as never));
    await handleAccountingDelivery(message(validSnapshot), channel, options, new ConsumeAccountingFact(repo), pino({ enabled: false }));
    expect(channel.ackMock).toHaveBeenCalledOnce();
    expect(channel.rejectMock).not.toHaveBeenCalled();
  });

  it('schedules a transient error for delayed retry with the same event body and an incremented count', async () => {
    const channel = fakeChannel();
    const repo = snapshotRepository(async () => { throw new Error('database unavailable'); });
    await handleAccountingDelivery(message(validSnapshot, { 'x-retry-count': 1 }), channel, options, new ConsumeAccountingFact(repo), pino({ enabled: false }));
    expect(channel.publishMock).toHaveBeenCalledOnce();
    expect(channel.ackMock).toHaveBeenCalledOnce();
    expect(channel.nackMock).not.toHaveBeenCalled();
    const properties = channel.publishMock.mock.calls[0]?.[3] as { headers: Record<string, unknown> };
    expect(properties.headers['x-retry-count']).toBe(2);
  });

  it('dead-letters invalid messages and events after the retry budget is exhausted', async () => {
    const invalidChannel = fakeChannel();
    await handleAccountingDelivery(message('{invalid'), invalidChannel, options, new ConsumeAccountingFact(snapshotRepository(async () => { throw new Error(); })), pino({ enabled: false }));
    expect(invalidChannel.rejectMock).toHaveBeenCalledWith(expect.anything(), false);
    expect(invalidChannel.publishMock).not.toHaveBeenCalled();

    const exhaustedChannel = fakeChannel();
    const repo = snapshotRepository(async () => { throw new Error('database unavailable'); });
    await handleAccountingDelivery(message(validSnapshot, { 'x-retry-count': 2 }), exhaustedChannel, options, new ConsumeAccountingFact(repo), pino({ enabled: false }));
    expect(exhaustedChannel.rejectMock).toHaveBeenCalledWith(expect.anything(), false);
  });

  it('requeues the original message when retry publication is not confirmed', async () => {
    const channel = fakeChannel(new Error('broker publish failed'));
    const repo = snapshotRepository(async () => { throw new Error('temporary database failure'); });
    await handleAccountingDelivery(message(validSnapshot), channel, options, new ConsumeAccountingFact(repo), pino({ enabled: false }));
    expect(channel.nackMock).toHaveBeenCalledWith(expect.anything(), false, true);
    expect(channel.ackMock).not.toHaveBeenCalled();
  });
});
