// Hides secrets in log lines before they are shown in the app (IP investigation, log viewer):
// webhook ids, tokens and passwords in URLs, Authorization headers, Telegram bot tokens.
const MASK = "***";

const RULES = [
  // /api/webhook/<id>, /hook/..., /webhooks/<id> (Home Assistant, Slack, Discord, Gotify, ...)
  [/(\/(?:api\/)?webhooks?(?:_id)?\/)[^\s/?"'&#]+/gi, `$1${MASK}`],
  // ?token=..., &api_key=..., ;password=...
  [/([?&;](?:access_?token|refresh_?token|token|api_?key|apikey|key|secret|client_?secret|password|passwd|pwd|auth|signature|sig)=)[^\s&"'#;]+/gi, `$1${MASK}`],
  // Authorization: Bearer abc / Basic abc / "authorization":"..."
  [/(\bauthorization["']?\s*[:=]\s*["']?(?:bearer|basic|token)?\s*)[^\s"',;]+/gi, `$1${MASK}`],
  [/(\b(?:bearer|basic)\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${MASK}`],
  // Custom token headers: X-Auth-Token, X-Api-Key, X-Gotify-Key
  [/(\bx-(?:auth-token|api-key|gotify-key|access-token)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, `$1${MASK}`],
  // Telegram: /bot123456:ABC-def/sendMessage
  [/(\/bot\d+:)[A-Za-z0-9_-]+/g, `$1${MASK}`]
];

export function maskSecrets(text) {
  let result = String(text ?? "");
  for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement);
  return result;
}
