import { Command, Option } from 'commander';
import chalk from 'chalk';
import { initCommand } from './commands/init.js';
import { addCommand } from './commands/add.js';
import { removeCommand } from './commands/remove.js';
import { statusCommand } from './commands/status.js';
import { cleanCommand } from './commands/clean.js';
import { renewCommand } from './commands/renew.js';
import { runDoctor } from './lib/doctor.js';

declare const __VERSION__: string;

const program = new Command();

program
  .name('mk-https')
  .description('Zero to https://myapp.local in one command')
  .version(__VERSION__);

// Internal flag used when re-invoking the process with elevated privileges.
// Hidden from --help output intentionally.
const elevatedOption = new Option('--elevated').hideHelp();

function handleError(err: unknown): never {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(chalk.red(`\nError: ${message}\n`));
  process.exit(1);
}

program
  .command('init')
  .description('Set up HTTPS for this project')
  .option('-d, --domain <domain...>', 'domain(s) to configure (skips interactive prompt)')
  .addOption(elevatedOption)
  .action(async (opts: { elevated?: boolean; domain?: string[] }) => {
    await initCommand({ elevated: opts.elevated ?? false, domains: opts.domain }).catch(handleError);
  });

program
  .command('add <domain>')
  .description('Add a domain to your local HTTPS config')
  .addOption(elevatedOption)
  .action(async (domain: string, opts: { elevated?: boolean }) => {
    await addCommand(domain, { elevated: opts.elevated ?? false }).catch(handleError);
  });

program
  .command('remove <domain>')
  .description('Remove a domain from your local HTTPS config')
  .addOption(elevatedOption)
  .action(async (domain: string, opts: { elevated?: boolean }) => {
    await removeCommand(domain, { elevated: opts.elevated ?? false }).catch(handleError);
  });

program
  .command('status')
  .description('Show cert and hosts status for this project')
  .action(async () => {
    await statusCommand().catch(handleError);
  });

program
  .command('clean')
  .description('Remove all mk-https configuration for this project')
  .addOption(elevatedOption)
  .action(async (opts: { elevated?: boolean }) => {
    await cleanCommand({ elevated: opts.elevated ?? false }).catch(handleError);
  });

program
  .command('renew')
  .description('Renew the certificate without changing /etc/hosts')
  .action(async () => {
    await renewCommand().catch(handleError);
  });

program
  .command('doctor')
  .description('Check the full mk-https environment')
  .action(async () => {
    await runDoctor().catch(handleError);
  });

program.parse();
