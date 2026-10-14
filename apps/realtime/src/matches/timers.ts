import type { TimerKind } from "@ygo/shared";
import { type ConnectionOptions, Queue, Worker } from "bullmq";

type TimerJob = { matchId: string; kind: TimerKind };

/** Résultat du traitement : `retryInMs` si l'échéance n'est pas encore tout à fait atteinte. */
export type TimerHandler = (job: TimerJob) => Promise<{ retryInMs?: number } | void>;

const QUEUE_NAME = "match-timers";

/**
 * Minuteurs persistants (BullMQ / Redis) : ils survivent à un redémarrage du serveur
 * et se déclenchent même si les joueurs ont fermé leur onglet.
 */
export class MatchTimers {
  private readonly queue: Queue<TimerJob>;
  private readonly worker: Worker<TimerJob>;

  constructor(connection: ConnectionOptions, prefix: string, handler: TimerHandler) {
    this.queue = new Queue<TimerJob>(QUEUE_NAME, { connection, prefix });
    this.worker = new Worker<TimerJob>(
      QUEUE_NAME,
      async (job) => {
        const result = await handler(job.data);
        if (result?.retryInMs !== undefined) {
          await new Promise((resolve) => setTimeout(resolve, result.retryInMs));
          await handler(job.data);
        }
      },
      { connection, prefix, concurrency: 10 },
    );
    this.worker.on("failed", (job, error) => console.error(`Minuteur ${job?.name} en échec`, error));
  }

  async schedule(matchId: string, kind: TimerKind, at: Date) {
    await this.queue.add(
      kind,
      { matchId, kind },
      {
        // Un minuteur par échéance : évite les doublons, et un chrono repoussé (temps additionnel)
        // obtient un nouveau minuteur ; l'ancien, devenu « trop tôt », est simplement ignoré.
        jobId: `${matchId}-${kind}-${at.getTime()}`,
        delay: Math.max(0, at.getTime() - Date.now()),
        removeOnComplete: true,
        removeOnFail: 100,
        attempts: 3,
        backoff: { type: "exponential", delay: 1_000 },
      },
    );
  }

  async close() {
    await this.worker.close();
    await this.queue.close();
  }

  /** Supprime toutes les données de la file (tests). */
  async obliterate() {
    await this.queue.obliterate({ force: true });
  }
}
