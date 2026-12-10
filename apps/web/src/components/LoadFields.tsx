import { DPT_DRIFT_SYSTEMS, LIVE_LOADS, SEISMIC_SYSTEMS, WIND_ZONES, kgToKpa, type BangkokBasinZone, type BuildingParams, type DptDriftSystem, type Model, type SeismicDamping, type SeismicSystem, type SiteClass, type WindZone } from '@udomstr/solver';
import { fmt } from '../lib/format';
import { NumField, Seg, SelectField, Toggle } from './Fields';
import { dptSeismicStandard } from './SeismicRegulation';

type Set = <K extends keyof BuildingParams>(k: K, v: BuildingParams[K]) => void;
const grid2 = { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 } as const;
const note = { margin: 0, fontSize: 12.5 } as const;

/** Live load picked from the Ministerial Regulation B.E. 2566 table. */
export function LivePreset({ p, set }: { p: BuildingParams; set: Set }) {
  const match = LIVE_LOADS.find((x) => Math.abs(kgToKpa(x.kg) - p.ll) < 0.01 && !x.group.startsWith('หลังคา'));
  return (
    <div className="field">
      <label htmlFor="ll-preset">น้ำหนักจรตามกฎกระทรวง พ.ศ. 2566</label>
      <select id="ll-preset" className="input" value={match?.id ?? ''} onChange={(e) => { const it = LIVE_LOADS.find((x) => x.id === e.target.value); if (it) set('ll', Math.round(kgToKpa(it.kg) * 100) / 100); }}>
        <option value="">กำหนดเอง ({fmt(p.ll, 2)} kN/m²)</option>
        {[...new Set(LIVE_LOADS.filter((x) => !x.group.startsWith('หลังคา')).map((x) => x.group))].map((g) => (
          <optgroup key={g} label={g}>{LIVE_LOADS.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name} · {x.kg} kg/m²</option>)}</optgroup>
        ))}
      </select>
    </div>
  );
}

/** Wind, seismic and load-combination settings, including the Thai standards. */
export function LateralFields({ p, set, model }: { p: BuildingParams; set: Set; model?: Model }) {
  const w = p.wind;
  const lat = model?.meta?.lateral;
  return (
    <>
      <SelectField<NonNullable<BuildingParams['combos']>> label="การรวมน้ำหนัก (Load combination)" value={p.combos ?? 'aci'} onChange={(v) => set('combos', v)}
        options={[{ v: 'aci', l: 'ACI 318-19 · 1.2D + 1.6L' }, { v: 'thai2566', l: 'กฎกระทรวง พ.ศ. 2566 · 1.4D + 1.7L' }]} />
      <SelectField<BuildingParams['wind']['method']> label="แรงลม" value={w.method} onChange={(v) => set('wind', { ...w, method: v })}
        options={[
          { v: 'ministerial', l: 'กฎกระทรวง พ.ศ. 2566 ข้อ 17 (อาคารสูงไม่เกิน 40 m)' },
          { v: 'dpt1311', l: 'มยผ. 1311-50 วิธีสถิต' },
          { v: 'diaphragm', l: 'กำหนดแรงดันเอง · ผ่าน diaphragm' },
          { v: 'facade', l: 'กำหนดแรงดันเอง · ที่ผนังด้านรับลม' },
          { v: 'none', l: 'ไม่คิดแรงลม' },
        ]} />
      {w.method === 'ministerial' && (
        <>
          <Seg<'urban' | 'open'> label="สภาพภูมิประเทศ" value={w.terrain ?? 'urban'} onChange={(v) => set('wind', { ...w, terrain: v })} options={[{ v: 'urban', l: 'ในเมือง / ชานเมือง' }, { v: 'open', l: 'โล่ง / ชายทะเล' }]} />
          <Toggle label="อาคารสาธารณะพื้นที่ 1,000 m² ขึ้นไป (+15%)" checked={!!w.publicLarge} onChange={(v) => set('wind', { ...w, publicLarge: v })} />
          <p className="dim" style={note}>แรงดัน {w.terrain === 'open' ? '1.0 / 1.2 / 1.6' : '0.6 / 0.8 / 1.2'} kN/m² ที่ความสูง ≤10 / 10–20 / 20–40 m ใช้ได้กับอาคารรูปทรงสี่เหลี่ยม สูงไม่เกิน 3 เท่าของด้านแคบ</p>
        </>
      )}
      {w.method === 'dpt1311' && (
        <>
          <SelectField<WindZone> label="กลุ่มความเร็วลม (ตาราง 2.2 ตามจังหวัด)" value={w.zone ?? '1'} onChange={(v) => set('wind', { ...w, zone: v })} options={(Object.keys(WIND_ZONES) as WindZone[]).map((z) => ({ v: z, l: WIND_ZONES[z].label }))} />
          <div style={grid2}>
            <SelectField<'A' | 'B'> label="สภาพภูมิประเทศ" value={w.exposure ?? 'B'} onChange={(v) => set('wind', { ...w, exposure: v })} options={[{ v: 'A', l: 'A · ที่โล่ง' }, { v: 'B', l: 'B · ชานเมือง / เมือง' }]} />
            <SelectField<number> label="ประเภทความสำคัญ Iw" value={w.Iw ?? 1} onChange={(v) => set('wind', { ...w, Iw: v })} options={[{ v: 0.8, l: 'น้อย · 0.8' }, { v: 1, l: 'ปกติ · 1.0' }, { v: 1.15, l: 'มาก · 1.15' }]} />
          </div>
          <p className="dim" style={note}>p = Iw·q·Ce·Cg·Cp · q = ½ρV50²·TF · Cg 2.0 · Cp +0.8 ด้านรับลม (Ce ที่ระดับ z) −0.5 ด้านหลัง (Ce ที่ H/2) · อาคารสูงหรือชะลูดมากให้ใช้วิธีละเอียด</p>
        </>
      )}
      {(w.method === 'diaphragm' || w.method === 'facade') && (
        <div style={grid2}>
          <NumField label="แรงดันลมทิศ X" unit="kN/m²" value={w.px} min={0} max={10} onChange={(v) => set('wind', { ...w, px: v })} />
          <NumField label="แรงดันลมทิศ Y" unit="kN/m²" value={w.py} min={0} max={10} onChange={(v) => set('wind', { ...w, py: v })} />
        </div>
      )}

      <SeismicFields p={p} set={set} model={model} />
      {lat?.seismic && (
        <div className="eq" style={{ fontFamily: 'var(--mono)', fontSize: 12.5, padding: 10, borderRadius: 8, background: 'var(--bg2)', border: '1px solid var(--line)', whiteSpace: 'pre-wrap' }}>
          {[
            lat.seismic.basinZone ? `แอ่งกรุงเทพฯ โซน ${lat.seismic.basinZone} · ความหน่วง ${lat.seismic.basinDamping}%` : '',
            lat.seismic.Fa !== undefined ? `Fa ${fmt(lat.seismic.Fa, 2)} · Fv ${fmt(lat.seismic.Fv ?? 0, 2)}` : '',
            lat.seismic.SDS !== undefined ? `SDS ${fmt(lat.seismic.SDS, 3)} g · SD1 ${fmt(lat.seismic.SD1 ?? 0, 3)} g` : '',
            lat.seismic.T !== undefined ? `H ${fmt(lat.seismic.H, 1)} m · T ${fmt(lat.seismic.T, 2)} s · Sa ${fmt(lat.seismic.Sa ?? 0, 3)} g · R ${lat.seismic.R} · Ie ${lat.seismic.Ie}` : '',
            `Cs ${fmt(lat.seismic.Cs, 4)} · k ${fmt(lat.seismic.k, 2)} · W ${fmt(lat.seismic.W, 0)} kN · V ${fmt(lat.seismic.V, 1)} kN`,
          ].filter(Boolean).join('\n')}
        </div>
      )}
      {lat && (lat.wind || lat.seismic) && (
        <table className="table">
          <thead><tr><th>ชั้น</th><th className="r">z</th>{lat.wind && <th className="r">p ลม</th>}{lat.wind && <th className="r">FX ลม</th>}{lat.seismic && <th className="r">F แผ่นดินไหว</th>}</tr></thead>
          <tbody>
            {(lat.wind?.levels ?? lat.seismic!.levels).map((l, i) => (
              <tr key={l.story}>
                <td>{l.story}</td><td className="r num">{fmt(l.z, 2)}</td>
                {lat.wind && <td className="r num">{fmt(lat.wind.levels[i].px, 2)}</td>}
                {lat.wind && <td className="r num">{fmt(lat.wind.levels[i].Fx, 1)}</td>}
                {lat.seismic && <td className="r num">{fmt(lat.seismic.levels[i]?.F ?? 0, 1)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

export function SeismicFields({ p, set, model, spectrumOnly = false }: { p: BuildingParams; set: Set; model?: Model; spectrumOnly?: boolean }) {
  const s = p.seismic;
  const lat = model?.meta?.lateral;
  const legacySpectrum = s.sds !== undefined || s.sd1 !== undefined;
  const spectrum = s.basinZone ?? (legacySpectrum ? 'legacy' : 'mapped');
  return <>
    <Seg<'cs' | 'thai'> label="แรงแผ่นดินไหว" value={s.method ?? 'cs'} onChange={(v) => set('seismic', { ...s, method: v })} options={[{ v: 'thai', l: 'มยผ. 1301/1302-61' }, { v: 'cs', l: 'กำหนด Cs เอง' }]} />
    {(s.method ?? 'cs') === 'cs' ? (
      !spectrumOnly && <div style={grid2}>
        <NumField label="Cs (V = Cs·W)" value={s.cs} min={0} max={1} onChange={(v) => set('seismic', { ...s, cs: v })} />
        <NumField label="เลขชี้กำลัง k" value={s.k} min={1} max={2} onChange={(v) => set('seismic', { ...s, k: v })} />
      </div>
    ) : (
      <>
        <SelectField<BangkokBasinZone | 'mapped' | 'legacy'> label="แหล่งสเปกตรัมแผ่นดินไหว" value={spectrum}
          onChange={(v) => set('seismic', { ...s, basinZone: typeof v === 'number' ? v : undefined,
            sds: v === 'legacy' ? s.sds : undefined, sd1: v === 'legacy' ? s.sd1 : undefined })}
          options={[{ v: 'mapped', l: 'นอกแอ่งกรุงเทพฯ · กรอก Ss/S1 ตามอำเภอ' },
            ...([1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as BangkokBasinZone[]).map((zone) => ({ v: zone, l: `แอ่งกรุงเทพฯ · โซน ${zone}` })),
            ...(legacySpectrum ? [{ v: 'legacy' as const, l: 'ค่า SDS/SD1 ที่กรอกไว้ในโครงการเดิม' }] : []),
          ]} />
        {spectrum === 'mapped' && <div style={grid2}>
          <NumField label="Ss จากตารางอำเภอ" unit="g" value={s.Ss ?? 0.3} min={0} max={3} onChange={(v) => set('seismic', { ...s, Ss: v })} />
          <NumField label="S1 จากตารางอำเภอ" unit="g" value={s.S1 ?? 0.1} min={0} max={2} onChange={(v) => set('seismic', { ...s, S1: v })} />
          <SelectField<SiteClass> label="ชั้นดิน" value={s.site ?? 'D'} onChange={(v) => set('seismic', { ...s, site: v })} options={(['A', 'B', 'C', 'D', 'E'] as SiteClass[]).map((c) => ({ v: c, l: `ประเภท ${c}` }))} />
        </div>}
        <SelectField<SeismicDamping> label="อัตราส่วนความหน่วงของโครงสร้าง" value={s.basinDamping ?? 5} onChange={(basinDamping) => set('seismic', { ...s, basinDamping })}
          options={[{ v: 5, l: '5%' }, { v: 2.5, l: '2.5%' }]} />
        {s.basinZone !== undefined && <p className="dim" style={note}>เลือกโซนตามตำแหน่งจริงในรูป 1.4-5 โปรแกรมประมาณ Sa ระหว่างจุดในตารางแบบเชิงเส้นสำหรับคาบ 0.01–6 วินาที</p>}
        <SelectField<number> label="ความสำคัญ Ie" value={s.Ie ?? 1} onChange={(v) => set('seismic', { ...s, Ie: v })} options={[{ v: 1, l: 'I, II · 1.0' }, { v: 1.25, l: 'III · 1.25' }, { v: 1.5, l: 'IV · 1.5' }]} />
        <SelectField<SeismicSystem> label="ระบบโครงสร้าง (R)" value={s.system ?? 'rc-imf'} onChange={(v) => set('seismic', { ...s, system: v })} options={(Object.keys(SEISMIC_SYSTEMS) as SeismicSystem[]).map((k) => ({ v: k, l: `${SEISMIC_SYSTEMS[k].label} · R ${SEISMIC_SYSTEMS[k].R}` }))} />
        <SelectField<DptDriftSystem> label="ลักษณะโครงสร้างสำหรับเกณฑ์ Drift" value={s.driftSystem ?? 'other'}
          onChange={(driftSystem) => set('seismic', { ...s, driftSystem })}
          options={(Object.keys(DPT_DRIFT_SYSTEMS) as DptDriftSystem[]).map((v) => ({ v, l: DPT_DRIFT_SYSTEMS[v] }))} />
        {spectrum === 'legacy' && <>
          <p className="warn">โครงการเดิมใช้ค่า SDS/SD1 ที่กรอกเองกับกราฟนอกแอ่ง หากอาคารอยู่ในแอ่งกรุงเทพฯ ให้เลือกโซนตามรูป 1.4-5</p>
          <div style={grid2}>
            <NumField label="SDS (g)" value={s.sds ?? 0} min={0} max={3} onChange={(v) => set('seismic', { ...s, sds: v })} />
            <NumField label="SD1 (g)" value={s.sd1 ?? 0} min={0} max={3} onChange={(v) => set('seismic', { ...s, sd1: v })} />
          </div>
        </>}
        {!spectrumOnly && <p className="dim" style={note}>วิธีแรงสถิตเทียบเท่า · T ตามวิธี ก ข้อ 3.3 · Cs = max(0.01, Sa(T)·Ie/R) · V = Cs·W ตรวจสิทธิ์การใช้วิธีตามตาราง 2.7-1 <a href={dptSeismicStandard} target="_blank" rel="noreferrer">มยผ. ฉบับปรับปรุงครั้งที่ 1</a></p>}
        {lat?.seismicInputError && <p className="warn" role="alert">{lat.seismicInputError}</p>}
      </>
    )}
  </>;
}
