import type { Node as PMNode } from 'prosemirror-model';
import type { AnyBlockModule, EstimateContext } from './types';

export interface ContractViolation {
  readonly check: string;
  readonly message: string;
}

const domTrapMarker = Symbol('registry.domTrap');

function isDomTrapError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && domTrapMarker in error;
}

export function checkProjectionConsistency(
  module: AnyBlockModule,
  node: PMNode,
): ContractViolation[] {
  const violations: ContractViolation[] = [];
  const plain = module.project.plainText(node);
  const segments = module.project.aiSegments(node);

  let cursor = 0;
  for (const [index, segment] of segments.entries()) {
    if (segment.offset !== cursor) {
      violations.push({
        check: 'segment-offset',
        message: `Segment ${index} (${segment.kind}) declares offset ${segment.offset} but the previous segments end at ${cursor}; segments must partition plainText without gaps or overlap.`,
      });
    }
    const slice = plain.slice(segment.offset, segment.offset + segment.text.length);
    if (slice !== segment.text) {
      violations.push({
        check: 'segment-text',
        message: `Segment ${index} (${segment.kind}) text ${JSON.stringify(segment.text)} does not appear at offset ${segment.offset} of plainText, which holds ${JSON.stringify(slice)}.`,
      });
    }
    cursor = segment.offset + segment.text.length;
  }

  if (cursor !== plain.length) {
    violations.push({
      check: 'segment-coverage',
      message: `Segments cover ${cursor} of ${plain.length} plainText characters; the remainder would be invisible to find and to the AI read surface.`,
    });
  }

  return violations;
}

export function withoutDom<T>(fn: () => T): T {
  const globals = globalThis as Record<string, unknown>;
  const poisoned = ['document', 'window'] as const;
  const saved = poisoned.map((name) => ({
    name,
    descriptor: Object.getOwnPropertyDescriptor(globals, name),
  }));

  const restore = () => {
    for (const { name, descriptor } of saved) {
      if (descriptor) Object.defineProperty(globals, name, descriptor);
      else delete globals[name];
    }
  };

  const trap = (name: string) =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          const error = new Error(
            `Touched ${name}.${String(prop)} inside a DOM-free region.`,
          );
          throw Object.assign(error, { [domTrapMarker]: true });
        },
      },
    );

  // Inside the try so the first global is restored if the second cannot be defined.
  try {
    for (const name of poisoned) {
      Object.defineProperty(globals, name, {
        value: trap(name),
        configurable: true,
        writable: true,
      });
    }
    return fn();
  } finally {
    restore();
  }
}

const defaultEstimateContext: EstimateContext = {
  availableWidth: 720,
  estimateChild: () => 0,
};

export function checkHeightEstimate(
  module: AnyBlockModule,
  node: PMNode,
  ctx: EstimateContext = defaultEstimateContext,
): ContractViolation[] {
  let height: number;
  try {
    height = withoutDom(() => module.estimateHeight(node, ctx));
  } catch (error) {
    if (isDomTrapError(error)) {
      return [{ check: 'estimate-dom-free', message: (error as Error).message }];
    }
    return [
      {
        check: 'estimate-threw',
        message: `estimateHeight threw: ${String(error)}`,
      },
    ];
  }

  if (!Number.isFinite(height) || height <= 0) {
    return [
      {
        check: 'estimate-value',
        message: `estimateHeight returned ${height}; a shelled block needs a positive finite height or it reserves no space and the scrollbar lies.`,
      },
    ];
  }
  return [];
}
