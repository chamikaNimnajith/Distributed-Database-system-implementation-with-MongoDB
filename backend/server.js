const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const itemsRouter = require("./routes/items");

const app = express();
const PORT = process.env.PORT || 5000;

const MONGO_URI =
  process.env.MONGO_URI ||
  "mongodb://node01:27017,node02:27017,node03:27017/merncrud?replicaSet=mongoSet";

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    mongoConnectionState: mongoose.connection.readyState, // 1 = connected
  });
});

app.use("/api/items", itemsRouter);

async function connectWithRetry() {
  const maxRetries = 20;
  let attempt = 0;

  while (attempt < maxRetries) {
    try {
      await mongoose.connect(MONGO_URI, {
        // Let the driver wait out a primary election instead of erroring
        // immediately. An election normally resolves within ~10-12s, so we
        // give it a bit more than that before giving up on a request.
        serverSelectionTimeoutMS: 15000,
        // Check node health more frequently so the driver notices a new
        // PRIMARY as soon as possible after an election completes.
        heartbeatFrequencyMS: 2000,
        // Reads fall back to a SECONDARY if there's currently no PRIMARY
        // (e.g. mid-election), instead of failing outright. Writes still
        // require a PRIMARY, so they'll still fail/queue during that window,
        // but at least the app keeps showing data.
        readPreference: "primaryPreferred",
      });
      console.log("Connected to MongoDB replica set:", MONGO_URI);
      return;
    } catch (err) {
      attempt += 1;
      console.log(
        `MongoDB connection attempt ${attempt}/${maxRetries} failed: ${err.message}`
      );
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  console.error("Could not connect to MongoDB after multiple retries. Exiting.");
  process.exit(1);
}

connectWithRetry().then(() => {
  app.listen(PORT, () => {
    console.log(`Backend API listening on port ${PORT}`);
  });
});
