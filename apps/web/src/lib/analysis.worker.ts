import { analyze, type AnalysisResult, type Model } from '@udomstr/solver';

export type AnalysisReply = { ok: true; a: AnalysisResult } | { ok: false; error: string };
export type AnalysisMessage = { type: 'log'; message: string } | { type: 'done'; reply: AnalysisReply };

self.onmessage = ({ data }: MessageEvent<Model>) => {
  let reply: AnalysisReply;
  try {
    reply = { ok: true, a: analyze(data, (message) => {
      self.postMessage({ type: 'log', message } satisfies AnalysisMessage);
    }) };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage({ type: 'done', reply } satisfies AnalysisMessage);
};
