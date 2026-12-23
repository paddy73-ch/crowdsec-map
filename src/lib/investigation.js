import { formatYearMonth } from "./format.js";
import { t } from "../i18n/index.js";

export function clampLineLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 50;
  }
  return Math.max(1, Math.min(200, Math.round(number)));
}

export function buildZoraxyTimestampWarning(source, sources, timestamp) {
  const sourceMonth = parseZoraxyLogMonth(source?.name);
  const timestampMonth = parseTimestampMonth(timestamp);
  if (!sourceMonth || !timestampMonth || sourceMonth.key === timestampMonth.key) {
    return null;
  }

  const matchingSource = sources.find((candidate) => parseZoraxyLogMonth(candidate.name)?.key === timestampMonth.key);
  const message = matchingSource
    ? t("The timestamp is from {value}, but {name} is {value2}.", { value: formatYearMonth(timestampMonth), name: source.name, value2: formatYearMonth(sourceMonth) })
    : t("The timestamp is from {value}, but {name} is {value2}. No matching Zoraxy log was found.", { value: formatYearMonth(timestampMonth), name: source.name, value2: formatYearMonth(sourceMonth) });

  return {
    message,
    matchingSource
  };
}

function parseZoraxyLogMonth(name) {
  const match = String(name || "").match(/^zr_(\d{4})-(\d{1,2})\.log$/i);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return {
    year,
    month,
    key: year * 100 + month
  };
}

function parseTimestampMonth(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-\d{2}/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return {
    year,
    month,
    key: year * 100 + month
  };
}
