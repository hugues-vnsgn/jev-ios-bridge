import assert from 'node:assert/strict';
import test from 'node:test';
import { runCli, waitMsValue } from '../src/cli.js';
import type { ObservedComposition } from '../src/observed/cli.js';
import { ObservedOperationError } from '../src/observed/schema.js';

const actionId = 'act-1';
const allocationId = '01234567-89ab-cdef-0123-456789abcdef';

test('waitMsValue keeps plain base-10 whole numbers', () => {
  for (const [raw, value] of [['0', 0], ['500', 500], ['45000', 45000], ['007', 7], ['9007199254740991', 9007199254740991]] as const) {
    assert.equal(waitMsValue(raw), value, raw);
  }
});

test('waitMsValue turns every other spelling into NaN', () => {
  for (const raw of ['', '   ', ' 5 ', '+5', '-5', '0x10', '0o10', '0b10', '1e2', '1.5', 'NaN', 'Infinity', '9007199254740992', 'abc']) {
    assert.ok(Number.isNaN(waitMsValue(raw)), JSON.stringify(raw));
  }
});

/** Every observed read lands here; reads record the wait they were handed and then report the target missing. */
function fakeObserved() {
  const waits: (number | undefined)[] = [];
  const unused = (): never => { throw new Error('unused by observed reads'); };
  const observed: ObservedComposition = {
    enabled: false,
    async inspect(_id, options) { waits.push(options?.waitMs); throw new ObservedOperationError('ACTION_NOT_FOUND', 'Observed action not found'); },
    async getAllocation(_id, options) {
      waits.push(options?.waitMs);
      throw new ObservedOperationError('ALLOCATION_NOT_FOUND', 'Observed allocation not found', { acceptanceKind: 'preparation' });
    },
    async start() { return unused(); }, async cancel() { return unused(); }, async prepareAllocation() { return unused(); },
    async cancelAllocation() { return unused(); }, async retireAllocation() { return unused(); },
    async close() {},
  };
  return { observed, waits };
}

/** Runs the CLI in process, capturing its text output and exit code, then restores both. */
async function cli(args: string[], observed: ObservedComposition) {
  const original = process.stdout.write;
  const previousExit = process.exitCode;
  let stdout = '';
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    // The test runner reports over stdout in binary frames; only the CLI writes text.
    if (typeof chunk !== 'string') return (original as (...values: unknown[]) => boolean).call(process.stdout, chunk, ...rest);
    stdout += chunk;
    const done = rest.find(value => typeof value === 'function') as (() => void) | undefined;
    done?.();
    return true;
  }) as typeof process.stdout.write;
  let code: typeof process.exitCode = undefined;
  try {
    await runCli(args, { observed, projectDir: process.cwd(), host: async () => { throw new Error('host is unused'); } });
    code = process.exitCode;
  } finally {
    process.stdout.write = original;
    process.exitCode = previousExit;
  }
  return { code, stdout };
}

for (const command of ['observed-report', 'observed-allocation'] as const) {
  const argument = command === 'observed-report' ? actionId : allocationId;
  for (const raw of ['', '   ', '0x10', '1e2', '+5', ' 10 ', '0b10']) {
    test(`${command} --wait-ms ${JSON.stringify(raw)} is an invalid request in one JSON line`, async () => {
      const { observed, waits } = fakeObserved();
      const result = await cli([command, argument, '--json', `--wait-ms=${raw}`], observed);
      assert.equal(result.code, 3);
      const lines = result.stdout.trim().split('\n');
      assert.equal(lines.length, 1, result.stdout);
      const reply = JSON.parse(lines[0]!);
      assert.equal(reply.kind, 'observed-operation-error');
      assert.equal(reply.code, 'INVALID_REQUEST');
      assert.equal(reply.message, 'Invalid observed wait duration');
      assert.equal(reply.acceptanceKind, command === 'observed-report' ? 'action' : 'preparation');
      assert.deepEqual(waits, []);
    });
  }

  test(`${command} --wait-ms above the read limit stays an invalid request`, async () => {
    const { observed, waits } = fakeObserved();
    const result = await cli([command, argument, '--json', '--wait-ms', '45001'], observed);
    assert.equal(result.code, 3);
    const reply = JSON.parse(result.stdout);
    assert.equal(reply.code, 'INVALID_REQUEST');
    assert.equal(reply.message, 'Invalid observed wait duration');
    assert.deepEqual(waits, []);
  });

  for (const [raw, value] of [['0', 0], ['250', 250], ['007', 7], ['45000', 45000]] as const) {
    test(`${command} --wait-ms ${raw} reaches the observed read as ${value}`, async () => {
      const { observed, waits } = fakeObserved();
      const result = await cli([command, argument, '--json', '--wait-ms', raw], observed);
      assert.deepEqual(waits, [value]);
      const reply = JSON.parse(result.stdout);
      assert.equal(reply.code, command === 'observed-report' ? 'ACTION_NOT_FOUND' : 'ALLOCATION_NOT_FOUND');
      assert.equal(result.code, 3);
    });
  }
}
