const { Queue, Worker } = require("bullmq");
const { connection } = require("../queue/connection"); // adjust to your path
const { generateMealPlan } = require("./generator"); // adjust to your path
const { MealPlan } = require("../models/mealPlan");

const QUEUE = "first-meal-plan";
const firstPlanQueue = new Queue(QUEUE, { connection });

/** Same userId => same jobId => BullMQ silently ignores the duplicate. */
async function enqueueFirstMealPlan(userId) {
  await firstPlanQueue.add(
    "generate",
    { userId },
    {
      jobId: `first-plan-${userId}`, // custom ids cannot contain ":" in BullMQ
      attempts: 3,
      backoff: { type: "exponential", delay: 60_000 },
      // keep finished jobs for a week: a late redelivery is still recognised as a duplicate
      removeOnComplete: { age: 7 * 24 * 3600 },
      removeOnFail: { age: 7 * 24 * 3600 },
    },
  );
}

async function hasMealPlan(userId) {
  return !!(await MealPlan.exists({ userId: userId }));
}

async function generateFirstMealPlan(userId) {
  // second line of defence, for example after the job record has expired
  if (await hasMealPlan(userId)) return "skipped: user already has a plan";
  return generateMealPlan(userId);
}

function startFirstPlanWorker() {
  const worker = new Worker(
    QUEUE,
    (job) => generateFirstMealPlan(job.data.userId),
    {
      connection,
      concurrency: 1, // Ollama is the bottleneck: one generation at a time
      lockDuration: 5 * 60 * 1000, // a long Ollama run must not look like a stalled job
    },
  );
  worker.on("failed", (job, err) =>
    console.error(
      `[first-plan] ${job?.id} failed (attempt ${job?.attemptsMade}):`,
      err.message,
    ),
  );
  return worker;
}

module.exports = { enqueueFirstMealPlan, startFirstPlanWorker };
