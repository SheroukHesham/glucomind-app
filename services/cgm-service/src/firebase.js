const { cert, getApps, initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const fs = require("node:fs");

if (getApps().length === 0) {
  const serviceAccount = JSON.parse(
    fs.readFileSync("/run/secrets/firebase-key", "utf8"),
  );
  initializeApp({ credential: cert(serviceAccount) });
}

module.exports = { getAuth };
