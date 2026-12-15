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

  it("replaces a waiting duplicate request", async () => {
    const started: number[] = [];
    const gate = deferred<number>();
    const queue = createPdfRenderQueue<number>((req) => {
      started.push(req.pageNumber);
      return req.pageNumber === 1 ? gate.promise : Promise.resolve(req.pageNumber);
    });

    queue.enqueue(request(1), 0);
    const duplicate = queue.enqueue(request(2), 1);
    const replacement = queue.enqueue(request(2), 1);

    await expect(duplicate.promise).rejects.toThrow("cancelled");
    gate.resolve(1);
    await flush();

    expect(started).toEqual([1, 2]);
    await expect(replacement.promise).resolves.toBe(2);
  });
});
