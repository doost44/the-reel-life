// One event bus for the whole exhibit. Inputs, the visit, tasks and screens
// only talk through it, so any input can be swapped for a simulated one.
export class Bus {
  constructor() { this.handlers = new Map(); }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type).delete(fn);
  }
  emit(type, data = {}) {
    for (const key of [type, '*']) {
      for (const fn of this.handlers.get(key) ?? []) fn(data, type);
    }
  }
}
