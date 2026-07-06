import path from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import { readConfig, writeConfig } from '../lib/config.js';
import { generateCert } from '../lib/mkcert.js';

export async function renewCommand(): Promise<void> {
  const config = await readConfig();

  const certAbsPath = path.resolve(process.cwd(), config.certPath);
  const keyAbsPath = path.resolve(process.cwd(), config.keyPath);

  const spinner = ora(
    `Renewing certificate for ${config.domains.join(', ')}...`,
  ).start();
  try {
    await generateCert(config.domains, certAbsPath, keyAbsPath);
    spinner.succeed('Certificate renewed');
  } catch (err) {
    spinner.fail('Certificate renewal failed');
    throw err;
  }

  await writeConfig(config);

  process.stdout.write(chalk.green('✔ Certificate renewed successfully.\n'));
}
