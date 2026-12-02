import { extractText, getDocumentProxy } from "unpdf";
import { ALL_NATIONALITIES, nationalityLabel, type ScoreBreakdown, type InterviewQuestion } from "../../shared/constants.js";
import type { Job, Candidate } from "../../db/schema.js";

export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text ?? "")
      .replace(/\u0000/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } catch (err) {
    console.error("PDF text extraction failed", err);
    return "";
  }
}

// تطبيع النصوص العربية والإنجليزية لضمان دقة مطابقة الكلمات المفتاحية
function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "") // إزالة التشكيل
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s+#.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set([
  "في", "من", "على", "الى", "عن", "مع", "او", "و", "ثم", "ان", "التي", "الذي", "الذين",
  "هذا", "هذه", "ذلك", "تلك", "كما", "حيث", "بين", "خلال", "لدى", "عبر", "وفق", "حسب",
  "يكون", "تكون", "العمل", "وظيفه", "مهام", "المهام", "متطلبات", "شروط", "خبره", "مجال",
  "قدره", "القدره", "مهارات", "المهارات", "جيد", "ممتاز", "الحد", "الادني", "سنوات", "سنه",
  "the", "and", "for", "with", "from", "that", "this", "have", "has", "will", "are", "was",
  "were", "been", "being", "into", "over", "under", "about", "such", "than", "then", "them",
  "they", "their", "there", "here", "when", "where", "which", "while", "who", "whom", "whose",
  "what", "your", "our", "can", "could", "should", "would", "may", "might", "must", "shall",
  "job", "role", "work", "working", "team", "experience", "years", "year", "skills", "required",
  "requirements", "responsibilities", "ability", "strong", "good", "excellent", "knowledge",
]);

// استخراج أهم الكلمات المفتاحية تلقائياً من المسمى والوصف الوظيفي
function extractKeywordsFromDescription(title: string, description: string): string[] {
  const combined = normalizeText(`${title} ${title} ${description}`);
  const tokens = combined.split(" ").filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
  const freq = new Map<string, number>();
  for (const token of tokens) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word]) => word);
}

// التحقق من وجود كلمة أو مهارة داخل نص السيرة الذاتية
function termExistsInCv(normCv: string, rawTerm: string): boolean {
  const normTerm = normalizeText(rawTerm);
  if (!normTerm) return false;
  if (normCv.includes(normTerm)) return true;

  // إزالة "ال" التعريف والمطابقة الجزئية للكلمات المركبة
  const stripped = normTerm
    .split(" ")
    .map((w) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w))
    .join(" ");
  if (stripped.length >= 3 && normCv.includes(stripped)) return true;

  const parts = stripped.split(" ").filter((p) => p.length >= 3 && !STOP_WORDS.has(p));
  if (parts.length > 1) {
    const hits = parts.filter((p) => normCv.includes(p)).length;
    return hits / parts.length >= 0.6;
  }
  return false;
}

// استخراج سنوات الخبرة المقدّرة من النص
function estimateYearsExperience(rawText: string, normCv: string): number {
  const explicitMatches = [
    ...normCv.matchAll(/(\d{1,2})\s*(?:\+|plus)?\s*(?:سنه|سنوات|اعوام|عام|years?|yrs?)/g),
    ...normCv.matchAll(/(?:خبره|experience)\s*(?:لمده|لا تقل عن|اكثر من|of)?\s*(\d{1,2})/g),
  ];
  let maxExplicit = 0;
  for (const m of explicitMatches) {
    const val = Number(m[1]);
    if (val > 0 && val <= 40 && val > maxExplicit) maxExplicit = val;
  }
  if (maxExplicit > 0) return maxExplicit;

  // حساب المدى الزمني من التواريخ المذكورة في السيرة (مثل 2019 - 2024 أو 2021 - Present)
  const currentYear = new Date().getFullYear();
  const years = [...rawText.matchAll(/\b(199\d|20[0-2]\d)\b/g)]
    .map((m) => Number(m[1]))
    .filter((y) => y <= currentYear);

  if (years.length >= 2) {
    const minYear = Math.min(...years);
    const hasCurrent = /(?:حتى الان|الان|الحالي|present|current|now|till date)/i.test(rawText);
    const maxYear = hasCurrent ? currentYear : Math.max(...years);
    const span = maxYear - minYear;
    if (span > 0 && span <= 40) return span;
  }

  return 0;
}

// استخراج المؤهل العلمي وتقييمه
function evaluateEducation(normCv: string, requiredEdu: string): { score: number; summary: string } {
  const levels = [
    { rank: 4, label: "دكتوراه", patterns: ["دكتوراه", "phd", "doctorate"] },
    { rank: 3, label: "ماجستير", patterns: ["ماجستير", "mba", "master", "masters", "msc"] },
    { rank: 2, label: "بكالوريوس", patterns: ["بكالوريوس", "bachelor", "bachelors", "bsc", "ba", "bs", "ليسانس"] },
    { rank: 1, label: "دبلوم", patterns: ["دبلوم", "diploma", "associate"] },
  ];

  let found = { rank: 0, label: "غير محدد في السيرة" };
  for (const lvl of levels) {
    if (lvl.patterns.some((p) => normCv.includes(normalizeText(p)))) {
      found = lvl;
      break;
    }
  }

  const normReq = normalizeText(requiredEdu || "");
  if (!normReq) {
    return { score: found.rank > 0 ? 100 : 75, summary: found.label };
  }

  let reqRank = 0;
  for (const lvl of levels) {
    if (lvl.patterns.some((p) => normReq.includes(normalizeText(p)))) {
      reqRank = lvl.rank;
      break;
    }
  }

  if (reqRank === 0) {
    const matched = termExistsInCv(normCv, requiredEdu);
    return { score: matched ? 100 : 60, summary: found.label };
  }

  if (found.rank >= reqRank) return { score: 100, summary: found.label };
  if (found.rank === reqRank - 1) return { score: 70, summary: found.label };
  return { score: found.rank > 0 ? 40 : 20, summary: found.label };
}

export function nationalityMatches(job: Pick<Job, "nationalities">, nationality: string): boolean {
  return job.nationalities.length === 0 || job.nationalities.includes(ALL_NATIONALITIES) || job.nationalities.includes(nationality);
}

export async function analyzeCandidate(job: Job, candidate: Candidate, pdf: ArrayBuffer) {
  const cvText = await extractPdfText(pdf);
  const normCv = normalizeText(cvText);
  const hasReadableText = normCv.length >= 40;

  // 1. مطابقة المهارات المطلوبة + الكلمات المفتاحية المستخرجة من الوصف الوظيفي
  const requiredSkills = job.skills.map((s) => s.trim()).filter(Boolean);
  const descKeywords = extractKeywordsFromDescription(job.title, job.description);

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];

  for (const skill of requiredSkills) {
    if (hasReadableText && termExistsInCv(normCv, skill)) {
      matchedSkills.push(skill);
    } else {
      missingSkills.push(skill);
    }
  }

  const matchedDescKeywords = hasReadableText
    ? descKeywords.filter((kw) => termExistsInCv(normCv, kw))
    : [];

  const requiredRatio = requiredSkills.length > 0 ? matchedSkills.length / requiredSkills.length : 1;
  const descRatio = descKeywords.length > 0 ? matchedDescKeywords.length / descKeywords.length : 1;

  // وزن 70% للمهارات المحددة و 30% لكلمات الوصف الوظيفي
  const skillsScore = hasReadableText
    ? Math.round((requiredRatio * 0.7 + descRatio * 0.3) * 100)
    : 0;

  // 2. تقييم سنوات الخبرة
  const years = hasReadableText ? estimateYearsExperience(cvText, normCv) : 0;
  let experienceScore = 100;
  if (job.minExperience > 0) {
    experienceScore = years >= job.minExperience
      ? 100
      : Math.max(0, Math.round((years / job.minExperience) * 100));
  }

  // 3. تقييم المؤهل التعليمي
  const eduResult = hasReadableText
    ? evaluateEducation(normCv, job.education)
    : { score: 0, summary: "تعذر استخراج النص (ملف ممسوح ضوئياً كصورة)" };

  // 4. الجنسية
  const natOk = nationalityMatches(job, candidate.nationality);

  const breakdown: ScoreBreakdown = {
    skills: Math.max(0, Math.min(100, skillsScore)),
    experience: Math.max(0, Math.min(100, experienceScore)),
    education: Math.max(0, Math.min(100, eduResult.score)),
    nationality: natOk ? 100 : 0,
  };

  const w = job.weights;
  const totalWeight = w.skills + w.experience + w.education + w.nationality || 1;
  const matchScore = Math.round(
    (breakdown.skills * w.skills +
      breakdown.experience * w.experience +
      breakdown.education * w.education +
      breakdown.nationality * w.nationality) /
      totalWeight,
  );

  // الشروط الإقصائية
  const knockoutReasons: string[] = [];
  if (job.nationalityMode === "strict" && !natOk) {
    knockoutReasons.push(`الجنسية (${nationalityLabel(candidate.nationality)}) خارج الجنسيات المطلوبة كشرط إقصائي`);
  }

  const meetsKnockout = knockoutReasons.length === 0;
  const isMatch = meetsKnockout && matchScore >= 60;
  const verdict = isMatch ? "✅ مطابق للوظيفة" : "❌ غير مطابق للوظيفة";

  // نقاط القوة والملاحظات السلبية
  const strengths: string[] = [];
  if (matchedSkills.length > 0) {
    strengths.push(`توفر ${matchedSkills.length} من أصل ${requiredSkills.length} مهارات مطلوبة: ${matchedSkills.slice(0, 6).join("، ")}`);
  }
  if (matchedDescKeywords.length > 0) {
    strengths.push(`تطابق ${matchedDescKeywords.length} كلمة مفتاحية من الوصف الوظيفي`);
  }
  if (job.minExperience > 0 && years >= job.minExperience) {
    strengths.push(`سنوات الخبرة المقدّرة (${years} سنوات) تستوفي الحد الأدنى المطلوب (${job.minExperience})`);
  }
  if (eduResult.score >= 100 && job.education) {
    strengths.push(`المؤهل العلمي (${eduResult.summary}) يطابق متطلبات الوظيفة`);
  }

  const redFlags: string[] = [];
  if (!hasReadableText) {
    redFlags.push("ملف PDF عبارة عن صورة غير قابلة للقراءة النصية؛ يُرجى مراجعة الملف يدوياً");
  }
  if (years < job.minExperience) {
    redFlags.push(`سنوات الخبرة المقدّرة (${years}) أقل من الحد الأدنى المطلوب (${job.minExperience})`);
  }
  if (missingSkills.length > 0) {
    redFlags.push(`مهارات مطلوبة غير مذكورة في السيرة: ${missingSkills.slice(0, 6).join("، ")}`);
  }

  const summary = hasReadableText
    ? `${verdict} (نسبة التطابق الكلية: ${matchScore}%). تم رصد ${matchedSkills.length} من ${requiredSkills.length} مهارات مطلوبة، و${matchedDescKeywords.length} كلمة مفتاحية من الوصف الوظيفي، مع خبرة تقديرية تبلغ ${years} سنوات.`
    : `⚠️ تعذر قراءة نص السيرة الذاتية تلقائياً لأن ملف PDF محفوظ كصورة وليس نصاً. يُرجى تحميل الملف ومراجعته يدوياً.`;

  const extractedSkills = [...new Set([...matchedSkills, ...matchedDescKeywords])].slice(0, 25);

  const interviewQuestions: InterviewQuestion[] = missingSkills.slice(0, 3).map((skill) => ({
    question: `لم يظهر في سيرتك الذاتية ذكر واضح لمهارة (${skill})، هل لديك خبرة عملية فيها؟`,
    purpose: `التحقق من إلمام المرشح بمهارة ${skill} المطلوبة للوظيفة`,
  }));

  return {
    matchScore,
    scoreBreakdown: breakdown,
    meetsKnockout,
    knockoutReasons,
    yearsExperience: years > 0 ? years : null,
    currentTitle: termExistsInCv(normCv, job.title) ? job.title : "متقدم لوظيفة " + job.title,
    educationSummary: eduResult.summary,
    extractedSkills,
    matchedSkills,
    missingSkills,
    summary,
    strengths,
    redFlags,
    interviewQuestions,
  };
}
