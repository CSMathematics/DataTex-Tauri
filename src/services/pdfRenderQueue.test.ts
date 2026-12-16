import { describe, expect, it } from "vitest";
import {
  createPdfRenderQueue,
  type PdfiumRenderPageRequest,
} from "./pdfRenderQueue";

const request = (pageNumber: number): PdfiumRenderPageRequest => ({
  docId: "doc-1",
  pageNumber,
  scale: 1,
  rotation: 0,
  devicePixelRatio: 1.5,
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("pdfRenderQueue", () => {
  it("runs one request at a time and picks the highest priority next", async () => {
    const started: number[] = [];
    const gates = new Map<number, ReturnType<typeof deferred<number>>>();
    const queue = createPdfRenderQueue<number>((req) => {
      started.push(req.pageNumber);
      const gate = deferred<number>();
      gates.set(req.pageNumber, gate);
      return gate.promise;
    });

    const first = queue.enqueue(request(1), 1);
    const buffer = queue.enqueue(request(2), 1);
    const active = queue.enqueue(request(3), 0);
    const thumbnail = queue.enqueue(request(4), 2);

    expect(started).toEqual([1]);

    gates.get(1)!.resolve(10);
    await flush();
    expect(started).toEqual([1, 3]);

    gates.get(3)!.resolve(30);
    await flush();
    expect(started).toEqual([1, 3, 2]);

    gates.get(2)!.resolve(20);
    await flush();
    expect(started).toEqual([1, 3, 2, 4]);

    gates.get(4)!.resolve(40);
    await expect(first.promise).resolves.toBe(10);
    await expect(buffer.promise).resolves.toBe(20);
    await expect(active.promise).resolves.toBe(30);
    await expect(thumbnail.promise).resolves.toBe(40);
  });

  it("skips cancelled requests that have not started", async () => {
    const started: number[] = [];
    const gate = deferred<number>();
    const queue = createPdfRenderQueue<number>((req) => {
      started.push(req.pageNumber);
      return req.pageNumber === 1 ? gate.promise : Promise.resolve(req.pageNumber);
    });

    const first = queue.enqueue(request(1), 0);
    const cancelled = queue.enqueue(request(2), 1);
    const kept = queue.enqueue(request(3), 1);
    cancelled.cancel();

    await expect(cancelled.promise).rejects.toThrow("cancelled");
    gate.resolve(1);
    await flush();

    expect(started).toEqual([1, 3]);
    await expect(first.promise).resolves.toBe(1);
    await expect(kept.promise).resolves.toBe(3);
  });

  it("shares waiting work and uses the highest priority of its callers", async () => {
    const started: number[] = [];
    const gate = deferred<number>();
    const queue = createPdfRenderQueue<number>((req) => {
      started.push(req.pageNumber);
      return req.pageNumber === 1 ? gate.promise : Promise.resolve(req.pageNumber);
    });

    queue.enqueue(request(1), 0);
    const buffer = queue.enqueue(request(3), 1);
    const duplicate = queue.enqueue(request(2), 2);
    const active = queue.enqueue(request(2), 0);
    gate.resolve(1);
    await flush();

    expect(started).toEqual([1, 2, 3]);
    await expect(duplicate.promise).resolves.toBe(2);
    await expect(active.promise).resolves.toBe(2);
    await expect(buffer.promise).resolves.toBe(3);
  });

  it("reattaches to an in-flight request after its first caller leaves", async () => {
    const gate = deferred<number>();
    let runs = 0;
    const queue = createPdfRenderQueue(() => { runs++; return gate.promise; });
    const first = queue.enqueue(request(1));
    first.cancel();
    await expect(first.promise).rejects.toThrow("cancelled");
    const second = queue.enqueue(request(1), 0);
    gate.resolve(42);
    await expect(second.promise).resolves.toBe(42);
    expect(runs).toBe(1);
  });

  it("cancels only one subscriber and updates the remaining waiting priorities", async () => {
    const started: number[] = [];
    const gate = deferred<number>();
    const queue = createPdfRenderQueue((req) => {
      started.push(req.pageNumber);
      return req.pageNumber === 1 ? gate.promise : Promise.resolve(req.pageNumber);
    });
    queue.enqueue(request(1));
    const low = queue.enqueue(request(2), 2);
    const active = queue.enqueue(request(2), 0);
    queue.enqueue(request(3), 1);
    const promoted = queue.enqueue(request(4), 2);
    active.cancel();
    await expect(active.promise).rejects.toThrow("cancelled");
    promoted.setPriority(0);
    gate.resolve(1);
    await expect(low.promise).resolves.toBe(2);
    expect(started).toEqual([1, 4, 3, 2]);
  });

  it("reuses only successful exact matches and bounds the recent result cache", async () => {
    let runs = 0;
    const queue = createPdfRenderQueue(async () => ++runs, 2);
    const render = (req: PdfiumRenderPageRequest) => queue.enqueue(req).promise;
    const a = request(1);
    expect(await render(a)).toBe(1);
    expect(await render(request(2))).toBe(2);
    expect(await render(a)).toBe(1);
    expect(await render(request(3))).toBe(3);
    expect(await render(a)).toBe(1);
    expect(await render(request(2))).toBe(4);
    queue.clearDocument(a.docId);
    expect(await render(a)).toBe(5);
    for (const change of [{ scale: 2 }, { rotation: 90 }, { devicePixelRatio: 2 }, { docId: "doc-2" }]) {
      await render({ ...a, ...change });
      await render(a);
    }
    expect(runs).toBe(9);
  });

  it("propagates a native failure to all callers without poisoning retries", async () => {
    let runs = 0;
    const queue = createPdfRenderQueue(async () => {
      if (++runs === 1) throw new Error("failed");
      return 42;
    }, 2);
    const a = queue.enqueue(request(1));
    const b = queue.enqueue(request(1));
    await Promise.all([a, b].map((job) => expect(job.promise).rejects.toThrow("failed")));
    await expect(queue.enqueue(request(1)).promise).resolves.toBe(42);
    expect(runs).toBe(2);
  });

  it("does not repopulate released paths from late IPC responses", async () => {
    const gate = deferred<number>();
    let runs = 0;
    const queue = createPdfRenderQueue(async () => ++runs === 1 ? gate.promise : runs, 4);
    const shared = queue.enqueue(request(1));
    const other = { ...request(1), docId: "doc-2" };
    const independent = queue.enqueue(other);
    queue.clearDocument("doc-1");
    gate.resolve(42);
    await expect(shared.promise).resolves.toBe(42);
    await expect(independent.promise).resolves.toBe(2);
    await expect(queue.enqueue(other).promise).resolves.toBe(2);
    await expect(queue.enqueue(request(1)).promise).resolves.toBe(3);
  });
});
