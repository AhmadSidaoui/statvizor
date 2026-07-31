// Fixed categorical slot order — never cycled/reassigned by rank. An item keeps
// its slot for the lifetime of the session even as filters change the selection.
export const CATEGORICAL_SLOTS = 8;

const assignments = new Map<string, number>();

// Deterministic string hash (djb2) so the same name always lands on the same
// slot regardless of which component/page calls colorSlotFor first — a plain
// first-come counter would let two components with different sort orders
// (e.g. "top products this month" vs. "top products all-time") assign the
// same product two different colors depending on which one happened to render
// first. Collisions past 8 distinct names are expected either way — this
// trades "which items collide" for "the same item is always the same color".
function hashToSlot(item: string): number {
  let hash = 5381;
  for (let i = 0; i < item.length; i++) {
    hash = (hash * 33) ^ item.charCodeAt(i);
  }
  return Math.abs(hash) % CATEGORICAL_SLOTS;
}

export function colorSlotFor(item: string): number {
  let slot = assignments.get(item);
  if (slot === undefined) {
    slot = hashToSlot(item);
    assignments.set(item, slot);
  }
  return slot;
}
