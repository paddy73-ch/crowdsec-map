import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Version of the running app, read once from package.json.
export const appVersion = readAppVersion();
export const userAgent = appVersion ? `crowdsec-map/v${appVersion}` : "crowdsec-map";

function readAppVersion() {
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    return JSON.parse(readFileSync(file, "utf8")).version || "";
  } catch {
    return "";
  }
}
