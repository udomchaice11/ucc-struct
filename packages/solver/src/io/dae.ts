// COLLADA (.dae): solid boxes of every member, for SketchUp (File › Import) and other 3D tools
import type { Model } from '../types';
import { endsOf } from './common';

/** Box corners of a member, beams hung below their nodes (top of beam at floor level) like the drawings. */
export function memberBox(model: Model, id: string): number[][] {
  const m = model.members.find((x) => x.id === id)!;
  const [a, b] = endsOf(model, m);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L = Math.hypot(d[0], d[1], d[2]);
  const e1 = d.map((v) => v / L);
  const vertical = Math.abs(e1[2]) > 0.999;
  const ref = vertical ? [1, 0, 0] : [0, 0, 1];
  const dot = ref[0] * e1[0] + ref[1] * e1[1] + ref[2] * e1[2];
  let e2 = [ref[0] - dot * e1[0], ref[1] - dot * e1[1], ref[2] - dot * e1[2]];
  const l2 = Math.hypot(e2[0], e2[1], e2[2]);
  e2 = e2.map((v) => v / l2);
  const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const s = model.sections.find((x) => x.id === m.section);
  const r = s?.shape?.kind === 'rect' ? s.shape : { b: Math.sqrt(s?.A ?? 0.09), h: Math.sqrt(s?.A ?? 0.09) };
  const c2 = !vertical && m.kind !== 'column' ? (m.upturn ? r.h / 2 - 0.12 : -r.h / 2) : 0;
  const out: number[][] = [];
  for (const t of [0, L]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const o2 = c2 + (u * r.h) / 2, o3 = (v * r.b) / 2;
    out.push([0, 1, 2].map((k) => a[k] + e1[k] * t + e2[k] * o2 + e3[k] * o3));
  }
  return out;
}

const QUADS = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];

export function writeDAE(model: Model): string {
  const groups: Record<string, { pos: number[]; idx: number[]; color: string }> = {
    columns: { pos: [], idx: [], color: '0.62 0.68 0.76 1' },
    beams: { pos: [], idx: [], color: '0.78 0.82 0.88 1' },
    braces: { pos: [], idx: [], color: '0.85 0.6 0.35 1' },
  };
  for (const m of model.members) {
    const g = groups[m.kind === 'column' ? 'columns' : m.kind === 'brace' ? 'braces' : 'beams'];
    const base = g.pos.length / 3;
    for (const p of memberBox(model, m.id)) g.pos.push(...p);
    for (const [a, b, c, d] of QUADS) g.idx.push(base + a, base + b, base + c, base + a, base + c, base + d);
  }
  const now = new Date().toISOString();
  const used = Object.entries(groups).filter(([, g]) => g.idx.length);
  const r = (v: number) => (Math.round(v * 1e5) / 1e5).toString();
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><contributor><authoring_tool>UCC STRUCT</authoring_tool></contributor><created>${now}</created><modified>${now}</modified><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset>
  <library_effects>
${used.map(([k, g]) => `    <effect id="fx-${k}"><profile_COMMON><technique sid="common"><lambert><diffuse><color>${g.color}</color></diffuse></lambert></technique></profile_COMMON></effect>`).join('\n')}
  </library_effects>
  <library_materials>
${used.map(([k]) => `    <material id="mat-${k}" name="${k}"><instance_effect url="#fx-${k}"/></material>`).join('\n')}
  </library_materials>
  <library_geometries>
${used.map(([k, g]) => `    <geometry id="geo-${k}" name="${k}"><mesh>
      <source id="geo-${k}-pos"><float_array id="geo-${k}-arr" count="${g.pos.length}">${g.pos.map(r).join(' ')}</float_array>
        <technique_common><accessor source="#geo-${k}-arr" count="${g.pos.length / 3}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
      <vertices id="geo-${k}-vtx"><input semantic="POSITION" source="#geo-${k}-pos"/></vertices>
      <triangles material="m-${k}" count="${g.idx.length / 3}"><input semantic="VERTEX" source="#geo-${k}-vtx" offset="0"/><p>${g.idx.join(' ')}</p></triangles>
    </mesh></geometry>`).join('\n')}
  </library_geometries>
  <library_visual_scenes><visual_scene id="scene" name="${model.name.replace(/[<&"]/g, '')}">
${used.map(([k]) => `    <node id="node-${k}" name="${k}"><instance_geometry url="#geo-${k}"><bind_material><technique_common><instance_material symbol="m-${k}" target="#mat-${k}"/></technique_common></bind_material></instance_geometry></node>`).join('\n')}
  </visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>
`;
}
