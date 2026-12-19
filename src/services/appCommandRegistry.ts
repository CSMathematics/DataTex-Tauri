export type AppCommandHandler = (args: any) => unknown | Promise<unknown>;

const handlers = new Map<string, AppCommandHandler>();

export function registerAppCommands(
  commands: Record<string, AppCommandHandler>,
): () => void {
  const registered: Array<[string, AppCommandHandler]> = [];
  for (const [name, handler] of Object.entries(commands)) {
    handlers.set(name, handler);
    registered.push([name, handler]);
  }
  return () => {
    for (const [name, handler] of registered) {
      if (handlers.get(name) === handler) {
        handlers.delete(name);
      }
    }
  };
}

export function hasAppCommand(name: string): boolean {
  return handlers.has(name);
}

export function listAppCommands(): string[] {
  return Array.from(handlers.keys()).sort();
}

export async function executeAppCommand<T = unknown>(
  name: string,
  args?: any,
): Promise<T> {
  const handler = handlers.get(name);
  if (!handler) {
    throw new Error(`App command '${name}' is not available in this context.`);
  }
  return (await handler(args)) as T;
}
