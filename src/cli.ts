/**
 * CLI entry point using Commander.js
 *
 * Registers all commands for the Nox OpenClaw Detector CLI.
 */

import { Command } from 'commander';
import { VERSION, DISPLAY_NAME, COMPANY } from './branding.js';
import { scanCommand } from './commands/scan.js';
import { purgeCommand } from './commands/purge.js';
import {
  isolateApplyCommand,
  isolateRevertCommand,
  isolateListCommand,
} from './commands/isolate.js';
import { exportCommand } from './commands/export.js';

/**
 * Create and configure the CLI program.
 */
export function createProgram(): Command {
  const program = new Command();

  program
    .name('nox')
    .description(`${DISPLAY_NAME} - OpenClaw Detection & Enforcement CLI by ${COMPANY}`)
    .version(VERSION, '-v, --version', 'Output the current version')
    .option('--debug', 'Enable debug logging');

  // Scan command
  program
    .command('scan')
    .description('Scan for OpenClaw installations')
    .option('--all-users', 'Scan all user directories (requires sudo)')
    .option('--port <port>', 'Gateway port to check (default: auto-detect)', parseInt)
    .option('--json', 'Output JSON format')
    .option('--yaml', 'Output YAML format')
    .option('--webhook <url>', 'Send results to webhook URL')
    .option('--webhook-token <token>', 'Bearer token for webhook authentication')
    .option('-q, --quiet', 'Suppress banner and informational output')
    .action(scanCommand);

  // Purge command
  program
    .command('purge')
    .description('Detect and remove OpenClaw (requires sudo, use --dry-run to preview)')
    .option('--dry-run', 'Preview actions without executing')
    .option('-f, --force', 'Skip confirmation prompts')
    .option('--json', 'Output JSON format')
    .option('--webhook <url>', 'Send results to webhook URL')
    .option('--webhook-token <token>', 'Bearer token for webhook authentication')
    .option('-q, --quiet', 'Suppress banner and informational output')
    .action(purgeCommand);

  // Isolate command with subcommands
  const isolateCmd = program
    .command('isolate')
    .description('Isolate device from OpenClaw (requires sudo, use --dry-run to preview)')
    .option('--port <port>', 'Specify port to block (default: auto-detect from scan)', parseInt)
    .option('--dry-run', 'Preview actions without executing')
    .option('--webhook <url>', 'Send isolation alert to webhook')
    .option('--webhook-token <token>', 'Bearer token for webhook authentication')
    .option('--json', 'Output JSON format')
    .option('-f, --force', 'Skip confirmation prompts')
    .option('-q, --quiet', 'Suppress banner and informational output')
    .action(isolateApplyCommand);

  // isolate revert
  isolateCmd
    .command('revert')
    .description('Revert all isolation actions')
    .option('--port <port>', 'Specify port to unblock (default: auto-detect)', parseInt)
    .option('--dry-run', 'Preview actions without executing')
    .option('--json', 'Output JSON format')
    .option('-f, --force', 'Skip confirmation prompts')
    .option('-q, --quiet', 'Suppress banner and informational output')
    .action(isolateRevertCommand);

  // isolate list
  isolateCmd
    .command('list')
    .alias('ls')
    .description('List quarantined items')
    .option('--json', 'Output JSON format')
    .option('-q, --quiet', 'Suppress banner')
    .action(isolateListCommand);

  // Export command
  program
    .command('export')
    .description('Export MDM deployment scripts')
    .requiredOption('--platform <platform>', 'MDM platform (jamf|intune|jumpcloud)')
    .option('--mode <mode>', 'Script mode (detect|purge)', 'detect')
    .option('--output <dir>', 'Output directory', './scripts')
    .option('--webhook <url>', 'Include webhook URL in scripts')
    .option('--webhook-token <token>', 'Include webhook token in scripts')
    .action(exportCommand);

  return program;
}

/**
 * Run the CLI.
 */
export async function run(): Promise<void> {
  const program = createProgram();
  await program.parseAsync(process.argv);
}
