import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';

const staged = process.argv.includes('--staged');
const args = staged ? ['diff', '--cached', '--name-only', '-z'] : ['ls-files', '-z'];
const files = execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
const values = [];
for (const name of ['OPENAI_API_KEY', 'APP_PASSWORD', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) if (process.env[name]?.length >= 8) values.push(process.env[name]);
for (const path of ['.env.local', '.env']) if (existsSync(path)) {
  const data = parseEnv(readFileSync(path, 'utf8'));
  for (const [name, value] of Object.entries(data)) if (/KEY|SECRET|PASSWORD|TOKEN/.test(name) && value.length >= 8) values.push(value);
}
const findings = [];
for (const path of files) {
  const name = path.split('/').at(-1);
  if ((/^\.env(?:\.|$)/.test(name) && name !== '.env.example') || /\.(?:pem|key|p12|pfx|keystore)$/.test(name) || /(?:^|\/)secrets(?:\/|.*\.json$)/.test(path)) findings.push(`${path}: secret filename`);
  let bytes;
  try { bytes = execFileSync('git', ['show', `:${path}`], { maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }); } catch { continue; }
  if (values.some(value => bytes.includes(Buffer.from(value)))) findings.push(`${path}: configured secret value`);
  if (/\.(?:js|mjs|jsx|json|yml|yaml|md|html|css|txt|sql|toml)$/.test(path) && /\b(?:sk-proj-|sk-)[A-Za-z0-9_-]{30,}|\bghp_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}|\bsb_secret_[A-Za-z0-9_-]{20,}/.test(bytes.toString())) findings.push(`${path}: credential-shaped value`);
}
if (findings.length) { console.error(findings.join('\n')); process.exitCode = 1; }
else console.log(`Secret audit passed for ${files.length} ${staged ? 'staged' : 'tracked'} files. No secret values displayed.`);
