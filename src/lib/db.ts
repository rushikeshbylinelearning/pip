import { Prisma, PrismaClient } from "@prisma/client";
import { addDbMs, appendLog } from "@/lib/perf-timing";

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createPrismaClient> | undefined;
};

function createPrismaClient() {
  const client = new PrismaClient({
    log: [
      { emit: "event", level: "query" },
      { emit: "stdout", level: "error" },
      { emit: "stdout", level: "warn" },
    ],
  });

  client.$on("query", (e: Prisma.QueryEvent) => {
    appendLog(
      "queries.jsonl",
      `${JSON.stringify({
        t: new Date().toISOString(),
        durationMs: e.duration,
        query: e.query,
        params: e.params,
      })}\n`,
    );
    if (e.duration > 100) {
      appendLog(
        "slow-queries.log",
        `${new Date().toISOString()} ${e.duration}ms\nSQL: ${e.query}\nparams: ${e.params}\n---\n`,
      );
    }
  });

  return client.$extends({
    query: {
      async $allOperations({ query, args }) {
        const start = performance.now();
        try {
          return await query(args);
        } finally {
          addDbMs(performance.now() - start);
        }
      },
    },
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

/** Matches `$transaction` callbacks on the extended Prisma client from `createPrismaClient`. */
export type DbTransactionClient = Omit<
  typeof prisma,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
