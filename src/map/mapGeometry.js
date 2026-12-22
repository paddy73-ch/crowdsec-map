export function getAgeClass(createdAt) {
  const ageMinutes = (Date.now() - new Date(createdAt).getTime()) / 60000;

  if (!Number.isFinite(ageMinutes)) {
    return "ageOld";
  }
  if (ageMinutes <= 15) {
    return "ageHot";
  }
  if (ageMinutes <= 60) {
    return "ageWarm";
  }
  return "ageOld";
}

export function getSignalDuration(count, index) {
  const weightedCount = Math.max(1, Number(count || 1));
  const baseDuration = 8.2 - Math.min(4.2, Math.log2(weightedCount + 1) * 0.9);
  return Math.max(3.2, baseDuration + (index % 4) * 0.25).toFixed(2);
}

export function getAttackMarkerRadii(count) {
  const frequency = Math.log2(Math.max(1, Number(count || 1)) + 1);
  return {
    glow: Math.min(15, 4.5 + frequency * 1.4),
    core: Math.min(6, 2 + frequency * 0.55)
  };
}

export function compactMapAttacks(attacks) {
  const groups = new Map();

  for (const attack of attacks) {
    if (attack.latitude === null || attack.latitude === undefined || attack.longitude === null || attack.longitude === undefined) {
      continue;
    }
    const latitude = Number(attack.latitude);
    const longitude = Number(attack.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      continue;
    }

    const key = [
      attack.country || "??",
      latitude.toFixed(1),
      longitude.toFixed(1),
      attack.scenario || "unknown",
      attack.origin === "honeypot" ? "honeypot" : ""
    ].join("|");
    const existing = groups.get(key);

    if (existing) {
      existing.count += Number(attack.count || 1);
      existing.attacks.push(attack);
      if (attack.ip) existing.sourceIps.add(attack.ip);
      existing.sourceCount = existing.sourceIps.size;
      if (new Date(attack.createdAt) > new Date(existing.createdAt)) {
        existing.createdAt = attack.createdAt;
      }
      continue;
    }

    groups.set(key, {
      ...attack,
      id: `map-${key}`,
      latitude,
      longitude,
      count: Number(attack.count || 1),
      sourceCount: attack.ip ? 1 : 0,
      sourceIps: new Set(attack.ip ? [attack.ip] : []),
      attacks: [attack]
    });
  }

  return [...groups.values()].map((group) => {
    const result = { ...group };
    delete result.sourceIps;
    return result;
  }).sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
}

export function createArcPath(attack) {
  const lift = Math.max(48, Math.min(128, Math.abs(attack.x - attack.hx) * 0.12));
  return `M${attack.x},${attack.y} Q${(attack.x + attack.hx) / 2},${Math.min(attack.y, attack.hy) - lift} ${attack.hx},${attack.hy}`;
}
