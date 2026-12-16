/**
 * Frontend scheduler for pdfium page renders.
 *
 * The native renderer is serialized behind one lock. Sending every visible
 * page, buffer page and thumbnail at the same time lets buffer work pile up in
 * front of the page the user is looking at. This queue runs one render at a
 * time and always picks the highest priority waiting request first:
 * 0 = active page, 1 = buffer page, 2 = thumbnail.
 */

export interface PdfiumRenderPageRequest {
  docId: string;
  pageNumber: number;
  scale: number;
  rotation: number;
  devicePixelRatio: number;
}

export interface CancellableRender<T> {
  promise: Promise<T>;
  reused: boolean;
  setPriority: (priority: number) => void;
  cancel: () => void;
}

export const createPdfRenderQueue = <T>(
  run: (request: PdfiumRenderPageRequest) => Promise<T>,
  recentLimit = 0,
) => {
  interface Subscriber {
    priority: number;
    resolve: (value: T) => void;
    reject: (reason: unknown) => void;
  }
  interface Job {
    key: string;
    request: PdfiumRenderPageRequest;
    subscribers: Set<Subscriber>;
    cacheable: boolean;
  }
  const pending = new Map<string, Job>();
  const recent = new Map<string, { docId: string; value: T }>();
  let running: Job | null = null;

  const pump = async () => {
    if (running) return;
    // Map iteration preserves FIFO order for jobs of equal priority.
    let next: Job | undefined;
    let best = Infinity;
    for (const job of pending.values()) {
      for (const subscriber of job.subscribers) {
        if (subscriber.priority < best) {
          best = subscriber.priority;
          next = job;
        }
      }
    }
    if (!next) return;
    pending.delete(next.key);
    running = next;
    try {
      const value = await run(next.request);
      if (next.cacheable && recentLimit > 0) {
        recent.set(next.key, { docId: next.request.docId, value });
        if (recent.size > recentLimit) recent.delete(recent.keys().next().value!);
      }
      for (const subscriber of next.subscribers) subscriber.resolve(value);
    } catch (error) {
      for (const subscriber of next.subscribers) subscriber.reject(error);
    } finally {
      next.subscribers.clear();
      running = null;
      void pump();
    }
  };

  const enqueue = (
    request: PdfiumRenderPageRequest,
    priority = 1,
  ): CancellableRender<T> => {
    const key = `${request.docId}:${request.pageNumber}:${request.rotation}:${request.scale}:${request.devicePixelRatio}`;
    const cached = recent.get(key);
    if (cached) {
      recent.delete(key);
      recent.set(key, cached);
      return {
        promise: Promise.resolve(cached.value),
        reused: true,
        setPriority: () => {},
        cancel: () => {},
      };
    }

    // A dispatched IPC can't be aborted. Keep it joinable even if its last
    // subscriber scrolls away, until the native call actually settles.
    const existing = running?.key === key ? running : pending.get(key);
    const job: Job = existing ?? { key, request, subscribers: new Set(), cacheable: true };
    if (!existing) pending.set(key, job);
    let subscriber!: Subscriber;
    const promise = new Promise<T>((resolve, reject) => {
      subscriber = { priority, resolve, reject };
      job.subscribers.add(subscriber);
    });
    void pump();

    return {
      promise,
      reused: false,
      setPriority: (next) => { subscriber.priority = next; },
      cancel: () => {
        if (!job.subscribers.delete(subscriber)) return;
        subscriber.reject(new Error("PDF render request cancelled"));
        if (job.subscribers.size === 0) pending.delete(key);
      },
    };
  };

  // Another viewer may still own the same native document. Invalidate
  // cached paths without cancelling that viewer's subscriptions.
  const clearDocument = (docId: string) => {
    for (const [key, entry] of recent) {
      if (entry.docId === docId) recent.delete(key);
    }
    if (running?.request.docId === docId) running.cacheable = false;
    for (const job of pending.values()) {
      if (job.request.docId === docId) job.cacheable = false;
    }
  };

  return { enqueue, clearDocument };
};
