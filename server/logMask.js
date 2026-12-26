// Hides secrets in log lines before they are shown in the app (IP investigation, log viewer):
// webhook ids, share links, OAuth codes, tokens and passwords in URLs (also URL-encoded), Authorization headers, Telegram bot tokens.
const MASK = "***";

// "/" and "?" "&" ";" "=" "#" may also appear URL-encoded (%2F, %3F, %26, %3B, %3D, %23) in logs.
const SLASH = "(?:\\/|%2F)";
const SEG = "(?:(?!%2F|%3F|%26|%23)[^\\s/?\"'&#])";
const PARAM_START = "(?:[?&;]|%3F|%26|%3B)";
// Parameter names: anything that contains one of these words (reset_token, csrf_token, X-Amz-Signature, ...) or is exactly one of the short names.
const PARAM_NAME =
  "(?:[\\w.\\-\\[\\]]*(?:token|secret|passw(?:or)?d|pwd|api_?key|signature|credential|auth_?sig|assertion|jwt|session)[\\w.\\-\\[\\]]*" +
  "|key|code|state|auth|sig|sid|otp|nonce|ticket|passphrase|csrf|xsrf|code_verifier|saml_?request|saml_?response)";

const RULES = [
  // /api/webhook/<id>, /hook/..., /webhooks/<id>, n8n /webhook-test/<id>, /webhook-waiting/<id>, /form/<id>, /form-test/<id>
  [new RegExp(`(${SLASH}(?:api${SLASH})?(?:webhooks?(?:-test|-waiting|_id)?|form(?:-test|-waiting)?)${SLASH})${SEG}+`, "gi"), `$1${MASK}`],
  // Share links with the secret in the path: /share/<key>, /s/<token> (Immich, Nextcloud, ...), /shared/<token>, /invite/<token>
  [new RegExp(`(${SLASH}(?:shares?|shared|invite|invitation|reset-password|password-reset)${SLASH})${SEG}{6,}`, "gi"), `$1${MASK}`],
  [new RegExp(`(${SLASH}s${SLASH})${SEG}{10,}`, "gi"), `$1${MASK}`],
  // ?token=..., &api_key=..., ;password=..., ?code=..., ?state=..., ?authSig=... (also URL-encoded: %3Ftoken%3D...)
  [new RegExp(`(${PARAM_START}${PARAM_NAME}(?:=|%3D))(?:(?!%26|%23|%3B)[^\\s&"'#;])+`, "gi"), `$1${MASK}`],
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
