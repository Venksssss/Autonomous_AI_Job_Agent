import path from 'node:path';

// src/lib and dist/lib are both three levels below the repository root.
export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
export const CONFIG_DIR = path.join(REPO_ROOT, 'config');
export const FIXTURES_DIR = path.join(REPO_ROOT, 'fixtures');
export const KNOWLEDGE_DIR = path.join(REPO_ROOT, 'knowledge');
export const DEMO_OUTPUT_DIR = path.join(REPO_ROOT, 'demo-output');
