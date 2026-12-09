import type { Model } from '@udomstr/solver';

export function continuousBeamLine(model: Model, seedId: string): string[] {
  const seed = model.members.find((member) => member.id === seedId);
  if (!seed || seed.kind === 'column') return [];
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const a = nodes.get(seed.i), b = nodes.get(seed.j);
  if (!a || !b || Math.abs(a.z - b.z) > 1e-6) return [];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6) return [];
  const onLine = (id: string) => {
    const node = nodes.get(id);
    return !!node && Math.abs(node.z - a.z) < 1e-6
      && Math.abs((node.x - a.x) * (b.y - a.y) - (node.y - a.y) * (b.x - a.x)) / length < 1e-6;
  };
  const connected = new Map<string, Model['members']>();
  for (const member of model.members) {
    if (member.kind === 'column' || member.section !== seed.section || member.material !== seed.material || !onLine(member.i) || !onLine(member.j)) continue;
    for (const id of [member.i, member.j]) {
      const list = connected.get(id);
      if (list) list.push(member);
      else connected.set(id, [member]);
    }
  }
  const selection = new Set<string>();
  const visited = new Set<string>();
  const queue = [seed.i];
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    if (visited.has(id)) continue;
    visited.add(id);
    for (const member of connected.get(id) ?? []) {
      selection.add(member.id);
      queue.push(member.i === id ? member.j : member.i);
    }
  }
  return [...selection];
}
