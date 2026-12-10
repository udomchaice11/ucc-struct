import { memberEnds, type MemberDef, type Model } from '@udomstr/solver';

export function memberStory(model: Model, member: MemberDef, nodes = new Map(model.nodes.map((node) => [node.id, node]))) {
  const i = nodes.get(member.i), j = nodes.get(member.j);
  if (!i || !j) return undefined;
  const z = Math.max(i.z, j.z);
  return model.meta?.stories?.find((story) => Math.abs(story.z - z) < 1e-6);
}

export function analysisSubset(model: Model, selected: readonly string[] | null): Model {
  if (!selected) return model;
  const ids = new Set(selected);
  return {
    ...model,
    cases: model.cases.filter((load) => ids.has(load.id)),
    memberLoads: model.memberLoads.filter((load) => ids.has(load.case)),
    shellLoads: model.shellLoads?.filter((load) => ids.has(load.case)),
    nodalLoads: model.nodalLoads.filter((load) => ids.has(load.case)),
    combos: model.combos.flatMap((combo) => {
      const items = Object.entries(combo.factors);
      if (!items.some(([id, factor]) => ids.has(id) && factor !== 0)) return [];
      if (!items.every(([id, factor]) => ids.has(id) || factor === 0)) return [];
      return [{ ...combo, factors: Object.fromEntries(items.filter(([id]) => ids.has(id))) }];
    }),
  };
}

export function memberReviewRows(model: Model) {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const sections = new Map(model.sections.map((section) => [section.id, section]));
  const groups = new Map<string, string[]>();
  for (const [kind, list] of [['group', model.groups], ['mark', model.designGroups]] as const) {
    for (const group of list ?? []) for (const id of group.members) {
      const key = `${kind}:${group.name}`;
      const names = groups.get(id);
      if (names) names.push(key);
      else groups.set(id, [key]);
    }
  }
  return model.members.map((member) => {
    const i = nodes.get(member.i), j = nodes.get(member.j);
    const ends = i && j ? memberEnds(i, j, member.offset) : undefined;
    const length = ends && Math.hypot(...ends[0].map((v, k) => ends[1][k] - v));
    return { member, length, story: memberStory(model, member, nodes), section: sections.get(member.section)?.name ?? member.section, groups: groups.get(member.id) ?? [] };
  });
}
