/**
 * PowerShell enforcement script template for MDM deployment.
 * Targets Windows systems.
 */

import { VERSION, COMPANY } from '../../branding.js';

export interface EnforcePowerShellOptions {
  webhookUrl?: string;
  webhookToken?: string;
  gatewayPort?: number;
  verbose?: boolean;
  dryRun?: boolean;
  quarantine?: boolean;
}

/**
 * Escape a string for safe use in PowerShell scripts.
 * Escapes characters that could enable script injection.
 */
function escapePowerShellString(str: string): string {
  // Remove null bytes
  let escaped = str.replace(/\0/g, '');
  // Escape backticks (PowerShell escape character)
  escaped = escaped.replace(/`/g, '``');
  // Escape dollar signs (variable interpolation)
  escaped = escaped.replace(/\$/g, '`$');
  // Escape double quotes
  escaped = escaped.replace(/"/g, '`"');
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
    return escapePowerShellString(url);
  } catch {
    throw new Error(`Invalid webhook URL: ${url}`);
  }
}

/**
 * Generate enforcement PowerShell script.
 */
export function generateEnforcePowerShellScript(options: EnforcePowerShellOptions = {}): string {
  const {
    webhookUrl,
    webhookToken,
    gatewayPort = 18789,
    verbose = false,
    dryRun = false,
    quarantine = false,
  } = options;

  // Validate and sanitize inputs to prevent script injection
  const safeWebhookUrl = webhookUrl ? validateMdmUrl(webhookUrl) : undefined;
  const safeWebhookToken = webhookToken ? escapePowerShellString(webhookToken) : undefined;

  // Validate gateway port
  if (gatewayPort < 1 || gatewayPort > 65535 || !Number.isInteger(gatewayPort)) {
    throw new Error(`Invalid gateway port: ${gatewayPort}`);
  }

  const webhookSection = safeWebhookUrl
    ? `
# Webhook configuration
$WebhookUrl = "${safeWebhookUrl}"
$WebhookToken = "${safeWebhookToken || ''}"

function Send-Webhook {
    param(
        [string]$Status,
        [string]$Severity,
        [string]$Details
    )
    
    $payload = @{
        event = "openclaw.enforcement"
        version = "1.0"
        timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        status = $Status
        severity = $Severity
        host = @{
            hostname = $env:COMPUTERNAME
            os = "Windows"
            osVersion = [System.Environment]::OSVersion.VersionString
            arch = $env:PROCESSOR_ARCHITECTURE
            user = $env:USERNAME
            domain = $env:USERDOMAIN
        }
        actions = $Details
        dryRun = $${dryRun ? 'true' : 'false'}
        source = @{
            tool = "nox-openclaw-detector"
            version = "${VERSION}"
            vendor = "${COMPANY}"
        }
    } | ConvertTo-Json -Depth 10
    
    try {
        $headers = @{
            "Content-Type" = "application/json"
        }
        if ($WebhookToken) {
            $headers["Authorization"] = "Bearer $WebhookToken"
        }
        
        Invoke-RestMethod -Uri $WebhookUrl -Method Post -Headers $headers -Body $payload -TimeoutSec 30 -ErrorAction SilentlyContinue | Out-Null
    } catch {
        # Silently ignore webhook errors
    }
}
`
    : '';

  const verboseLog = verbose
    ? `
function Write-VerboseLog {
    param([string]$Message)
    Write-Host "[DEBUG] $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $Message" -ForegroundColor Gray
}
`
    : `
function Write-VerboseLog {
    param([string]$Message)
    # No-op when not verbose
}
`;

  const quarantineSection = quarantine
    ? `
# Quarantine configuration
$QuarantineBase = "C:\\ProgramData\\NoxQuarantine"
$QuarantineId = "$(Get-Date -Format 'yyyyMMdd_HHmmss')_$env:USERNAME"
$QuarantineDir = Join-Path $QuarantineBase $QuarantineId

function Initialize-Quarantine {
    if ($DryRun) {
        Log-Action "[DRY RUN] Would create quarantine directory: $QuarantineDir"
        return
    }
    
    New-Item -ItemType Directory -Path "$QuarantineDir\\binaries" -Force | Out-Null
    New-Item -ItemType Directory -Path "$QuarantineDir\\config" -Force | Out-Null
    New-Item -ItemType Directory -Path "$QuarantineDir\\services" -Force | Out-Null
    New-Item -ItemType Directory -Path "$QuarantineDir\\registry" -Force | Out-Null
    
    # Create manifest
    $manifest = @{
        id = $QuarantineId
        timestamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
        hostname = $env:COMPUTERNAME
        user = $env:USERNAME
        artifacts = @()
    } | ConvertTo-Json
    
    $manifest | Out-File (Join-Path $QuarantineDir "manifest.json") -Encoding UTF8
    
    Log-Action "Quarantine directory created: $QuarantineDir"
}

function Move-ToQuarantine {
    param(
        [string]$Source,
        [string]$Category
    )
    
    $destDir = Join-Path $QuarantineDir $Category
    $destPath = Join-Path $destDir (Split-Path $Source -Leaf)
    
    if ($DryRun) {
        Log-Action "[DRY RUN] Would quarantine: $Source -> $destPath"
        return
    }
    
    if (Test-Path $Source) {
        try {
            Move-Item -Path $Source -Destination $destPath -Force -ErrorAction Stop
            Log-Action "Quarantined: $Source -> $destPath"
        } catch {
            # If move fails, try copy and delete
            Copy-Item -Path $Source -Destination $destPath -Recurse -Force -ErrorAction SilentlyContinue
            Remove-Item -Path $Source -Recurse -Force -ErrorAction SilentlyContinue
            Log-Action "Quarantined (via copy): $Source -> $destPath"
        }
    }
}
`
    : `
function Move-ToQuarantine {
    param(
        [string]$Source,
        [string]$Category
    )
    # No quarantine, just remove
    Remove-PathSafely -Path $Source
}
`;

  // Build webhook notification section for main function
  const webhookNotificationSection = safeWebhookUrl
    ? `
    if ($OpenClawDetected) {
        if ($FailedActions.Count -eq 0) {
            Send-Webhook -Status "success" -Severity "high" -Details $actionsString
        } else {
            Send-Webhook -Status "partial" -Severity "high" -Details $actionsString
        }
    } else {
        Send-Webhook -Status "clean" -Severity "info" -Details "No OpenClaw installation found"
    }
    `
    : '';

  const dryRunMessage = dryRun
    ? '    Write-Host "[DRY RUN MODE - No changes will be made]" -ForegroundColor Yellow'
    : '';

  const initQuarantine = quarantine ? '    Initialize-Quarantine' : '';

  const quarantineLocation = quarantine
    ? '        Write-Host "Quarantine location: $QuarantineDir"'
    : '';

  const quarantineOrRemove = quarantine
    ? 'Move-ToQuarantine -Source $installPath -Category "binaries"'
    : 'Remove-PathSafely -Path $installPath';

  const quarantineOrRemoveConfig = quarantine
    ? 'Move-ToQuarantine -Source $configPath -Category "config"'
    : 'Remove-PathSafely -Path $configPath';

  const quarantineOrRemoveOther = quarantine
    ? 'Move-ToQuarantine -Source $otherConfig -Category "config"'
    : 'Remove-PathSafely -Path $otherConfig';

  const blockPortSection = quarantine
    ? `
# Block gateway port via Windows Firewall
function Block-GatewayPort {
    Log-Action "Blocking gateway port $GatewayPort..."
    
    if ($DryRun) {
        Log-Action "[DRY RUN] Would create firewall rule to block port $GatewayPort"
        return
    }
    
    try {
        # Remove existing rule if present
        Remove-NetFirewallRule -DisplayName "Nox Block OpenClaw" -ErrorAction SilentlyContinue
        
        # Create new blocking rule
        New-NetFirewallRule -DisplayName "Nox Block OpenClaw" -Direction Outbound -Action Block -Protocol TCP -RemotePort $GatewayPort -ErrorAction Stop | Out-Null
        
        Log-Action "Created firewall rule to block port $GatewayPort"
    } catch {
        Log-Failure "Could not create firewall rule: $_"
    }
}
`
    : `
# Block gateway port (disabled - quarantine mode not enabled)
function Block-GatewayPort {
    # Port blocking only enabled in quarantine mode
}
`;

  return `<#
.SYNOPSIS
    Nox OpenClaw Enforcement Script for Windows
    
.DESCRIPTION
    This script removes OpenClaw AI agent installations from Windows systems.
    Generated by nox-openclaw-detector v${VERSION}
    ${COMPANY} - https://nox.security
    
    WARNING: This script will remove OpenClaw installations!
    Run as Administrator for full enforcement capabilities.
    
.OUTPUTS
    Exit Code 0 - Enforcement successful
    Exit Code 1 - Enforcement partially failed
    Exit Code 2 - Script error
    Exit Code 3 - Nothing to enforce (clean system)
    
.EXAMPLE
    .\\enforce-openclaw.ps1
    
.NOTES
    Version: ${VERSION}
    Author: ${COMPANY}
#>

#Requires -Version 5.1
#Requires -RunAsAdministrator

[CmdletBinding()]
param()

$ErrorActionPreference = "SilentlyContinue"

# Configuration
$GatewayPort = ${gatewayPort}
$DryRun = $${dryRun ? 'true' : 'false'}
$OpenClawDetected = $false
$EnforcementActions = [System.Collections.ArrayList]::new()
$FailedActions = [System.Collections.ArrayList]::new()
${verboseLog}
${webhookSection}
${quarantineSection}

# Log enforcement action
function Log-Action {
    param([string]$Message)
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] $Message"
    [void]$script:EnforcementActions.Add($Message)
}

# Log failed action
function Log-Failure {
    param([string]$Message)
    $timestamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    Write-Host "[$timestamp] FAILED: $Message" -ForegroundColor Red
    [void]$script:FailedActions.Add($Message)
}

# Remove file or directory safely
function Remove-PathSafely {
    param([string]$Path)
    
    if (-not (Test-Path $Path)) {
        return $true
    }
    
    $script:OpenClawDetected = $true
    
    if ($DryRun) {
        Log-Action "[DRY RUN] Would remove: $Path"
        return $true
    }
    
    try {
        Remove-Item -Path $Path -Recurse -Force -ErrorAction Stop
        Log-Action "Removed: $Path"
        return $true
    } catch {
        Log-Failure "Could not remove: $Path - $_"
        return $false
    }
}

# Check if running as Administrator
function Test-Administrator {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
        Write-Host "Warning: Not running as Administrator. Some enforcement actions may fail." -ForegroundColor Yellow
        Write-Host "For complete enforcement, run PowerShell as Administrator." -ForegroundColor Yellow
        Write-Host ""
    }
    return $isAdmin
}

# Kill processes (all variants: openclaw, moltbot, clawdbot, clawbot)
function Stop-OpenClawProcesses {
    Log-Action "Checking for processes (all variants)..."

    $variants = @("openclaw", "moltbot", "clawdbot", "clawbot")
    $allPids = @()

    foreach ($variant in $variants) {
        $processes = Get-Process -Name "*$variant*" -ErrorAction SilentlyContinue
        if ($processes) { $allPids += $processes.Id }

        # Also check by command line
        $wmiProcesses = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -like "*$variant*" -or $_.ExecutablePath -like "*$variant*" }
        if ($wmiProcesses) { $allPids += $wmiProcesses.ProcessId }
    }

    $allPids = $allPids | Select-Object -Unique

    if ($allPids.Count -gt 0) {
        $script:OpenClawDetected = $true

        if ($DryRun) {
            Log-Action "[DRY RUN] Would kill processes: $($allPids -join ', ')"
            return
        }

        foreach ($pid in $allPids) {
            try {
                Stop-Process -Id $pid -Force -ErrorAction Stop
                Log-Action "Killed process: $pid"
            } catch {
                Log-Failure "Could not kill process: $pid"
            }
        }
    } else {
        Write-VerboseLog "No matching processes found"
    }
}

# Stop and remove Windows services (all variants)
function Remove-OpenClawServices {
    Log-Action "Checking for Windows services (all variants)..."

    $variants = @("openclaw", "moltbot", "clawdbot", "clawbot")
    $serviceNames = @(
        "openclaw", "OpenClawGateway",
        "moltbot", "MoltBotGateway",
        "clawdbot", "ClawdBotGateway",
        "clawbot", "ClawBotGateway",
        "bot.molt.gateway", "ai.openclaw.gateway"
    )

    # Find by name patterns for all variants
    $services = @()
    foreach ($variant in $variants) {
        $services += Get-Service -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -like "*$variant*" -or $_.Name -like "*$variant*" }
    }
    $services += Get-Service -ErrorAction SilentlyContinue |
        Where-Object { $serviceNames -contains $_.Name }
    $services = $services | Select-Object -Unique
    
    foreach ($service in $services) {
        $script:OpenClawDetected = $true
        
        if ($DryRun) {
            Log-Action "[DRY RUN] Would stop and remove service: $($service.Name)"
            continue
        }
        
        try {
            # Stop the service
            if ($service.Status -ne 'Stopped') {
                Stop-Service -Name $service.Name -Force -ErrorAction Stop
                Log-Action "Stopped service: $($service.Name)"
            }
            
            # Delete the service
            $result = sc.exe delete $service.Name 2>&1
            if ($LASTEXITCODE -eq 0) {
                Log-Action "Removed service: $($service.Name)"
            } else {
                Log-Failure "Could not remove service: $($service.Name)"
            }
        } catch {
            Log-Failure "Error handling service $($service.Name): $_"
        }
    }
}

# Remove CLI binaries and installation directories
function Remove-OpenClawBinaries {
    Log-Action "Checking for CLI binaries..."
    
    $installPaths = @(
        "$env:LOCALAPPDATA\\Programs\\openclaw",
        "$env:ProgramFiles\\OpenClaw",
        "\${env:ProgramFiles(x86)}\\OpenClaw",
        "$env:USERPROFILE\\AppData\\Local\\Programs\\openclaw",
        "$env:USERPROFILE\\.local\\bin\\openclaw.exe"
    )
    
    foreach ($installPath in $installPaths) {
        if (Test-Path $installPath) {
            $script:OpenClawDetected = $true
            ${quarantineOrRemove}
        }
    }
}

# Remove configuration directories
function Remove-OpenClawConfig {
    Log-Action "Checking for configuration directories..."
    
    $configPaths = @(
        "$env:USERPROFILE\\.openclaw",
        "$env:APPDATA\\OpenClaw",
        "$env:LOCALAPPDATA\\OpenClaw"
    )
    
    foreach ($configPath in $configPaths) {
        if (Test-Path $configPath) {
            $script:OpenClawDetected = $true
            ${quarantineOrRemoveConfig}
        }
    }
    
    # Check other user profiles (requires admin)
    if (([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        $userProfiles = Get-ChildItem "C:\\Users" -Directory -ErrorAction SilentlyContinue | 
            Where-Object { $_.Name -notin @("Public", "Default", "Default User", "All Users") }
        
        foreach ($profile in $userProfiles) {
            $otherConfigPaths = @(
                (Join-Path $profile.FullName ".openclaw"),
                (Join-Path $profile.FullName "AppData\\Roaming\\OpenClaw"),
                (Join-Path $profile.FullName "AppData\\Local\\OpenClaw")
            )
            
            foreach ($otherConfig in $otherConfigPaths) {
                if ((Test-Path $otherConfig) -and ($otherConfig -ne "$env:USERPROFILE\\.openclaw")) {
                    $script:OpenClawDetected = $true
                    ${quarantineOrRemoveOther}
                }
            }
        }
    }
}

# Remove scheduled tasks
function Remove-OpenClawScheduledTasks {
    Log-Action "Checking for scheduled tasks..."
    
    try {
        $tasks = Get-ScheduledTask -ErrorAction SilentlyContinue | 
            Where-Object { $_.TaskName -like "*openclaw*" -or $_.TaskPath -like "*openclaw*" }
        
        foreach ($task in $tasks) {
            $script:OpenClawDetected = $true
            
            if ($DryRun) {
                Log-Action "[DRY RUN] Would remove scheduled task: $($task.TaskName)"
                continue
            }
            
            try {
                Unregister-ScheduledTask -TaskName $task.TaskName -Confirm:$false -ErrorAction Stop
                Log-Action "Removed scheduled task: $($task.TaskName)"
            } catch {
                Log-Failure "Could not remove scheduled task: $($task.TaskName)"
            }
        }
    } catch {
        Write-VerboseLog "Error checking scheduled tasks: $_"
    }
}

# Remove registry entries
function Remove-OpenClawRegistry {
    Log-Action "Checking for registry entries..."
    
    $registryPaths = @(
        "HKLM:\\SOFTWARE\\OpenClaw",
        "HKCU:\\SOFTWARE\\OpenClaw",
        "HKLM:\\SOFTWARE\\WOW6432Node\\OpenClaw"
    )
    
    foreach ($regPath in $registryPaths) {
        if (Test-Path $regPath) {
            $script:OpenClawDetected = $true
            
            if ($DryRun) {
                Log-Action "[DRY RUN] Would remove registry key: $regPath"
                continue
            }
            
            try {
                Remove-Item -Path $regPath -Recurse -Force -ErrorAction Stop
                Log-Action "Removed registry key: $regPath"
            } catch {
                Log-Failure "Could not remove registry key: $regPath"
            }
        }
    }
    
    # Remove startup entries
    $runKeys = @(
        "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
        "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run"
    )
    
    foreach ($runKey in $runKeys) {
        try {
            $entries = Get-ItemProperty $runKey -ErrorAction SilentlyContinue
            $entries.PSObject.Properties | Where-Object { $_.Value -like "*openclaw*" } | ForEach-Object {
                $script:OpenClawDetected = $true
                
                if ($DryRun) {
                    Log-Action "[DRY RUN] Would remove startup entry: $($_.Name) from $runKey"
                    return
                }
                
                try {
                    Remove-ItemProperty -Path $runKey -Name $_.Name -Force -ErrorAction Stop
                    Log-Action "Removed startup entry: $($_.Name)"
                } catch {
                    Log-Failure "Could not remove startup entry: $($_.Name)"
                }
            }
        } catch {}
    }
}

# Clean Docker artifacts
function Remove-OpenClawDocker {
    $dockerCmd = Get-Command "docker" -ErrorAction SilentlyContinue
    if (-not $dockerCmd) {
        return
    }
    
    Log-Action "Checking for Docker artifacts..."
    
    try {
        # Stop and remove containers
        $containers = docker ps -a --filter "name=openclaw" --format "{{.ID}}" 2>$null
        if ($containers) {
            $script:OpenClawDetected = $true
            
            if ($DryRun) {
                Log-Action "[DRY RUN] Would remove Docker containers: $($containers -join ', ')"
            } else {
                foreach ($container in $containers) {
                    docker stop $container 2>$null
                    docker rm -f $container 2>$null
                    Log-Action "Removed Docker container: $container"
                }
            }
        }
        
        # Remove images
        $images = docker images --filter "reference=*openclaw*" --format "{{.ID}}" 2>$null
        if ($images) {
            $script:OpenClawDetected = $true
            
            if ($DryRun) {
                Log-Action "[DRY RUN] Would remove Docker images: $($images -join ', ')"
            } else {
                foreach ($image in $images) {
                    docker rmi -f $image 2>$null
                    Log-Action "Removed Docker image: $image"
                }
            }
        }
    } catch {
        Write-VerboseLog "Error cleaning Docker artifacts: $_"
    }
}
${blockPortSection}

# Main enforcement routine
function Invoke-Enforcement {
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "Nox OpenClaw Enforcement" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
${dryRunMessage}
    Write-Host ""
    
    Test-Administrator | Out-Null
    
${initQuarantine}
    
    # Execute enforcement actions in order
    Stop-OpenClawProcesses
    Remove-OpenClawServices
    Remove-OpenClawBinaries
    Remove-OpenClawConfig
    Remove-OpenClawScheduledTasks
    Remove-OpenClawRegistry
    Remove-OpenClawDocker
    Block-GatewayPort
    
    # Compile results
    $actionsString = if ($EnforcementActions.Count -gt 0) { $EnforcementActions -join "; " } else { "" }
    
    Write-Host ""
    Write-Host "==============================================" -ForegroundColor Cyan
    Write-Host "Enforcement Summary" -ForegroundColor Cyan
    Write-Host "==============================================" -ForegroundColor Cyan
    
    # Send webhook notification
${webhookNotificationSection}
    
    if (-not $OpenClawDetected) {
        Write-Host "No OpenClaw installation detected. System is clean." -ForegroundColor Green
        exit 3
    } elseif ($FailedActions.Count -gt 0) {
        Write-Host "Enforcement partially completed with $($FailedActions.Count) failures:" -ForegroundColor Yellow
        foreach ($failure in $FailedActions) {
            Write-Host "  - $failure" -ForegroundColor Yellow
        }
        exit 1
    } else {
        Write-Host "Enforcement completed successfully." -ForegroundColor Green
        Write-Host "Actions taken: $($EnforcementActions.Count)"
${quarantineLocation}
        exit 0
    }
}

# Run main function
try {
    Invoke-Enforcement
} catch {
    Write-Host "Enforcement error: $_" -ForegroundColor Red
    exit 2
}
`;
}

/**
 * Get script metadata for documentation.
 */
export function getEnforcePowerShellMetadata() {
  return {
    filename: 'enforce-openclaw.ps1',
    extension: '.ps1',
    platform: 'windows',
    description: 'PowerShell enforcement script for Windows',
    requirements: ['PowerShell 5.1+', 'Administrator privileges', 'Windows 8/Server 2012 or later'],
    exitCodes: {
      0: 'Enforcement successful',
      1: 'Enforcement partially failed',
      2: 'Script error',
      3: 'Nothing to enforce (clean system)',
    },
  };
}
