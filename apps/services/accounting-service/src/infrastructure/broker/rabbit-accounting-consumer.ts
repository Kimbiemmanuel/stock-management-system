import { connect, type ChannelModel, type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import { ZodError } from 'zod';
import type { Logger } from 'pino';
import { ConsumeAccountingFact, PermanentAccountingFactError, type AccountingEventType } from '../../application/consume-accounting-fact.js';

const ROUTING_KEYS: AccountingEventType[] = [
  'stock.position.snapshot.v1', 'stock.movement.recorded.v1',
  'invoice.posted.v1', 'invoice.credit-note-issued.v1',
];

export type RabbitConsumerOptions = {
  url: string;
  exchange: string;
  queue: string;
  retryExchange: string;
  deadLetterExchange: string;
  maxRetries: number;
  retryDelayMs: number;
};

export class RabbitAccountingConsumer {
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private consumerTag?: string;
  private connected = false;
  private running = false;
  private reconnectTimer?: NodeJS.Timeout;
  private reconnectAttempt = 0;

  constructor(
    private readonly options: RabbitConsumerOptions,
    private readonly useCase: ConsumeAccountingFact,
    private readonly logger: Logger,
  ) {}

  async start(): Promise<void> {
    this.running = true;
    await this.connect();
  }

  private async connect(): Promise<void> {
    let connection: ChannelModel | undefined;
    let channel: ConfirmChannel | undefined;
    try {
    connection = await connect(this.options.url);
    channel = await connection.createConfirmChannel();
    this.connection = connection;
    this.channel = channel;
    connection.on('close', () => this.onDisconnect(connection!, channel!));
    channel.on('close', () => this.onDisconnect(connection!, channel!));
    connection.on('error', (error) => this.logger.error({ err: error }, 'Accounting broker connection error'));
    channel.on('error', (error) => this.logger.error({ err: error }, 'Accounting event channel error'));
    await channel.assertExchange(this.options.exchange, 'topic', { durable: true });
    await channel.assertExchange(this.options.retryExchange, 'topic', { durable: true });
    await channel.assertExchange(this.options.deadLetterExchange, 'topic', { durable: true });
    await channel.assertQueue(this.options.queue, { durable: true, arguments: { 'x-dead-letter-exchange': this.options.deadLetterExchange } });
    await channel.assertQueue(`${this.options.queue}.retry`, {
      durable: true,
      arguments: { 'x-message-ttl': this.options.retryDelayMs, 'x-dead-letter-exchange': this.options.exchange },
    });
    await channel.assertQueue(`${this.options.queue}.dead`, { durable: true });
    await channel.bindQueue(this.options.queue, this.options.exchange, 'stock.position.snapshot.v1');
    await channel.bindQueue(this.options.queue, this.options.exchange, 'stock.movement.recorded.v1');
    await channel.bindQueue(this.options.queue, this.options.exchange, 'invoice.posted.v1');
    await channel.bindQueue(this.options.queue, this.options.exchange, 'invoice.credit-note-issued.v1');
    await channel.bindQueue(`${this.options.queue}.retry`, this.options.retryExchange, '#');
    await channel.bindQueue(`${this.options.queue}.dead`, this.options.deadLetterExchange, '#');
    await channel.prefetch(1);
    const consumer = await channel.consume(this.options.queue, (message) => {
      if (message) void this.handleMessage(message, channel!);
    }, { noAck: false });
    this.consumerTag = consumer.consumerTag;
    this.connected = true;
    this.reconnectAttempt = 0;
    this.logger.info({ queue: this.options.queue }, 'Accounting event consumer connected');
    } catch (error) {
      this.connected = false;
      if (this.channel === channel) this.channel = undefined;
      if (this.connection === connection) this.connection = undefined;
      await channel?.close().catch(() => undefined);
      await connection?.close().catch(() => undefined);
      throw error;
    }
  }

  async check(): Promise<void> {
    if (!this.connection || !this.channel || !this.connected) throw new Error('Accounting event consumer is not connected');
  }

  async close(): Promise<void> {
    this.running = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const channel = this.channel;
    const connection = this.connection;
    if (this.consumerTag && channel) await channel.cancel(this.consumerTag).catch(() => undefined);
    await channel?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
    this.channel = undefined;
    this.connection = undefined;
    this.connected = false;
  }

  private async handleMessage(message: ConsumeMessage, channel: ConfirmChannel): Promise<void> {
    await handleAccountingDelivery(message, channel, this.options, this.useCase, this.logger);
  }

  private onDisconnect(connection: ChannelModel, channel: ConfirmChannel): void {
    if (this.connection !== connection || this.channel !== channel) return;
    this.logger.warn({ queue: this.options.queue }, 'Accounting event consumer disconnected');
    this.connected = false;
    this.channel = undefined;
    this.connection = undefined;
    this.consumerTag = undefined;
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (!this.running || this.reconnectTimer) return;
    const delayMs = Math.min(30_000, 500 * (2 ** Math.min(this.reconnectAttempt++, 6)));
    this.logger.info({ delayMs }, 'Scheduling accounting broker reconnect');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect().catch((error: unknown) => {
        this.logger.error({ err: error }, 'Accounting broker reconnect failed');
        this.scheduleReconnect();
      });
    }, delayMs);
    this.reconnectTimer.unref();
  }
}

export async function handleAccountingDelivery(
  message: ConsumeMessage,
  channel: ConfirmChannel,
  options: RabbitConsumerOptions,
  useCase: ConsumeAccountingFact,
  logger: Logger,
): Promise<void> {
  const eventType = message.fields.routingKey as AccountingEventType;
  try {
    if (!ROUTING_KEYS.includes(eventType)) throw new PermanentAccountingFactError(`Unsupported accounting routing key: ${eventType}`);
    const body = JSON.parse(message.content.toString('utf8')) as unknown;
    await useCase.execute(eventType, body);
    channel.ack(message);
  } catch (error) {
    const retryCount = retryCountFrom(message);
    if (isPermanent(error)) {
      logger.error({ eventType, retryCount, err: error }, 'Accounting event rejected to dead-letter queue');
      channel.reject(message, false);
      return;
    }
    if (retryCount >= options.maxRetries) {
      logger.error({ eventType, retryCount, err: error }, 'Accounting event exhausted retries');
      channel.reject(message, false);
      return;
    }
    try {
      await publishConfirmed(channel, options.retryExchange, message.fields.routingKey, message.content, {
        persistent: true,
        contentType: message.properties.contentType ?? 'application/json',
        messageId: message.properties.messageId,
        headers: { ...message.properties.headers, 'x-retry-count': retryCount + 1 },
      });
      channel.ack(message);
      logger.warn({ eventType, retryCount: retryCount + 1 }, 'Accounting event scheduled for retry');
    } catch (publishError) {
      logger.error({ eventType, err: publishError }, 'Could not confirm retry publish; requeueing original event');
      channel.nack(message, false, true);
  }
  }
}

function retryCountFrom(message: ConsumeMessage): number {
  const value = message.properties.headers?.['x-retry-count'];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function isPermanent(error: unknown): boolean {
  return error instanceof ZodError || error instanceof PermanentAccountingFactError || error instanceof SyntaxError;
}

function publishConfirmed(
  channel: ConfirmChannel,
  exchange: string,
  routingKey: string,
  content: Buffer,
  options: { persistent: boolean; contentType: string; messageId?: string; headers: Record<string, unknown> },
): Promise<void> {
  return new Promise((resolve, reject) => {
    channel.publish(exchange, routingKey, content, options, (error) => error ? reject(error) : resolve());
  });
}
