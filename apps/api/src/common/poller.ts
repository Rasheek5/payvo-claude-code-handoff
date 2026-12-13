import { Logger } from '@nestjs/common';

/**
 * Runs `task` repeatedly: immediately again while it reports more work, otherwise after
 * `intervalMs`. Never overlaps itself; `stop()` waits for the current run. Errors are logged
 * and the loop continues.
 */
export class Poller {
  private readonly logger: Logger;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;

  constructor(
    name: string,
    private readonly intervalMs: number,
    /** Returns true when there is more work right away. */
    private readonly task: () => Promise<boolean>,
  ) {
    this.logger = new Logger(name);
  }

  start(): void {
    this.stopped = false;
    this.schedule();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private schedule() {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.drain().finally(() => this.schedule());
    }, this.intervalMs);
  }

  private async drain() {
    try {
      while (!this.stopped && (await this.task()));
    } catch (e) {
      this.logger.error('Background job failed', e as Error);
    }
  }
}
