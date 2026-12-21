import express from "express";
import { isAuthEnabled } from "./auth.js";
import { buildBackup, cleanLocalSettings, restoreServerBackup } from "./backup.js";
import { config } from "./config.js";

// Settings > Backup. Both calls are POST, so with AUTH_SCOPE=actions they need the login too:
// the file contains token hashes and must not be readable by everyone on the network.
export const backupRouter = express.Router();
const json = express.json({ limit: "2mb" });

function guard(request) {
  if (request.get("x-crowdsec-map-action") !== "1") throw Object.assign(new Error("Missing action header"), { status: 403 });
  if (!isAuthEnabled()) throw Object.assign(new Error("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. Backup and restore need a login."), { status: 400 });
  if (config.demoMode) throw Object.assign(new Error("Not available in demo mode"), { status: 403 });
}

backupRouter.post("/api/backup/export", json, async (request, response) => {
  try {
    guard(request);
    response.json({ ...(await buildBackup()), settings: cleanLocalSettings(request.body?.settings) });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});

backupRouter.post("/api/backup/import", json, async (request, response) => {
  try {
    guard(request);
    const { file, allowlists } = request.body || {};
    const result = await restoreServerBackup(file, { allowlists: allowlists !== false });
    response.json({ ok: true, ...result, settings: cleanLocalSettings(file?.settings) });
  } catch (error) {
    response.status(error.status || 500).json({ error: error.message });
  }
});
