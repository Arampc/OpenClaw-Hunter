/**
 * macOS (Darwin) platform implementation.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform, ProcessInfo } from './index.js';
import type { PlatformName } from '../types/detection.js';
import { exec, validateServiceName, validateProcessName, validatePid, validatePort } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';

const GATEWAY_SERVICE_LABEL = 'bot.molt.gateway';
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
    return GATEWAY_SERVICE_LABEL;
  },

  async checkServiceRunning(name: string): Promise<boolean> {
    try {
      const safeName = validateServiceName(name);
      const { stdout } = await exec(`launchctl list ${safeName} 2>/dev/null || true`, {
        timeout: 5000,
      });
      return stdout.includes(safeName) && !stdout.includes('Could not find');
    } catch {
      return false;
    }
  },

  async stopService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await exec(`launchctl unload ~/Library/LaunchAgents/${safeName}.plist 2>/dev/null || true`);
    await exec(`launchctl bootout gui/$(id -u) ${safeName} 2>/dev/null || true`);
    await exec(`launchctl remove ${safeName} 2>/dev/null || true`);
  },

  async disableService(name: string): Promise<void> {
    await this.stopService(name);
    // Remove plist to prevent reload
    const plistPaths = [
      path.join(os.homedir(), 'Library', 'LaunchAgents', `${name}.plist`),
      `/Library/LaunchAgents/${name}.plist`,
      `/Library/LaunchDaemons/${name}.plist`,
    ];
    for (const p of plistPaths) {
      if (await pathExists(p)) {
        const { rm } = await import('node:fs/promises');
        await rm(p, { force: true }).catch(() => {});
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
