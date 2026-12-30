import nodemailer from "nodemailer";
import { config } from "./config.js";
import { mqttPublish } from "./mqttPublish.js";

// All notification channels in one place. Every message of the app (new bans, possible successes,
// daily summary, outages, test) goes through sendMessage and reaches every configured channel:
// webhook, Gotify, ntfy, Apprise, MQTT and email. Credentials come from the env file only.

const TIMEOUT_MS = 8000;

export const CHANNELS = [
  { name: "webhook", isSet: () => Boolean(config.banNotifyWebhookUrl), env: "BAN_NOTIFY_WEBHOOK_URL" },
  { name: "gotify", isSet: () => Boolean(config.banNotifyGotifyUrl && config.banNotifyGotifyToken), env: "BAN_NOTIFY_GOTIFY_URL + BAN_NOTIFY_GOTIFY_TOKEN" },
  { name: "ntfy", isSet: () => Boolean(config.banNotifyNtfyUrl), env: "BAN_NOTIFY_NTFY_URL" },
  { name: "apprise", isSet: () => Boolean(config.banNotifyAppriseUrl), env: "BAN_NOTIFY_APPRISE_URL" },
  { name: "mqtt", isSet: () => Boolean(config.banNotifyMqttUrl), env: "BAN_NOTIFY_MQTT_URL" },
  { name: "email", isSet: () => Boolean(config.banNotifySmtpHost && config.banNotifyEmailTo?.length), env: "BAN_NOTIFY_SMTP_HOST + BAN_NOTIFY_EMAIL_TO" }
];

export function configuredChannels() {
  return CHANNELS.filter((channel) => channel.isSet());
}

export function hasConfiguredChannel() {
  return configuredChannels().length > 0;
}

export const CHANNEL_HELP = "BAN_NOTIFY_WEBHOOK_URL, BAN_NOTIFY_GOTIFY_URL with BAN_NOTIFY_GOTIFY_TOKEN, BAN_NOTIFY_NTFY_URL, BAN_NOTIFY_APPRISE_URL, BAN_NOTIFY_MQTT_URL, or BAN_NOTIFY_SMTP_HOST with BAN_NOTIFY_EMAIL_TO";

async function expectOk(response, name) {
  if (!response.ok) throw new Error(`${name} returned HTTP ${response.status}`);
}

async function sendWebhook(message) {
  if (!message.payload) return;
  await expectOk(await fetch(config.banNotifyWebhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message.payload),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }), "webhook");
}

async function sendGotify(message) {
  await expectOk(await fetch(`${config.banNotifyGotifyUrl}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Gotify-Key": config.banNotifyGotifyToken },
    body: JSON.stringify({
      title: message.title,
      message: message.message,
      priority: message.priority,
      extras: {
        "client::display": { contentType: "text/plain" },
        ...(message.click ? { "client::notification": { click: { url: message.click } } } : {})
      }
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }), "gotify");
}

// ntfy: the URL is the topic (https://ntfy.sh/mytopic). JSON publishing keeps umlauts intact.
export function splitNtfyUrl(value) {
  const url = new URL(value);
  const parts = url.pathname.split("/").filter(Boolean);
  const topic = parts.pop();
  if (!topic) throw new Error("the ntfy URL needs a topic, e.g. https://ntfy.sh/my-topic");
  return { base: `${url.origin}${parts.length ? `/${parts.join("/")}` : ""}`, topic };
}

function ntfyPriority(priority) {
  return priority >= 8 ? 4 : priority >= 5 ? 3 : 2;
}

async function sendNtfy(message) {
  const { base, topic } = splitNtfyUrl(config.banNotifyNtfyUrl);
  await expectOk(await fetch(base, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(config.banNotifyNtfyToken ? { Authorization: `Bearer ${config.banNotifyNtfyToken}` } : {})
    },
    body: JSON.stringify({
      topic,
      title: message.title,
      message: message.message,
      priority: ntfyPriority(message.priority),
      tags: [message.priority >= 8 ? "rotating_light" : "shield"],
      ...(message.click ? { click: message.click } : {})
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }), "ntfy");
}

// Apprise API (caracal/apprise-api): the URL is the notify endpoint with its config key,
// e.g. http://apprise:8000/notify/crowdsec. Where the message goes is set up in Apprise.
async function sendApprise(message) {
  await expectOk(await fetch(config.banNotifyAppriseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: message.title,
      body: message.click ? `${message.message}\n${message.click}` : message.message,
      type: message.priority >= 8 ? "warning" : "info",
      format: "text",
      ...(config.banNotifyAppriseTag ? { tag: config.banNotifyAppriseTag } : {})
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }), "apprise");
}

async function sendMqtt(message) {
  await mqttPublish({
    url: config.banNotifyMqttUrl,
    user: config.banNotifyMqttUser,
    password: config.banNotifyMqttPassword,
    topic: config.banNotifyMqttTopic,
    payload: JSON.stringify(message.payload || { event: message.event, title: message.title, message: message.message, ...(message.click ? { url: message.click } : {}) })
  });
}

export function smtpOptions() {
  const port = Number(config.banNotifySmtpPort) || 587;
  const secure = config.banNotifySmtpSecure ?? port === 465;
  return {
    host: config.banNotifySmtpHost,
    port,
    // Port 465 talks TLS from the start; on 587/25 the connection upgrades with STARTTLS.
    secure,
    // Require the STARTTLS upgrade to actually happen: without this, a network attacker who strips
    // the STARTTLS advertisement from the EHLO reply makes nodemailer fall back to a cleartext
    // session instead of failing, exposing the SMTP credentials and message content.
    ...(secure ? {} : { requireTLS: true }),
    ...(config.banNotifySmtpUser ? { auth: { user: config.banNotifySmtpUser, pass: config.banNotifySmtpPassword } } : {}),
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: 15000
  };
}

async function sendEmail(message, deps) {
  const transport = (deps.createTransport || nodemailer.createTransport)(smtpOptions());
  try {
    await transport.sendMail({
      from: config.banNotifyEmailFrom || config.banNotifySmtpUser || "crowdsec-map@localhost",
      to: config.banNotifyEmailTo.join(", "),
      subject: message.title,
      text: message.click ? `${message.message}\n\n${message.click}` : message.message
    });
  } finally {
    transport.close?.();
  }
}

const SENDERS = { webhook: sendWebhook, gotify: sendGotify, ntfy: sendNtfy, apprise: sendApprise, mqtt: sendMqtt, email: sendEmail };

function errorText(error) {
  if (error?.name === "TimeoutError") return "no answer within 8 s";
  const code = error?.cause?.code || error?.code;
  const text = String(error?.message || error).split("\n")[0];
  // No credentials from URLs in the text.
  return (code && !text.includes(code) ? `${text} (${code})` : text).replace(/\/\/[^/\s@]+@/g, "//");
}

// message: { event, payload (JSON for webhook and MQTT), title, message (text), priority 1-10 (Gotify scale), click (link) }
// Sends to every configured channel, one after the other. Resolves with one result per channel, never throws.
export async function sendMessage(message, deps = {}) {
  const results = [];
  for (const channel of configuredChannels()) {
    try {
      await SENDERS[channel.name]({ priority: 5, ...message }, deps);
      results.push({ channel: channel.name, ok: true });
    } catch (error) {
      results.push({ channel: channel.name, ok: false, error: errorText(error) });
    }
  }
  return results;
}

// For messages that are tried again later (summary, outage, possible success): logs what failed
// and throws only when no channel took the message, so nothing is sent twice.
export async function deliver(message, deps = {}) {
  const results = await sendMessage(message, deps);
  if (!results.length) return results;
  const failed = results.filter((item) => !item.ok);
  const errors = failed.map((item) => `${item.channel}: ${item.error}`);
  if (failed.length === results.length) throw new Error(errors.join("; "));
  if (failed.length) console.error(`Message "${message.title}" only partly delivered: ${errors.join("; ")}`);
  return results;
}

// Test message with the answer of each channel.
export async function sendTest(deps = {}) {
  const text = `Test message from CrowdSec Map at ${new Date().toISOString()}. If you read this, ban messages arrive.`;
  const results = await sendMessage({
    event: "test",
    payload: { event: "test", message: text, sentAt: new Date().toISOString() },
    title: "CrowdSec Map: test message",
    message: text,
    priority: 3,
    click: config.appUrl || undefined
  }, deps);
  return results.map((item) => ({ channel: item.channel, ok: item.ok, detail: item.ok ? "delivered" : item.error }));
}

async function httpReachable(url) {
  const response = await fetch(url, { method: "GET", signal: AbortSignal.timeout(3000) });
  return `reachable (HTTP ${response.status})`;
}

// Reachability check without sending anything (Diagnostics). Email logs in to the SMTP server, MQTT to the broker.
export async function checkChannels(deps = {}) {
  const out = [];
  for (const channel of configuredChannels()) {
    try {
      let detail;
      if (channel.name === "webhook") detail = await httpReachable(config.banNotifyWebhookUrl);
      else if (channel.name === "gotify") detail = await httpReachable(`${config.banNotifyGotifyUrl}/message`);
      else if (channel.name === "ntfy") detail = await httpReachable(splitNtfyUrl(config.banNotifyNtfyUrl).base);
      else if (channel.name === "apprise") detail = await httpReachable(config.banNotifyAppriseUrl);
      else if (channel.name === "mqtt") {
        await (deps.mqttConnect || mqttPublish)({ url: config.banNotifyMqttUrl, user: config.banNotifyMqttUser, password: config.banNotifyMqttPassword, timeoutMs: 3000, connectOnly: true });
        detail = "broker accepts the login";
      } else {
        const transport = (deps.createTransport || nodemailer.createTransport)({ ...smtpOptions(), connectionTimeout: 3000, greetingTimeout: 3000 });
        try {
          await transport.verify();
        } finally {
          transport.close?.();
        }
        detail = "SMTP server accepts the login";
      }
      out.push({ name: channel.name, ok: true, detail });
    } catch (error) {
      out.push({ name: channel.name, ok: false, detail: `not reachable (${errorText(error)})` });
    }
  }
  return out;
}
