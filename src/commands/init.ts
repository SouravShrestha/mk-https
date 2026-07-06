import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import { input } from '@inquirer/prompts';
import { requireElevation } from '../lib/elevation.js';
import { validateDomain, syncHostsEntries } from '../lib/hosts.js';
import { readConfig, writeConfig, configExists, CONFIG_DIR, CONFIG_VERSION } from '../lib/config.js';
import { addToGitignore } from '../lib/gitignore.js';
import { ensureMkcert, installCA, caRootExists, generateCert } from '../lib/mkcert.js';
import { detectFramework, getNextjsVersion, getConfigSnippet, getNextjsSnippet } from '../lib/frameworks.js';
import type { Framework, MkHttpsConfig } from '../types.js';

const CERT_PATH = path.join(CONFIG_DIR, 'cert.pem');
const KEY_PATH = path.join(CONFIG_DIR, 'key.pem');

interface InitOptions {
  elevated: boolean;
  domains?: string[];
}

async function promptDomains(): Promise<string[]> {
  const domain = await input({
    message: 'Primary domain (e.g. myapp.local):',
    validate: (raw: string) =>
      validateDomain(raw.trim()) || 'Must be a valid local domain (e.g. myapp.local, myapp.test)',
  });

  const extra = await input({
    message: 'Additional domains? (comma-separated, leave blank to skip):',
    default: '',
  });

  const additional = extra
    .split(',')
    .map((d: string) => d.trim())
    .filter((d: string) => d.length > 0);

  const invalid = additional.filter((d: string) => !validateDomain(d));
  if (invalid.length) {
    process.stderr.write(
      chalk.yellow(`Skipping invalid domains: ${invalid.join(', ')}\n`),
    );
  }

  return [domain.trim(), ...additional.filter((d: string) => validateDomain(d))];
}

export async function initCommand(options: InitOptions): Promise<void> {
  if (!options.elevated) {
    await requireElevation();
  }

  let domains: string[];
  let framework: Framework | null;
  let fromExisting = false;
  let existing: MkHttpsConfig | undefined;

  if (configExists()) {
    existing = await readConfig();
    domains = existing.domains;
    framework = existing.framework;
    fromExisting = true;
    process.stdout.write(
      chalk.dim(`Using existing config: ${domains.join(', ')}\n`),
    );
  } else if (options.domains?.length) {
    const invalid = options.domains.filter((d) => !validateDomain(d));
    if (invalid.length) {
      throw new Error(`Invalid domain(s): ${invalid.join(', ')}`);
    }
    domains = options.domains;
    framework = await detectFramework();
    if (framework) {
      process.stdout.write(chalk.dim(`Detected framework: ${framework}\n`));
    }
  } else {
    domains = await promptDomains();
    framework = await detectFramework();
    if (framework) {
      process.stdout.write(chalk.dim(`Detected framework: ${framework}\n`));
    }
  }

  // Ensure mkcert is installed
  await ensureMkcert();

  // Install CA if not yet trusted
  if (!(await caRootExists())) {
    process.stdout.write(
      chalk.yellow('Local CA not found — installing (this runs mkcert -install)...\n'),
    );
    await installCA();
  }

  // Create .mk-https/ directory
  await mkdir(path.resolve(process.cwd(), CONFIG_DIR), { recursive: true });

  // Generate cert
  const certAbsPath = path.resolve(process.cwd(), CERT_PATH);
  const keyAbsPath = path.resolve(process.cwd(), KEY_PATH);
  const spinner = ora(`Generating certificate for ${domains.join(', ')}...`).start();
  try {
    await generateCert(domains, certAbsPath, keyAbsPath);
    spinner.succeed(`Certificate generated → ${CERT_PATH}`);
  } catch (err) {
    spinner.fail('Certificate generation failed');
    throw err;
  }

  // Write /etc/hosts
  const hostsSpinner = ora('Updating /etc/hosts...').start();
  try {
    await syncHostsEntries(domains);
    hostsSpinner.succeed('/etc/hosts updated');
  } catch (err) {
    hostsSpinner.fail('Failed to update /etc/hosts');
    throw err;
  }

  // .gitignore
  await addToGitignore();

  // Write config
  const now = new Date().toISOString();
  const config: MkHttpsConfig = fromExisting
    ? { ...existing!, updatedAt: now }
    : {
        version: CONFIG_VERSION,
        domains,
        certPath: CERT_PATH,
        keyPath: KEY_PATH,
        framework,
        createdAt: now,
        updatedAt: now,
      };

  await writeConfig(config);

  process.stdout.write('\n' + chalk.green('✔ HTTPS is ready.\n\n'));

  // Print framework snippet
  if (framework) {
    let snippet: string;
    if (framework === 'nextjs') {
      const version = await getNextjsVersion();
      snippet = getNextjsSnippet(CERT_PATH, KEY_PATH, version);
    } else {
      snippet = getConfigSnippet(framework, CERT_PATH, KEY_PATH);
    }
    process.stdout.write(chalk.bold('Add this to your framework config:\n\n'));
    process.stdout.write(chalk.cyan(snippet) + '\n\n');
  }

  // Print the domains
  const domainList = domains.map((d) => chalk.underline(`https://${d}`)).join(', ');
  process.stdout.write(`Your app will be available at: ${domainList}\n`);
}
