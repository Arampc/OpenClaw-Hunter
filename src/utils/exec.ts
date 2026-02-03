/**
 * Promise-based and sync shell execution with timeout support.
 */

import { execSync as nodeExecSync, exec as nodeExec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(nodeExec);

/**
 * Sanitize a string for safe use in shell commands.
 * Removes or escapes characters that could enable command injection.
 */
export function sanitizeShellArg(arg: string): string {
  // Remove null bytes
  let sanitized = arg.replace(/\0/g, '');

  // For simple alphanumeric strings with limited special chars, return as-is
  if (/^[a-zA-Z0-9._\-/]+$/.test(sanitized)) {
    return sanitized;
  }

  // Escape single quotes and wrap in single quotes for shell safety
  // This is the safest approach for arbitrary strings
  sanitized = sanitized.replace(/'/g, "'\\''");
  return `'${sanitized}'`;
}

/**
 * Validate that a value is a safe positive integer (e.g., for PIDs, ports).
 * Returns the number if valid, throws if invalid.
 */
export function validatePositiveInt(value: unknown, name: string, max: number = Number.MAX_SAFE_INTEGER): number {
  const num = typeof value === 'string' ? parseInt(value, 10) : value;

  if (typeof num !== 'number' || !Number.isInteger(num) || num <= 0 || num > max || Number.isNaN(num)) {
    throw new Error(`Invalid ${name}: must be a positive integer (got ${value})`);
  }

  return num;
}

/**
 * Validate a port number (1-65535).
 */
export function validatePort(port: unknown): number {
  return validatePositiveInt(port, 'port', 65535);
}

/**
 * Validate a process ID (1-max PID).
 */
export function validatePid(pid: unknown): number {
  // Max PID varies by OS but 4194304 is a safe upper bound (Linux with PID ns)
  return validatePositiveInt(pid, 'PID', 4194304);
}

/**
 * Validate a service name (alphanumeric, dots, hyphens, underscores only).
 */
export function validateServiceName(name: string): string {
  if (!/^[a-zA-Z0-9._\-]+$/.test(name)) {
    throw new Error(`Invalid service name: contains disallowed characters (got ${name})`);
  }
  if (name.length > 256) {
    throw new Error(`Invalid service name: too long (max 256 characters)`);
  }
  return name;
}

/**
 * Validate a process name for searching.
 * Only allows alphanumeric characters, dots, hyphens, and underscores.
 */
export function validateProcessName(name: string): string {
  if (!/^[a-zA-Z0-9._\-]+$/.test(name)) {
    throw new Error(`Invalid process name: contains disallowed characters (got ${name})`);
  }
  if (name.length > 256) {
    throw new Error(`Invalid process name: too long (max 256 characters)`);
  }
  return name;
}

const DEFAULT_TIMEOUT_MS = 30_000;

export interface ExecOptions {
  timeout?: number;
  encoding?: BufferEncoding;
  maxBuffer?: number;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
}

/**
 * Execute a shell command asynchronously with optional timeout.
 */
export async function exec(
  cmd: string,
  options: ExecOptions = {}
): Promise<ExecResult> {
  const timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
  const encoding = options.encoding ?? 'utf8';
  const maxBuffer = options.maxBuffer ?? 10 * 1024 * 1024; // 10MB

  const { stdout, stderr } = await execAsync(cmd, {
    encoding,
    maxBuffer,
    timeout,
  });

  return {
    stdout: String(stdout ?? ''),
    stderr: String(stderr ?? ''),
  };
}

/**
 * Execute a shell command synchronously for quick checks.
 */
export function execSync(cmd: string, options: ExecOptions = {}): string {
  const encoding = options.encoding ?? 'utf8';
  const timeout = options.timeout ?? 10_000;
  const maxBuffer = options.maxBuffer ?? 10 * 1024 * 1024;

  return nodeExecSync(cmd, {
    encoding: encoding as BufferEncoding,
    maxBuffer,
    timeout,
  }) as string;
}
