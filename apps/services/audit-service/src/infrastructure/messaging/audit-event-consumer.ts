import amqp, { type ChannelModel, type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import { z } from 'zod';
import type { Logger } from 'pino';
import { DuplicateAuditEventError } from '../../domain/audit-event.js';
import type { AuditService } from '../../application/audit-service.js';

const eventSchema = z.object({
  schemaVersion: z.literal('1.0.0'), eventId: z.string().min(1).max(128), actorId: z.string().min(1).max(128),
  action: z.string().min(1).max(128), recordType: z.string().min(1).max(128), recordId: z.string().min(1).max(128),
  siteId: z.string().min(1).max(64).optional(), occurredAt: z.string().datetime(),
  outcome: z.enum(['SUCCESS', 'FAILURE']), correlationId: z.string().min(1).max(128).optional(),
  causationId: z.string().min(1).max(128).optional(),
}).strict();
const allowedSources = new Set(['IAM','STK','INV','NOT','PAY','SIT','CMD','ACC','HOD']);
type ConsumerConfig = {
  url: string; queue: string; exchange: string; retryExchange: string; deadLetterExchange: string;
  maxRetries: number; retryDelayMs: number;
};

export class AuditEventConsumer {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private running = false;
  private reconnectTimer?: NodeJS.Timeout;
  private reconnectAttempt = 0;

  constructor(private readonly config: ConsumerConfig, private readonly audit: AuditService, private readonly logger: Logger) {}

  async start(): Promise<void> {
    this.running = true;
    await this.connect();
  }

  private async connect(): Promise<void> {
    const connection = await amqp.connect(this.config.url);
    this.connection = connection;
    const channel = await connection.createConfirmChannel();
    this.channel = channel;
    await channel.assertExchange(this.config.exchange, 'topic', { durable: true });
    await channel.assertExchange(this.config.retryExchange, 'topic', { durable: true });
    await channel.assertExchange(this.config.deadLetterExchange, 'topic', { durable: true });
    await channel.assertQueue(this.config.queue, { durable: true });
    await channel.assertQueue(`${this.config.queue}.retry`, {
      durable: true,
      arguments: { 'x-message-ttl': this.config.retryDelayMs, 'x-dead-letter-exchange': this.config.exchange },
    });
    await channel.assertQueue(`${this.config.queue}.dead-letter`, { durable: true });
    await channel.bindQueue(this.config.queue, this.config.exchange, 'audit.*.critical-action.v1');
    await channel.bindQueue(`${this.config.queue}.retry`, this.config.retryExchange, 'audit.*.critical-action.v1');
    await channel.bindQueue(`${this.config.queue}.dead-letter`, this.config.deadLetterExchange, 'audit.*.critical-action.v1');
    await channel.prefetch(20);
    await channel.consume(this.config.queue, (message) => { if (message) void this.handle(channel, message); }, { noAck: false });
    this.reconnectAttempt = 0;
    connection.on('error', (error) => this.logger.warn({ err: error }, 'RabbitMQ connection error'));
    connection.on('close', () => this.onDisconnect(connection, channel));
    channel.on('error', (error) => this.logger.warn({ err: error }, 'RabbitMQ channel error'));
    channel.on('close', () => this.onDisconnect(connection, channel));
    this.logger.info({ queue: this.config.queue }, 'AUD event consumer connected');
  }

  async check(): Promise<void> { if (!this.isConnected()) throw new Error('RabbitMQ consumer is not connected'); }
  isConnected(): boolean { return Boolean(this.connection && this.channel); }

  async stop(): Promise<void> {
    this.running = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
    this.channel = undefined;
    this.connection = undefined;
  }

  private onDisconnect(connection: ChannelModel, channel: ConfirmChannel): void {
    if (this.connection !== connection || this.channel !== channel) return;
    this.logger.warn({ queue: this.config.queue }, 'RabbitMQ consumer disconnected');
    this.connection = undefined;
    this.channel = undefined;
    if (!this.running || this.reconnectTimer) return;
    const delayMs = Math.min(30_000, 500 * (2 ** Math.min(this.reconnectAttempt++, 6)));
    this.logger.info({ delayMs }, 'Scheduling RabbitMQ reconnect');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect().catch((error: unknown) => {
        this.logger.error({ err: error }, 'RabbitMQ reconnect failed');
        this.onFailedReconnect();
      });
    }, delayMs);
    this.reconnectTimer.unref();
  }

  private onFailedReconnect(): void {
    if (!this.running || this.reconnectTimer) return;
    const delayMs = Math.min(30_000, 500 * (2 ** Math.min(this.reconnectAttempt++, 6)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect().catch((error: unknown) => {
        this.logger.error({ err: error }, 'RabbitMQ reconnect failed');
        this.onFailedReconnect();
      });
    }, delayMs);
    this.reconnectTimer.unref();
  }

  private async handle(channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
    const source = /^audit\.([A-Z]{3})\.critical-action\.v1$/.exec(message.fields.routingKey)?.[1];
    let payload: unknown;
    try { payload = JSON.parse(message.content.toString('utf8')); }
    catch { await this.deadLetter(channel, message); return; }
    const parsed = eventSchema.safeParse(payload);
    if (!source || !allowedSources.has(source) || !parsed.success) { await this.deadLetter(channel, message); return; }
    try {
      await this.audit.ingest(source, {
        ...parsed.data,
        occurredAt: new Date(parsed.data.occurredAt),
      });
      channel.ack(message);
    } catch (error) {
      if (error instanceof DuplicateAuditEventError) { await this.deadLetter(channel, message); return; }
      const retries = Number(message.properties.headers?.['x-audit-retry-count'] ?? 0);
      if (!Number.isSafeInteger(retries) || retries >= this.config.maxRetries) { await this.deadLetter(channel, message); return; }
      try {
        channel.publish(this.config.retryExchange, message.fields.routingKey, message.content, {
          persistent: true,
          contentType: 'application/json',
          headers: { ...message.properties.headers, 'x-audit-retry-count': retries + 1 },
          correlationId: message.properties.correlationId,
          messageId: message.properties.messageId,
        });
        await channel.waitForConfirms();
        channel.ack(message);
      } catch { channel.nack(message, false, true); }
    }
  }

  private async deadLetter(channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
    try {
      channel.publish(this.config.deadLetterExchange, message.fields.routingKey, message.content, {
        persistent: true, contentType: message.properties.contentType ?? 'application/octet-stream',
        headers: message.properties.headers, messageId: message.properties.messageId,
      });
      await channel.waitForConfirms();
      channel.ack(message);
    } catch { channel.nack(message, false, true); }
  }
}
