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
  cancel: () => void;
}

export const createPdfRenderQueue = <T>(
  run: (request: PdfiumRenderPageRequest) => Promise<T>,
) => {
  interface Job {
    key: string;
    priority: number;
    order: number;
    request: PdfiumRenderPageRequest;
    cancelled: boolean;
    resolve: (value: T) => void;
    reject: (reason: unknown) => void;
  }

  const pending: Job[] = [];
  let running: Job | null = null;
  let order = 0;

  const cancelError = () => new Error("PDF render request cancelled");

  const pickNext = () => {
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      if (pending[index].cancelled) pending.splice(index, 1);
    }
    if (pending.length === 0) return null;
    let best = 0;
    for (let index = 1; index < pending.length; index += 1) {
      const candidate = pending[index];
      const current = pending[best];
      if (
        candidate.priority < current.priority ||
        (candidate.priority === current.priority &&
          candidate.order < current.order)
      ) {
        best = index;
      }
    }
    return pending.splice(best, 1)[0];
  };

  const pump = () => {
    if (running) return;
    const next = pickNext();
    if (!next) return;
    running = next;
    void run(next.request)
      .then(
        (value) => {
          if (!next.cancelled) next.resolve(value);
        },
        (error) => {
          if (!next.cancelled) next.reject(error);
        },
      )
      .finally(() => {
        running = null;
        pump();
      });
  };

  const enqueue = (
    request: PdfiumRenderPageRequest,
    priority = 1,
  ): CancellableRender<T> => {
    const key = `${request.docId}:${request.pageNumber}:${request.rotation}:${request.scale}:${request.devicePixelRatio}`;
    // A newer request for the same page replaces a waiting one.
    for (const job of pending) {
      if (job.key === key && !job.cancelled) {
        job.cancelled = true;
        job.reject(cancelError());
      }
    }

    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const job: Job = {
      key,
      priority,
      order: order++,
      request,
      cancelled: false,
      resolve,
      reject,
    };
    pending.push(job);
    pump();

    return {
      promise,
      cancel: () => {
        if (job.cancelled) return;
        job.cancelled = true;
        job.reject(cancelError());
      },
    };
  };

  return { enqueue };
};
