import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { AppiumHost } from '../src/appium/composition.js';
import { checkLimitRange, runCli } from '../src/cli.js';
import { EXIT } from '../src/exit-codes.js';
import { startLimitsSchema } from '../src/service.js';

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

const RANGES = [
  { flag: 'max-steps', field: 'maxSteps', min: 1, max: 100 },
  { flag: 'timeout-ms', field: 'wallTimeMs', min: 1, max: 3_600_000 },
] as const;

test('`run` refuses an out-of-range --max-steps or --timeout-ms naming the flag, exiting 3', async t => {
  for (const { flag, min, max } of RANGES) {
    for (const raw of [String(min - 1), String(max + 1)]) {
      const result = await cli(t, ['run', 'missing-script.json', `--${flag}`, raw]);
      assert.equal(result.exitCode, EXIT.couldNotStart, `--${flag} ${raw}`);
      assert.equal(EXIT.couldNotStart, 3);
      assert.equal(result.stderr, `--${flag} must be a whole number from ${min} to ${max}`, `--${flag} ${raw}`);
    }
  }
});

test('`run` accepts each boundary and goes on to read the script', async t => {
  for (const { flag, min, max } of RANGES) {
    for (const raw of [String(min), String(max)]) {
      const result = await cli(t, ['run', 'missing-script.json', `--${flag}`, raw]);
      assert.equal(result.exitCode, EXIT.couldNotStart, `--${flag} ${raw}`);
      assert.equal(result.stderr, 'Cannot read script file missing-script.json', `--${flag} ${raw}`);
    }
  }
});

test('a command other than run still reports that run limits apply only to run', async t => {
  const result = await cli(t, ['capture', '--avd', 'x', '--max-steps', '0']);
  assert.equal(result.exitCode, EXIT.couldNotStart);
  assert.equal(result.stderr, 'Run limits apply only to run');
});

test('the flag range check accepts exactly what startLimitsSchema accepts', () => {
  for (const { flag, field, min, max } of RANGES) {
    for (const value of [min - 1, min, max, max + 1]) {
      const schemaAccepts = startLimitsSchema.safeParse({ [field]: value }).success;
      let helperAccepts = true;
      try { checkLimitRange(flag, value); } catch { helperAccepts = false; }
      assert.equal(helperAccepts, schemaAccepts, `--${flag} ${value}`);
      assert.equal(helperAccepts, value >= min && value <= max, `--${flag} ${value}`);
    }
  }
  assert.doesNotThrow(() => checkLimitRange('max-steps', undefined));
  assert.doesNotThrow(() => checkLimitRange('timeout-ms', undefined));
});

test('the in-process runs leave process.exitCode untouched', () => {
  assert.notEqual(process.exitCode, EXIT.couldNotStart);
});
