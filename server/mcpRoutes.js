import express from "express";
import { isAuthEnabled } from "./auth.js";
import { config } from "./config.js";
import { MAX_TOKENS, createToken, isMcpEnabled, listTokens, readAudit, revokeToken, setMcpEnabled } from "./mcpStore.js";
import { mcpRoute } from "./mcp.js";

// POST /mcp for AI clients, and the settings API behind Settings > AI access (MCP).
export const mcpRouter = express.Router();
const json = express.json({ limit: "20kb" });

function requireActionHeader(request) {
  if (request.get("x-crowdsec-map-action") !== "1") throw Object.assign(new Error("Missing action header"), { status: 403 });
}

// Tokens give read access to the whole dashboard, so changing them needs a login.
function requireLogin() {
  if (!isAuthEnabled()) {
    throw Object.assign(new Error("Set AUTH_USER/AUTH_PASSWORD or AUTH_TOKEN first. AI access is only available with a login."), { status: 400 });
  }
}

function route(handler) {
  return async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      response.status(error.status || 500).json({ error: error.message });
    }
  };
}

mcpRouter.all("/mcp", json, (request, response, next) => {
  mcpRoute(request, response).catch(next);
});

mcpRouter.get("/api/mcp/status", route(async (_request, response) => {
  response.json({
    enabled: await isMcpEnabled(),
    loginMissing: !isAuthEnabled(),
    demoMode: config.demoMode,
    maxTokens: MAX_TOKENS,
    tokens: await listTokens(),
    audit: await readAudit(50)
  });
}));

mcpRouter.post("/api/mcp/enabled", json, route(async (request, response) => {
  requireActionHeader(request);
  if (request.body?.enabled) requireLogin();
  response.json({ ok: true, enabled: await setMcpEnabled(request.body?.enabled === true) });
}));

mcpRouter.post("/api/mcp/tokens", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLogin();
  response.json({ ok: true, ...(await createToken(request.body?.name, "read")) });
}));

mcpRouter.delete("/api/mcp/tokens/:id", route(async (request, response) => {
  requireActionHeader(request);
  await revokeToken(request.params.id);
  response.json({ ok: true });
}));
