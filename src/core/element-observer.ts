import type { CosmicElement } from "../renderers/types";

export class ElementObserver {
  private elements: Map<HTMLElement, CosmicElement> = new Map();
  private mutationObserver: MutationObserver;
  private resizeObserver: ResizeObserver;
  private container: HTMLElement;

  constructor(container: HTMLElement) {
    this.container = container;

    // Create observers before scan() since scan() uses resizeObserver
    this.resizeObserver = new ResizeObserver(() => this.updateRects());
    this.resizeObserver.observe(container);

    this.mutationObserver = new MutationObserver(() => this.scan());
    this.mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });

    // Initial scan after observers are ready
    this.scan();
  }

  private scan(): void {
    const current = new Set(
      this.container.querySelectorAll<HTMLElement>(".cosmic, .cosmic-text, .cosmic-border")
    );
    for (const el of this.elements.keys()) {
      if (!current.has(el)) {
        this.elements.delete(el);
        this.resizeObserver.unobserve(el);
      }
    }
    for (const el of current) {
      if (!this.elements.has(el)) {
        this.resizeObserver.observe(el);
        this.elements.set(el, {
          el,
          rect: el.getBoundingClientRect(),
          borderRadius: parseFloat(getComputedStyle(el).borderRadius) || 0,
        });
      }
    }
  }

  updateRects(): void {
    for (const [el, cosmic] of this.elements) {
      cosmic.rect = el.getBoundingClientRect();
      cosmic.borderRadius = parseFloat(getComputedStyle(el).borderRadius) || 0;
    }
  }

  getElements(): CosmicElement[] {
    return Array.from(this.elements.values());
  }

  destroy(): void {
    this.mutationObserver.disconnect();
    this.resizeObserver.disconnect();
    this.elements.clear();
  }
}
