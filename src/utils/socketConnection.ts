type Listener = (up: boolean) => void;

let up = false;
const listeners = new Set<Listener>();

/**
 * Whether the socket is bringing the messages. Tells of every connection, also when the one before
 * ended without notice: between the two, messages may have been missed.
 */
export const socketConnection = {
  isUp: (): boolean => up,

  set(value: boolean): void {
    if (!value && !up) return;
    up = value;
    [...listeners].forEach(listener => listener(value));
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
