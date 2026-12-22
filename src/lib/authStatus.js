// Who is logged in and what they may do (GET /api/auth/status). Kept apart from
// actionFetch.js so the main bundle does not pull in the passkey library.
export async function loadAuthStatus() {
  const response = await fetch("/api/auth/status");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
