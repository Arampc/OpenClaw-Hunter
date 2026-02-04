/**
 * OpenClaw Hunter branding constants and utilities.
 */

import chalk from 'chalk';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { version: string };

export const VERSION = pkg.version;

export const TOOL_NAME = 'nox-openclaw-hunter';
export const DISPLAY_NAME = 'OpenClaw Hunter';
export const COMPANY = 'OpenClaw Hunter';

/**
 * ASCII art banner for the CLI.
 */
export const BANNER_ART = `
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('     xnvccz                              cczccu        ')}
${chalk.cyan('   xxxccccz                              czCQJcc       ')}
${chalk.cyan('   xxvccccz                              ccczCLcc      ')}
${chalk.cyan('  xxxcccccz                              cccczLXc      ')}
${chalk.cyan('  nxrxccccccccYXcz               rxxxcccccccccXzc      ')}
${chalk.cyan('   xxxnccccccXQYc                 xxxncccccccccc       ')}
${chalk.cyan('    nxxxucczQ0Ucz                  xxxxucccccccz       ')}
${chalk.cyan('      xxxxxxxx uvrx\\I[vccccccc.>cccu xxxxxxxx          ')}
${chalk.cyan('           OOLvxxvcccccccccccccccccccX0OOZ             ')}
${chalk.cyan('           xxxxvcccccccccccccccccccccccccu             ')}
${chalk.cyan('         rxxxxvccccccccccccccccccccccX0Jzc             ')}
${chalk.cyan('        xxxxxuccccccccccccccccccccccccXLCccU           ')}
${chalk.cyan('  OOOOOzxxxxnccccccccccccccccccccccccccXLJczOO0OOOO    ')}
${chalk.cyan('OOOOOOOUxxxxncccccccccccccccccccccccccccL0cYOOOOOOOOO  ')}
${chalk.cyan('OOOOm###xxxxxncccccccccccccccccccccccccccL0cc####*mOOOO')}
${chalk.cyan('OOO   mOOnxxxxnccuxxxucccccccccccccccccczLzczOOOm   OOO')}
${chalk.cyan('    OOOOCuxxxrnccnxxucvvccccccccccccccYQJcXOOOOOO      ')}
${chalk.cyan('   OOOO   xxxxxxuccccnxxxcccccccccccccYXcc    OOOO     ')}
${chalk.cyan('   OOO     nxxxxxxuvcuxxucccccccccccccccv      OOO     ')}
${chalk.cyan('          OOOQJuxxxxxnncccccccccccccYLOOOOO            ')}
${chalk.cyan('        QOOOOOOOOxxxxxxxxxxnnnnnvcJOOOOOOOOOQ          ')}
${chalk.cyan('        OOOO                             OOOO          ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
${chalk.cyan('                                                       ')}
`;

/**
 * Print the Hunter to console.
 * @param showVersion - Whether to show the version line
 */
export function printBanner(showVersion = true): void {
  console.log(BANNER_ART);
  if (showVersion) {
    console.log(chalk.bold(`OpenClaw Hunter v${VERSION}`));
    console.log(chalk.dim(COMPANY));
    console.log();
  }
}

/**
 * Exit codes for CLI.
 */
export const EXIT_CODES = {
  /** OpenClaw not installed */
  CLEAN: 0,
  /** OpenClaw detected */
  DETECTED: 1,
  /** Script/runtime error */
  ERROR: 2,
  /** Enforcement successful */
  REMEDIATED: 3,
  /** Enforcement failed */
  ENFORCE_FAILED: 4,
  /** Isolation applied */
  ISOLATED: 5,
} as const;

export type ExitCode = typeof EXIT_CODES[keyof typeof EXIT_CODES];

/**
 * Get exit code name for display.
 */
export function getExitCodeName(code: ExitCode): string {
  const names: Record<ExitCode, string> = {
    [EXIT_CODES.CLEAN]: 'CLEAN',
    [EXIT_CODES.DETECTED]: 'DETECTED',
    [EXIT_CODES.ERROR]: 'ERROR',
    [EXIT_CODES.REMEDIATED]: 'REMEDIATED',
    [EXIT_CODES.ENFORCE_FAILED]: 'ENFORCE_FAILED',
    [EXIT_CODES.ISOLATED]: 'ISOLATED',
  };
  return names[code] ?? 'UNKNOWN';
}
