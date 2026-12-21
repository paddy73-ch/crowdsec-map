const AUTHOR_NAME = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/;
// The server strips the "crowdsecurity/" prefix, so a bare hyphenated lowercase name such as "ssh-bf" is a crowdsecurity scenario.
const BARE_NAME = /^[a-z0-9]+(?:-[a-z0-9_.]+)+$/;

export function hubScenarioUrl(value) {
  const text = String(value || "").trim();
  const match = AUTHOR_NAME.exec(text);
  if (match) return `https://app.crowdsec.net/hub/author/${match[1]}/scenarios/${match[2]}`;
  return BARE_NAME.test(text) ? `https://app.crowdsec.net/hub/author/crowdsecurity/scenarios/${text}` : null;
}
