/**
 * Windows platform implementation.
 */

import * as os from 'node:os';
import * as path from 'node:path';
import type { Platform, ProcessInfo } from './index.js';
import type { PlatformName } from '../types/detection.js';
import { exec, validateServiceName, validateProcessName, validatePid, validatePort } from '../utils/exec.js';

const GATEWAY_SERVICE_NAME = 'OpenClawGateway';
const QUARANTINE_BASE = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'NoxQuarantine');

function getLocalAppData(): string {
  return process.env.LOCALAPPDATA ?? path.join(process.env.USERPROFILE ?? 'C:\\Users\\User', 'AppData', 'Local');
}

export const windows: Platform = {
  name: 'windows' as PlatformName,

  getCliLocations(): string[] {
    const localAppData = getLocalAppData();
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const binaryNames = ['openclaw', 'moltbot', 'clawdbot', 'clawbot'];
    const locations: string[] = [];
    
    for (const name of binaryNames) {
      locations.push(
        path.join(localAppData, 'Programs', name, `${name}.exe`),
        path.join(programFiles, name, `${name}.exe`),
        path.join(programFilesX86, name, `${name}.exe`),
      );
    }
    return locations;
  },

  getAppLocations(): string[] {
    return [];
  },

  getStateDirPath(user: string): string {
    const base = process.env.SYSTEMDRIVE ?? 'C:';
    const home = user && user !== 'SYSTEM'
      ? path.join(base, 'Users', user)
      : path.join(base, 'Users', os.userInfo().username);
    return path.join(home, '.openclaw');
  },

  getServiceName(_profile?: string): string {
    return GATEWAY_SERVICE_NAME;
  },

  async checkServiceRunning(name: string): Promise<boolean> {
    try {
      const safeName = validateServiceName(name);
      const { stdout } = await exec(
        `sc query ${safeName} 2>nul | findstr /C:"RUNNING"`,
        { timeout: 5000 }
      );
      return stdout.trim().length > 0;
    } catch {
      return false;
    }
  },

  async stopService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await exec(`sc stop ${safeName} 2>nul`, { timeout: 15000 });
  },

  async disableService(name: string): Promise<void> {
    const safeName = validateServiceName(name);
    await this.stopService(safeName);
    await exec(`sc config ${safeName} start= disabled 2>nul`, { timeout: 5000 });
  },

  async findProcesses(name: string): Promise<ProcessInfo[]> {
    const results: ProcessInfo[] = [];
    try {
      // Validate process name to prevent command injection
      const safeName = validateProcessName(name);
      const { stdout } = await exec(
        `wmic process where "name like '%${safeName}%'" get ProcessId,Name,WorkingSetSize 2>nul`,
        { timeout: 10000 }
      );
      const lines = stdout.trim().split('\r\n').filter(Boolean);
      const header = lines[0]?.toLowerCase() ?? '';
      const pidIdx = header.includes('processid') ? header.split(/\s+/).indexOf('processid') : -1;
      const nameIdx = header.includes('name') ? header.split(/\s+/).indexOf('name') : -1;
      const memIdx = header.includes('workingsetsize') ? header.split(/\s+/).indexOf('workingsetsize') : -1;
      for (let i = 1; i < lines.length; i++) {
        const parts = lines[i].trim().split(/\s+/);
        const pid = pidIdx >= 0 ? parseInt(parts[pidIdx], 10) : NaN;
        const procName = nameIdx >= 0 ? parts[nameIdx] ?? 'openclaw' : 'openclaw';
        const mem = memIdx >= 0 ? parseInt(parts[memIdx], 10) : undefined;
        if (!Number.isNaN(pid)) {
          results.push({
            pid,
            name: procName,
            memory: Number.isNaN(mem) ? undefined : mem,
            user: undefined,
          });
        }
      }
      // Fallback: tasklist
      if (results.length === 0) {
        const { stdout: taskOut } = await exec(
          `tasklist /FI "IMAGENAME eq ${safeName}*" /FO CSV /NH 2>nul`,
          { timeout: 5000 }
        );
        const taskLines = taskOut.trim().split('\n').filter(Boolean);
        for (const line of taskLines) {
          const match = line.match(/"([^"]+)","(\d+)"/);
          if (match) {
            results.push({
              pid: parseInt(match[2], 10),
              name: match[1],
              user: undefined,
            });
          }
        }
      }
    } catch {
      /* return empty */
    }
    return results;
  },

  async killProcess(pid: number): Promise<void> {
    const safePid = validatePid(pid);
    await exec(`taskkill /F /PID ${safePid} 2>nul`);
  },

  async blockPort(port: number): Promise<void> {
    const safePort = validatePort(port);
    const ruleName = 'Nox Block OpenClaw';
    await exec(
      `netsh advfirewall firewall add rule name="${ruleName}" dir=out action=block protocol=TCP remoteport=${safePort} 2>nul`,
      { timeout: 5000 }
    );
  },

  async unblockPort(port: number): Promise<void> {
    await exec(
      'netsh advfirewall firewall delete rule name="Nox Block OpenClaw" 2>nul',
      { timeout: 5000 }
    );
  },

  getQuarantinePath(): string {
    return QUARANTINE_BASE;
  },

  async getAllUsers(): Promise<string[]> {
    const users: string[] = [];
    try {
      const { stdout } = await exec('wmic useraccount where localaccount="true" get name 2>nul', {
        timeout: 10000,
      });
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      for (let i = 1; i < lines.length; i++) {
        const name = lines[i].trim();
        if (name && name !== 'Name') users.push(name);
      }
    } catch {
      /* fallback */
    }
    return users.length > 0 ? users : [os.userInfo().username];
  },
};
