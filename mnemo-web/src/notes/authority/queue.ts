// A command must not call run from inside itself because that deadlocks.

export interface CommandQueue {
  run<T>(command: () => T | Promise<T>): Promise<T>;
  readonly depth: number;
  drain(): Promise<void>;
}

export function createCommandQueue(): CommandQueue {
  let tail: Promise<unknown> = Promise.resolve();
  let depth = 0;

  function settled(): void {
    depth -= 1;
  }

  return {
    get depth() {
      return depth;
    },

    run<T>(command: () => T | Promise<T>): Promise<T> {
      depth += 1;
      const result = tail.then(command);
      // The chain absorbs failures so one rejected command does not block the rest.
      tail = result.then(settled, settled);
      return result;
    },

    drain(): Promise<void> {
      return tail.then(() => undefined);
    },
  };
}
