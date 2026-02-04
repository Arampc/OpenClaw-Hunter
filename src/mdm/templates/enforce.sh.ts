/**
 * Shell enforcement script template for MDM deployment.
 * Targets macOS and Linux systems.
 */

import { VERSION, COMPANY } from '../../branding.js';

export interface EnforceShellOptions {
  webhookUrl?: string;
  webhookToken?: string;
  gatewayPort?: number;
  verbose?: boolean;
  dryRun?: boolean;
  quarantine?: boolean;
}

/**
 * Escape a string for safe use in shell scripts.
 * Escapes characters that could enable shell injection.
 */
function escapeShellString(str: string): string {
  // Remove null bytes
  let escaped = str.replace(/\0/g, '');
  // Escape backslashes first, then single quotes
  escaped = escaped.replace(/\\/g, '\\\\');
  escaped = escaped.replace(/'/g, "'\\''");
  // Escape special shell characters
  escaped = escaped.replace(/\$/g, '\\$');
  escaped = escaped.replace(/`/g, '\\`');
  escaped = escaped.replace(/"/g, '\\"');
  escaped = escaped.replace(/!/g, '\\!');
  return escaped;
}

/**
 * Validate URL format for MDM scripts.
 */
function validateMdmUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Invalid protocol');
    }
    return escapeShellString(url);
  } catch {
    throw new Error(`Invalid webhook URL: ${url}`);
  }
}

/**
 * Generate enforcement shell script.
 */
export function generateEnforceShellScript(options: EnforceShellOptions = {}): string {
  const {
    webhookUrl,
    webhookToken,
    gatewayPort = 18789,
    verbose = false,
    dryRun = false,
    quarantine = false,
  } = options;

  // Validate and sanitize inputs to prevent shell injection
  const safeWebhookUrl = webhookUrl ? validateMdmUrl(webhookUrl) : undefined;
  const safeWebhookToken = webhookToken ? escapeShellString(webhookToken) : undefined;

  // Validate gateway port
  if (gatewayPort < 1 || gatewayPort > 65535 || !Number.isInteger(gatewayPort)) {
    throw new Error(`Invalid gateway port: ${gatewayPort}`);
  }

  const webhookSection = safeWebhookUrl
    ? `
# Webhook configuration
WEBHOOK_URL="${safeWebhookUrl}"
${safeWebhookToken ? `WEBHOOK_TOKEN="${safeWebhookToken}"` : 'WEBHOOK_TOKEN=""'}

send_webhook() {
    local status="$1"
    local severity="$2"
    local details="$3"
    
    local payload
    payload=$(cat <<PAYLOAD
{
    "event": "openclaw.enforcement",
    "version": "1.0",
    "timestamp": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
    "status": "$status",
    "severity": "$severity",
    "host": {
        "hostname": "$(hostname)",
        "os": "$(uname -s)",
        "arch": "$(uname -m)",
        "user": "$USER"
    },
    "actions": "$details",
    "dryRun": ${dryRun},
    "source": {
        "tool": "nox-openclaw-detector",
        "version": "${VERSION}",
        "vendor": "${COMPANY}"
    }
}
PAYLOAD
)

    local auth_header=""
    if [[ -n "$WEBHOOK_TOKEN" ]]; then
        auth_header="-H \\"Authorization: Bearer $WEBHOOK_TOKEN\\""
    fi
    
    curl -s -X POST "$WEBHOOK_URL" \\
        -H "Content-Type: application/json" \\
        $auth_header \\
        -d "$payload" \\
        --connect-timeout 10 \\
        --max-time 30 > /dev/null 2>&1 || true
}
`
    : '';

  const verboseLog = verbose
    ? `
log_verbose() {
    echo "[DEBUG] $(date '+%Y-%m-%d %H:%M:%S') $1"
}
`
    : `
log_verbose() { :; }  # No-op when not verbose
`;

  const dryRunCheck = dryRun
    ? `
DRY_RUN=true
execute() {
    log_action "[DRY RUN] Would execute: $*"
}
`
    : `
DRY_RUN=false
execute() {
    "$@"
}
`;

  const quarantineSection = quarantine
    ? `
# Quarantine configuration
QUARANTINE_BASE="/var/nox-quarantine"
QUARANTINE_ID="$(date +%Y%m%d_%H%M%S)_$(whoami)"
QUARANTINE_DIR="$QUARANTINE_BASE/$QUARANTINE_ID"

setup_quarantine() {
    if [[ $DRY_RUN == true ]]; then
        log_action "[DRY RUN] Would create quarantine directory: $QUARANTINE_DIR"
        return
    fi
    
    mkdir -p "$QUARANTINE_DIR/binaries"
    mkdir -p "$QUARANTINE_DIR/config"
    mkdir -p "$QUARANTINE_DIR/services"
    
    # Create manifest
    cat > "$QUARANTINE_DIR/manifest.json" <<MANIFEST
{
    "id": "$QUARANTINE_ID",
    "timestamp": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")",
    "hostname": "$(hostname)",
    "user": "$(whoami)",
    "artifacts": []
}
MANIFEST
    
    log_action "Quarantine directory created: $QUARANTINE_DIR"
}

quarantine_file() {
    local src="$1"
    local category="$2"
    local dest="$QUARANTINE_DIR/$category/$(basename "$src")"
    
    if [[ $DRY_RUN == true ]]; then
        log_action "[DRY RUN] Would quarantine: $src -> $dest"
        return
    fi
    
    if [[ -e "$src" ]]; then
        mv "$src" "$dest" 2>/dev/null || cp -r "$src" "$dest" && rm -rf "$src"
        log_action "Quarantined: $src -> $dest"
    fi
}
`
    : `
quarantine_file() {
    local src="$1"
    # No quarantine, just remove
    remove_path "$src"
}
`;

  return `#!/bin/bash
# ==============================================================================
# Nox OpenClaw Enforcement Script
# ==============================================================================
# Generated by nox-openclaw-detector v${VERSION}
# ${COMPANY} - https://nox.security
#
# WARNING: This script will remove OpenClaw installations!
# Run with sudo/root for full enforcement capabilities.
#
# Exit Codes:
#   0 - Enforcement successful
#   1 - Enforcement partially failed
#   2 - Script error
#   3 - Nothing to enforce (clean system)
#
# Usage:
#   sudo ./enforce-openclaw.sh
#   sudo ./enforce-openclaw.sh --verbose
# ==============================================================================

set -o pipefail

# Configuration
GATEWAY_PORT=${gatewayPort}
ENFORCEMENT_ACTIONS=()
FAILED_ACTIONS=()
OPENCLAW_DETECTED=false

# Set defaults for environment variables that may be unset when running as root
HOME="\${HOME:-/root}"
USER="\${USER:-root}"
${verboseLog}
${dryRunCheck}
${webhookSection}
${quarantine ? quarantineSection : ''}

# Log enforcement action
log_action() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    echo "$msg"
    ENFORCEMENT_ACTIONS+=("$1")
}

# Log failed action
log_failure() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] FAILED: $1"
    echo "$msg" >&2
    FAILED_ACTIONS+=("$1")
}

# Remove file or directory
remove_path() {
    local path="$1"
    
    if [[ ! -e "$path" ]]; then
        return 0
    fi
    
    OPENCLAW_DETECTED=true
    
    if [[ $DRY_RUN == true ]]; then
        log_action "[DRY RUN] Would remove: $path"
        return 0
    fi
    
    if rm -rf "$path" 2>/dev/null; then
        log_action "Removed: $path"
        return 0
    else
        log_failure "Could not remove: $path"
        return 1
    fi
}

# Check if running as root
check_privileges() {
    if [[ $EUID -ne 0 ]]; then
        echo "Warning: Not running as root. Some enforcement actions may fail."
        echo "For complete enforcement, run: sudo $0"
        echo ""
    fi
}

# Kill OpenClaw processes
kill_processes() {
    log_action "Checking for OpenClaw processes..."
    
    local pids
    pids=$(pgrep -f "openclaw" 2>/dev/null || true)
    
    if [[ -n "$pids" ]]; then
        OPENCLAW_DETECTED=true
        
        if [[ $DRY_RUN == true ]]; then
            log_action "[DRY RUN] Would kill processes: $pids"
            return 0
        fi
        
        for pid in $pids; do
            if kill -9 "$pid" 2>/dev/null; then
                log_action "Killed process: $pid"
            else
                log_failure "Could not kill process: $pid"
            fi
        done
    else
        log_verbose "No OpenClaw processes found"
    fi
}

# Stop and disable launchd services (macOS)
enforce_launchd() {
    if [[ "$(uname -s)" != "Darwin" ]]; then
        return
    fi
    
    log_action "Checking launchd services..."
    
    local plist_patterns=("bot.molt" "openclaw")
    local search_dirs=(
        "$HOME/Library/LaunchAgents"
        "/Library/LaunchAgents"
        "/Library/LaunchDaemons"
    )
    
    for dir in "\${search_dirs[@]}"; do
        if [[ ! -d "$dir" ]]; then
            continue
        fi
        
        for pattern in "\${plist_patterns[@]}"; do
            for plist in "$dir"/*"$pattern"*.plist; do
                if [[ -f "$plist" ]]; then
                    OPENCLAW_DETECTED=true
                    
                    if [[ $DRY_RUN == true ]]; then
                        log_action "[DRY RUN] Would unload and remove: $plist"
                        continue
                    fi
                    
                    # Unload the service
                    launchctl unload "$plist" 2>/dev/null || true
                    launchctl bootout system "$plist" 2>/dev/null || true
                    launchctl bootout gui/$(id -u) "$plist" 2>/dev/null || true
                    
                    # Quarantine or remove the plist
                    ${quarantine ? 'quarantine_file "$plist" "services"' : 'remove_path "$plist"'}
                    
                    log_action "Disabled launchd service: $plist"
                fi
            done
        done
    done
}

# Stop and disable systemd services (Linux)
enforce_systemd() {
    if ! command -v systemctl &>/dev/null; then
        return
    fi
    
    log_action "Checking systemd services..."
    
    local service_names=("openclaw" "openclaw.service" "bot.molt.gateway")
    
    for service in "\${service_names[@]}"; do
        if systemctl list-unit-files "$service" &>/dev/null 2>&1; then
            OPENCLAW_DETECTED=true
            
            if [[ $DRY_RUN == true ]]; then
                log_action "[DRY RUN] Would stop and disable: $service"
                continue
            fi
            
            systemctl stop "$service" 2>/dev/null || true
            systemctl disable "$service" 2>/dev/null || true
            log_action "Stopped and disabled systemd service: $service"
        fi
    done
    
    # Remove service files
    local service_paths=(
        "/etc/systemd/system/openclaw.service"
        "/usr/lib/systemd/system/openclaw.service"
        "$HOME/.config/systemd/user/openclaw.service"
    )
    
    for service_path in "\${service_paths[@]}"; do
        if [[ -f "$service_path" ]]; then
            OPENCLAW_DETECTED=true
            ${quarantine ? 'quarantine_file "$service_path" "services"' : 'remove_path "$service_path"'}
        fi
    done
    
    # Reload systemd
    if [[ $DRY_RUN == false ]]; then
        systemctl daemon-reload 2>/dev/null || true
    fi
}

# Remove CLI binaries
remove_cli_binaries() {
    log_action "Checking for CLI binaries..."
    
    local cli_paths=(
        "/usr/local/bin/openclaw"
        "/opt/homebrew/bin/openclaw"
        "/usr/bin/openclaw"
        "$HOME/.local/bin/openclaw"
        "$HOME/bin/openclaw"
    )
    
    for cli_path in "\${cli_paths[@]}"; do
        if [[ -f "$cli_path" ]]; then
            OPENCLAW_DETECTED=true
            ${quarantine ? 'quarantine_file "$cli_path" "binaries"' : 'remove_path "$cli_path"'}
        fi
    done
}

# Remove macOS app bundle
remove_app_bundle() {
    if [[ "$(uname -s)" != "Darwin" ]]; then
        return
    fi
    
    log_action "Checking for macOS app bundle..."
    
    local app_paths=(
        "/Applications/OpenClaw.app"
        "$HOME/Applications/OpenClaw.app"
    )
    
    for app_path in "\${app_paths[@]}"; do
        if [[ -d "$app_path" ]]; then
            OPENCLAW_DETECTED=true
            ${quarantine ? 'quarantine_file "$app_path" "binaries"' : 'remove_path "$app_path"'}
        fi
    done
}

# Remove configuration directories
remove_config_directories() {
    log_action "Checking for configuration directories..."
    
    # Current user
    if [[ -d "$HOME/.openclaw" ]]; then
        OPENCLAW_DETECTED=true
        ${quarantine ? 'quarantine_file "$HOME/.openclaw" "config"' : 'remove_path "$HOME/.openclaw"'}
    fi
    
    # Other users (requires root)
    if [[ $EUID -eq 0 ]]; then
        for user_home in /Users/* /home/*; do
            local config_dir="$user_home/.openclaw"
            if [[ -d "$config_dir" && "$config_dir" != "$HOME/.openclaw" ]]; then
                OPENCLAW_DETECTED=true
                ${quarantine ? 'quarantine_file "$config_dir" "config"' : 'remove_path "$config_dir"'}
            fi
        done
    fi
}

# Clean Docker artifacts
clean_docker() {
    if ! command -v docker &>/dev/null; then
        return
    fi
    
    log_action "Checking for Docker artifacts..."
    
    # Stop and remove containers
    local containers
    containers=$(docker ps -a --filter "name=openclaw" --format "{{.ID}}" 2>/dev/null || true)
    
    if [[ -n "$containers" ]]; then
        OPENCLAW_DETECTED=true
        
        if [[ $DRY_RUN == true ]]; then
            log_action "[DRY RUN] Would remove Docker containers: $containers"
        else
            for container in $containers; do
                docker stop "$container" 2>/dev/null || true
                docker rm -f "$container" 2>/dev/null || true
                log_action "Removed Docker container: $container"
            done
        fi
    fi
    
    # Remove images
    local images
    images=$(docker images --filter "reference=*openclaw*" --format "{{.ID}}" 2>/dev/null || true)
    
    if [[ -n "$images" ]]; then
        OPENCLAW_DETECTED=true
        
        if [[ $DRY_RUN == true ]]; then
            log_action "[DRY RUN] Would remove Docker images: $images"
        else
            for image in $images; do
                docker rmi -f "$image" 2>/dev/null || true
                log_action "Removed Docker image: $image"
            done
        fi
    fi
}

# Block gateway port (optional isolation)
block_gateway_port() {
    if [[ "${options.quarantine ? 'true' : 'false'}" != "true" ]]; then
        return
    fi
    
    log_action "Blocking gateway port $GATEWAY_PORT..."
    
    if [[ $DRY_RUN == true ]]; then
        log_action "[DRY RUN] Would block port $GATEWAY_PORT"
        return
    fi
    
    if [[ "$(uname -s)" == "Darwin" ]]; then
        # macOS: use pf
        echo "block drop out proto tcp from any to any port $GATEWAY_PORT" | pfctl -ef - 2>/dev/null && \
            log_action "Blocked port $GATEWAY_PORT via pf" || \
            log_failure "Could not block port via pf"
    else
        # Linux: use iptables
        iptables -A OUTPUT -p tcp --dport "$GATEWAY_PORT" -j DROP 2>/dev/null && \
            log_action "Blocked port $GATEWAY_PORT via iptables" || \
            log_failure "Could not block port via iptables"
    fi
}

# Main enforcement routine
main() {
    echo "=============================================="
    echo "Nox OpenClaw Enforcement"
    echo "=============================================="
    ${dryRun ? 'echo "[DRY RUN MODE - No changes will be made]"' : ''}
    echo ""
    
    check_privileges
    
    ${quarantine ? 'setup_quarantine' : ''}
    
    # Execute enforcement actions in order
    kill_processes
    enforce_launchd
    enforce_systemd
    remove_cli_binaries
    remove_app_bundle
    remove_config_directories
    clean_docker
    block_gateway_port
    
    # Compile results
    local actions_string=""
    if [[ \${#ENFORCEMENT_ACTIONS[@]} -gt 0 ]]; then
        actions_string=$(IFS="; "; echo "\${ENFORCEMENT_ACTIONS[*]}")
    fi
    
    echo ""
    echo "=============================================="
    echo "Enforcement Summary"
    echo "=============================================="
    
    # Send webhook notification
    ${safeWebhookUrl ? `
    if [[ $OPENCLAW_DETECTED == true ]]; then
        if [[ \${#FAILED_ACTIONS[@]} -eq 0 ]]; then
            send_webhook "success" "high" "$actions_string"
        else
            send_webhook "partial" "high" "$actions_string"
        fi
    else
        send_webhook "clean" "info" "No OpenClaw installation found"
    fi
    ` : ''}
    
    if [[ $OPENCLAW_DETECTED == false ]]; then
        echo "No OpenClaw installation detected. System is clean."
        exit 3
    elif [[ \${#FAILED_ACTIONS[@]} -gt 0 ]]; then
        echo "Enforcement partially completed with \${#FAILED_ACTIONS[@]} failures:"
        for failure in "\${FAILED_ACTIONS[@]}"; do
            echo "  - $failure"
        done
        exit 1
    else
        echo "Enforcement completed successfully."
        echo "Actions taken: \${#ENFORCEMENT_ACTIONS[@]}"
        ${quarantine ? 'echo "Quarantine location: $QUARANTINE_DIR"' : ''}
        exit 0
    fi
}

# Run main function
main "$@"
`;
}

/**
 * Get script metadata for documentation.
 */
export function getEnforceShellMetadata() {
  return {
    filename: 'enforce-openclaw.sh',
    extension: '.sh',
    platform: 'unix',
    description: 'Shell enforcement script for macOS and Linux',
    requirements: ['bash 4.0+', 'Root/sudo access (recommended)', 'Standard Unix utilities'],
    exitCodes: {
      0: 'Enforcement successful',
      1: 'Enforcement partially failed',
      2: 'Script error',
      3: 'Nothing to enforce (clean system)',
    },
  };
}
