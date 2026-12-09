import type { Material, MemberDef, Model, NodeDef, Section } from './types';

export interface Lookup {
  node: Map<string, NodeDef>;
  member: Map<string, MemberDef>;
  section: Map<string, Section>;
  material: Map<string, Material>;
}

const cache = new WeakMap<Model, Lookup>();

/** Id maps for a finished model (not for a model that is still being edited in place). */
export function lookup(m: Model): Lookup {
  let c = cache.get(m);
  if (!c || c.member.size !== m.members.length || c.node.size !== m.nodes.length) {
    c = {
      node: new Map(m.nodes.map((n) => [n.id, n])),
      member: new Map(m.members.map((x) => [x.id, x])),
      section: new Map(m.sections.map((s) => [s.id, s])),
      material: new Map(m.materials.map((x) => [x.id, x])),
    };
    cache.set(m, c);
  }
  return c;
}
