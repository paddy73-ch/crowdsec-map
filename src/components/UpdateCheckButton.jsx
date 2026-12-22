import { useEffect, useRef, useState } from "react";
import { Check, RefreshCcw } from "lucide-react";
import { t } from "../i18n/index.js";

export function UpdateCheckButton({ className, updateStatus, checking, onCheck, size }) {
  const [justChecked, setJustChecked] = useState(false);
  const wasChecking = useRef(false);
  useEffect(() => {
    const finished = wasChecking.current && !checking;
    wasChecking.current = checking;
    if (!finished) return undefined;
    setJustChecked(true);
    const timer = window.setTimeout(() => setJustChecked(false), 2500);
    return () => window.clearTimeout(timer);
  }, [checking]);
  const label = checking ? t("Checking for updates…") : t("Check for updates");
  const showCheck = justChecked && updateStatus?.state === "current";
  return (
    <button type="button" className={className} onClick={onCheck} disabled={checking} title={label} aria-label={label}>
      {showCheck ? <Check size={size} /> : <RefreshCcw size={size} className={checking ? "spin" : ""} />}
    </button>
  );
}
