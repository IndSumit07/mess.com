export class EngineQueue {
  pending = [];
  async drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.pending.length) {
        const { task, resolve, reject, signal } = this.pending.shift();
        try {
          signal?.throwIfAborted();
          resolve(await task());
        } catch (e) {
          reject(e);
        }
      }
    } finally {
      this.busy = false;
    }
  }
  add(task, priority = false, signal) {
    return new Promise((resolve, reject) => {
      this.pending[priority ? "unshift" : "push"]({
        task,
        signal,
        resolve,
        reject,
      });
      this.drain();
    });
  }
}
