import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import { config } from "../server/config.js";
import { buildMessages, haMqttActive, latestOwnBan, publishHaSensors } from "../server/haMqtt.js";
import { mqttPublish } from "../server/mqttPublish.js";

async function withConfig(values, run) {
  const saved = { ...config };
  Object.assign(config, values);
  try { await run(); } finally { Object.assign(config, saved); }
}

const bans = [
  { ip: "1.1.1.1", origin: "crowdsec", createdAt: "2026-12-23T10:00:00Z", country: "CN", scenario: "ssh-bf" },
  { ip: "2.2.2.2", origin: "crowdsec", createdAt: "2026-12-23T11:00:00Z", country: "US", scenario: "http-probing" },
  { ip: "3.3.3.3", origin: "CAPI", createdAt: "2026-12-23T12:00:00Z" }
];

test("only active with the switch, a broker and no demo mode", async () => {
  await withConfig({ haMqttEnabled: true, banNotifyMqttUrl: "", demoMode: false }, () => assert.equal(haMqttActive(), false));
  await withConfig({ haMqttEnabled: false, banNotifyMqttUrl: "mqtt://b", demoMode: false }, () => assert.equal(haMqttActive(), false));
  await withConfig({ haMqttEnabled: true, banNotifyMqttUrl: "mqtt://b", demoMode: true }, () => assert.equal(haMqttActive(), false));
  await withConfig({ haMqttEnabled: true, banNotifyMqttUrl: "mqtt://b", demoMode: false }, () => assert.equal(haMqttActive(), true));
});

test("last ban is the newest ban of an own origin", async () => {
  await withConfig({ banNotifyOrigins: ["crowdsec"] }, () => assert.equal(latestOwnBan(bans).ban.ip, "2.2.2.2"));
  assert.equal(latestOwnBan([]), null);
});

test("messages hold discovery configs and the state", async () => {
  await withConfig({ banNotifyOrigins: ["crowdsec"], haMqttBaseTopic: "crowdsec-map", haMqttDiscoveryPrefix: "homeassistant", haMqttIntervalSeconds: 60 }, () => {
    const messages = buildMessages({ alerts: [{}, {}], activeBans: bans, lapiUp: true, problems: [{ name: "fw" }] }, "1.2.3");
    const configs = messages.filter((item) => item.topic.endsWith("/config"));
    assert.equal(configs.length, 6);
    assert.ok(configs.every((item) => item.retain && item.topic.startsWith("homeassistant/")));
    const lastBan = JSON.parse(configs.find((item) => item.topic.includes("last_ban/")).payload);
    assert.equal(lastBan.device_class, "timestamp");
    assert.equal(lastBan.expire_after, 180);
    const state = JSON.parse(messages.find((item) => item.topic === "crowdsec-map/state").payload);
    assert.deepEqual([state.active_bans, state.alerts, state.crowdsec, state.last_ban_ip, state.bouncers_problem, state.bouncers_problem_names], [3, 2, "ON", "2.2.2.2", "ON", "fw"]);
    const attributes = JSON.parse(messages.find((item) => item.topic === "crowdsec-map/last_ban_attributes").payload);
    assert.equal(attributes.country, "US");
  });
});

test("without bouncer data there is no bouncer sensor, and a down LAPI reads OFF", async () => {
  await withConfig({ banNotifyOrigins: ["crowdsec"], haMqttBaseTopic: "crowdsec-map", haMqttDiscoveryPrefix: "homeassistant", haMqttIntervalSeconds: 60 }, () => {
    const messages = buildMessages({ alerts: [], activeBans: [], lapiUp: false }, "");
    assert.equal(messages.filter((item) => item.topic.endsWith("/config")).length, 5);
    const state = JSON.parse(messages.at(-1).payload);
    assert.deepEqual([state.crowdsec, state.last_ban, state.last_ban_ip, "bouncers_problem" in state], ["OFF", null, "none", false]);
  });
});

test("publishHaSensors sends everything over one connection to a fake broker", async () => {
  const connects = [];
  const publishes = [];
  const server = net.createServer((socket) => {
    connects.push(1);
    let stage = 0;
    socket.on("data", (data) => {
      if (stage === 0) { stage = 1; socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00])); return; }
      // count PUBLISH packets (header 0x31/0x32/0x33) and acknowledge each with its id
      let offset = 0;
      while (offset < data.length && (data[offset] >> 4) === 3) {
        let length = 0; let multiplier = 1; let index = offset + 1; let digit;
        do { digit = data[index++]; length += (digit & 127) * multiplier; multiplier *= 128; } while (digit & 128);
        const topicLength = data.readUInt16BE(index);
        const id = data.readUInt16BE(index + 2 + topicLength);
        publishes.push(data.subarray(index + 2, index + 2 + topicLength).toString());
        socket.write(Buffer.from([0x40, 0x02, id >> 8, id & 255]));
        offset = index + length;
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await withConfig({ haMqttEnabled: true, demoMode: false, banNotifyMqttUrl: `mqtt://127.0.0.1:${port}`, banNotifyOrigins: ["crowdsec"], haMqttBaseTopic: "crowdsec-map", haMqttDiscoveryPrefix: "homeassistant", haMqttIntervalSeconds: 60 }, async () => {
      const sent = await publishHaSensors({
        readData: async () => ({ alerts: [], activeBans: bans }),
        checkLapi: async () => ({ up: true }),
        readBouncers: async () => ({ available: false })
      });
      assert.equal(sent.length, 7);
    });
    assert.equal(connects.length, 1);
    assert.equal(publishes.length, 7);
    assert.ok(publishes.includes("crowdsec-map/state"));
  } finally {
    server.close();
  }
});

test("mqttPublish with an empty message list just logs in and leaves", async () => {
  const server = net.createServer((socket) => socket.on("data", () => socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]))));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await mqttPublish({ url: `mqtt://127.0.0.1:${server.address().port}`, messages: [] });
  } finally {
    server.close();
  }
});
