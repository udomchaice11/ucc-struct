import type { BuildingParams, SlabType } from '@udomstr/solver';
import { NumField, SelectField } from './Fields';

const slabOptions: { v: SlabType; l: string }[] = [
  { v: 'two-way', l: 'สองทาง' },
  { v: 'one-way-x', l: 'ทางเดียว (พาด X)' },
  { v: 'one-way-y', l: 'ทางเดียว (พาด Y)' },
  { v: 'plank', l: 'แผ่นสำเร็จ + topping' },
  { v: 'post-tensioned', l: 'โพสเทนชัน (PT)' },
];

export const ptScope = 'พื้น PT ใช้ถ่ายน้ำหนักลงคานสี่ด้านแบบประมาณ ยังไม่คำนวณแรงอัดล่วงหน้า แนวลวด การสูญเสียแรง หรือ punching shear';

export function SlabFields({ slab, onChange }: { slab: BuildingParams['slab']; onChange: (slab: BuildingParams['slab']) => void }) {
  return <>
    <SelectField label="ชนิดพื้นของโมเดลตั้งต้น" value={slab.type} options={slabOptions} onChange={(type) => onChange({ ...slab, type })} />
    {slab.type === 'plank' ? <>
      <NumField label="น้ำหนักแผ่นพื้นสำเร็จ" unit="kN/m²" value={slab.plankDl} min={0} max={20} onChange={(plankDl) => onChange({ ...slab, plankDl })} />
      <NumField label="ความหนา topping" unit="m" value={slab.topping} min={0} max={0.3} onChange={(topping) => onChange({ ...slab, topping })} />
    </> : <NumField label="ความหนาพื้น" unit="m" value={slab.t} min={0.06} max={1} onChange={(t) => onChange({ ...slab, t })} />}
    {slab.type === 'post-tensioned' && <p className="warn">{ptScope}</p>}
  </>;
}
