#!/usr/bin/env bash
# Installs the CrowdSec Map Unraid template and can pre-fill it from what runs on this server.
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: install-template.sh [main] [--detect] [--enable-docker-socket | --no-docker-socket]

  main                    Branch to download the template from (default: main)
  --detect                Detect a running Nginx Proxy Manager and pre-fill the Protection
                          log settings (PROTECTION_LOG_PATHS and the read-only log mount)
  --enable-docker-socket  Detect the CrowdSec container, set CROWDSEC_CONTAINER and add the
                          Docker Socket path (Whitelists view, Allowlist IP, log auto-detect).
                          WARNING: the Docker socket gives the app practically root access.

  --no-docker-socket      Do not ask about the Docker socket.

Without either flag the script asks (when run in a terminal). Nothing else is enabled without
the matching flag. Existing containers are not changed; apply the
template again in Unraid (Add Container) or edit the container by hand.
USAGE
}

branch="main"; detect=false; socket=false; ask_socket=true
for arg in "$@"; do
  case "$arg" in
    main|dev) branch="$arg" ;;
    --detect) detect=true ;;
    --enable-docker-socket) socket=true; ask_socket=false ;;
    --no-docker-socket) ask_socket=false ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done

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
  sed -E -i "/Name=\"$name\"/{ s#/>\$#>${value}</Config>#; t; s#>[^<]*</Config>\$#>${value}</Config>#; }" "$temporary_file"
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

if [[ "$detect" == true ]]; then
  npm="$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /nginx-proxy-manager|nginxproxymanager/ {print $1; exit}')"
  if [[ -n "$npm" ]]; then
    data_source="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}' "$npm")"
    if [[ -n "$data_source" && -d "$data_source/logs" ]]; then
      set_config "Investigation Logs" "$data_source/logs"
      set_config "Protection Log Paths" "/host-logs/*_access.log"
      check_log_access "$data_source/logs"
      echo "Nginx Proxy Manager '$npm' found: mounting $data_source/logs read-only at /host-logs, PROTECTION_LOG_PATHS=/host-logs/*_access.log."
    else
      echo "Nginx Proxy Manager '$npm' found, but its /data/logs directory is not a host path I can read." >&2
    fi
  else
    echo "No Nginx Proxy Manager container found; Protection log settings stay empty."
  fi
fi

if [[ -f "$template_file" ]]; then
  cp "$template_file" "${template_file}.bak"
fi
mv "$temporary_file" "$template_file"
trap - EXIT

echo "Installed ${branch} template: ${template_file}"
[[ -f "${template_file}.bak" ]] && echo "Previous template backup: ${template_file}.bak"
exit 0
