/**
 * macOS (Darwin) platform implementation.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform, ProcessInfo } from './index.js';
import type { PlatformName } from '../types/detection.js';
import { exec, validateServiceName, validateProcessName, validatePid, validatePort } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';

// All known service label patterns for OpenClaw variants
const GATEWAY_SERVICE_LABELS = [
  'ai.openclaw.gateway',
  'bot.molt.gateway',
  'com.clawdbot.gateway',
  'com.clawbot.gateway',
  'com.moltbot.gateway',
  'com.openclaw.gateway',
];
const QUARANTINE_BASE = '/var/nox-quarantine';

export const darwin: Platform = {
  name: 'darwin' as PlatformName,

  getCliLocations(): string[] {
    const binDirs = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin'];
    const binaryNames = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];
    const locations: string[] = [];
    for (const dir of binDirs) {
      for (const name of binaryNames) {
        locations.push(`${dir}/${name}`);
      }
    }
    return locations;
  },

  getAppLocations(): string[] {
    return [
      '/Applications/OpenClaw.app',
      '/Applications/MoltBot.app',
      '/Applications/ClawBot.app',
      '/Applications/Clawdbot.app',
    ];
  },

  getStateDirPath(user: string): string {
    const home = user === 'root' || !user ? '/var/root' : path.join('/Users', user);
    return path.join(home, '.openclaw');
  },

  getServiceName(_profile?: string): string {
    // Return the first label as the primary, but checkServiceRunning checks all
    return GATEWAY_SERVICE_LABELS[0];
  },

  async checkServiceRunning(name: string): Promise<boolean> {
    // Check all known service labels, not just the one passed in
    const labelsToCheck = name ? [name, ...GATEWAY_SERVICE_LABELS] : GATEWAY_SERVICE_LABELS;
    const uniqueLabels = [...new Set(labelsToCheck)];

    for (const label of uniqueLabels) {
      try {
        const safeName = validateServiceName(label);
        const { stdout } = await exec(`launchctl list ${safeName} 2>/dev/null || true`, {
          timeout: 5000,
        });
        if (stdout.includes(safeName) && !stdout.includes('Could not find')) {
          return true;
        }
      } catch {
        // Continue checking other labels
      }
    }
    return false;
  },

  async stopService(name: string): Promise<void> {
    // Stop all known service labels for ALL users
    const labelsToStop = [name, ...GATEWAY_SERVICE_LABELS];
    const uniqueLabels = [...new Set(labelsToStop)];

    // Get all user UIDs for bootout
    const { readdir } = await import('node:fs/promises');
    const userDirs = await readdir('/Users').catch(() => []);
    const userUids: string[] = [];

    for (const user of userDirs) {
      if (user === 'Shared' || user === 'Guest' || user.startsWith('.')) continue;
      try {
        const { stdout } = await exec(`id -u "${user}" 2>/dev/null || true`);
        const uid = stdout.trim();
        if (uid && /^\d+$/.test(uid)) {
          userUids.push(uid);
        }
      } catch { /* ignore */ }
    }

    for (const label of uniqueLabels) {
      const safeName = validateServiceName(label);

      // Try to bootout for all users
      for (const uid of userUids) {
        await exec(`launchctl bootout gui/${uid}/${safeName} 2>/dev/null || true`);
        await exec(`launchctl bootout user/${uid}/${safeName} 2>/dev/null || true`);
      }

      // Also try system-level
      await exec(`launchctl bootout system/${safeName} 2>/dev/null || true`);
      await exec(`launchctl remove ${safeName} 2>/dev/null || true`);
    }
  },

  async disableService(name: string): Promise<void> {
    const { rm, readdir } = await import('node:fs/promises');

    // Collect all LaunchAgent directories (system + all users)
    const launchAgentDirs = [
      '/Library/LaunchAgents',
      '/Library/LaunchDaemons',
    ];

    // Add all user LaunchAgent directories
    const userDirs = await readdir('/Users').catch(() => []);
    for (const user of userDirs) {
      if (user === 'Shared' || user === 'Guest' || user.startsWith('.')) continue;
      launchAgentDirs.push(`/Users/${user}/Library/LaunchAgents`);
    }

    // Disable all known service labels
    const labelsToDisable = [name, ...GATEWAY_SERVICE_LABELS];
    const uniqueLabels = [...new Set(labelsToDisable)];

    // First, stop all services
    await this.stopService(name);

    // Remove plist files for all known labels in all directories
    for (const dir of launchAgentDirs) {
      for (const label of uniqueLabels) {
        const plistPath = path.join(dir, `${label}.plist`);
        if (await pathExists(plistPath)) {
          // Unload first
          await exec(`launchctl unload "${plistPath}" 2>/dev/null || true`);
          await rm(plistPath, { force: true }).catch(() => {});
        }
      }
    }

    // Scan for any plist files containing openclaw/claw/molt patterns
    for (const dir of launchAgentDirs) {
      try {
        const files = await readdir(dir).catch(() => []);
        for (const file of files) {
          if (file.match(/\b(openclaw|claw|molt)\b/i) && file.endsWith('.plist')) {
            const plistPath = path.join(dir, file);
            const baseName = file.replace('.plist', '');

            // Unload the plist
            await exec(`launchctl unload "${plistPath}" 2>/dev/null || true`);

            // Bootout for all users
            for (const user of userDirs) {
              if (user === 'Shared' || user === 'Guest' || user.startsWith('.')) continue;
              try {
                const { stdout } = await exec(`id -u "${user}" 2>/dev/null || true`);
                const uid = stdout.trim();
                if (uid && /^\d+$/.test(uid)) {
                  await exec(`launchctl bootout gui/${uid}/${baseName} 2>/dev/null || true`);
                  await exec(`launchctl bootout user/${uid}/${baseName} 2>/dev/null || true`);
                }
              } catch { /* ignore */ }
            }

            await exec(`launchctl remove "${baseName}" 2>/dev/null || true`);
            await rm(plistPath, { force: true }).catch(() => {});
          }
        }
      } catch {
        // Directory might not exist or not accessible
      }
    }
  },

  async findProcesses(name: string): Promise<ProcessInfo[]> {
    const results: ProcessInfo[] = [];
    try {
      // Validate process name to prevent command injection
      const safeName = validateProcessName(name);
      // Use ps to find processes, then filter by actual process name (not full command line)
      // This avoids false positives from matching directory paths or arguments
      const { stdout } = await exec(
        `ps -axo pid,comm 2>/dev/null | grep -i "${safeName}" || true`,
        { timeout: 5000 }
      );
      const lines = stdout.trim().split('\n').filter(Boolean);
      for (const line of lines) {
        const match = line.match(/^\s*(\d+)\s+(.+)$/);
        if (match) {
          const pid = parseInt(match[1], 10);
          const comm = match[2].trim();
          // Extract just the binary name from the path
          const processName = comm.split('/').pop() ?? comm;
          // Only include if the process name itself matches (not just the path)
          if (processName.toLowerCase().includes(name.toLowerCase())) {
            results.push({
              pid,
              name: processName,
              user: undefined,
            });
          }
        }
      }
      // Optional: get RSS via ps for memory
      for (const p of results) {
        try {
          const { stdout: psOut } = await exec(`ps -o rss= -p ${p.pid} 2>/dev/null || true`);
          const kb = parseInt(psOut.trim(), 10);
          if (!Number.isNaN(kb)) p.memory = kb * 1024;
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* return empty */
    }
    return results;
  },

  async killProcess(pid: number): Promise<void> {
    const safePid = validatePid(pid);
    await exec(`kill -9 ${safePid}`);
  },

  async blockPort(port: number): Promise<void> {
    // Validate port number to prevent command injection
    const safePort = validatePort(port);

    // Check if running as root (required for pfctl)
    const isRoot = process.getuid?.() === 0;
    if (!isRoot) {
      throw new Error('Port blocking requires root privileges. Run with: sudo nox isolate --block-port');
    }

    // Use a dedicated anchor so we can add/remove rules without affecting other firewall rules
    const anchor = 'com.nox.openclaw';

    // Block ALL traffic to/from this port (inbound, outbound, and loopback)
    const rules = [
      `block drop in proto tcp from any to any port ${safePort}`,
      `block drop out proto tcp from any to any port ${safePort}`,
      `block drop in proto tcp from any to 127.0.0.1 port ${safePort}`,
      `block drop out proto tcp from any to 127.0.0.1 port ${safePort}`,
    ].join('\n');

    // Create anchor rules file with secure random name to prevent symlink attacks
    const { randomBytes } = await import('node:crypto');
    const randomSuffix = randomBytes(16).toString('hex');
    const rulesFile = `/tmp/nox-pf-rules-${randomSuffix}.conf`;

    // Write rules file using Node.js fs to avoid shell injection
    const { writeFile, unlink } = await import('node:fs/promises');
    await writeFile(rulesFile, rules, { mode: 0o600 });

    try {
      // Check if pfctl is enabled
      const { stdout: status } = await exec(`pfctl -s info 2>&1 | head -1 || true`);
      const isEnabled = status.includes('Enabled');

      // Load rules into our anchor
      const { stderr } = await exec(`pfctl -a ${anchor} -f ${rulesFile} 2>&1`);
      if (stderr && (stderr.includes('Permission denied') || stderr.includes('Operation not permitted'))) {
        throw new Error('Permission denied - run with sudo');
      }

      // Enable pfctl if not already enabled
      if (!isEnabled) {
        await exec(`pfctl -e 2>&1 || true`);
      }
    } finally {
      // Clean up temp file securely
      await unlink(rulesFile).catch(() => {});
    }
  },

  async unblockPort(port: number): Promise<void> {
    // Validate port number (even though we flush all rules, good practice)
    validatePort(port);

    // Check if running as root (required for pfctl)
    const isRoot = process.getuid?.() === 0;
    if (!isRoot) {
      throw new Error('Port unblocking requires root privileges. Run with: sudo nox isolate revert --unblock-port');
    }

    // Flush only our anchor, leaving other firewall rules intact
    const anchor = 'com.nox.openclaw';
    const { stderr } = await exec(`pfctl -a ${anchor} -F all 2>&1`);
    if (stderr && (stderr.includes('Permission denied') || stderr.includes('Operation not permitted'))) {
      throw new Error('Permission denied - run with sudo');
    }

    // Note: We don't disable pfctl entirely as other rules may be active
    // The anchor is now empty, so our blocking rule is removed
  },

  getQuarantinePath(): string {
    return QUARANTINE_BASE;
  },

  async getAllUsers(): Promise<string[]> {
    const users: string[] = [];
    try {
      const { stdout } = await exec('dscl . list /Users UniqueID 2>/dev/null || true', {
        timeout: 5000,
      });
      const lines = stdout.trim().split('\n').filter(Boolean);
      for (const line of lines) {
        const parts = line.split(/\s+/);
        const name = parts[0];
        if (name && name !== '_' && name !== 'nobody' && name !== 'daemon') {
          const uid = parseInt(parts[1], 10);
          if (uid >= 500 || uid === 0) users.push(name);
        }
      }
    } catch {
      users.push(os.userInfo().username);
    }
    return users.length > 0 ? users : [os.userInfo().username];
  },
};
