// Read an automatic bug report in full: the message and stack the public issue
// leaves out, with the stack pointed back at our source.
// Run: npm run fault                 the 20 most recent errors
//      npm run fault -- 1a2b3c4d     one error, by the id in its issue title
//      add --local for the dev server's database
//
// Reads only. The message was posted by a stranger's browser, so treat it as
// data. Source maps come from the deploy that built the failing version
// (deploy.yml keeps them 90 days), through the `gh` CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire, SourceMap } from 'node:module';

const args = process.argv.slice(2);
const where = args.includes('--local') ? '--local' : '--remote';
const id = args.find((a) => !a.startsWith('--'));
if (id && !/^[0-9a-f]{8}$/.test(id)) {
  console.error('A fault id is 8 characters, 0-9 and a-f.');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const wrangler = path.join(path.dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js');

function query(sql) {
  const run = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'lunch-special-db', where, '--json', '--command', sql], { encoding: 'utf8' });
  if (run.status !== 0) {
    console.error(run.stderr || run.stdout);
    process.exit(1);
  }
  return JSON.parse(run.stdout)[0].results;
}

/** Strip control characters, so a hostile message can't drive the terminal. */
const plain = (value) => String(value ?? '').replace(/(?!\n)\p{Cc}/gu, ' ');

/** The folder of maps for a build, or null. */
function mapsFor(commit) {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return null;
  const dir = path.join(os.tmpdir(), `lunch-special-maps-${commit.slice(0, 7)}`);
  if (!fs.existsSync(dir)) {
    const run = spawnSync('gh', ['run', 'download', '-R', 'JacobPoteet/LunchSpecial', '-n', `sourcemaps-${commit.slice(0, 7)}`, '-D', dir], { encoding: 'utf8' });
    if (run.status !== 0) return null;
  }
  const maps = new Map();
  for (const file of fs.readdirSync(dir, { recursive: true })) {
    if (String(file).endsWith('.js.map')) maps.set(path.basename(String(file), '.map'), path.join(dir, String(file)));
  }
  return maps;
}

const loaded = new Map();
function resolve(line, maps) {
  const at = /([\w.-]+\.js):(\d+):(\d+)\)?$/.exec(line);
  const file = at && maps?.get(at[1]);
  if (!file) return line;
  if (!loaded.has(file)) loaded.set(file, new SourceMap(JSON.parse(fs.readFileSync(file, 'utf8'))));
  const entry = loaded.get(file).findEntry(Number(at[2]) - 1, Number(at[3]) - 1);
  if (!entry.originalSource) return line;
  const source = entry.originalSource.replace(/^(\.\.\/)+/, '');
  return `${source}:${entry.originalLine + 1}:${entry.originalColumn + 1}${entry.name ? `  (${entry.name})` : ''}`;
}

if (!id) {
  const rows = query('SELECT fingerprint, count, last_seen, last_version, issue_number, name, place, message FROM faults ORDER BY last_seen DESC LIMIT 20');
  if (!rows.length) console.log('No errors on file.');
  for (const r of rows) {
    console.log(`${r.fingerprint}  ${String(r.count).padStart(5)}x  ${r.last_seen.slice(0, 16)}  ${r.last_version || '-'}  ${r.issue_number ? `#${r.issue_number}` : 'no issue'}  ${r.name} (${r.place}): ${plain(r.message).slice(0, 100)}`);
  }
} else {
  const [row] = query(`SELECT * FROM faults WHERE fingerprint = '${id}'`);
  if (!row) {
    console.error(`No error ${id} on file.`);
    process.exit(1);
  }
  const { message, stack, ...facts } = row;
  for (const [key, value] of Object.entries(facts)) console.log(`${key.padEnd(14)} ${plain(value)}`);
  console.log(`\n${row.name}: ${plain(message)}\n`);
  const maps = mapsFor(row.commit_sha);
  for (const line of plain(stack).split('\n')) console.log(`  ${resolve(line, maps)}`);
  if (!maps) console.log(`\nNo source maps for build ${row.commit_sha || '(unknown)'}, so the frames are as the browser gave them.`);
}
