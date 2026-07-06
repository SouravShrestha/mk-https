import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import type { Framework } from '../types.js';

function fileExists(...segments: string[]): boolean {
  return existsSync(path.resolve(process.cwd(), ...segments));
}

async function readJson(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readFile(path.resolve(process.cwd(), filePath), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export async function detectFramework(): Promise<Framework | null> {
  // Check explicit config files first
  const nextConfigs = ['next.config.ts', 'next.config.js', 'next.config.mjs', 'next.config.cjs'];
  for (const f of nextConfigs) {
    if (fileExists(f)) return 'nextjs';
  }

  const viteConfigs = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs'];
  for (const f of viteConfigs) {
    if (fileExists(f)) return 'vite';
  }

  if (fileExists('angular.json')) return 'angular';

  // Fall back to package.json dependencies
  const pkg = await readJson('package.json');
  if (pkg) {
    const deps = {
      ...(pkg['dependencies'] as Record<string, string> | undefined),
      ...(pkg['devDependencies'] as Record<string, string> | undefined),
    };
    if ('next' in deps) return 'nextjs';
    if ('vite' in deps) return 'vite';
    if ('express' in deps) return 'express';
    if ('@angular/core' in deps) return 'angular';
  }

  return null;
}

export async function getNextjsVersion(): Promise<string | null> {
  const pkg = await readJson('package.json');
  if (!pkg) return null;
  const deps = {
    ...(pkg['dependencies'] as Record<string, string> | undefined),
    ...(pkg['devDependencies'] as Record<string, string> | undefined),
  };
  const raw = deps['next'];
  if (!raw) return null;
  return semver.coerce(raw)?.version ?? null;
}

export function getConfigSnippet(
  framework: Framework,
  certPath: string,
  keyPath: string,
  nextjsVersion?: string | null,
): string {
  switch (framework) {
    case 'nextjs':
      return getNextjsSnippet(certPath, keyPath, nextjsVersion ?? null);
    case 'vite':
      return getViteSnippet(certPath, keyPath);
    case 'express':
      return getExpressSnippet(certPath, keyPath);
    case 'angular':
      return getAngularSnippet(certPath, keyPath);
  }
}

export function getNextjsSnippet(
  certPath: string,
  keyPath: string,
  version: string | null,
): string {
  const isGte14 = version ? semver.gte(version, '14.0.0') : false;
  const isGte131 = version ? semver.gte(version, '13.1.0') : true; // default to new shape when unknown

  const caveat = isGte14
    ? '\n// Note (Next.js 14+ App Router): local HTTPS dev server works with experimental.https,\n// but some middleware and edge features may behave differently over HTTPS.'
    : '';

  if (isGte131) {
    return `// next.config.ts (or next.config.js)${caveat}
const nextConfig = {
  experimental: {
    https: {
      key: '${keyPath}',
      cert: '${certPath}',
    },
  },
};

export default nextConfig;`;
  }

  return `// next.config.js (Next.js < 13.1 — requires a custom HTTPS server)
// Create a server.js at your project root:
//
// import https from 'https';
// import { readFileSync } from 'fs';
// import { createServer } from 'http';
// import next from 'next';
//
// const app = next({ dev: process.env.NODE_ENV !== 'production' });
// const handle = app.getRequestHandler();
// const opts = { key: readFileSync('${keyPath}'), cert: readFileSync('${certPath}') };
//
// app.prepare().then(() => {
//   https.createServer(opts, (req, res) => handle(req, res)).listen(3000);
// });`;
}

function getViteSnippet(certPath: string, keyPath: string): string {
  return `// vite.config.ts
import { defineConfig } from 'vite';
import fs from 'fs';

export default defineConfig({
  server: {
    https: {
      key: fs.readFileSync('${keyPath}'),
      cert: fs.readFileSync('${certPath}'),
    },
  },
});`;
}

function getExpressSnippet(certPath: string, keyPath: string): string {
  return `// In your server entry file (e.g. server.js / index.js)
import https from 'https';
import { readFileSync } from 'fs';
import app from './app.js'; // your Express app

const server = https.createServer(
  {
    key: readFileSync('${keyPath}'),
    cert: readFileSync('${certPath}'),
  },
  app,
);

server.listen(443, () => {
  console.log('HTTPS server listening on port 443');
});`;
}

function getAngularSnippet(certPath: string, keyPath: string): string {
  return `// In angular.json, under projects.<your-project>.architect.serve.options:
{
  "ssl": true,
  "sslKey": "${keyPath}",
  "sslCert": "${certPath}"
}

// Or pass flags directly:
// ng serve --ssl --ssl-key ${keyPath} --ssl-cert ${certPath}`;
}
