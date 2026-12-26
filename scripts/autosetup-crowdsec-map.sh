#!/usr/bin/env bash
set -Eeuo pipefail

CONTAINER=""
MODE=""
ENV_FILE=".env"
OVERRIDE_FILE="docker-compose.autosetup.yml"
LAPI_URL=""
DETECT_LOGS=true
CHECK_ONLY=false
ROTATE=false
CTI_KEY=""
NETWORK=""
ENV_PATHS=""
PROTECTION_PATHS=""
VOLUMES=""
EXTRA_HOSTS=""
LOG_ACCESS="ask"
LOG_SOURCES=()
GROUP_ADD=""
DOCKER_SOCKET="ask"
SOCKET_ENABLED=false
LOGIN_ENABLED=false
RUN_AS_ROOT=""
AUTH_MODE="ask"
AUTH_USER_NAME="admin"
ACTIONS_MODE="ask"
NOTIFY_MODE="ask"
NOTIFY_URL=""
NOTIFY_TOKEN=""
APP_URL_VALUE=""

usage() {
  cat <<'EOF'
Usage: scripts/autosetup-crowdsec-map.sh [options]

  --container NAME       Override automatic CrowdSec container detection
  --native               Use a native host installation of CrowdSec
  --lapi-url URL         Override the automatically detected internal LAPI URL
  --env-file PATH        Environment file (default: .env)
  --override-file PATH   Compose override for detected logs
  --detect-logs          Detect file acquisitions (default)
  --no-detect-logs       Do not generate Investigation log mounts
  --log-access MODE      Unreadable log files (container runs as uid 1000): ask (default), group,
                         root (RUN_AS_ROOT=true) or none
  --docker-socket MODE   Mount the Docker socket and set CROWDSEC_CONTAINER (Whitelists view,
                         "Allowlist IP", cscli fallback): ask (default), yes or no
  --auth MODE            Login for the app (AUTH_USER, generated AUTH_PASSWORD, AUTH_SCOPE=actions):
                         ask (default), yes or no
  --auth-user NAME       User name for --auth (default: admin)
  --actions MODE         Enable the Delete decision / Allowlist / Ban buttons (ACTIONS_ENABLED=true).
                         Needs a login and the Docker socket: ask (default), yes or no
  --notify MODE          Ban messages: ask (default), none, gotify, ntfy or webhook
  --notify-url URL       Server or topic URL for --notify
  --notify-token-stdin   Read the Gotify / ntfy token from stdin without echo
  --app-url URL          Address of the map (APP_URL), used for links in messages
  --cti-key KEY          Store an existing CrowdSec CTI API key
  --cti-key-stdin        Prompt for a CTI key without exposing it in arguments
  --rotate               Replace existing crowdsec-map credentials
  --check                Diagnose without creating credentials
  -h, --help             Show help

Existing credentials are never replaced unless --rotate is supplied.
EOF
}

while (($#)); do
  case "$1" in
    --container) CONTAINER="${2:?missing container name}"; MODE="docker"; shift 2 ;;
    --native) MODE="native"; shift ;;
    --lapi-url) LAPI_URL="${2:?missing LAPI URL}"; shift 2 ;;
    --env-file) ENV_FILE="${2:?missing env path}"; shift 2 ;;
    --override-file) OVERRIDE_FILE="${2:?missing override path}"; shift 2 ;;
    --detect-logs) DETECT_LOGS=true; shift ;;
    --no-detect-logs) DETECT_LOGS=false; shift ;;
    --log-access) LOG_ACCESS="${2:?missing mode}"; [[ "$LOG_ACCESS" =~ ^(ask|group|root|none)$ ]] || fail "--log-access must be ask, group, root or none"; shift 2 ;;
    --docker-socket) DOCKER_SOCKET="${2:?missing mode}"; [[ "$DOCKER_SOCKET" =~ ^(ask|yes|no)$ ]] || fail "--docker-socket must be ask, yes or no"; shift 2 ;;
    --auth) AUTH_MODE="${2:?missing mode}"; [[ "$AUTH_MODE" =~ ^(ask|yes|no)$ ]] || fail "--auth must be ask, yes or no"; shift 2 ;;
    --auth-user) AUTH_USER_NAME="${2:?missing user name}"; [[ "$AUTH_USER_NAME" =~ ^[A-Za-z0-9._-]+$ ]] || fail "--auth-user may only contain letters, digits, . _ -"; shift 2 ;;
    --actions) ACTIONS_MODE="${2:?missing mode}"; [[ "$ACTIONS_MODE" =~ ^(ask|yes|no)$ ]] || fail "--actions must be ask, yes or no"; shift 2 ;;
    --notify) NOTIFY_MODE="${2:?missing mode}"; [[ "$NOTIFY_MODE" =~ ^(ask|none|gotify|ntfy|webhook)$ ]] || fail "--notify must be ask, none, gotify, ntfy or webhook"; shift 2 ;;
    --notify-url) NOTIFY_URL="${2:?missing URL}"; shift 2 ;;
    --notify-token-stdin) IFS= read -rsp "Notification token: " NOTIFY_TOKEN; printf '\n'; shift ;;
    --app-url) APP_URL_VALUE="${2:?missing URL}"; shift 2 ;;
    --cti-key) CTI_KEY="${2:?missing CTI key}"; shift 2 ;;
    --cti-key-stdin) IFS= read -rsp "CTI API key: " CTI_KEY; printf '\n'; shift ;;
    --rotate) ROTATE=true; shift ;;
    --check) CHECK_ONLY=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

say() { printf '\n==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "Required command '$1' was not found."; }

for command in docker awk sed mktemp grep; do need "$command"; done

detect_installation() {
  local name answer candidate_count=0 native_available=false
  local -a candidates=()
  while IFS= read -r name; do
    if docker exec "$name" cscli version >/dev/null 2>&1; then
      candidates+=("$name")
      candidate_count=$((candidate_count + 1))
    fi
  done < <(docker ps --format '{{.Names}}')

  command -v cscli >/dev/null 2>&1 && cscli version >/dev/null 2>&1 && native_available=true

  if ((candidate_count == 1)) && [[ "$native_available" == false ]]; then
    MODE="docker"
    CONTAINER="${candidates[0]}"
  elif ((candidate_count == 0)) && [[ "$native_available" == true ]]; then
    MODE="native"
  elif ((candidate_count > 0)) && [[ "$native_available" == true && -t 0 ]]; then
    printf 'Both native CrowdSec and Docker candidates were found:\n'
    select name in "native cscli" "${candidates[@]}"; do
      [[ -n "$name" ]] || continue
      if [[ "$name" == "native cscli" ]]; then MODE="native"; else MODE="docker"; CONTAINER="$name"; fi
      break
    done
  elif ((candidate_count > 1)); then
    if [[ -t 0 ]]; then
      printf 'Multiple containers with cscli were found:\n'
      select name in "${candidates[@]}"; do [[ -n "$name" ]] && { MODE="docker"; CONTAINER="$name"; break; }; done
    else
      fail "Multiple CrowdSec candidates found: ${candidates[*]}. Use --container NAME."
    fi
  elif ((candidate_count == 1)); then
    MODE="docker"
    CONTAINER="${candidates[0]}"
  elif [[ -t 0 ]]; then
    read -rp "Installation type [docker/native]: " MODE
    if [[ "$MODE" == "docker" ]]; then read -rp "CrowdSec container name: " CONTAINER; fi
  else
    fail "No CrowdSec installation was detected. Use --container NAME or --native."
  fi

  if [[ "$MODE" == "docker" && -t 0 ]]; then
    read -rp "Use detected CrowdSec container '$CONTAINER'? [Y/n] " answer
    if [[ "$answer" =~ ^[Nn]$ ]]; then read -rp "CrowdSec container name: " CONTAINER; fi
  fi
}

# Picks the user-defined Docker network of the CrowdSec container so the Map can
# resolve it by name. The default bridge cannot resolve container names.
detect_network() {
  local net
  [[ "$MODE" == "docker" ]] || return 0
  net="$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$CONTAINER" 2>/dev/null | awk 'NF && $1 != "bridge" && $1 != "host" && $1 != "none" {print $1; exit}')"
  if [[ -n "$net" ]]; then
    NETWORK="$net"
    printf 'Detected CrowdSec network: %s (the Map will join it)\n' "$NETWORK"
  else
    warn "CrowdSec container '$CONTAINER' is only on the default bridge network, which cannot resolve container names. Put it on a user-defined network or pass --lapi-url with a reachable address (for example http://<host-ip>:8080)."
  fi
}

cscli_run() {
  if [[ "$MODE" == "docker" ]]; then docker exec "$CONTAINER" cscli "$@"; else cscli "$@"; fi
}

detect_lapi_url() {
  local listen port answer
  listen="$(cscli_run config show-yaml 2>/dev/null | awk '
    /^api:/ { in_api=1; next }
    in_api && /^[^[:space:]]/ { in_api=0 }
    in_api && /^[[:space:]]+server:/ { in_server=1; next }
    in_server && /^[[:space:]]{2}[^[:space:]]/ { in_server=0 }
    in_server && /^[[:space:]]+listen_uri:/ { sub(/^[^:]*:[[:space:]]*/, ""); gsub(/["'"'"']/, ""); print; exit }
  ')"
  port="${listen##*:}"
  [[ "$port" =~ ^[0-9]+$ ]] || port=8080
  if [[ "$MODE" == "docker" ]]; then
    LAPI_URL="http://${CONTAINER}:${port}"
  else
    LAPI_URL="http://host.docker.internal:${port}"
    if [[ "$listen" == 127.0.0.1:* || "$listen" == localhost:* || "$listen" == \[::1\]:* ]]; then
      warn "Native LAPI listens on '$listen'. CrowdSec Map cannot reach this loopback address from Docker; change listen_uri to a host-accessible address before starting the Map."
    fi
  fi
  if [[ -t 0 ]]; then
    read -rp "Use detected internal LAPI URL '$LAPI_URL'? [Y/n] " answer
    if [[ "$answer" =~ ^[Nn]$ ]]; then read -rp "LAPI URL: " LAPI_URL; fi
  fi
}

if [[ -z "$MODE" ]]; then detect_installation; fi
if [[ "$MODE" == "docker" ]]; then
  docker inspect "$CONTAINER" >/dev/null 2>&1 || fail "CrowdSec container '$CONTAINER' was not found."
  docker exec "$CONTAINER" cscli version >/dev/null 2>&1 || fail "cscli is unavailable in '$CONTAINER'."
elif [[ "$MODE" == "native" ]]; then
  command -v cscli >/dev/null 2>&1 || fail "Native cscli was not found in PATH. Run this script with sudo or use --container NAME."
  cscli version >/dev/null 2>&1 || fail "Native cscli is not usable."
else
  fail "Installation mode must be docker or native."
fi
if [[ -z "$LAPI_URL" ]]; then detect_lapi_url; fi
detect_network
env_value() {
  [[ -f "$ENV_FILE" ]] || return 0
  awk -F= -v key="$1" '$1 == key {sub(/^[^=]*=/, ""); value=$0} END {print value}' "$ENV_FILE"
}

set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  awk -F= -v key="$key" -v value="$value" '
    BEGIN { found=0 }
    $1 == key { print key "=" value; found=1; next }
    { print }
    END { if (!found) print key "=" value }
  ' "$ENV_FILE" > "$tmp"
  mv "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

registered() {
  cscli_run "$1" list -o json 2>/dev/null | grep -Eq '"(machineId|name)"[[:space:]]*:[[:space:]]*"crowdsec-map"'
}

configure_machine() {
  local credentials login password
  if [[ -n "$(env_value LAPI_LOGIN)" && -n "$(env_value LAPI_PASSWORD)" && "$ROTATE" != true ]]; then
    printf 'Keeping existing LAPI alert credentials.\n'
    return
  fi
  if registered machines; then
    [[ "$ROTATE" == true ]] || fail "Machine crowdsec-map exists but its password is unavailable. Restore .env or use --rotate."
    cscli_run machines delete crowdsec-map >/dev/null
  fi
  # cscli writes the generated login/password to stderr in recent releases.
  credentials="$(cscli_run machines add crowdsec-map --auto --file - 2>&1)"
  login="$(printf '%s\n' "$credentials" | awk -F: '$1 ~ /^[[:space:]]*login$/ {sub(/^[^:]*:[[:space:]]*/, ""); print; exit}')"
  password="$(printf '%s\n' "$credentials" | awk -F: '$1 ~ /^[[:space:]]*password$/ {sub(/^[^:]*:[[:space:]]*/, ""); print; exit}')"
  [[ -n "$login" && -n "$password" ]] || fail "Created machine credentials could not be parsed."
  set_env LAPI_LOGIN "$login"
  set_env LAPI_PASSWORD "$password"
  printf 'Created the crowdsec-map Alerts machine.\n'
}

configure_bouncer() {
  local key
  if [[ -n "$(env_value LAPI_API_KEY)" && "$ROTATE" != true ]]; then
    printf 'Keeping existing LAPI decisions key.\n'
    return
  fi
  if registered bouncers; then
    [[ "$ROTATE" == true ]] || fail "Bouncer crowdsec-map exists but its one-time key is unavailable. Restore .env or use --rotate."
    cscli_run bouncers delete crowdsec-map --ignore-missing >/dev/null
  fi
  if command -v openssl >/dev/null 2>&1; then
    key="$(openssl rand -hex 32)"
  else
    key="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
  fi
  cscli_run bouncers add crowdsec-map --key "$key" >/dev/null
  set_env LAPI_API_KEY "$key"
  printf 'Created the crowdsec-map Decisions bouncer.\n'
}

read_acquisition_paths() {
  if [[ "$MODE" == "docker" ]]; then
    docker exec "$CONTAINER" sh -c '
      for file in /etc/crowdsec/acquis.yaml /etc/crowdsec/acquis.d/*.yaml; do
        [ -f "$file" ] || continue
        awk '\''
          /^[[:space:]]*(filename|filenames):[[:space:]]*[^#[:space:]]/ {
            line=$0; sub(/^[^:]*:[[:space:]]*/, "", line); sub(/[[:space:]]+#.*/, "", line); gsub(/"/, "", line); print line; in_files=0; next
          }
          /^[[:space:]]*filenames:[[:space:]]*$/ { in_files=1; next }
          in_files && /^[[:space:]]*-[[:space:]]*/ {
            line=$0; sub(/^[[:space:]]*-[[:space:]]*/, "", line); sub(/[[:space:]]+#.*/, "", line); gsub(/"/, "", line); print line; next
          }
          in_files && /^[^[:space:]-]/ { in_files=0 }
        '\'' "$file"
      done
    '
  else
    local config acquisition_path acquisition_dir file
    config="$(cscli_run config show-yaml 2>/dev/null)"
    acquisition_path="$(printf '%s\n' "$config" | awk '/^[[:space:]]+acquisition_path:/ {sub(/^[^:]*:[[:space:]]*/, ""); gsub(/["'"'"']/, ""); print; exit}')"
    acquisition_dir="$(printf '%s\n' "$config" | awk '/^[[:space:]]+acquisition_dir:/ {sub(/^[^:]*:[[:space:]]*/, ""); gsub(/["'"'"']/, ""); print; exit}')"
    acquisition_path="${acquisition_path:-/etc/crowdsec/acquis.yaml}"
    acquisition_dir="${acquisition_dir:-/etc/crowdsec/acquis.d}"
    for file in "$acquisition_path" "$acquisition_dir"/*.yaml; do
      [[ -f "$file" ]] || continue
      awk '
        /^[[:space:]]*(filename|filenames):[[:space:]]*[^#[:space:]]/ {
          line=$0; sub(/^[^:]*:[[:space:]]*/, "", line); sub(/[[:space:]]+#.*/, "", line); gsub(/"/, "", line); print line; in_files=0; next
        }
        /^[[:space:]]*filenames:[[:space:]]*$/ { in_files=1; next }
        in_files && /^[[:space:]]*-[[:space:]]*/ {
          line=$0; sub(/^[[:space:]]*-[[:space:]]*/, "", line); sub(/[[:space:]]+#.*/, "", line); gsub(/"/, "", line); print line; next
        }
        in_files && /^[^[:space:]-]/ { in_files=0 }
      ' "$file"
    done
  fi | awk '{gsub(/\047/, "")} NF && !seen[$0]++'
}

# Reverse proxy access logs (Zoraxy, Nginx Proxy Manager, NPMplus, Traefik, Caddy, nginx, Apache)
# are also read by the Protection view. Error logs and other services are left out.
is_proxy_access_log() {
  local lower
  lower="$(printf '%s' "$1" | tr 'A-Z' 'a-z')"
  [[ "$lower" != *error* ]] || return 1
  [[ "$lower" == *access* || "$lower" == *proxy-host* || "$lower" == *zoraxy* || "$lower" == *traefik* || "$lower" == *caddy* || "$lower" == *npm* || "$lower" == */nginx/* || "$lower" == */apache2/* || "$lower" == */httpd/* ]]
}

detect_logs() {
  local paths mounts path type source destination best_source best_dest best_length relative root prefix
  local index=0 env_paths="" volumes="" protection_paths="" mapped lower
  paths="$(read_acquisition_paths)"
  [[ -n "$paths" ]] || { printf 'No file acquisitions found.\n'; return; }
  if [[ "$MODE" == "docker" ]]; then
    mounts="$(docker inspect --format '{{range .Mounts}}{{printf "%s\t%s\t%s\n" .Type .Source .Destination}}{{end}}' "$CONTAINER")"
  else
    mounts=""
  fi
  while IFS= read -r path; do
    best_source=""; best_dest=""; best_length=0
    if [[ "$MODE" == "docker" ]]; then
      while IFS=$'\t' read -r type source destination; do
        [[ "$type" == "bind" ]] || continue
        if [[ "$path" == "$destination" || "$path" == "$destination"/* ]] && ((${#destination} > best_length)); then
          best_source="$source"; best_dest="$destination"; best_length=${#destination}
        fi
      done <<< "$mounts"
    else
      prefix="$(printf '%s' "$path" | sed 's/[*?\[].*$//')"
      if [[ "$prefix" != "$path" ]]; then
        root="${prefix%/}"
        [[ -d "$root" ]] || root="$(dirname "$root")"
      else
        root="$path"
      fi
      if [[ -e "$root" ]]; then best_source="$root"; best_dest="$root"; fi
    fi
    if [[ -z "$best_source" ]]; then
      printf 'Skipped %s (source path is not accessible to CrowdSec Map)\n' "$path"
      continue
    fi
    relative="${path#"$best_dest"}"
    index=$((index + 1))
    mapped="/investigation/source-${index}${relative}"
    env_paths+="${env_paths:+,}${mapped}"
    if is_proxy_access_log "$path"; then protection_paths+="${protection_paths:+,}${mapped}"; fi
    LOG_SOURCES+=("$best_source")
    volumes+="      - ${best_source}:/investigation/source-${index}:ro"$'\n'
    printf 'Detected %s -> %s%s\n' "$path" "$best_source" "$relative"
  done <<< "$paths"
  [[ -n "$env_paths" ]] || { printf 'No acquisition file could be mapped automatically.\n'; return; }
  add_sibling_log_folders
  ENV_PATHS="$env_paths"
  PROTECTION_PATHS="$protection_paths"
  VOLUMES="${volumes%$'\n'}"
}

# Nginx Proxy Manager writes host logs to the folder "log" or "logs". If CrowdSec reads only
# one of them and the other exists next to it holding access logs, the map mounts the other
# one too (read-only, Protection view and Diagnostics then see every host), and the script
# says what CrowdSec itself still needs. CrowdSec's own setup is never changed here.
# Called from detect_logs: it updates that function's variables (volumes, protection_paths, index).
add_sibling_log_folders() {
  local source dir name other sibling read_dir seen=" " read=" "
  for read_dir in "${LOG_SOURCES[@]}"; do read+="$read_dir "; done
  for source in "${LOG_SOURCES[@]}"; do
    for dir in "$source" "$(dirname "$source")"; do
      name="$(basename "$dir")"
      case "$name" in log) other=logs ;; logs) other=log ;; *) continue ;; esac
      sibling="$(dirname "$dir")/$other"
      [[ -d "$sibling" && ! "$sibling" -ef "$dir" && "$seen" != *" $sibling "* && "$read" != *" $sibling "* ]] || continue
      ls "$sibling"/*_access.log >/dev/null 2>&1 || continue
      seen+="$sibling "
      index=$((index + 1))
      protection_paths+="${protection_paths:+,}/investigation/source-${index}/*_access.log"
      LOG_SOURCES+=("$sibling")
      volumes+="      - ${sibling}:/investigation/source-${index}:ro"$'\n'
      printf 'NOTE: CrowdSec reads %s, but %s also holds access logs (Nginx Proxy Manager can write to either). CrowdSec Map reads both now. CrowdSec itself does not: add %s to its acquisition and mount it into the CrowdSec container, otherwise attacks on those hosts are not detected (see docs/silent-proxy-hosts.md).\n' "$dir" "$sibling" "$sibling"
    done
  done
}

# CrowdSec Map runs as user node (uid 1000). Log files that "others" cannot read are invisible to it.
check_log_access() {
  local source file gid unreadable=() gids=() needs_root=false
  ((${#LOG_SOURCES[@]})) || return 0
  for source in "${LOG_SOURCES[@]}"; do
    while IFS= read -r file; do
      [[ -n "$file" ]] || continue
      unreadable+=("$file")
      if find "$file" -maxdepth 0 -perm -g=r 2>/dev/null | grep -q .; then
        gid="$(stat -c %g "$file" 2>/dev/null || true)"
        [[ -z "$gid" || " ${gids[*]:-} " == *" $gid "* ]] || gids+=("$gid")
      else
        needs_root=true
      fi
    done < <(find "$source" -maxdepth 2 -type f ! -perm -o=r 2>/dev/null)
  done
  ((${#unreadable[@]})) || { printf 'All detected log files are readable by the container user.\n'; return 0; }

  warn "The container runs as a normal user (uid 1000), but these log files are not world-readable:"
  printf '  %s\n' "${unreadable[@]:0:10}" >&2
  ((${#unreadable[@]} > 10)) && printf '  ... and %d more\n' "$((${#unreadable[@]} - 10))" >&2
  warn "Without access, the IP Investigation (log hit counts, 403 counts, log lines) and the Protection view will not see these files."

  local choice="$LOG_ACCESS"
  if [[ "$choice" == ask ]]; then
    if [[ -t 0 ]]; then
      printf 'Options:\n'
      if [[ "$needs_root" == false && ${#gids[@]} -gt 0 ]]; then printf '  [g] group_add the log group(s) %s to the container (recommended, no root)\n' "${gids[*]}"; fi
      printf '  [r] RUN_AS_ROOT=true: run the whole app as root again (everything works, less secure)\n'
      printf '  [n] do nothing (the files above stay unreadable)\n'
      read -rp "Choice [g/r/N]: " choice
      case "$choice" in g|G) choice=group ;; r|R) choice=root ;; *) choice=none ;; esac
    else
      choice=none
      warn "Not interactive: nothing changed. Re-run with --log-access group|root."
    fi
  fi
  case "$choice" in
    group)
      if [[ "$needs_root" == true || ${#gids[@]} -eq 0 ]]; then
        warn "Some files are not even group-readable, so group_add cannot help. Use --log-access root or chmod the files."
      else
        GROUP_ADD="${gids[*]}"; printf 'Will add group(s) %s via group_add.\n' "$GROUP_ADD"
      fi ;;
    root) RUN_AS_ROOT=true; printf 'Will set RUN_AS_ROOT=true.\n' ;;
    *) printf 'Log access unchanged.\n' ;;
  esac
}

# Whitelists view, "Allowlist IP" and the cscli fallback run `docker exec cscli` in the CrowdSec
# container, so they need the Docker socket. Everything else works through the LAPI.
choose_docker_socket() {
  [[ "$MODE" == "docker" && -n "$CONTAINER" ]] || return 0
  local answer="$DOCKER_SOCKET"
  if [[ "$answer" == ask ]]; then
    if [[ -t 0 ]]; then
      printf '\nDocker socket (optional)\n'
      printf '  Needed for: Whitelists view, "Allowlist IP" button, cscli fallback, log auto-detect.\n'
      printf '  Without it these features are disabled (the map, alerts, history, Protection and\n'
      printf '  "Delete decision" work through the LAPI anyway).\n'
      printf '  Risk: the socket gives the app root-equivalent access to this host. Use it only on a\n'
      printf '  trusted network or behind a login.\n'
      read -rp "Mount the Docker socket and use container '$CONTAINER'? [y/N] " answer
      case "$answer" in y|Y|yes) answer=yes ;; *) answer=no ;; esac
    else
      answer=no
      warn "Not interactive: Docker socket not enabled. Whitelists and Allowlist IP stay off. Re-run with --docker-socket yes to enable them."
    fi
  fi
  if [[ "$answer" == yes ]]; then
    SOCKET_ENABLED=true
    printf 'Will mount /var/run/docker.sock (read-only) and set CROWDSEC_CONTAINER=%s.\n' "$CONTAINER"
  else
    printf 'Docker socket not enabled: Whitelists view and "Allowlist IP" will show how to enable them later.\n'
  fi
}

# Sends one test message. The token goes through a curl config on stdin, never as an argument.
send_test_notification() {
  local kind="$1" url="$2" token="$3" text="CrowdSec Map setup: test message"
  command -v curl >/dev/null 2>&1 || { warn "curl not found: no test message sent."; return 0; }
  local ok=false
  case "$kind" in
    gotify) printf 'header = "X-Gotify-Key: %s"\n' "$token" | curl -fsS -m 10 -K - -o /dev/null -d "title=CrowdSec Map" -d "message=$text" "${url%/}/message" 2>/dev/null && ok=true ;;
    ntfy) { [[ -z "$token" ]] || printf 'header = "Authorization: Bearer %s"\n' "$token"; } | curl -fsS -m 10 -K - -o /dev/null -H "Title: CrowdSec Map" -d "$text" "$url" 2>/dev/null && ok=true ;;
    webhook) curl -fsS -m 10 -o /dev/null -H 'Content-Type: application/json' -d "{\"event\":\"test\",\"message\":\"$text\"}" "$url" 2>/dev/null && ok=true ;;
  esac
  if [[ "$ok" == true ]]; then printf 'Test message sent. Check your device.\n'; else warn "The test message could not be sent. Check the URL and token; the settings were saved anyway."; fi
}

configure_notifications() {
  local kind="$NOTIFY_MODE" answer url="$NOTIFY_URL" token="$NOTIFY_TOKEN" app="$APP_URL_VALUE"
  if [[ "$(env_value BAN_NOTIFY_ENABLED)" == true || -n "$(env_value BAN_NOTIFY_GOTIFY_URL)$(env_value BAN_NOTIFY_NTFY_URL)$(env_value BAN_NOTIFY_WEBHOOK_URL)" ]]; then
    printf 'Notifications are already configured; left unchanged.\n'
    return 0
  fi
  if [[ "$kind" == ask ]]; then
    if [[ -t 0 ]]; then
      printf '\nBan messages (optional)\n  1) Gotify   2) ntfy   3) Webhook   n) none (more channels: docs/notifications.md)\n'
      read -rp "Channel [1/2/3/N]: " answer
      case "$answer" in 1) kind=gotify ;; 2) kind=ntfy ;; 3) kind=webhook ;; *) kind=none ;; esac
    else
      kind=none
    fi
  fi
  [[ "$kind" != none ]] || { printf 'No notification channel configured.\n'; return 0; }
  if [[ -z "$url" ]]; then
    [[ -t 0 ]] || fail "--notify $kind needs --notify-url."
    case "$kind" in
      gotify) read -rp "Gotify server URL (for example http://gotify:80): " url ;;
      ntfy) read -rp "ntfy topic URL (for example https://ntfy.sh/my-secret-topic): " url ;;
      webhook) read -rp "Webhook URL: " url ;;
    esac
  fi
  [[ "$url" =~ ^https?://[^[:space:]]+$ ]] || fail "The notification URL must start with http:// or https://"
  if [[ "$kind" == gotify && -z "$token" ]]; then
    [[ -t 0 ]] || fail "--notify gotify needs --notify-token-stdin."
    IFS= read -rsp "Gotify application token: " token; printf '\n'
    [[ -n "$token" ]] || fail "Gotify needs a token."
  elif [[ "$kind" == ntfy && -z "$token" && -t 0 ]]; then
    IFS= read -rsp "ntfy token (only for a protected topic, Enter to skip): " token; printf '\n'
  fi
  if [[ -z "$app" && -z "$(env_value APP_URL)" && -t 0 ]]; then
    read -rp "Address you open the map with, for links in messages (for example http://192.168.1.10:8088, Enter to skip): " app
  fi
  [[ -z "$app" || "$app" =~ ^https?://[^[:space:]]+$ ]] || fail "--app-url must start with http:// or https://"
  case "$kind" in
    gotify) set_env BAN_NOTIFY_GOTIFY_URL "${url%/}"; set_env BAN_NOTIFY_GOTIFY_TOKEN "$token" ;;
    ntfy) set_env BAN_NOTIFY_NTFY_URL "$url"; [[ -z "$token" ]] || set_env BAN_NOTIFY_NTFY_TOKEN "$token" ;;
    webhook) set_env BAN_NOTIFY_WEBHOOK_URL "$url" ;;
  esac
  set_env BAN_NOTIFY_ENABLED true
  [[ -z "$app" || -n "$(env_value APP_URL)" ]] || set_env APP_URL "${app%/}"
  printf 'Notifications set up: %s. Sending a test message ...\n' "$kind"
  send_test_notification "$kind" "$url" "$token"
}

# Protection view: uses the proxy access logs found in the CrowdSec acquisition (already mounted
# read-only for the Investigation). An existing PROTECTION_LOG_PATHS is never replaced.
configure_protection() {
  [[ -n "$PROTECTION_PATHS" ]] || return 0
  if [[ -n "$(env_value PROTECTION_LOG_PATHS)" ]]; then
    printf 'PROTECTION_LOG_PATHS is already set; left unchanged.\n'
    return 0
  fi
  set_env PROTECTION_LOG_PATHS "$PROTECTION_PATHS"
  printf 'Protection view: set PROTECTION_LOG_PATHS=%s (proxy access logs found in the CrowdSec acquisition).\n' "$PROTECTION_PATHS"
}

# Optional first-run settings written to the env file. Existing values are never replaced.
configure_login() {
  local answer="$AUTH_MODE" password
  if [[ -n "$(env_value AUTH_USER)" && -n "$(env_value AUTH_PASSWORD)" ]]; then
    printf 'Login already configured (AUTH_USER=%s); left unchanged.\n' "$(env_value AUTH_USER)"
    return 0
  fi
  if [[ "$answer" == ask ]]; then
    if [[ -t 0 ]]; then
      printf '\nLogin (recommended)\n'
      printf '  Viewing the map stays open; changes, log lines and diagnostics ask for the login\n'
      printf '  (AUTH_SCOPE=actions). A random password is generated and shown once.\n'
      read -rp "Create a login with user '$AUTH_USER_NAME'? [Y/n] " answer
      case "$answer" in n|N|no) answer=no ;; *) answer=yes ;; esac
    else
      answer=no
      warn "Not interactive: no login created. Re-run with --auth yes to create one."
    fi
  fi
  if [[ "$answer" != yes ]]; then printf 'No login created: the app is open to everyone who can reach it.\n'; return 0; fi
  password="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24 || true)"
  [[ ${#password} -eq 24 ]] || fail "Could not generate a password."
  set_env AUTH_USER "$AUTH_USER_NAME"
  set_env AUTH_PASSWORD "$password"
  [[ -n "$(env_value AUTH_SCOPE)" ]] || set_env AUTH_SCOPE actions
  LOGIN_ENABLED=true
  printf 'Login created in %s. Write the password down now; it is not shown again:\n  user:     %s\n  password: %s\n' "$ENV_FILE" "$AUTH_USER_NAME" "$password"
}

configure_actions() {
  local answer="$ACTIONS_MODE" has_login=false
  [[ "$(env_value ACTIONS_ENABLED)" == true ]] && { printf 'ACTIONS_ENABLED is already true; left unchanged.\n'; return 0; }
  [[ -n "$(env_value AUTH_USER)" && -n "$(env_value AUTH_PASSWORD)" ]] && has_login=true
  if [[ "$has_login" == false || "$SOCKET_ENABLED" == false ]]; then
    [[ "$answer" != yes ]] || warn "--actions yes ignored: it needs a login (--auth yes) and the Docker socket (--docker-socket yes)."
    printf 'Action buttons stay off (they need a login and the Docker socket).\n'
    return 0
  fi
  if [[ "$answer" == ask ]]; then
    if [[ -t 0 ]]; then
      printf '\nAction buttons\n  Delete decision, Allowlist IP and Ban IP change the real CrowdSec. They ask for the login.\n'
      read -rp "Enable them (ACTIONS_ENABLED=true)? [y/N] " answer
      case "$answer" in y|Y|yes) answer=yes ;; *) answer=no ;; esac
    else
      answer=no
    fi
  fi
  if [[ "$answer" == yes ]]; then set_env ACTIONS_ENABLED true; printf 'Set ACTIONS_ENABLED=true.\n'; else printf 'Action buttons stay off.\n'; fi
}

detect_timezone() {
  local tz=""
  [[ -n "$(env_value TZ)" ]] && return 0
  if [[ -r /etc/timezone ]]; then tz="$(head -n1 /etc/timezone)"; fi
  if [[ -z "$tz" ]] && command -v timedatectl >/dev/null 2>&1; then tz="$(timedatectl show -p Timezone --value 2>/dev/null || true)"; fi
  if [[ -z "$tz" && -L /etc/localtime ]]; then tz="$(readlink /etc/localtime)"; tz="${tz#*zoneinfo/}"; fi
  if [[ "$tz" =~ ^[A-Za-z0-9_+/-]+$ ]]; then set_env TZ "$tz"; printf 'Set TZ=%s (from this host).\n' "$tz"; fi
}

write_override() {
  [[ "$MODE" == "native" ]] && EXTRA_HOSTS=$'    extra_hosts:\n      - "host.docker.internal:host-gateway"\n'
  if [[ -z "$ENV_PATHS" && -z "$EXTRA_HOSTS" && -z "$NETWORK" && -z "$GROUP_ADD" && -z "$RUN_AS_ROOT" && "$SOCKET_ENABLED" == false ]]; then return; fi
  {
    printf '# Generated by scripts/autosetup-crowdsec-map.sh\nservices:\n  crowdsec-map:\n'
    [[ -z "$EXTRA_HOSTS" ]] || printf '%s' "$EXTRA_HOSTS"
    [[ -z "$NETWORK" ]] || printf '    networks:\n      - crowdsec_net\n'
    if [[ -n "$GROUP_ADD" ]]; then
      printf '    group_add:\n'
      for gid in $GROUP_ADD; do printf '      - "%s"\n' "$gid"; done
    fi
    if [[ -n "$ENV_PATHS" || -n "$RUN_AS_ROOT" || "$SOCKET_ENABLED" == true ]]; then
      printf '    environment:\n'
      [[ "$SOCKET_ENABLED" == false ]] || printf '      CROWDSEC_CONTAINER: "%s"\n' "$CONTAINER"
      [[ -z "$ENV_PATHS" ]] || printf '      INVESTIGATION_LOG_PATHS: "%s"\n' "$ENV_PATHS"
      [[ -z "$RUN_AS_ROOT" ]] || printf '      RUN_AS_ROOT: "true"\n'
    fi
    if [[ -n "$ENV_PATHS" || "$SOCKET_ENABLED" == true ]]; then
      printf '    volumes:\n'
      [[ "$SOCKET_ENABLED" == false ]] || printf '      - /var/run/docker.sock:/var/run/docker.sock:ro\n'
      [[ -z "$ENV_PATHS" ]] || printf '%s\n' "$VOLUMES"
    fi
    [[ -z "$NETWORK" ]] || printf 'networks:\n  crowdsec_net:\n    external: true\n    name: %s\n' "$NETWORK"
  } > "$OVERRIDE_FILE"
  printf 'Wrote %s; review the mounts and network before starting.\n' "$OVERRIDE_FILE"
}

check_setup() {
  local errors=0 value
  printf '%-28s %s\n' "Installation type" "$MODE"
  printf '%-28s %s\n' "CrowdSec container" "${CONTAINER:-native}"
  printf '%-28s %s\n' "Detected LAPI URL" "$LAPI_URL"
  for key in LAPI_URL LAPI_LOGIN LAPI_PASSWORD LAPI_API_KEY CTI_API_KEY; do
    value="$(env_value "$key")"
    printf '%-28s %s\n' "$key" "$([[ -n "$value" ]] && echo configured || echo missing)"
    [[ -n "$value" || "$key" == CTI_API_KEY ]] || errors=$((errors + 1))
  done
  printf '%-28s %s\n' "Login (AUTH_USER)" "$([[ -n "$(env_value AUTH_USER)" && -n "$(env_value AUTH_PASSWORD)" ]] && echo configured || echo "not set (app is open)")"
  printf '%-28s %s\n' "Ban messages" "$([[ "$(env_value BAN_NOTIFY_ENABLED)" == true ]] && echo enabled || echo "off")"
  printf '%-28s %s\n' "PROTECTION_LOG_PATHS" "$([[ -n "$(env_value PROTECTION_LOG_PATHS)" ]] && echo configured || echo "not set (default Zoraxy path)")"
  printf '%-28s %s\n' "ACTIONS_ENABLED" "$([[ "$(env_value ACTIONS_ENABLED)" == true ]] && echo true || echo false)"
  for kind in machines bouncers; do
    if registered "$kind"; then value=present; else value=missing; errors=$((errors + 1)); fi
    printf '%-28s %s\n' "$kind registration" "$value"
  done
  [[ -f "$OVERRIDE_FILE" ]] && value="$OVERRIDE_FILE" || value="not generated"
  printf '%-28s %s\n' "Investigation override" "$value"
  return "$errors"
}

say "CrowdSec Map setup"
if [[ "$CHECK_ONLY" == true ]]; then check_setup; exit $?; fi
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
set_env LAPI_URL "$LAPI_URL"
configure_machine
configure_bouncer
if [[ -n "$CTI_KEY" ]]; then set_env CTI_API_KEY "$CTI_KEY"; printf 'Stored CTI_API_KEY.\n'; fi
if [[ "$DETECT_LOGS" == true ]]; then say "Detecting file acquisitions"; detect_logs; check_log_access; fi
choose_docker_socket
configure_protection
say "First-run settings"
configure_login
configure_actions
configure_notifications
detect_timezone
write_override
say "Configuration summary"
check_setup || true
if [[ -f "$OVERRIDE_FILE" ]]; then
  printf '\nNext: docker compose -f docker-compose.image.yml -f %s config\n' "$OVERRIDE_FILE"
  printf '      docker compose -f docker-compose.image.yml -f %s up -d\n' "$OVERRIDE_FILE"
else
  printf '\nNext: docker compose -f docker-compose.image.yml up -d\n'
fi
