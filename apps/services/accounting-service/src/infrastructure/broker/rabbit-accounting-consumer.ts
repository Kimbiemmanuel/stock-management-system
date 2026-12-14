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

  constructor(
    private readonly options: RabbitConsumerOptions,
    private readonly useCase: ConsumeAccountingFact,
    private readonly logger: Logger,
  ) {}

  async start(): Promise<void> {
    const connection = await connect(this.options.url);
    const channel = await connection.createConfirmChannel();
    this.connection = connection;
    this.channel = channel;
    connection.on('close', () => { this.connected = false; });
    channel.on('close', () => { this.connected = false; });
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
      if (message) void this.handleMessage(message);
    }, { noAck: false });
    this.consumerTag = consumer.consumerTag;
    this.connected = true;
  }

  async check(): Promise<void> {
    if (!this.connection || !this.channel || !this.connected) throw new Error('Accounting event consumer is not connected');
  }

  async close(): Promise<void> {
    if (this.consumerTag && this.channel) await this.channel.cancel(this.consumerTag);
    await this.channel?.close();
    await this.connection?.close();
    this.channel = undefined;
    this.connection = undefined;
    this.connected = false;
  }

  private async handleMessage(message: ConsumeMessage): Promise<void> {
    const channel = this.channel;
    if (!channel) return;
    await handleAccountingDelivery(message, channel, this.options, this.useCase, this.logger);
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
