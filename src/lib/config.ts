import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { MkHttpsConfig } from '../types.js';

export const CONFIG_VERSION = '1.0.0';
export const CONFIG_DIR = '.mk-https';
const CONFIG_FILE = path.join(CONFIG_DIR, 'mk-https.json');

export function resolveConfigPath(): string {
  return path.resolve(process.cwd(), CONFIG_FILE);
}

export function resolveConfigDir(): string {
  return path.resolve(process.cwd(), CONFIG_DIR);
}

export function configExists(): boolean {
  return existsSync(resolveConfigPath());
}

function isValidConfig(obj: unknown): obj is MkHttpsConfig {
  if (typeof obj !== 'object' || obj === null) return false;
  const c = obj as Record<string, unknown>;
  return (
    typeof c['version'] === 'string' &&
    Array.isArray(c['domains']) &&
    (c['domains'] as unknown[]).every((d) => typeof d === 'string') &&
    typeof c['certPath'] === 'string' &&
    typeof c['keyPath'] === 'string' &&
    (c['framework'] === null || typeof c['framework'] === 'string') &&
    typeof c['createdAt'] === 'string' &&
    typeof c['updatedAt'] === 'string'
  );
}

export async function readConfig(): Promise<MkHttpsConfig> {
  let raw: string;
  try {
    raw = await readFile(resolveConfigPath(), 'utf-8');
  } catch {
    throw new Error(
      'No mk-https.json found. Run `mk-https init` to set up HTTPS for this project.',
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'mk-https.json contains invalid JSON. Delete the .mk-https/ directory and run `mk-https init` to start fresh.',
    );
  }

  if (!isValidConfig(parsed)) {
    throw new Error(
      'mk-https.json has an unrecognized schema. Delete the .mk-https/ directory and run `mk-https init` to start fresh.',
    );
  }

  if (parsed.version !== CONFIG_VERSION) {
    process.stderr.write(
      `Warning: mk-https.json schema version ${parsed.version} differs from expected ${CONFIG_VERSION}. ` +
        'Some features may behave unexpectedly. Consider running `mk-https clean && mk-https init`.\n',
    );
  }

  return parsed;
}

export async function writeConfig(
  config: Omit<MkHttpsConfig, 'updatedAt'>,
): Promise<void> {
  await mkdir(resolveConfigDir(), { recursive: true });
  const toWrite: MkHttpsConfig = {
    ...config,
    updatedAt: new Date().toISOString(),
  };
  await writeFile(
    resolveConfigPath(),
    JSON.stringify(toWrite, null, 2) + '\n',
    'utf-8',
  );
}
