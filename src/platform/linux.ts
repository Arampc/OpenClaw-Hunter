/**
 * Linux platform implementation.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform, ProcessInfo } from './index.js';
import type { PlatformName } from '../types/detection.js';
import { exec, validateServiceName, validateProcessName, validatePid, validatePort } from '../utils/exec.js';
import { pathExists } from '../utils/fs.js';

const GATEWAY_SERVICE_NAME = 'openclaw-gateway';
const GATEWAY_SERVICE_LEGACY = 'bot.molt.gateway';
const QUARANTINE_BASE = '/var/lib/nox-quarantine';

export const linux: Platform = {
  name: 'linux' as PlatformName,

  getCliLocations(): string[] {
    const binDirs = ['/usr/local/bin', '/usr/bin', '/opt/bin'];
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
    return [];
  },

  getStateDirPath(user: string): string {
    const home = user === 'root' || !user ? '/root' : path.join('/home', user);
    return path.join(home, '.openclaw');
  },

  getServiceName(_profile?: string): string {
    return GATEWAY_SERVICE_NAME;
  },

  async checkServiceRunning(name: string): Promise<boolean> {
    try {
      const safeName = validateServiceName(name);
      const { stdout } = await exec(`systemctl is-active ${safeName} 2>/dev/null || true`, {
        timeout: 5000,
      });
      if (stdout.trim() === 'active') return true;
      // GATEWAY_SERVICE_LEGACY is a constant, so it's safe
      const { stdout: legacy } = await exec(
        `systemctl is-active ${GATEWAY_SERVICE_LEGACY} 2>/dev/null || true`,
        { timeout: 5000 }
      );
      return legacy.trim() === 'active';
    } catch {
      return false;
    }
  },

  async stopService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await exec(`sudo systemctl stop ${safeName} 2>/dev/null || true`);
    await exec(`sudo systemctl stop ${GATEWAY_SERVICE_LEGACY} 2>/dev/null || true`);
  },

  async disableService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await this.stopService(safeName);
    await exec(`sudo systemctl disable ${safeName} 2>/dev/null || true`);
    await exec(`sudo systemctl disable ${GATEWAY_SERVICE_LEGACY} 2>/dev/null || true`);
  },

  async findProcesses(name: string): Promise<ProcessInfo[]> {
    const results: ProcessInfo[] = [];
    try {
      // Validate process name to prevent command injection
      const safeName = validateProcessName(name);
      // Use ps to find processes, then filter by actual process name (not full command line)
      // This avoids false positives from matching directory paths or arguments
      const { stdout } = await exec(
        `ps -eo pid,comm 2>/dev/null | grep -i "${safeName}" || true`,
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
    const safePort = validatePort(port);
    await exec(`sudo iptables -A OUTPUT -p tcp --dport ${safePort} -j DROP 2>/dev/null || true`);
  },

  async unblockPort(port: number): Promise<void> {
    const safePort = validatePort(port);
    await exec(`sudo iptables -D OUTPUT -p tcp --dport ${safePort} -j DROP 2>/dev/null || true`);
  },

  getQuarantinePath(): string {
    return QUARANTINE_BASE;
  },

  async getAllUsers(): Promise<string[]> {
    const users: string[] = [];
    try {
      const { pathExists: exists } = await import('../utils/fs.js');
      if (await exists('/etc/passwd')) {
        const { readFile } = await import('node:fs/promises');
        const content = await readFile('/etc/passwd', 'utf8');
        for (const line of content.split('\n')) {
          const parts = line.split(':');
          if (parts.length >= 3) {
            const name = parts[0];
            const uid = parseInt(parts[2], 10);
            if (uid >= 1000 || uid === 0) users.push(name);
          }
        }
      }
    } catch {
      /* fallback */
    }
    return users.length > 0 ? users : [os.userInfo().username];
  },
};
