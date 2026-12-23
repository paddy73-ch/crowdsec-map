import { config } from "./config.js";
import { mqttPublish } from "./mqttPublish.js";
import { lapiAnswers, problemBouncers } from "./outageNotify.js";
import { readBouncers } from "./bouncers.js";

// Home Assistant sensors through MQTT Discovery. Off until HA_MQTT_ENABLED=true and a broker is set
// (BAN_NOTIFY_MQTT_URL, the same one the MQTT notifications use). Every cycle the app publishes the
// discovery config (retained, so Home Assistant creates the entities by itself) and the current values
// (retained) over one connection. expire_after marks the sensors unavailable when the app stops.

export const HA_MQTT_MIN_INTERVAL_SECONDS = 15;

export const haMqttActive = () => Boolean(config.haMqttEnabled) && Boolean(config.banNotifyMqttUrl) && !config.demoMode;

const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "crowdsec_map";

export function haMqttTopics() {
  const base = String(config.haMqttBaseTopic).replace(/\/+$/, "");
  const prefix = String(config.haMqttDiscoveryPrefix).replace(/\/+$/, "");
  return { base, prefix, state: `${base}/state`, lastBan: `${base}/last_ban_attributes` };
}

// The newest ban of an origin that counts as "own" (BAN_NOTIFY_ORIGINS, default crowdsec), not the lists CrowdSec downloads.
export function latestOwnBan(activeBans = []) {
  const origins = new Set((config.banNotifyOrigins || []).map((item) => String(item).toLowerCase()));
  let best = null;
  for (const ban of activeBans) {
    if (origins.size && !origins.has(String(ban.origin || "").toLowerCase())) continue;
    const time = Date.parse(ban.createdAt || "");
    if (!Number.isFinite(time)) continue;
    if (!best || time > best.time) best = { time, ban };
  }
  return best;
}

export function buildStatePayload({ alerts = [], activeBans = [], lapiUp, problems }) {
  const last = latestOwnBan(activeBans);
  const state = {
    active_bans: activeBans.length,
    alerts: alerts.length,
    crowdsec: lapiUp ? "ON" : "OFF",
    last_ban: last ? new Date(last.time).toISOString() : null,
    last_ban_ip: last ? last.ban.ip || "unknown" : "none"
  };
  if (Array.isArray(problems)) {
    state.bouncers_problem = problems.length ? "ON" : "OFF";
    state.bouncers_problem_names = problems.map((item) => item.name).join(", ");
  }
  const attributes = last ? { ip: last.ban.ip || "", country: last.ban.country || "", scenario: last.ban.scenario || "", origin: last.ban.origin || "", until: last.ban.until || "" } : {};
  return { state, attributes };
}

export function buildDiscovery({ withBouncers, version = "" }) {
  const { base, prefix, state, lastBan } = haMqttTopics();
  const id = slug(base);
  const expire = Math.max(HA_MQTT_MIN_INTERVAL_SECONDS, config.haMqttIntervalSeconds) * 3;
  const device = { identifiers: [id], name: "CrowdSec Map", manufacturer: "CrowdSec Map", model: "CrowdSec Map", ...(version ? { sw_version: version } : {}) };
  const common = (key, name, extra) => ({
    name, unique_id: `${id}_${key}`, object_id: `${id}_${key}`, state_topic: state, expire_after: expire, device, ...extra
  });
  const entries = [
    [`${prefix}/sensor/${id}/active_bans/config`, common("active_bans", "Active bans", { value_template: "{{ value_json.active_bans }}", state_class: "measurement", icon: "mdi:shield-lock" })],
    [`${prefix}/sensor/${id}/alerts/config`, common("alerts", "Alerts", { value_template: "{{ value_json.alerts }}", state_class: "measurement", icon: "mdi:alert" })],
    [`${prefix}/sensor/${id}/last_ban/config`, common("last_ban", "Last ban", { value_template: "{{ value_json.last_ban }}", device_class: "timestamp", json_attributes_topic: lastBan, icon: "mdi:gavel" })],
    [`${prefix}/sensor/${id}/last_ban_ip/config`, common("last_ban_ip", "Last banned IP", { value_template: "{{ value_json.last_ban_ip }}", icon: "mdi:ip-network" })],
    [`${prefix}/binary_sensor/${id}/crowdsec/config`, common("crowdsec", "CrowdSec", { value_template: "{{ value_json.crowdsec }}", device_class: "connectivity", payload_on: "ON", payload_off: "OFF" })]
  ];
  if (withBouncers) {
    entries.push([`${prefix}/binary_sensor/${id}/bouncers_problem/config`, common("bouncers_problem", "Bouncer problem", {
      value_template: "{{ value_json.bouncers_problem }}", device_class: "problem", payload_on: "ON", payload_off: "OFF",
      json_attributes_topic: state, json_attributes_template: "{{ {'bouncers': value_json.bouncers_problem_names} | tojson }}"
    })]);
  }
  return entries.map(([topic, payload]) => ({ topic, payload: JSON.stringify(payload), retain: true }));
}

export function buildMessages(data, version) {
  const { state, attributes } = buildStatePayload(data);
  const { state: stateTopic, lastBan } = haMqttTopics();
  return [
    ...buildDiscovery({ withBouncers: "bouncers_problem" in state, version }),
    { topic: lastBan, payload: JSON.stringify(attributes), retain: true },
    { topic: stateTopic, payload: JSON.stringify(state), retain: true }
  ];
}

// One cycle. deps are for tests: readData() -> { alerts, activeBans }, publish, checkLapi, readBouncers.
export async function publishHaSensors(deps = {}) {
  if (!haMqttActive()) return null;
  const data = await deps.readData();
  const lapi = await (deps.checkLapi || lapiAnswers)();
  let problems;
  if (lapi.up) {
    const result = await (deps.readBouncers || readBouncers)();
    problems = problemBouncers(result) || undefined;
  }
  const messages = buildMessages({ alerts: data.alerts, activeBans: data.activeBans, lapiUp: lapi.up, problems }, deps.version);
  await (deps.publish || mqttPublish)({ url: config.banNotifyMqttUrl, user: config.banNotifyMqttUser, password: config.banNotifyMqttPassword, messages });
  return messages;
}

let timer = null;

export function startHaMqtt({ readData, version }) {
  if (timer || !haMqttActive()) return;
  let failed = false;
  const run = async () => {
    try {
      await publishHaSensors({ readData, version });
      failed = false;
    } catch (error) {
      if (!failed) console.error(`Home Assistant MQTT publish failed: ${error.message}`);
      failed = true;
    }
  };
  run();
  timer = setInterval(run, Math.max(HA_MQTT_MIN_INTERVAL_SECONDS, config.haMqttIntervalSeconds) * 1000);
  timer.unref?.();
}

export function stopHaMqtt() {
  if (timer) clearInterval(timer);
  timer = null;
}
