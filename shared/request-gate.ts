/** Acquire synchronously, before any await, so catalog refresh cannot bypass the global limit. */
export class RequestGate {
  private active = 0;
  constructor(private readonly limit = 2) {}
  acquire(): (() => void) | undefined {
    if (this.active >= this.limit) return;
    this.active++;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.active--;
      }
    };
  }
}
