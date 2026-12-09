import { defaultBuilding, type BuildingParams } from '@udomstr/solver';

export const buildingExamples: BuildingParams[] = [
  { ...defaultBuilding, name: 'บ้าน 2 ชั้น · พื้นทางเดียว', xSpans: [4, 5], ySpans: [3, 4], storyHeights: [3.2, 3], slab: { ...defaultBuilding.slab, type: 'one-way-x', t: 0.12 } },
  { ...defaultBuilding, name: 'สำนักงาน 4 ชั้น · พื้นสองทาง' },
  { ...defaultBuilding, name: 'อาคารเรียน 3 ชั้น · พื้นสำเร็จ', xSpans: [6, 6, 7, 6], ySpans: [3, 4, 3], storyHeights: [4, 3.6, 3.6], slab: { ...defaultBuilding.slab, type: 'plank' } },
  { ...defaultBuilding, name: 'อาคารจอดรถ 5 ชั้น · พื้นโพสเทนชัน', xSpans: [8, 9, 8], ySpans: [7, 6, 7], storyHeights: [3.5, 3, 3, 3, 3], slab: { ...defaultBuilding.slab, type: 'post-tensioned', t: 0.24 }, cantilever: { xNeg: 0, xPos: 0, yNeg: 0, yPos: 0 } },
  { ...defaultBuilding, name: 'อาคารตัวอย่างกริดใหญ่ · 12 × 12 ช่วง 12 ชั้น', xSpans: Array(12).fill(5), ySpans: Array(12).fill(5), storyHeights: Array(12).fill(3.3) },
];
