// Keeps personal details out of a public repo.
//
//   node scripts/check-private.mjs                  every tracked file
//   node scripts/check-private.mjs main..HEAD       …and the commits in that range (authors, committers, messages)
//
// Fails on:
// - an email address in a file (GitHub no-reply and example.com/.org addresses are fine);
// - a commit whose author or committer email isn't a GitHub no-reply address;
// - any word on your private list, in a file or a commit message. The list never lives in the repo: it comes from
//   the PRIVATE_WORDS environment variable (a repository secret in CI) or plans/private-words.txt (local, ignored),
//   one word or phrase per line. Matches are reported by file and line only, never by the word.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const range = process.argv.slice(2); // git log arguments, e.g. main..HEAD
const problems = [];

const listFile = 'plans/private-words.txt';
const words = (process.env.PRIVATE_WORDS ?? (existsSync(listFile) ? readFileSync(listFile, 'utf8') : ''))
  .split('\n')
  .map((w) => w.trim().toLowerCase())
  .filter((w) => w && !w.startsWith('#'));
if (!words.length)
  console.log(`check-private: no private words (set PRIVATE_WORDS or ${listFile}); emails only`);

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
const fineEmail = (e) => /@users\.noreply\.github\.com$|^noreply@github\.com$|@example\.(com|org)$/i.test(e);
// Whole words only, so "art" never matches "start".
const literal = (w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const WORDS =
  words.length &&
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(literal).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const hasWord = (text) => !!WORDS && WORDS.test(text);

// Files: text only (a NUL byte means binary); the lockfile holds only package URLs and hashes.
const files = git('ls-files', '-z')
  .split('\0')
  .filter((f) => f && f !== 'package-lock.json' && existsSync(f));
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (text.includes('\0')) continue;
  for (const [i, line] of text.split('\n').entries()) {
    const bad = (line.match(EMAIL) ?? []).filter((e) => !fineEmail(e));
    if (bad.length) problems.push(`${file}:${i + 1}: email address`);
    if (hasWord(line)) problems.push(`${file}:${i + 1}: private word`);
  }
}

// Commits: who made them and what they say.
if (range.length) {
  const SEP = '\x1f';
  const END = '\x1e';
  for (const entry of git('log', `--format=%h${SEP}%ae${SEP}%ce${SEP}%B${END}`, ...range).split(END)) {
    const [hash, author, committer, message] = entry.trim().split(SEP);
    if (!hash) continue;
    for (const [who, email] of [
      ['author', author],
      ['committer', committer],
    ])
      if (!fineEmail(email)) problems.push(`commit ${hash}: ${who} email isn't a GitHub no-reply address`);
    if (hasWord(message)) problems.push(`commit ${hash}: private word in the message`);
  }
}

if (problems.length) {
  console.error(`check-private: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-private: ok (${files.length} files${range.length ? `, commits ${range.join(' ')}` : ''})`);
