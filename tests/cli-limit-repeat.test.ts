import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { AppiumHost } from '../src/appium/composition.js';
import { runCli } from '../src/cli.js';
import { EXIT } from '../src/exit-codes.js';

/** Runs the CLI in-process and returns its exit code and stderr, leaving process.exitCode as it found it. */
async function cli(t: TestContext, args: string[]) {
  const previous = process.exitCode;
  const errors = t.mock.method(console, 'error', () => {});
  const host = (async () => { throw new Error('a repeated limit must not reach the device host'); }) as unknown as AppiumHost;
  try {
    await runCli(args, { projectDir: process.cwd(), host });
    return { exitCode: process.exitCode, stderr: errors.mock.calls.map(call => call.arguments.join(' ')).join('\n') };
  } finally {
    process.exitCode = previous;
    errors.mock.restore();
  }
}

test('`run` refuses a repeated --max-steps in either form, exiting 3', async t => {
  for (const flags of [['--max-steps', '5', '--max-steps', '6'], ['--max-steps=5', '--max-steps', '5']]) {
    const result = await cli(t, ['run', 'missing-script.json', ...flags]);
    assert.equal(result.exitCode, EXIT.couldNotStart, flags.join(' '));
    assert.equal(EXIT.couldNotStart, 3);
    assert.equal(result.stderr, '--max-steps was given more than once', flags.join(' '));
  }
});

test('`run` refuses a repeated --timeout-ms, exiting 3', async t => {
  const result = await cli(t, ['run', 'missing-script.json', '--timeout-ms', '10', '--timeout-ms', '20']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, '--timeout-ms was given more than once');
});

test('a command other than run reports the repeat before saying run limits apply only to run', async t => {
  const result = await cli(t, ['capture', '--avd', 'x', '--max-steps', '1', '--max-steps', '2']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, '--max-steps was given more than once');
});

test('each limit given once goes on to read the script', async t => {
  const result = await cli(t, ['run', 'missing-script.json', '--max-steps', '5', '--timeout-ms', '10']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, 'Cannot read script file missing-script.json');
});

test('the in-process runs leave process.exitCode untouched', () => {
  assert.notEqual(process.exitCode, EXIT.couldNotStart);
});
