export function hubScenarioUrl(value) {
  const match = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/.exec(String(value || "").trim());
  return match ? `https://app.crowdsec.net/hub/author/${match[1]}/scenarios/${match[2]}` : null;
}
