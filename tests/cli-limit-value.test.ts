import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { AppiumHost } from '../src/appium/composition.js';
import { limitValue, runCli } from '../src/cli.js';
import { EXIT } from '../src/exit-codes.js';

const MALFORMED = ['', '   ', ' 5 ', '5 ', '\t5', '-5', '+5', '0x10', '0o10', '0b10', '1e2', '1.5', '1.', '.5', 'abc', '5abc',
  'Infinity', 'NaN', '٥', '9007199254740992', '99999999999999999999'];

test('limitValue keeps an absent flag absent', () => {
  assert.equal(limitValue('max-steps', undefined), undefined);
});

test('limitValue parses plain base-10 whole numbers', () => {
  for (const [raw, value] of [['0', 0], ['1', 1], ['3', 3], ['100', 100], ['300000', 300000], ['007', 7],
    ['9007199254740991', Number.MAX_SAFE_INTEGER]] as const) {
    assert.equal(limitValue('max-steps', raw), value, JSON.stringify(raw));
    assert.equal(limitValue('timeout-ms', raw), value, JSON.stringify(raw));
  }
});

test('limitValue refuses anything but plain base-10 digits, naming the flag', () => {
  for (const raw of MALFORMED) {
    assert.throws(() => limitValue('max-steps', raw), { message: '--max-steps must be a whole number' }, JSON.stringify(raw));
    assert.throws(() => limitValue('timeout-ms', raw), { message: '--timeout-ms must be a whole number' }, JSON.stringify(raw));
  }
});

/** Runs the CLI in-process and returns its exit code and stderr, leaving process.exitCode as it found it. */
async function cli(t: TestContext, args: string[]) {
  const previous = process.exitCode;
  const errors = t.mock.method(console, 'error', () => {});
  const host = (async () => { throw new Error('a refused limit must not reach the device host'); }) as unknown as AppiumHost;
  try {
    await runCli(args, { projectDir: process.cwd(), host });
    return { exitCode: process.exitCode, stderr: errors.mock.calls.map(call => call.arguments.join(' ')).join('\n') };
  } finally {
    process.exitCode = previous;
    errors.mock.restore();
  }
}

test('`run` refuses a malformed --max-steps or --timeout-ms before it starts, exiting 3', async t => {
  const cases: Array<[string, string]> = [
    ['max-steps', ''], ['max-steps', '   '], ['max-steps', '0x10'], ['max-steps', '1e2'], ['max-steps', '1.5'],
    ['max-steps', '+5'], ['max-steps', '9007199254740992'], ['timeout-ms', ''], ['timeout-ms', ' 5 '], ['timeout-ms', '1e3'],
  ];
  for (const [name, raw] of cases) {
    const result = await cli(t, ['run', 'missing-script.json', `--${name}`, raw]);
    assert.equal(result.exitCode, EXIT.couldNotStart, `--${name} ${JSON.stringify(raw)}`);
    assert.equal(EXIT.couldNotStart, 3);
    assert.equal(result.stderr, `--${name} must be a whole number`, `--${name} ${JSON.stringify(raw)}`);
  }
});

test('`run` refuses a negative limit given inline', async t => {
  const result = await cli(t, ['run', 'missing-script.json', '--max-steps=-5']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, '--max-steps must be a whole number');
});

test('`run` accepts valid limits and goes on to read the script', async t => {
  const result = await cli(t, ['run', 'no-such-script-for-limit-test.json', '--max-steps', '3', '--timeout-ms', '300000']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, 'Cannot read script file no-such-script-for-limit-test.json');
});

test('the in-process runs leave process.exitCode untouched', () => {
  assert.notEqual(process.exitCode, EXIT.couldNotStart);
});
