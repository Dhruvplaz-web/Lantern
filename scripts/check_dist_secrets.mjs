import fs from 'node:fs';
import path from 'node:path';

const DIST_DIR = path.resolve('dist');
if (!fs.existsSync(DIST_DIR)) {
  console.error('[SECRET-CHECK] dist/ does not exist. Run vite build first.');
  process.exit(1);
}

// Collect any backend-only secrets from .env (if present) so we ensure they NEVER leak into dist/
const forbiddenLiterals = [];
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^(MAPPLS_API_KEY|MAPPLS_CLIENT_SECRET|GROK_API_KEY|GEMINI_API_KEY)\s*=\s*([^\s#]+)/);
    if (m && m[2].length >= 12) forbiddenLiterals.push({ name: m[1], val: m[2] });
  }
}

const REGEX_CHECKS = [
  { name: 'Private Key PEM', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'xAI API Key', re: /xai-[0-9A-Za-z_-]{15,}/ },
  { name: 'Hardcoded Mappls Static Key', re: /DEFAULT_MAPPLS_KEY\s*=\s*['"][a-z0-9]{20,}['"]/i },
  { name: 'Leaked 36-char Mappls Key Pattern', re: /dxzt[a-z0-9]{20,}/i }
];

const violations = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(js|mjs|css|html|json|map)$/.test(e.name)) {
      const content = fs.readFileSync(full, 'utf8');
      for (const { name, val } of forbiddenLiterals) {
        if (content.includes(val)) {
          violations.push(`${path.relative(process.cwd(), full)}: leaked ${name} (${val.slice(0, 4)}...)`);
        }
      }
      for (const { name, re } of REGEX_CHECKS) {
        const m = content.match(re);
        if (m) {
          violations.push(`${path.relative(process.cwd(), full)}: matched ${name} (${m[0].slice(0, 4)}...)`);
        }
      }
    }
  }
}
walk(DIST_DIR);

if (violations.length > 0) {
  console.error('[SECRET-CHECK] FAILED — Secrets detected in dist/:');
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}
console.log('[SECRET-CHECK] PASS — Zero forbidden secrets detected in dist/.');
