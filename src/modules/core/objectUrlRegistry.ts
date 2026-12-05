/**
 * Centralized Object URL registry ensuring every blob: URL is deterministically
 * revoked on file switch, viewer unmount, or pagehide.
 */
export class ObjectUrlRegistry {
  private readonly activeUrls = new Set<string>();

  create(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.activeUrls.add(url);
    return url;
  }

  revoke(url: string | null | undefined): void {
    if (!url) return;
    if (this.activeUrls.has(url)) {
      URL.revokeObjectURL(url);
      this.activeUrls.delete(url);
    }
  }

  revokeAll(): void {
    for (const url of this.activeUrls) {
      URL.revokeObjectURL(url);
    }
    this.activeUrls.clear();
  }

  get size(): number {
    return this.activeUrls.size;
  }
}

export const globalObjectUrlRegistry = new ObjectUrlRegistry();

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    globalObjectUrlRegistry.revokeAll();
  });
}
