import type { Config } from "@netlify/functions";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { candidates, jobs } from "../../db/schema.js";
import { analyzeCandidate } from "../lib/analyze.js";
import { cvStore } from "../lib/storage.js";

/**
 * Background worker: extracts the CV text and scores it with OpenAI.
 * Triggered by the API right after an application is stored (or re-analysis is requested).
 * A one-time token stored on the candidate row prevents arbitrary callers from triggering AI work.
 */
export default async (req: Request) => {
  let body: { candidateId?: string; token?: string };
  try {
    body = await req.json();
  } catch {
    return;
  }
  const { candidateId, token } = body;
  if (!candidateId || !token) return;

  const [candidate] = await db
    .select()
    .from(candidates)
    .where(and(eq(candidates.id, candidateId), eq(candidates.analysisToken, token)))
    .limit(1);
  if (!candidate) {
    console.warn("analyze: candidate not found or token mismatch", candidateId);
    return;
  }

  await db
    .update(candidates)
    .set({ analysisStatus: "processing", analysisError: null, updatedAt: new Date() })
    .where(eq(candidates.id, candidate.id));

  try {
    const [job] = await db.select().from(jobs).where(eq(jobs.id, candidate.jobId)).limit(1);
    if (!job) throw new Error("الوظيفة غير موجودة");

    const pdf = await cvStore().get(candidate.cvKey, { type: "arrayBuffer" });
    if (!pdf) throw new Error("ملف السيرة الذاتية غير موجود");

    const result = await analyzeCandidate(job, candidate, pdf);

    await db
      .update(candidates)
      .set({
        ...result,
        analysisStatus: "done",
        analysisToken: null,
        analysisError: null,
        analyzedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(candidates.id, candidate.id));
  } catch (err) {
    console.error("analyze: failed", candidate.id, err);
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(candidates)
      .set({
        analysisStatus: "failed",
        analysisToken: null,
        analysisError: message.slice(0, 500),
        updatedAt: new Date(),
      })
      .where(eq(candidates.id, candidate.id));
  }
};

export const config: Config = {
  background: true,
};
