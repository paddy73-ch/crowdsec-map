import { hubScenarioUrl } from "../lib/hub.js";
import { t } from "../i18n/index.js";

// Links "author/scenario-name" to its CrowdSec Hub page; other values (blocklists, CAPI) stay plain text.
export function ScenarioLink({ value, children }) {
  const url = hubScenarioUrl(value);
  const label = children ?? (value || "unknown");
  if (!url) return label;
  return <a className="scenarioLink" href={url} target="_blank" rel="noopener noreferrer" title={t("Open {value} on the CrowdSec Hub", { value })} onClick={(event) => event.stopPropagation()}>{label}</a>;
}
