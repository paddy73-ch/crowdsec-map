import express from "express";
import { isAuthEnabled } from "./auth.js";
import { config } from "./config.js";
import { DEFAULT_SHORTCUTS, MAX_SHORTCUTS, MAX_TOKENS, READ_TOOLS, WRITE_TOOLS, createToken, getReadSettings, getShortcuts, getWriteSettings, isMcpEnabled, listTokens, readAudit, revokeToken, setMcpEnabled, setReadSettings, setShortcuts, setWriteSettings } from "./mcpStore.js";
import { mcpRoute } from "./mcp.js";
import { demoMcpStatus } from "./demoData.js";
import { SETTING_GROUPS, SETTING_DEFS, listRuntimeSettings, resetRuntimeSettings } from "./runtimeSettings.js";

// The groups of settings with their own switch, and which setting belongs to which.
function settingGroupList() {
  return Object.entries(SETTING_GROUPS).map(([id, group]) => ({ id, ...group, keys: Object.keys(SETTING_DEFS).filter((key) => SETTING_DEFS[key].group === id) }));
}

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

// Demo mode: AI access shows example data only. No endpoint changes anything and /mcp stays closed.
mcpRouter.use(["/mcp", "/api/mcp"], (request, response, next) => {
  if (!config.demoMode) return next();
  if (request.baseUrl === "/api/mcp" && request.method === "GET" && request.path === "/status") return next();
  response.status(403).json({ error: "Not available in the demo. AI access shows example data only." });
});

mcpRouter.all("/mcp", json, (request, response, next) => {
  mcpRoute(request, response).catch(next);
});

mcpRouter.get("/api/mcp/status", route(async (_request, response) => {
  if (config.demoMode) {
    response.json(demoMcpStatus(WRITE_TOOLS, settingGroupList(), READ_TOOLS, Date.now(), DEFAULT_SHORTCUTS));
    return;
  }
  response.json({
    enabled: await isMcpEnabled(),
    loginMissing: !isAuthEnabled(),
    demoMode: config.demoMode,
    maxTokens: MAX_TOKENS,
    write: await getWriteSettings(),
    writeTools: WRITE_TOOLS,
    read: await getReadSettings(),
    readTools: READ_TOOLS,
    shortcuts: await getShortcuts(),
    defaultShortcuts: DEFAULT_SHORTCUTS,
    maxShortcuts: MAX_SHORTCUTS,
    settingGroups: settingGroupList(),
    actionsEnabled: config.actionsEnabled && !config.demoMode,
    oauthEnabled: config.mcpOauth && isAuthEnabled(),
    crowdsecContainer: Boolean(config.crowdsecContainer),
    settings: listRuntimeSettings(),
    tokens: await listTokens(),
    audit: await readAudit(50)
  });
}));

mcpRouter.post("/api/mcp/enabled", json, route(async (request, response) => {
  requireActionHeader(request);
  if (request.body?.enabled) requireLogin();
  response.json({ ok: true, enabled: await setMcpEnabled(request.body?.enabled === true) });
}));

// Turning anything on needs the login; turning things off does not.
mcpRouter.post("/api/mcp/write", json, route(async (request, response) => {
  requireActionHeader(request);
  const body = request.body || {};
  if (body.enabled === true || [...Object.values(body.tools || {}), ...Object.values(body.settingGroups || {})].some((value) => value === true)) requireLogin();
  response.json({ ok: true, write: await setWriteSettings({ enabled: body.enabled, tools: body.tools, settingGroups: body.settingGroups }) });
}));

// Back to the env value. Only removes what an AI changed.
mcpRouter.post("/api/mcp/settings/reset", json, route(async (request, response) => {
  requireActionHeader(request);
  response.json({ ok: true, settings: await resetRuntimeSettings(request.body?.key) });
}));

// Switching a read function off needs no login, back on does (like every switch).
mcpRouter.post("/api/mcp/read", json, route(async (request, response) => {
  requireActionHeader(request);
  const tools = request.body?.tools || {};
  if (Object.values(tools).some((value) => value === true)) requireLogin();
  response.json({ ok: true, read: await setReadSettings({ tools }) });
}));

// Shortcuts steer what an AI is asked to do, so saving them needs the login. They add no rights.
mcpRouter.post("/api/mcp/shortcuts", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLogin();
  response.json({ ok: true, shortcuts: await setShortcuts(request.body?.shortcuts) });
}));

mcpRouter.post("/api/mcp/tokens", json, route(async (request, response) => {
  requireActionHeader(request);
  requireLogin();
  response.json({ ok: true, ...(await createToken(request.body?.name, request.body?.level === "actions" ? "actions" : "read")) });
}));

mcpRouter.delete("/api/mcp/tokens/:id", route(async (request, response) => {
  requireActionHeader(request);
  await revokeToken(request.params.id);
  response.json({ ok: true });
}));
