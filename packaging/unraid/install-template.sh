#!/usr/bin/env bash
# Installs the CrowdSec Map Unraid template and can pre-fill it from what runs on this server.
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: install-template.sh [main] [--detect | --no-detect] [--enable-docker-socket | --no-docker-socket]
                           [--auth yes|no] [--auth-user NAME] [--actions yes|no]
                           [--notify none|gotify|ntfy|webhook] [--notify-url URL]
                           [--notify-token-stdin] [--app-url URL]

  main                    Branch to download the template from (default: main)
  --detect                Detect a running Nginx Proxy Manager and pre-fill the Protection
                          log settings (PROTECTION_LOG_PATHS and the read-only log mount)
  --enable-docker-socket  Detect the CrowdSec container, set CROWDSEC_CONTAINER and add the
                          Docker Socket path (Whitelists view, Allowlist IP, log auto-detect).
                          WARNING: the Docker socket gives the app practically root access.

  --no-docker-socket      Do not ask about the Docker socket.
  --no-detect             Do not ask about Nginx Proxy Manager.
  --auth yes|no           Create a login (Login User, a random Login Password shown once, Login
                          Scope actions). Default: ask in a terminal, otherwise no.
  --auth-user NAME        User name for --auth (default: admin).
  --actions yes|no        Set Actions Enabled (Delete decision, Allowlist IP, Ban IP). Only with a
                          login and the Docker socket.
  --notify KIND           Ban messages through gotify, ntfy or webhook (needs --notify-url).
  --notify-token-stdin    Read the Gotify / ntfy token from stdin without echo.
  --app-url URL           App URL, used for links in messages.
The time zone (TZ) is taken from this server.

Without either flag the script asks (when run in a terminal). Nothing else is enabled without
the matching flag. Existing containers are not changed; apply the
template again in Unraid (Add Container) or edit the container by hand.
USAGE
}

branch="main"; detect=false; ask_detect=true; socket=false; ask_socket=true
auth="ask"; auth_user="admin"; actions="ask"; notify="ask"; notify_url=""; notify_token=""; app_url=""
expect=""
for arg in "$@"; do
  if [[ -n "$expect" ]]; then
    case "$expect" in
      auth) [[ "$arg" =~ ^(yes|no)$ ]] || { echo "--auth must be yes or no" >&2; exit 2; }; auth="$arg" ;;
      auth_user) [[ "$arg" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "--auth-user may only contain letters, digits, . _ -" >&2; exit 2; }; auth_user="$arg" ;;
      actions) [[ "$arg" =~ ^(yes|no)$ ]] || { echo "--actions must be yes or no" >&2; exit 2; }; actions="$arg" ;;
      notify) [[ "$arg" =~ ^(none|gotify|ntfy|webhook)$ ]] || { echo "--notify must be none, gotify, ntfy or webhook" >&2; exit 2; }; notify="$arg" ;;
      notify_url) notify_url="$arg" ;;
      app_url) app_url="$arg" ;;
    esac
    expect=""; continue
  fi
  case "$arg" in
    main|dev) branch="$arg" ;;
    --auth) expect=auth ;;
    --auth-user) expect=auth_user ;;
    --actions) expect=actions ;;
    --notify) expect=notify ;;
    --notify-url) expect=notify_url ;;
    --app-url) expect=app_url ;;
    --notify-token-stdin) IFS= read -rsp "Notification token: " notify_token; echo ;;
    --no-detect) ask_detect=false ;;
    --detect) detect=true; ask_detect=false ;;
    --enable-docker-socket) socket=true; ask_socket=false ;;
    --no-docker-socket) ask_socket=false ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
[[ -z "$expect" ]] || { echo "Missing value for the last option." >&2; usage >&2; exit 2; }

template_dir="${TEMPLATE_DIR:-/boot/config/plugins/dockerMan/templates-user}"
template_file="$template_dir/crowdsec-map.xml"
template_url="${TEMPLATE_URL:-https://raw.githubusercontent.com/paddy73-ch/crowdsec-map/${branch}/packaging/unraid/crowdsec-map.xml}"

mkdir -p "$template_dir"
temporary_file="$(mktemp "$template_dir/.crowdsec-map.xml.XXXXXX")"
trap 'rm -f "$temporary_file"' EXIT

curl --fail --location --retry 3 --silent --show-error "$template_url" --output "$temporary_file"
grep -q '<Container version="2">' "$temporary_file" || { echo "Downloaded file is not an Unraid template." >&2; exit 1; }

# Sets the value of the <Config Name="..."> entry, for empty (self-closing) and filled entries.
set_config() {
  local name="$1" value="$2"
  value="${value//&/&amp;}"; value="${value//</&lt;}"; value="${value//>/&gt;}"
  value="${value//\\/\\\\}"; value="${value//&/\\&}"; value="${value//#/\\#}"
  grep -q "Name=\"$name\"" "$temporary_file" || { echo "Template has no entry '$name'; skipped." >&2; return 1; }
  # Anchored on the Mask attribute: descriptions may contain a ">" (for example "Settings > AI access").
  sed -E -i "/Name=\"$name\"/{ s#(Mask=\"[a-z]*\"[^>]*)/>\$#\\1>${value}</Config>#; t; s#(Mask=\"[a-z]*\"[^>]*)>[^<]*</Config>\$#\\1>${value}</Config>#; }" "$temporary_file"
}

# The container runs as user node (uid 1000). Warn when the mounted logs are not readable for it
# and ask whether to add the log group (Extra Parameters --group-add) or run as root.
check_log_access() {
  local dir="$1" unreadable gids choice
  unreadable="$(find "$dir" -maxdepth 2 -type f ! -perm -o=r 2>/dev/null | head -n 10)"
  [[ -n "$unreadable" ]] || return 0
  echo "WARNING: the container runs as a normal user (uid 1000), but these log files are not world-readable:" >&2
  echo "$unreadable" | sed 's/^/  /' >&2
  echo "Without access, the IP Investigation and Protection views will not see them." >&2
  gids="$(find "$dir" -maxdepth 2 -type f ! -perm -o=r -perm -g=r -exec stat -c %g {} + 2>/dev/null | sort -u | tr '\n' ' ')"
  if [[ -t 0 ]]; then
    [[ -z "$gids" ]] || echo "  [g] add the log group(s) ($gids) via Extra Parameters --group-add (recommended, no root)"
    echo "  [r] Run As Root = true (everything works, less secure)"
    echo "  [n] do nothing"
    read -rp "Choice [g/r/N]: " choice
  else
    choice=n; echo "Not interactive: nothing changed. Set 'Run As Root' or Extra Parameters --group-add by hand." >&2
  fi
  case "$choice" in
    g|G) if [[ -n "$gids" ]]; then
           extra=""; for g in $gids; do extra+="--group-add $g "; done
           sed -E -i "s#<ExtraParams/>#<ExtraParams>${extra% }</ExtraParams>#" "$temporary_file"
           echo "Extra Parameters set to: ${extra% }"
         else echo "Files are not group-readable; group-add cannot help. Choose root or chmod them." >&2; fi ;;
    r|R) set_config "Run As Root" "true"; echo "Run As Root set to true." ;;
    *) echo "Log access unchanged." ;;
  esac
}

docker_ok() { command -v docker >/dev/null 2>&1 && docker ps >/dev/null 2>&1; }

if [[ "$ask_socket" == true && -t 0 ]] && docker_ok; then
  echo
  echo "Docker socket (optional)"
  echo "  Needed for: Whitelists view, 'Allowlist IP' button, cscli fallback, log auto-detect."
  echo "  Without it these features are disabled; map, alerts, history, Protection and"
  echo "  'Delete decision' work through the LAPI anyway."
  echo "  Risk: the socket gives the app root-equivalent access to this server."
  read -rp "Enable the Docker socket and set the CrowdSec container? [y/N] " answer
  case "$answer" in y|Y|yes) socket=true ;; esac
elif [[ "$ask_socket" == true ]]; then
  echo "Docker socket stays off (not interactive). Re-run with --enable-docker-socket to enable Whitelists and Allowlist IP." >&2
fi

if [[ "$ask_detect" == true && -t 0 ]] && docker_ok; then
  read -rp "Look for a running Nginx Proxy Manager and set up the Protection view logs? [y/N] " answer
  case "$answer" in y|Y|yes) detect=true ;; esac
fi

if [[ "$detect" == true || "$socket" == true ]] && ! docker_ok; then
  echo "Docker is not reachable; skipping detection." >&2
  detect=false; socket=false
fi

if [[ "$socket" == true ]]; then
  crowdsec="$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /crowdsecurity\/crowdsec/ {print $1; exit}')"
  if [[ -n "$crowdsec" ]]; then
    set_config "CrowdSec Container" "$crowdsec"
    set_config "Docker Socket" "/var/run/docker.sock"
    echo "CrowdSec container '$crowdsec' set and Docker socket path added (root-equivalent access, see docs/unraid.md)."
  else
    echo "No running CrowdSec container found; CROWDSEC_CONTAINER and the Docker socket stay empty." >&2
  fi
fi

# Host folder that holds NPM's log/logs folders, from "destination<TAB>source" lines on stdin.
# Original NPM mounts /data; the jlesage image mounts /config (its /data is a link to it).
npm_data_source() {
  local destination source data="" config=""
  while IFS=$'\t' read -r destination source; do
    [[ "$destination" == /data ]] && data="$source"
    [[ "$destination" == /config ]] && config="$source"
  done
  printf '%s' "${data:-$config}"
}

if [[ "$detect" == true ]]; then
  npm="$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /nginx-proxy-manager|nginxproxymanager/ {print $1; exit}')"
  if [[ -n "$npm" ]]; then
    data_source="$(docker inspect --format '{{range .Mounts}}{{printf "%s\t%s\n" .Destination .Source}}{{end}}' "$npm" | npm_data_source)"
    # NPM writes host logs to "log" or "logs" depending on the image and when a host was saved.
    # Mount each folder that really exists; a missing one would be created empty by Docker.
    npm_dirs=()
    for candidate in log logs; do
      [[ -n "$data_source" && -d "$data_source/$candidate" ]] && npm_dirs+=("$data_source/$candidate")
    done
    if [[ -n "$data_source" && -d "$data_source/nginx/proxy_host" ]]; then
      set_config "NPM Proxy Hosts" "$data_source/nginx/proxy_host"
      echo "Mounting $data_source/nginx/proxy_host read-only (/npm-proxy-host): Diagnostics reports hosts that never logged."
    fi
    if [[ ${#npm_dirs[@]} -gt 0 ]]; then
      set_config "Investigation Logs" "${npm_dirs[0]}"
      check_log_access "${npm_dirs[0]}"
      paths="/host-logs/*_access.log"
      if [[ ${#npm_dirs[@]} -gt 1 ]]; then
        set_config "Investigation Logs 2" "${npm_dirs[1]}"
        check_log_access "${npm_dirs[1]}"
        paths="$paths,/host-logs-2/*_access.log"
      fi
      set_config "Protection Log Paths" "$paths"
      echo "Nginx Proxy Manager '$npm' found: mounting ${npm_dirs[*]} read-only (/host-logs, /host-logs-2), PROTECTION_LOG_PATHS=$paths."
      [[ ${#npm_dirs[@]} -gt 1 ]] && echo "Both log and logs exist. If logs is not a link to log (jlesage image), see docs/silent-proxy-hosts.md for the fix; otherwise CrowdSec must read both folders too."
    else
      echo "Nginx Proxy Manager '$npm' found, but neither its /data/log nor /data/logs directory is a host path I can read." >&2
    fi
  else
    echo "No Nginx Proxy Manager container found; Protection log settings stay empty."
  fi
fi

# First-run settings: login, action buttons, ban messages, time zone. Values go into the template.
has_login=false
configure_login() {
  local answer="$auth" password
  if [[ "$answer" == ask ]]; then
    if [[ -t 0 ]]; then
      echo
      echo "Login (recommended)"
      echo "  Viewing the map stays open; changes, log lines and diagnostics ask for the login"
      echo "  (Login Scope actions). A random password is generated and shown once."
      read -rp "Create a login with user '$auth_user'? [Y/n] " answer
      case "$answer" in n|N|no) answer=no ;; *) answer=yes ;; esac
    else
      answer=no; echo "Not interactive: no login created. Re-run with --auth yes to create one." >&2
    fi
  fi
  [[ "$answer" == yes ]] || { echo "No login created: the app is open to everyone who can reach it."; return 0; }
  password="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24 || true)"
  [[ ${#password} -eq 24 ]] || { echo "Could not generate a password." >&2; exit 1; }
  set_config "Login User" "$auth_user"
  set_config "Login Password" "$password"
  set_config "Login Scope" "actions"
  has_login=true
  echo "Login created. Write the password down now; it is not shown again:"
  echo "  user:     $auth_user"
  echo "  password: $password"
  echo "(It is stored in the container template on the flash drive, like every other Unraid setting.)"
}

configure_actions() {
  local answer="$actions"
  if [[ "$has_login" == false || -z "${crowdsec:-}" ]]; then
    [[ "$answer" != yes ]] || echo "--actions yes ignored: it needs a login (--auth yes) and the Docker socket (--enable-docker-socket)." >&2
    echo "Action buttons stay off (they need a login and the Docker socket)."
    return 0
  fi
  if [[ "$answer" == ask ]]; then
    if [[ -t 0 ]]; then
      echo
      echo "Action buttons: Delete decision, Allowlist IP and Ban IP change the real CrowdSec. They ask for the login."
      read -rp "Enable them (Actions Enabled = true)? [y/N] " answer
      case "$answer" in y|Y|yes) answer=yes ;; *) answer=no ;; esac
    else
      answer=no
    fi
  fi
  if [[ "$answer" == yes ]]; then set_config "Actions Enabled" "true"; echo "Actions Enabled set to true."; else echo "Action buttons stay off."; fi
}

send_test_notification() {
  local kind="$1" url="$2" token="$3" text="CrowdSec Map setup: test message" ok=false
  command -v curl >/dev/null 2>&1 || return 0
  case "$kind" in
    gotify) printf 'header = "X-Gotify-Key: %s"\n' "$token" | curl -fsS -m 10 -K - -o /dev/null -d "title=CrowdSec Map" -d "message=$text" "${url%/}/message" 2>/dev/null && ok=true ;;
    ntfy) { [[ -z "$token" ]] || printf 'header = "Authorization: Bearer %s"\n' "$token"; } | curl -fsS -m 10 -K - -o /dev/null -H "Title: CrowdSec Map" -d "$text" "$url" 2>/dev/null && ok=true ;;
    webhook) curl -fsS -m 10 -o /dev/null -H 'Content-Type: application/json' -d "{\"event\":\"test\",\"message\":\"$text\"}" "$url" 2>/dev/null && ok=true ;;
  esac
  if [[ "$ok" == true ]]; then echo "Test message sent. Check your device."; else echo "Warning: the test message could not be sent. Check the URL and token; the settings were saved anyway." >&2; fi
}

configure_notifications() {
  local kind="$notify" answer url="$notify_url" token="$notify_token" app="$app_url"
  if [[ "$kind" == ask ]]; then
    if [[ -t 0 ]]; then
      echo
      echo "Ban messages (optional)"
      echo "  1) Gotify   2) ntfy   3) Webhook   n) none (more channels: docs/notifications.md)"
      read -rp "Channel [1/2/3/N]: " answer
      case "$answer" in 1) kind=gotify ;; 2) kind=ntfy ;; 3) kind=webhook ;; *) kind=none ;; esac
    else
      kind=none
    fi
  fi
  [[ "$kind" != none ]] || { echo "No notification channel configured."; return 0; }
  if [[ -z "$url" ]]; then
    [[ -t 0 ]] || { echo "--notify $kind needs --notify-url." >&2; exit 2; }
    case "$kind" in
      gotify) read -rp "Gotify server URL (for example http://gotify:80): " url ;;
      ntfy) read -rp "ntfy topic URL (for example https://ntfy.sh/my-secret-topic): " url ;;
      webhook) read -rp "Webhook URL: " url ;;
    esac
  fi
  [[ "$url" =~ ^https?://[^[:space:]]+$ ]] || { echo "The notification URL must start with http:// or https://" >&2; exit 2; }
  if [[ "$kind" == gotify && -z "$token" ]]; then
    [[ -t 0 ]] || { echo "--notify gotify needs --notify-token-stdin." >&2; exit 2; }
    IFS= read -rsp "Gotify application token: " token; echo
    [[ -n "$token" ]] || { echo "Gotify needs a token." >&2; exit 2; }
  elif [[ "$kind" == ntfy && -z "$token" && -t 0 ]]; then
    IFS= read -rsp "ntfy token (only for a protected topic, Enter to skip): " token; echo
  fi
  if [[ -z "$app" && -t 0 ]]; then
    read -rp "Address you open the map with, for links in messages (for example http://192.168.1.10:8088, Enter to skip): " app
  fi
  [[ -z "$app" || "$app" =~ ^https?://[^[:space:]]+$ ]] || { echo "--app-url must start with http:// or https://" >&2; exit 2; }
  case "$kind" in
    gotify) set_config "Ban Notify Gotify URL" "${url%/}"; set_config "Ban Notify Gotify Token" "$token" ;;
    ntfy) set_config "Ban Notify ntfy URL" "$url"; [[ -z "$token" ]] || set_config "Ban Notify ntfy Token" "$token" ;;
    webhook) set_config "Ban Notify Webhook URL" "$url" ;;
  esac
  set_config "Ban Notifications" "true"
  [[ -z "$app" ]] || set_config "App URL" "${app%/}"
  echo "Ban messages set up: $kind. Sending a test message ..."
  send_test_notification "$kind" "$url" "$token"
}

detect_timezone() {
  local tz=""
  if [[ -L /etc/localtime ]]; then tz="$(readlink /etc/localtime)"; tz="${tz#*zoneinfo/}"; fi
  if [[ -z "$tz" && -r /boot/config/ident.cfg ]]; then tz="$(sed -n 's/^timeZone="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' /boot/config/ident.cfg | head -n1)"; fi
  if [[ -z "$tz" && -r /etc/timezone ]]; then tz="$(head -n1 /etc/timezone)"; fi
  if [[ "$tz" =~ ^[A-Za-z0-9_+/-]+$ ]]; then set_config "Time Zone" "$tz" && echo "Time Zone set to $tz (from this server)."; fi
}

echo
echo "First-run settings"
configure_login
configure_actions
configure_notifications
detect_timezone

if [[ -f "$template_file" ]]; then
  cp "$template_file" "${template_file}.bak"
fi
mv "$temporary_file" "$template_file"
trap - EXIT

echo "Installed ${branch} template: ${template_file}"
[[ -f "${template_file}.bak" ]] && echo "Previous template backup: ${template_file}.bak"
exit 0
