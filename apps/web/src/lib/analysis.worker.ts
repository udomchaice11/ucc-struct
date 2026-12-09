import { analyze, type AnalysisResult, type Model } from '@udomstr/solver';

export type AnalysisReply = { ok: true; a: AnalysisResult } | { ok: false; error: string };

self.onmessage = ({ data }: MessageEvent<Model>) => {
  let reply: AnalysisReply;
  try {
    reply = { ok: true, a: analyze(data) };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};
