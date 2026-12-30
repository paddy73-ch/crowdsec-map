import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import { config } from "../server/config.js";
import { checkChannels, configuredChannels, deliver, sendMessage, smtpOptions, splitNtfyUrl } from "../server/notifyChannels.js";
import { mqttPublish, parseMqttUrl } from "../server/mqttPublish.js";

const EMPTY = {
  banNotifyWebhookUrl: "", banNotifyGotifyUrl: "", banNotifyGotifyToken: "", banNotifyNtfyUrl: "", banNotifyNtfyToken: "",
  banNotifyAppriseUrl: "", banNotifyAppriseTag: "", banNotifyMqttUrl: "", banNotifyMqttUser: "", banNotifyMqttPassword: "",
  banNotifyMqttTopic: "crowdsec-map/events", banNotifySmtpHost: "", banNotifySmtpPort: 587, banNotifySmtpSecure: undefined,
  banNotifySmtpUser: "", banNotifySmtpPassword: "", banNotifyEmailFrom: "", banNotifyEmailTo: []
};

async function withConfig(values, run) {
  const saved = { ...config };
  const original = globalThis.fetch;
  Object.assign(config, EMPTY, values);
  try {
    await run();
  } finally {
    globalThis.fetch = original;
    Object.assign(config, saved);
  }
}

const message = { event: "ban", payload: { event: "ban", ip: "1.2.3.4" }, title: "New CrowdSec ban: 1.2.3.4", message: "IP: 1.2.3.4", priority: 5, click: "https://map.example/#/ban/1.2.3.4" };

test("channels count as configured only with all their settings", async () => {
  await withConfig({ banNotifyGotifyUrl: "http://g", banNotifySmtpHost: "smtp.example" }, () => {
    assert.deepEqual(configuredChannels(), []);
  });
  await withConfig({ banNotifyNtfyUrl: "https://ntfy.sh/t", banNotifyAppriseUrl: "http://a/notify/k", banNotifyMqttUrl: "mqtt://b", banNotifySmtpHost: "s", banNotifyEmailTo: ["a@b.c"] }, () => {
    assert.deepEqual(configuredChannels().map((channel) => channel.name), ["ntfy", "apprise", "mqtt", "email"]);
  });
});

test("ntfy URL is split into server and topic", () => {
  assert.deepEqual(splitNtfyUrl("https://ntfy.sh/crowdsec"), { base: "https://ntfy.sh", topic: "crowdsec" });
  assert.deepEqual(splitNtfyUrl("http://host:8080/ntfy/alerts"), { base: "http://host:8080/ntfy", topic: "alerts" });
  assert.throws(() => splitNtfyUrl("https://ntfy.sh/"), /topic/);
});

test("ntfy and Apprise get title, text, priority and link", async () => {
  await withConfig({ banNotifyNtfyUrl: "https://ntfy.example/sec", banNotifyNtfyToken: "tk_1", banNotifyAppriseUrl: "http://apprise:8000/notify/crowdsec", banNotifyAppriseTag: "ops" }, async () => {
    const calls = [];
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; };
    const results = await sendMessage({ ...message, priority: 8 });
    assert.deepEqual(results, [{ channel: "ntfy", ok: true }, { channel: "apprise", ok: true }]);
    assert.equal(calls[0].url, "https://ntfy.example");
    assert.equal(calls[0].init.headers.Authorization, "Bearer tk_1");
    assert.equal(calls[0].body.topic, "sec");
    assert.equal(calls[0].body.priority, 4);
    assert.equal(calls[0].body.click, message.click);
    assert.equal(calls[1].url, "http://apprise:8000/notify/crowdsec");
    assert.equal(calls[1].body.title, message.title);
    assert.equal(calls[1].body.type, "warning");
    assert.equal(calls[1].body.tag, "ops");
    assert.ok(calls[1].body.body.includes(message.click));
  });
});

test("email goes to every recipient through the SMTP settings", async () => {
  await withConfig({ banNotifySmtpHost: "smtp.example", banNotifySmtpPort: 465, banNotifySmtpUser: "u", banNotifySmtpPassword: "p", banNotifyEmailFrom: "map@example.org", banNotifyEmailTo: ["a@example.org", "b@example.org"] }, async () => {
    assert.equal(smtpOptions().secure, true);
    assert.equal(smtpOptions().requireTLS, undefined);
    assert.deepEqual(smtpOptions().auth, { user: "u", pass: "p" });
    const sent = [];
    let closed = false;
    const createTransport = (options) => ({ options, sendMail: async (mail) => { sent.push(mail); }, close: () => { closed = true; } });
    const results = await sendMessage(message, { createTransport });
    assert.deepEqual(results, [{ channel: "email", ok: true }]);
    assert.equal(sent[0].to, "a@example.org, b@example.org");
    assert.equal(sent[0].from, "map@example.org");
    assert.equal(sent[0].subject, message.title);
    assert.ok(sent[0].text.includes(message.click));
    assert.ok(closed);
  });
  await withConfig({ banNotifySmtpHost: "smtp.example", banNotifyEmailTo: ["a@b.c"] }, () => {
    assert.equal(smtpOptions().secure, false, "587 uses STARTTLS");
    assert.equal(smtpOptions().requireTLS, true, "STARTTLS is required, no cleartext fallback");
    assert.equal(smtpOptions().auth, undefined);
  });
});

test("deliver throws only when no channel took the message", async () => {
  await withConfig({ banNotifyWebhookUrl: "http://hook/x", banNotifyNtfyUrl: "http://ntfy/t" }, async () => {
    globalThis.fetch = async (url) => (String(url).startsWith("http://hook") ? { ok: false, status: 500 } : { ok: true, status: 200 });
    const results = await deliver(message);
    assert.deepEqual(results.map((item) => item.ok), [false, true]);
    globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
    await assert.rejects(() => deliver(message), /webhook: fetch failed; ntfy: fetch failed/);
  });
});

test("MQTT publishes the JSON payload with QoS 1 and waits for the acknowledgement", async () => {
  const received = [];
  const server = net.createServer((socket) => {
    let stage = 0;
    socket.on("data", (data) => {
      received.push(data);
      if (stage === 0) { stage = 1; socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00])); }
      else if (stage === 1) { stage = 2; socket.write(Buffer.from([0x40, 0x02, 0x00, 0x01])); }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await withConfig({ banNotifyMqttUrl: `mqtt://127.0.0.1:${port}`, banNotifyMqttUser: "me", banNotifyMqttPassword: "pw", banNotifyMqttTopic: "map/events" }, async () => {
      const results = await sendMessage(message);
      assert.deepEqual(results, [{ channel: "mqtt", ok: true }]);
    });
    const connect = received[0].toString("latin1");
    assert.ok(connect.includes("MQTT") && connect.includes("me") && connect.includes("pw"));
    const publish = received[1].toString("utf8");
    assert.equal(received[1][0], 0x32);
    assert.ok(publish.includes("map/events"));
    assert.ok(publish.includes('"ip":"1.2.3.4"'));
  } finally {
    server.close();
  }
});

test("MQTT reports a refused login and an unreachable broker", async () => {
  const server = net.createServer((socket) => socket.on("data", () => socket.write(Buffer.from([0x20, 0x02, 0x00, 0x04]))));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await assert.rejects(() => mqttPublish({ url: `mqtt://127.0.0.1:${port}`, topic: "t", payload: "x" }), /bad user name or password/);
  } finally {
    server.close();
  }
  await assert.rejects(() => mqttPublish({ url: `mqtt://127.0.0.1:${port}`, topic: "t" }), /ECONNREFUSED|refused/);
  assert.throws(() => parseMqttUrl("http://x"), /mqtt/);
  assert.deepEqual(parseMqttUrl("mqtts://broker.example"), { secure: true, host: "broker.example", port: 8883 });
});

test("the channel check logs in to SMTP and MQTT without sending a message", async () => {
  await withConfig({ banNotifySmtpHost: "smtp.example", banNotifyEmailTo: ["a@b.c"], banNotifyMqttUrl: "mqtt://broker" }, async () => {
    const calls = [];
    const results = await checkChannels({
      createTransport: () => ({ verify: async () => { calls.push("verify"); throw new Error("Invalid login"); }, close() {} }),
      mqttConnect: async (options) => { calls.push(options.connectOnly); }
    });
    assert.deepEqual(calls, [true, "verify"]);
    assert.equal(results[0].ok, true);
    assert.equal(results[1].ok, false);
    assert.match(results[1].detail, /Invalid login/);
  });
});
