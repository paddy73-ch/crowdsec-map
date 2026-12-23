import net from "node:net";
import tls from "node:tls";

// Minimal MQTT 3.1.1 client: connect, publish one message with QoS 1, wait for the
// broker's acknowledgement, disconnect. Enough for notifications, no extra dependency.

const encodeString = (value) => {
  const bytes = Buffer.from(String(value), "utf8");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, bytes]);
};

function encodeLength(value) {
  const bytes = [];
  let rest = value;
  do {
    let digit = rest % 128;
    rest = Math.floor(rest / 128);
    if (rest > 0) digit |= 128;
    bytes.push(digit);
  } while (rest > 0);
  return Buffer.from(bytes);
}

const packet = (header, body) => Buffer.concat([Buffer.from([header]), encodeLength(body.length), body]);

export function parseMqttUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "mqtt:" && url.protocol !== "mqtts:") throw new Error("URL must start with mqtt:// or mqtts://");
  if (!url.hostname) throw new Error("URL has no host");
  const secure = url.protocol === "mqtts:";
  return { secure, host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) || (secure ? 8883 : 1883) };
}

const CONNACK_ERRORS = {
  1: "unacceptable protocol version",
  2: "client id rejected",
  3: "broker unavailable",
  4: "bad user name or password",
  5: "not authorised"
};

const publishPacket = (topic, payload, retain, id) =>
  packet(0x32 | (retain ? 1 : 0), Buffer.concat([encodeString(topic), Buffer.from([id >> 8, id & 255]), Buffer.from(String(payload), "utf8")]));

// connectOnly: log in and leave again without publishing (used to check the settings).
// messages: [{ topic, payload, retain }] sends several messages over one connection (used for the Home Assistant sensors);
// without it the single topic/payload/retain is sent.
export function mqttPublish({ url, user = "", password = "", topic, payload = "", retain = false, messages, timeoutMs = 8000, connectOnly = false }) {
  const queue = messages ? messages.map((item) => ({ topic: item.topic, payload: item.payload ?? "", retain: Boolean(item.retain) })) : [{ topic, payload, retain }];
  const waiting = new Set();
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = parseMqttUrl(url);
    } catch (error) {
      reject(error);
      return;
    }
    let buffer = Buffer.alloc(0);
    let done = false;
    const socket = target.secure
      ? tls.connect({ host: target.host, port: target.port, servername: net.isIP(target.host) ? undefined : target.host })
      : net.connect({ host: target.host, port: target.port });

    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!error) socket.write(Buffer.from([0xe0, 0x00]));
      socket.end();
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => finish(Object.assign(new Error("no answer within 8 s"), { name: "TimeoutError" })), timeoutMs);
    timer.unref?.();

    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish(new Error("connection closed by the broker")));
    socket.on(target.secure ? "secureConnect" : "connect", () => {
      const flags = 0x02 | (user ? 0x80 : 0) | (user && password ? 0x40 : 0);
      const clientId = `crowdsec-map-${process.pid}-${Date.now().toString(36)}`;
      const body = Buffer.concat([
        encodeString("MQTT"), Buffer.from([0x04, flags, 0x00, 0x3c]),
        encodeString(clientId),
        ...(user ? [encodeString(user)] : []),
        ...(user && password ? [encodeString(password)] : [])
      ]);
      socket.write(packet(0x10, body));
    });
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 2 && !done) {
        let length = 0;
        let multiplier = 1;
        let index = 1;
        let digit;
        do {
          if (index >= buffer.length) return;
          digit = buffer[index++];
          length += (digit & 127) * multiplier;
          multiplier *= 128;
        } while (digit & 128);
        if (buffer.length < index + length) return;
        const type = buffer[0] >> 4;
        const body = buffer.subarray(index, index + length);
        buffer = buffer.subarray(index + length);
        if (type === 2) {
          const code = body[1];
          if (code !== 0) return finish(new Error(`broker refused the login: ${CONNACK_ERRORS[code] || `code ${code}`}`));
          if (connectOnly) return finish();
          if (!queue.length) return finish();
          queue.forEach((item, index) => {
            waiting.add(index + 1);
            socket.write(publishPacket(item.topic, item.payload, item.retain, index + 1));
          });
        } else if (type === 4) {
          waiting.delete(body.length >= 2 ? (body[0] << 8) | body[1] : 1);
          if (!waiting.size) return finish();
        }
      }
    });
  });
}
