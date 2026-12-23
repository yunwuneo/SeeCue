const stack: string[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeOverlayStack(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pushOverlay(id: string): void {
  const existingIdx = stack.indexOf(id);
  if (existingIdx !== -1) {
    stack.splice(existingIdx, 1);
  }
  stack.push(id);
  notify();
}

export function popOverlay(id: string): void {
  const idx = stack.indexOf(id);
  if (idx !== -1) {
    stack.splice(idx, 1);
    notify();
  }
}

export function getOverlayIndex(id: string): number {
  return stack.indexOf(id);
}

export function isTopOverlay(id: string): boolean {
  return stack.length > 0 && stack[stack.length - 1] === id;
}

export function hasOpenOverlay(): boolean {
  return stack.length > 0;
}

export function getOverlayStackSize(): number {
  return stack.length;
}
