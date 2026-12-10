// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { blockHash } from './hash';
import { HeightModel } from './model';

function nodesOf(count: number, kind: 'Text' | 'Heading2' = 'Text'): PMNode[] {
  resetFixtureIds();
  const built = buildNoteEditState(Array.from({ length: count }, (_, i) => block(kind, [span(`line ${String(i)}`)])));
  if (!built.ok) throw new Error('fixture did not build');
  const nodes: PMNode[] = [];
  built.state.doc.forEach((child) => nodes.push(child));
  return nodes;
}

function modelFor(nodes: PMNode[]): HeightModel {
  const model = new HeightModel({ estimate: () => 30 });
  model.setNodes(nodes);
  return model;
}

describe('HeightModel', () => {
  it('uses the estimate until a height is recorded', () => {
    const model = modelFor(nodesOf(3));
    expect(model.missing()).toEqual([0, 1, 2]);
    expect(model.height(1)).toBe(30);
    expect(model.offsetOf(2)).toBe(2 * (30 + 8));
  });

  it('puts a recorded height into the offsets below it', () => {
    const model = modelFor(nodesOf(4));
    model.record(1, 52.8);
    expect(model.isExact(1)).toBe(true);
    expect(model.offsetOf(2)).toBeCloseTo(38 + 52.8 + 8, 9);
    expect(model.offsetOf(3)).toBeCloseTo(38 + 52.8 + 8 + 38, 9);
    expect(model.indexAt(model.offsetOf(3) + 1)).toBe(3);
  });

  it('collapses the gap between a heading and the block above it', () => {
    resetFixtureIds();
    const built = buildNoteEditState([block('Text', [span('a')]), block('Heading2', [span('b')]), block('Text', [span('c')])]);
    if (!built.ok) throw new Error('fixture did not build');
    const nodes: PMNode[] = [];
    built.state.doc.forEach((child) => nodes.push(child));
    const model = modelFor(nodes);
    model.setMargins([
      ['paragraph', { topPositive: 0, topNegative: 0, bottomPositive: 8, bottomNegative: 0 }],
      [model.classOf(1), { topPositive: 34, topNegative: 0, bottomPositive: 8, bottomNegative: 0 }],
    ]);
    expect(model.offsetOf(1)).toBe(30 + 34);
    expect(model.offsetOf(2)).toBe(30 + 34 + 30 + 8);
  });

  it('reads stored rows only when the content hash matches', () => {
    const nodes = nodesOf(2);
    const model = new HeightModel({ estimate: () => 30 });
    model.loadRows(
      [nodes[0].attrs.sid as string, nodes[1].attrs.sid as string],
      [blockHash(nodes[0]), blockHash(nodes[1]) + 1],
      [41.25, 99],
    );
    model.setNodes(nodes);
    expect(model.isExact(0)).toBe(true);
    expect(model.height(0)).toBe(41.25);
    expect(model.isExact(1)).toBe(false);
    expect(model.height(1)).toBe(30);
    expect(model.exactCount()).toBe(1);
  });

  it('hands out only rows that changed since the last take', () => {
    const nodes = nodesOf(3);
    const model = modelFor(nodes);
    model.record(0, 40);
    model.record(1, 50);
    expect(model.takeDirty().sids).toEqual([nodes[0].attrs.sid, nodes[1].attrs.sid]);
    expect(model.takeDirty().sids).toEqual([]);
    model.record(0, 40);
    expect(model.dirtySize()).toBe(0);
    model.record(0, 41);
    expect(model.dirtySize()).toBe(1);
  });

  it('keeps unchanged blocks when a block is edited in place', () => {
    const nodes = nodesOf(4);
    const model = modelFor(nodes);
    for (let i = 0; i < 4; i += 1) model.record(i, 40);
    const edited = [...nodes];
    edited[2] = nodesOf(1, 'Heading2')[0];
    expect(model.setNodes(edited)).toEqual([2]);
    expect(model.isExact(2)).toBe(false);
    expect(model.isExact(1)).toBe(true);
    expect(model.offsetOf(3)).toBeCloseTo(48 + 48 + 30 + 8, 9);
  });

  it('rebuilds when blocks are inserted and keeps heights by sid', () => {
    const nodes = nodesOf(3);
    const model = modelFor(nodes);
    model.record(0, 40);
    model.record(2, 60);
    const inserted = [nodes[0], nodesOf(1)[0], nodes[1], nodes[2]];
    const changed = model.setNodes(inserted);
    expect(changed).toEqual([1]);
    expect(model.count).toBe(4);
    expect(model.height(0)).toBe(40);
    expect(model.height(3)).toBe(60);
    expect(model.isExact(3)).toBe(true);
  });

  it('starts from nothing when the width changes and sends no row measured at the old width', () => {
    const nodes = nodesOf(3);
    const model = modelFor(nodes);
    model.record(0, 50);
    model.record(1, 60);
    model.takeDirty();
    model.record(2, 70);

    model.resetForWidth(() => 44);

    expect(model.missing()).toEqual([0, 1, 2]);
    expect(model.height(0)).toBe(44);
    expect(model.dirtySize()).toBe(0);
    expect(model.takeDirty().sids).toEqual([]);
  });
});

describe('HeightModel change log', () => {
  it('lists the indices changed since the last call, once', () => {
    const nodes = nodesOf(5);
    const model = modelFor(nodes);
    model.takeChanged();
    const edited = [...nodes];
    edited[3] = nodesOf(1, 'Heading2')[0];
    model.setNodes(edited);
    expect(model.takeChanged()).toEqual([3]);
    expect(model.takeChanged()).toEqual([]);
  });

  it('answers the height of a node without knowing where it is', () => {
    const nodes = nodesOf(3);
    const model = modelFor(nodes);
    expect(model.heightOfNode(nodes[1])).toBe(30);
    model.record(1, 44.5);
    expect(model.heightOfNode(nodes[1])).toBe(44.5);
  });
});

describe('height model after blocks are inserted and removed', () => {
  it('matches a model built from the new block list', () => {
    const pool = nodesOf(60).concat(nodesOf(20, 'Heading2'));
    const margins = [
      ['p', { topPositive: 0, topNegative: 0, bottomPositive: 8, bottomNegative: 0 }],
      ['h2', { topPositive: 24, topNegative: 0, bottomPositive: 4, bottomNegative: 0 }],
    ] as const;
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const model = new HeightModel({ estimate: (node) => 20 + node.textContent.length });
    model.setMargins(margins);
    let current = pool.slice(0, 40);
    model.setNodes(current);
    model.record(3, 77);
    for (let step = 0; step < 60; step++) {
      const next = current.slice();
      const at = rand(next.length + 1);
      if (rand(2) === 0 || next.length < 5) next.splice(at, 0, ...pool.slice(rand(70), rand(70) + 1 + rand(3)));
      else next.splice(at, 1 + rand(3));
      model.setNodes(next);
      current = next;
      const fresh = new HeightModel({ estimate: (node) => 20 + node.textContent.length });
      fresh.setMargins(margins);
      fresh.setNodes(current);
      for (let i = 0; i < current.length; i++) {
        expect(model.classOf(i)).toBe(fresh.classOf(i));
        if (model.isExact(i)) continue;
        expect(model.height(i)).toBe(fresh.height(i));
      }
      let offset = 0;
      for (let i = 0; i < current.length; i++) {
        expect(model.offsetOf(i)).toBeCloseTo(offset, 6);
        offset += model.height(i) + model.gapAfter(i);
      }
    }
  });
});
