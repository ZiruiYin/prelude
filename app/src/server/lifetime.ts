/** Prelude runs while its page is open. Closing the last page stops it, and nothing else does. */

/** How long a page may be gone before it counts as closed: reloading it takes a moment. */
const RELOAD = 5_000;
/** How long the browser may take to show the page after Prelude was asked to open it. */
const OPENING = 120_000;

let pages = 0;
let timer: NodeJS.Timeout | undefined;
let stop: () => void = () => undefined;

function closeIn(ms: number): void {
  clearTimeout(timer);
  if (pages === 0) timer = setTimeout(() => stop(), ms);
}

export function whenClosed(callback: () => void): void {
  stop = callback;
}

/** A browser was just told to open the page. */
export function expectPage(): void {
  closeIn(OPENING);
}

export function pageOpened(): void {
  pages += 1;
  clearTimeout(timer);
}

export function pageClosed(): void {
  pages -= 1;
  closeIn(RELOAD);
}
