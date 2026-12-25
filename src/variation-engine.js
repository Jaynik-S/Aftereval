/**
 * Lazy single-worker scheduler for interactive variation evaluation.
 * - Does not spawn a worker until the first non-cached request.
 * - Runs at most one search at a time on a warm engine instance.
 * - Coalesces rapid requests (latest position wins).
 * - Never emits stale results or unhandled rejections on cancel/dispose.
 */
export function createVariationScheduler({
  createEngine,
  movetime = 140,
  nodes = undefined,
  maxCacheSize = 500,
}) {
  if (typeof createEngine !== 'function') {
    throw new TypeError('createVariationScheduler requires a createEngine function.');
  }

  const cache = new Map();
  let engine = null;

  let inFlight = false;
  let disposed = false;
  let activeRequestId = 0;
  let pending = null;

  function cacheSet(key, score) {
    if (!key || score.incomplete) return;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, score);
    while (cache.size > maxCacheSize) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
  }

  function getCached(key) {
    if (!key || !cache.has(key)) return null;
    const score = cache.get(key);
    // Refresh recency
    cache.delete(key);
    cache.set(key, score);
    return score;
  }

  function teardownEngine() {
    const prev = engine;
    engine = null;

    if (prev) {
      try {
        prev.terminate();
      } catch {
        // Ignore terminate errors during cleanup
      }
    }
  }

  async function pump() {
    if (disposed || inFlight || !pending) return;

    const task = pending;
    pending = null;

    if (task.id !== activeRequestId) {
      // Already superseded before starting
      return;
    }

    const cached = getCached(task.key);
    if (cached) {
      task.onResult?.(cached, { cached: true, key: task.key, id: task.id });
      pump();
      return;
    }

    inFlight = true;
    task.onStart?.({ key: task.key, id: task.id });

    let currentEngine = null;
    try {
      engine ??= createEngine();
      currentEngine = engine;
      await currentEngine.ready;

      if (disposed || task.id !== activeRequestId || currentEngine !== engine) {
        return;
      }

      const opts = { turn: task.turn, movetime };
      if (typeof nodes === 'number' && Number.isFinite(nodes) && nodes > 0) {
        opts.nodes = Math.floor(nodes);
      }
      if (task.legalCount) opts.legalCount = task.legalCount;

      const score = await currentEngine.search(task.position, opts);
      if (disposed || currentEngine !== engine) return;

      if (score && typeof score === 'object') {
        cacheSet(task.key, score);
        if (task.id === activeRequestId) {
          task.onResult?.(score, { cached: false, key: task.key, id: task.id });
        }
      } else if (task.id === activeRequestId) {
        task.onError?.(new Error('Engine returned no evaluation.'), { key: task.key, id: task.id });
      }
    } catch (err) {
      if (currentEngine && currentEngine === engine) {
        teardownEngine();
      }
      if (!disposed && task.id === activeRequestId) {
        task.onError?.(err, { key: task.key, id: task.id });
      }
    } finally {
      inFlight = false;
      if (!disposed && pending) {
        pump();
      }
    }
  }

  function request({ key, position, turn, legalCount = undefined, onStart = undefined, onResult, onError }) {
    if (disposed) {
      return { id: null, cached: false, disposed: true };
    }
    const cacheKey = key || position;
    const id = ++activeRequestId;
    pending = null;

    const cached = getCached(cacheKey);
    if (cached) {
      onResult?.(cached, { cached: true, key: cacheKey, id });
      return { id, cached: true, score: cached };
    }

    pending = { id, key: cacheKey, position, turn, legalCount, onStart, onResult, onError };
    pump();
    return { id, cached: false };
  }

  function cancel() {
    activeRequestId += 1;
    pending = null;
  }

  function dispose() {
    disposed = true;
    activeRequestId += 1;
    pending = null;
    teardownEngine();
  }

  return {
    request,
    getCached,
    cancel,
    dispose,
    isBusy: () => inFlight,
    hasEngine: () => Boolean(engine),
    clearCache: () => cache.clear(),
    getCacheSize: () => cache.size,
  };
}
