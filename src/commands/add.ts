import path from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import { requireElevation } from '../lib/elevation.js';
import { validateDomain, syncHostsEntries } from '../lib/hosts.js';
import { readConfig, writeConfig } from '../lib/config.js';
import { generateCert } from '../lib/mkcert.js';

interface AddOptions {
  elevated: boolean;
}

export async function addCommand(domain: string, options: AddOptions): Promise<void> {
  if (!options.elevated) {
    await requireElevation();
  }

  const trimmed = domain.trim();
  if (!validateDomain(trimmed)) {
    process.stderr.write(
      chalk.red(
        `Invalid domain: "${trimmed}". Domain must be a valid local hostname (e.g. api.myapp.local, api.myapp.test).\n`,
      ),
    );
    process.exit(1);
  }

  const config = await readConfig();

  if (config.domains.includes(trimmed)) {
    process.stdout.write(chalk.yellow(`Domain "${trimmed}" is already in your config.\n`));
    return;
  }

  const newDomains = [...config.domains, trimmed];
  const certAbsPath = path.resolve(process.cwd(), config.certPath);
  const keyAbsPath = path.resolve(process.cwd(), config.keyPath);

  const certSpinner = ora(`Regenerating certificate for ${newDomains.join(', ')}...`).start();
  try {
    await generateCert(newDomains, certAbsPath, keyAbsPath);
    certSpinner.succeed('Certificate regenerated');
  } catch (err) {
    certSpinner.fail('Certificate generation failed');
    throw err;
  }

  const hostsSpinner = ora(`Adding ${trimmed} to /etc/hosts...`).start();
  try {
    await syncHostsEntries(newDomains);
    hostsSpinner.succeed('/etc/hosts updated');
  } catch (err) {
    hostsSpinner.fail('Failed to update /etc/hosts');
    throw err;
  }

  await writeConfig({ ...config, domains: newDomains });

  process.stdout.write(chalk.green(`✔ Added ${trimmed}\n`));
}
