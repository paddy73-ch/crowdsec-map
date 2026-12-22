import { t } from "../i18n/index.js";
export function AgeLegend({ showHoneypot = false }) {
  return (
    <div className="ageLegend" aria-label={t("Attack age legend")}>
      <span><i className="ageDot ageHot" /> &lt; 15m</span>
      <span><i className="ageDot ageWarm" /> &lt; 1h</span>
      <span><i className="ageDot ageOld" /> &gt; 1h</span>
      {showHoneypot && <span><i className="ageDot ageHoneypot" /> {t("honeypot")}</span>}
    </div>
  );
}
