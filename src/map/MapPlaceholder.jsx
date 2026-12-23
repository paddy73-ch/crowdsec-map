import { t } from "../i18n/index.js";
export function MapLoadingStatus() {
  return (
    <div className="mapLoadingStatus" role="status" aria-live="polite">
      <span className="mapLoadingSpinner" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => <i key={index} style={{ "--dot": index }} />)}
      </span>
      <span>{t("Loading live data…")}</span>
    </div>
  );
}

// Shown while the map chunk loads; same box as the real map so the layout does not jump.
export function MapPlaceholder() {
  return (
    <div className="mapWrap">
      <MapLoadingStatus />
      <svg viewBox="0 0 1120 590" aria-hidden="true" />
    </div>
  );
}
