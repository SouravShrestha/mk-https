export type Framework = 'nextjs' | 'vite' | 'express' | 'angular';

export interface MkHttpsConfig {
  version: string;
  domains: string[];
  certPath: string;
  keyPath: string;
  framework: Framework | null;
  createdAt: string;
  updatedAt: string;
}
