import { BarChart3, ListChecks, Map as MapIcon, ShieldAlert, ShieldCheck } from "lucide-react";

const TABS = [
  ["live", "Live", MapIcon, "Live map"],
  ["history", "History", BarChart3, "History analysis"],
  ["protection", "Protection", ShieldCheck, "Protection statistics from access logs"],
  ["decisions", "Decisions", ShieldAlert, "Block decisions"],
  ["whitelists", "Whitelists", ListChecks, "Allowlisted IPs"]
];

// Bottom tab bar for phones (the toolbar tabs are hidden there, see styles.css).
export function MobileTabBar({ view, setView }) {
  return (
    <nav className="mobileTabBar" aria-label="Dashboard view">
      {TABS.map(([value, label, Icon, title]) => (
        <button key={value} type="button" className={view === value ? "active" : ""} aria-current={view === value ? "page" : undefined} title={title} onClick={() => setView(value)}>
          <Icon size={20} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
