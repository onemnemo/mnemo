// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPortalRegistry, mountPortalNodeView } from "./portal-registry";

class FakeObserver {
  static instances: FakeObserver[] = [];
  readonly targets = new Set<Element>();
  readonly callback: IntersectionObserverCallback;
  readonly init?: IntersectionObserverInit;
  constructor(
    callback: IntersectionObserverCallback,
    init?: IntersectionObserverInit,
  ) {
    this.callback = callback;
    this.init = init;
    FakeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
  disconnect(): void {
    this.targets.clear();
  }
  fire(target: Element): void {
    this.callback(
      [{ target, isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

describe("lazy portal registry", () => {
  const original = globalThis.IntersectionObserver;
  const root = document.createElement("div");
  beforeEach(() => {
    FakeObserver.instances = [];
    globalThis.IntersectionObserver =
      FakeObserver as unknown as typeof IntersectionObserver;
  });
  afterEach(() => {
    globalThis.IntersectionObserver = original;
  });

  it("registers only once the observer reports the block near", () => {
    const registry = createPortalRegistry({ lazyRoot: () => root });
    const near = document.createElement("div");
    const view = mountPortalNodeView(registry, "first", { near });
    expect(registry.size).toBe(0);
    view.update("second");
    expect(registry.size).toBe(0);
    FakeObserver.instances[0]?.fire(near);
    expect(registry.size).toBe(1);
    expect(registry.getEntries()[0]?.children).toBe("second");
    view.update("third");
    expect(registry.getEntries()[0]?.children).toBe("third");
    expect(FakeObserver.instances[0]?.targets.size).toBe(0);
  });

  it("never registers when destroyed before the observer fires", () => {
    const registry = createPortalRegistry({ lazyRoot: () => root });
    const near = document.createElement("div");
    const view = mountPortalNodeView(registry, "x", { near });
    view.destroy();
    FakeObserver.instances[0]?.fire(near);
    expect(registry.size).toBe(0);
  });

  it("mountNow registers immediately", () => {
    const registry = createPortalRegistry({ lazyRoot: () => root });
    const view = mountPortalNodeView(registry, "x", {
      near: document.createElement("div"),
    });
    view.mountNow();
    expect(registry.size).toBe(1);
  });

  it("mounts eagerly when there is no root to observe against", () => {
    const registry = createPortalRegistry({ lazyRoot: () => null });
    mountPortalNodeView(registry, "x", { near: document.createElement("div") });
    expect(registry.size).toBe(1);
    expect(FakeObserver.instances).toHaveLength(0);
  });

  it("mounts a block as soon as the selection moves into it", () => {
    const registry = createPortalRegistry({ lazyRoot: () => root });
    const near = document.createElement("div");
    const inner = document.createElement("p");
    inner.textContent = "cell";
    near.append(inner);
    document.body.append(near);
    mountPortalNodeView(registry, "x", { near });
    expect(registry.size).toBe(0);

    document.getSelection()?.collapse(inner.firstChild, 1);
    document.dispatchEvent(new Event("selectionchange"));

    expect(registry.size).toBe(1);
    near.remove();
  });

  it("leaves blocks the selection is not in waiting", () => {
    const registry = createPortalRegistry({ lazyRoot: () => root });
    const near = document.createElement("div");
    const elsewhere = document.createElement("p");
    elsewhere.textContent = "text";
    document.body.append(near, elsewhere);
    mountPortalNodeView(registry, "x", { near });

    document.getSelection()?.collapse(elsewhere.firstChild, 1);
    document.dispatchEvent(new Event("selectionchange"));

    expect(registry.size).toBe(0);
    near.remove();
    elsewhere.remove();
  });
});
