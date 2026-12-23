// Runs `load` one at a time and hands the newest result to `apply`: requests during a run share one more run after it, so
// slow reads never pile up. Each request resolves once a result no older than it was applied.
export function inTurn<T>(load: () => Promise<T>, apply: (value: T) => void): () => Promise<void> {
  let running: Promise<void> | null = null;
  let next: Promise<void> | null = null;
  const start = (): Promise<void> => {
    const run: Promise<void> = load()
      .then((value) => {
        if (next === null) apply(value);
      })
      .finally(() => {
        running = null;
      });
    running = run;
    // A result a later request made old was not applied; the caller waits for the one that is.
    return run.then(() => next ?? running ?? undefined);
  };
  return () => {
    if (next !== null) return next;
    if (running === null) return start();
    next = running.catch(() => undefined).then(() => {
      next = null;
      return start();
    });
    return next;
  };
}
