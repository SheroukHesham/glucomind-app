const express = require("express");
const mongoose = require("mongoose");

const { MealPlan } = require("./models/mealPlan");
const { getUserById } = require("./meal/generator");
const {
  mealQueue,
  enqueueMealNow,
  scheduleMaintenance,
  reconcileMealSchedules,
} = require("./meal/queue");
const { startMealWorker } = require("./meal/worker");
const {
  startUserSettingsSync,
  stopUserSettingsSync,
} = require("./kafka/userSettingsConsumer");
const { startRegistrationConsumer } = require("./kafka/consumers");
const { startFirstPlanWorker } = require("./meal/firstPlanQueue");

const app = express();
app.use(express.json());
const PORT = 3004;

app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));

// Get the meal plan request from frontend
app.get("/recommendations/:id", async (req, res) => {
  const userId = req.params.id;
  // Get the user data through ID from the user service
  const user = await getUserById(userId);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }

  // get the user's meal plan for today (last generated meal plan) from database
  try {
    const latestMealPlan = await MealPlan.findOne({ userId })
      .sort({ createdAt: -1 })
      .exec();

    if (!latestMealPlan) {
      return res.json({ day_plan: {} });
    }

    res.json(latestMealPlan);
  } catch (err) {
    console.error("Error fetching latest meal plan:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

// endpoint to generate meal plans on request: queued, so the LLM is never overloaded
app.post("/recommend/:id", async (req, res) => {
  const userId = req.params.id;
  const user = await getUserById(userId);
  if (!user) {
    return res.status(404).json({ error: "User not found" });
  }
  try {
    await enqueueMealNow(userId);
    res.json({ success: true, message: "Meal plan generation started" });
  } catch (err) {
    console.error("Failed to queue meal plan generation:", err);
    res
      .status(503)
      .json({ error: "Could not queue meal plan generation, retry" });
  }
});

//TODO: move to recommender service
// get liked meals
app.get("/liked-meals/:id", async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select("likedMeals");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ likedMeals: user.likedMeals });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});
// add a liked meal
app.post("/liked-meals/:id/add", async (req, res) => {
  const { mealName } = req.body;
  if (!mealName)
    return res.status(400).json({ message: "mealName is required" });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (!user.likedRecipes.includes(mealName)) {
      user.likedRecipes.push(mealName);
      await user.save();
    }
    res.json({ likedMeals: user.likedRecipes });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});
// remove a liked meal
app.post("/liked-meals/:id/remove", async (req, res) => {
  const { mealName } = req.body;
  if (!mealName)
    return res.status(400).json({ message: "mealName is required" });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.likedRecipes = user.likedRecipes.filter((name) => name !== mealName);
    await user.save();

    res.json({ likedMeals: user.likedRecipes });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});
//  add a disliked meal
app.post("/disliked-meals/:id/add", async (req, res) => {
  const { mealName } = req.body;
  if (!mealName)
    return res.status(400).json({ message: "mealName is required" });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (!user.dislikedRecipes.includes(mealName)) {
      user.dislikedRecipes.push(mealName);
      await user.save();
    }
    res.json({ likedMeals: user.dislikedRecipes });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});
// remove a disliked meal
app.post("/disliked-meals/:id/remove", async (req, res) => {
  const { mealName } = req.body;
  if (!mealName)
    return res.status(400).json({ message: "mealName is required" });

  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.dislikedRecipes = user.dislikedRecipes.filter(
      (name) => name !== mealName,
    );
    await user.save();

    res.json({ likedMeals: user.dislikedRecipes });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// TODO: recommendations can be meal plans or can be done for specific meals
// user can choose whether they want breakfast, lunch, dinner or snack recommendations
// the previously consumed meals and their calories of the day are sent to recommender to be taken into account
// the total calories of the user are sent with the dietary restrictions, the liked and disliked meals
// the current blood glucose level and the trend are sent to the recommender service

async function main() {
  // Redis side: the worker generates plans (one at a time), the nightly job keeps Redis in sync with MongoDB
  await scheduleMaintenance();
  const worker = startMealWorker();
  reconcileMealSchedules()
    .then((stats) => console.log("[meal] startup reconcile:", stats))
    .catch((err) => console.error("[meal] startup reconcile failed:", err));

  // Kafka side: gives each user's timezone, so plans are generated at 3:00 AM local time
  startUserSettingsSync().catch((err) =>
    console.error("[kafka] user-settings sync failed to start:", err),
  );

  const server = app.listen(PORT, () =>
    console.log("Recommender Service Running on Port " + PORT),
  );

  startRegistrationConsumer().catch((err) => {
    console.error("registration consumer failed to start:", err);
    process.exit(1);
  });

  startFirstPlanWorker();

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    await Promise.allSettled([
      worker.close(), // waits for the running generation to finish
      mealQueue.close(),
      stopUserSettingsSync(),
      mongoose.disconnect(),
    ]);
    process.exit(0);
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

main().catch((err) => {
  console.error("Recommender service failed to start:", err);
  process.exit(1);
});
