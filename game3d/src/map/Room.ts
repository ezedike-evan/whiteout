// What the two rooms that talk to the chain share: one slow step at a time, a waiting message, plain-word failures.

export class Room {
  protected busy = "";
  protected msg = "";

  constructor(protected redraw: () => void) {}

  /** Run one slow step with a waiting message, and turn any failure into a plain sentence. */
  protected async run(waiting: string, step: () => Promise<void>) {
    if (this.busy) return;
    this.busy = waiting;
    this.msg = "";
    this.redraw();
    try {
      await step();
    } catch (e) {
      this.failed(e as Error);
    }
    this.busy = "";
    this.redraw();
  }

  protected failed(err: Error) {
    this.msg = err.name === "NotAllowedError" ? "The face or fingerprint check was closed. Press the button to try again." : `That did not work: ${err.message.slice(0, 160)}`;
  }

  protected get off() {
    return this.busy ? "disabled" : "";
  }

  protected status() {
    const text = (this.busy || this.msg).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    return `<div class="msg">${text}</div>`;
  }

  protected on(card: HTMLElement, cmd: string, fn: () => unknown) {
    card.querySelector(`[data-cmd="${cmd}"]`)?.addEventListener("click", () => void fn());
  }
}
