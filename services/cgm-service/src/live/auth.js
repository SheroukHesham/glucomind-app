const { getAuth } = require("../firebase");

/**
 * Verifies a Firebase ID token (or, during the transition, a legacy user-service JWT).
 * @param {unknown} token
 * @returns {Promise<{ userId: string, expiresAtMs: number } | null>}
 */
async function verifyAccessToken(token) {
  if (typeof token !== "string" || token === "") return null;

  try {
    const decoded = await getAuth().verifyIdToken(token);
    return { userId: decoded.uid, expiresAtMs: decoded.exp * 1000 };
  } catch (error) {
    console.error("[WS AUTH] token rejected:", {
      code: error.code ?? error.name, // e.g. auth/id-token-expired, auth/argument-error
      message: error.message,
      serverTime: new Date().toISOString(),
    });
    return null;
  }
}

module.exports = { verifyAccessToken };
