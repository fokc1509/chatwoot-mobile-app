const LIMIT = 20;

const ended = new Set<string>();

/**
 * System calls that the app itself ended. When a call starts the app, the native side lists it and
 * later repeats the events it kept, so an ended call may be reported once more. A call that rings
 * again gets a new uuid.
 */
export const endedSystemCalls = {
  add(uuid: string) {
    ended.add(uuid);
    if (ended.size > LIMIT) ended.delete(ended.values().next().value!);
  },
  has: (uuid: string | undefined) => !!uuid && ended.has(uuid),
  clear: () => ended.clear(),
};
