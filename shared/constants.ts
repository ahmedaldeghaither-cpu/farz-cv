// Shared between the browser app and the Netlify Functions.

export const NATIONALITIES = [
  { code: "SA", label: "سعودي" },
  { code: "EG", label: "مصري" },
  { code: "JO", label: "أردني" },
  { code: "IN", label: "هندي" },
  { code: "PH", label: "فلبيني" },
  { code: "PK", label: "باكستاني" },
  { code: "SY", label: "سوري" },
  { code: "YE", label: "يمني" },
  { code: "SD", label: "سوداني" },
  { code: "LB", label: "لبناني" },
  { code: "BD", label: "بنغلاديشي" },
  { code: "OTHER", label: "أخرى" },
] as const;

/** Special value meaning "any nationality is welcome". */
export const ALL_NATIONALITIES = "ALL";

export function nationalityLabel(code: string | null | undefined): string {
  if (!code) return "—";
  if (code === ALL_NATIONALITIES) return "الكل";
  return NATIONALITIES.find((n) => n.code === code)?.label ?? code;
}

export type NationalityMode = "strict" | "preferred";

export const CANDIDATE_STATUSES = [
  { value: "new", label: "جديد" },
  { value: "shortlisted", label: "مرشح مبدئياً" },
  { value: "interview", label: "مقابلة" },
  { value: "rejected", label: "مرفوض" },
] as const;

export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number]["value"];

export function statusLabel(value: string): string {
  return CANDIDATE_STATUSES.find((s) => s.value === value)?.label ?? value;
}

export type AnalysisStatus = "pending" | "processing" | "done" | "failed";

export interface Weights {
  skills: number;
  experience: number;
  education: number;
  nationality: number;
}

export const DEFAULT_WEIGHTS: Weights = { skills: 50, experience: 25, education: 15, nationality: 10 };

export const WEIGHT_LABELS: Record<keyof Weights, string> = {
  skills: "المهارات",
  experience: "الخبرة",
  education: "المؤهل",
  nationality: "الجنسية",
};

export const MAX_CV_BYTES = 4 * 1024 * 1024;

export interface ScoreBreakdown {
  skills: number;
  experience: number;
  education: number;
  nationality: number;
}

export interface InterviewQuestion {
  question: string;
  purpose: string;
}
