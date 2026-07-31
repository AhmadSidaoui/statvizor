import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const CONNECT_RETRIES = 5;
const CONNECT_RETRY_DELAY_MS = 3000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const QUERY_RETRIES = 4;
const QUERY_RETRY_BASE_DELAY_MS = 800;

function isTransientConnectionError(err: unknown): boolean {
  return err instanceof Error && err.message.includes("Can't reach database server");
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super();
    // Render's Postgres connection keeps going stale mid-session. Retry the query
    // with backoff and let Prisma's own engine recover the pool internally —
    // do NOT call $disconnect()/$connect() here: this client is a shared singleton,
    // and tearing down the whole pool while other concurrent requests are using it
    // just cascades into pool-exhaustion errors for everyone else.
    this.$use(async (params, next) => {
      for (let attempt = 1; attempt <= QUERY_RETRIES; attempt++) {
        try {
          return await next(params);
        } catch (err) {
          if (!isTransientConnectionError(err) || attempt === QUERY_RETRIES) throw err;
          const delay = QUERY_RETRY_BASE_DELAY_MS * attempt;
          this.logger.warn(
            `Stale DB connection on ${params.model}.${params.action}, retrying in ${delay}ms (attempt ${attempt}/${QUERY_RETRIES})…`,
          );
          await sleep(delay);
        }
      }
    });
  }

  async onModuleInit() {
    // Render's free-tier Postgres suspends when idle and takes a few seconds to
    // wake on the first connection — retry instead of crashing the whole app.
    for (let attempt = 1; attempt <= CONNECT_RETRIES; attempt++) {
      try {
        await this.$connect();
        return;
      } catch (err) {
        if (attempt === CONNECT_RETRIES) throw err;
        this.logger.warn(
          `Database connection attempt ${attempt}/${CONNECT_RETRIES} failed, retrying in ${CONNECT_RETRY_DELAY_MS}ms…`,
        );
        await sleep(CONNECT_RETRY_DELAY_MS);
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
