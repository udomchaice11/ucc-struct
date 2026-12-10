import { simulateCfdWind, type CfdWindField, type CfdWindGeometry, type CfdWindInput, type CfdWindSummary } from '@udomstr/solver';

export type CfdWorkerReply = { progress: number } | { summary: CfdWindSummary; field: CfdWindField } | { error: string };

self.onmessage = ({ data }: MessageEvent<{ geometry: CfdWindGeometry; input: CfdWindInput }>) => {
  try {
    const result = simulateCfdWind(data.geometry, data.input, (progress) => self.postMessage({ progress } satisfies CfdWorkerReply));
    self.postMessage(result satisfies CfdWorkerReply, {
      transfer: [result.field.speed.buffer, result.field.along.buffer, result.field.across.buffer],
    });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies CfdWorkerReply);
  }
};
