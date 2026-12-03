import { extractText, getDocumentProxy } from "unpdf";
import { ALL_NATIONALITIES, nationalityLabel, type ScoreBreakdown, type InterviewQuestion } from "../../shared/constants.js";
import type { Job, Candidate } from "../../db/schema.js";

// فحص ما إذا كان السطر مشوهاً بسبب ترميز خطوط PDF العربية غير القياسية
function isCorruptedTextLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;

  // وجود رموز استبدال الترميز أو رموز تحكم غير صالحة
  if (/[\uFFFD\u0000-\u0008\u000E-\u001F]/.test(trimmed)) return true;

  // وجود علامات ترقيم/رموز برمجية محشورة وسط الحروف العربية (مثل: الد!ة ، ارا%سش ، مرا!ة=)
  const embeddedNoiseMatches = trimmed.match(/[\u0621-\u064A][!@#$%^&*=<>~`|\\/?\[\]{}_]+[\u0621-\u064A]/g);
  if (embeddedNoiseMatches && embeddedNoiseMatches.length >= 1) return true;

  // نسبة الرموز الغريبة مقارنة بالحروف والأرقام الطبيعية
  const validChars = (trimmed.match(/[\p{L}\p{N}\s.,،؛:()\-–—+/%&@'"«»]/gu) || []).length;
  if (validChars / trimmed.length < 0.82) return true;

  // كثرة الكلمات العربية القصيرة جداً المقطعة (حرف أو حرفين متتاليين بشكل غير طبيعي)
  const arabicWords = trimmed.match(/[\u0621-\u064A]+/g) || [];
  if (arabicWords.length >= 5) {
    const brokenWords = arabicWords.filter((w) => w.length <= 2 && !/^(في|من|على|الى|إلى|عن|مع|او|أو|ان|أن|ما|لا|لم|لن|قد|كل|ذو|ذي|بن|ابو|أبو)$/.test(w));
    if (brokenWords.length / arabicWords.length > 0.45) return true;
  }

  return false;
}

// تحويل الأرقام العربية/الفارسية وتنظيف السطور المشوهة من نص الـ PDF
function cleanRawPdfText(raw: string): string {
  const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
  const persianDigits = "۰۱۲۳۴۵۶۷۸۹";

  const normalizedDigits = raw
    .replace(/\u0000/g, "")
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(persianDigits.indexOf(d)))
    .replace(/[•●▪■◆◇◦▸▹►▻]/g, " • ");

  const cleanLines = normalizedDigits
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0 && !isCorruptedTextLine(line));

  return cleanLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const { text } = await extractText(pdf, { mergePages: true });
    const rawStr = Array.isArray(text) ? text.join("\n") : String(text ?? "");
    return cleanRawPdfText(rawStr);
  } catch (err) {
    console.error("PDF text extraction failed", err);
    return "";
  }
}

// تطبيع النصوص العربية والإنجليزية لضمان دقة مطابقة الكلمات المفتاحية
function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s+#./-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// قاموس مرادفات شائع (عربي / إنجليزي) لرفع دقة مطابقة المهارات والمسميات
const SYNONYM_GROUPS: string[][] = [
  ["موارد بشريه", "الموارد البشريه", "hr", "human resources", "people operations"],
  ["رواتب", "الرواتب", "مسير الرواتب", "مسيرات الرواتب", "payroll", "salaries"],
  ["تعويضات ومزايا", "التعويضات والمزايا", "مزايا", "compensation", "benefits", "c&b", "total rewards"],
  ["تامينات اجتماعيه", "التامينات الاجتماعيه", "gosi", "social insurance"],
  ["نظام العمل", "قانون العمل", "مكتب العمل", "saudi labor law", "labor law", "qiwa", "قوى", "مدد", "mudad"],
  ["استقطاب", "توظيف", "الاستقطاب", "التوظيف", "recruitment", "talent acquisition", "recruiting"],
  ["تطوير تنظيمي", "التطوير التنظيمي", "organizational development", "od"],
  ["اداره الاداء", "تقييم الاداء", "performance management", "kpi", "kpis"],
  ["محاسبه", "المحاسبه", "accounting", "accountant", "general ledger"],
  ["تدقيق", "مراجعه", "auditing", "audit", "internal audit"],
  ["تحليل مالي", "التحليل المالي", "financial analysis", "financial analyst", "fp&a"],
  ["ضريبه القيمه المضافه", "الزكاه والضريبه", "vat", "zakat", "tax"],
  ["اكسل", "مايكروسوفت اكسل", "excel", "ms excel", "advanced excel", "pivot"],
  ["اوفيس", "مايكروسوفت اوفيس", "microsoft office", "ms office", "word", "powerpoint"],
  ["ساب", "sap", "erp", "oracle", "اوراكل", "odoo", "اودو"],
  ["تحليل البيانات", "data analysis", "data analytics", "power bi", "tableau", "sql"],
  ["اداره المشاريع", "project management", "pmp", "agile", "scrum"],
  ["مبيعات", "المبيعات", "sales", "business development", "تطوير الاعمال"],
  ["خدمه العملاء", "العنايه بالعملاء", "customer service", "customer support", "crm"],
  ["تسويق", "التسويق", "تسويق رقمي", "marketing", "digital marketing", "seo"],
];

const STOP_WORDS = new Set([
  "في", "من", "على", "الى", "عن", "مع", "او", "و", "ثم", "ان", "التي", "الذي", "الذين",
  "هذا", "هذه", "ذلك", "تلك", "كما", "حيث", "بين", "خلال", "لدى", "عبر", "وفق", "حسب",
  "يكون", "تكون", "العمل", "وظيفه", "مهام", "المهام", "متطلبات", "شروط", "خبره", "مجال",
  "قدره", "القدره", "مهارات", "المهارات", "جيد", "ممتاز", "الحد", "الادني", "سنوات", "سنه",
  "اعداد", "متابعه", "تنفيذ", "تطوير", "اداره", "ضمان", "تقديم", "دعم", "الالتزام", "المساهمه",
  "the", "and", "for", "with", "from", "that", "this", "have", "has", "will", "are", "was",
  "were", "been", "being", "into", "over", "under", "about", "such", "than", "then", "them",
  "they", "their", "there", "here", "when", "where", "which", "while", "who", "whom", "whose",
  "what", "your", "our", "can", "could", "should", "would", "may", "might", "must", "shall",
  "job", "role", "work", "working", "team", "experience", "years", "year", "skills", "required",
  "requirements", "responsibilities", "ability", "strong", "good", "excellent", "knowledge",
]);

function expandTermVariants(rawTerm: string): string[] {
  const norm = normalizeText(rawTerm);
  if (!norm) return [];
  const variants = new Set<string>([norm]);

  const stripped = norm
    .split(" ")
    .map((w) => (w.startsWith("ال") && w.length > 4 ? w.slice(2) : w))
    .join(" ");
  if (stripped.length >= 2) variants.add(stripped);

  for (const group of SYNONYM_GROUPS) {
    const normGroup = group.map(normalizeText);
    if (normGroup.some((g) => g === norm || g === stripped || (norm.includes(g) && g.length >= 4))) {
      for (const item of normGroup) variants.add(item);
    }
  }

  return [...variants];
}

// التحقق الدقيق من وجود مهارة أو كلمة مفتاحية داخل السيرة الذاتية
function termExistsInCv(normCv: string, rawTerm: string): boolean {
  const variants = expandTermVariants(rawTerm);
  for (const v of variants) {
    if (!v) continue;
    if (v.length <= 3) {
      const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const wordRe = new RegExp(`(?:^|\\s|/|-)${escaped}(?:$|\\s|/|-|\\.)`, "i");
      if (wordRe.test(normCv)) return true;
      continue;
    }

    if (normCv.includes(v)) return true;

    const parts = v.split(" ").filter((p) => p.length >= 3 && !STOP_WORDS.has(p));
    if (parts.length > 1) {
      const hits = parts.filter((p) => normCv.includes(p)).length;
      if (hits / parts.length >= 0.65) return true;
    }
  }
  return false;
}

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
    .slice(0, 18)
    .map(([word]) => word);
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, يناير: 1, "كانون الثاني": 1,
  feb: 2, february: 2, فبراير: 2, شباط: 2,
  mar: 3, march: 3, مارس: 3, اذار: 3, آذار: 3,
  apr: 4, april: 4, ابريل: 4, أبريل: 4, نيسان: 4,
  may: 5, مايو: 5, ايار: 5, أيار: 5,
  jun: 6, june: 6, يونيو: 6, حزيران: 6,
  jul: 7, july: 7, يوليو: 7, تموز: 7,
  aug: 8, august: 8, اغسطس: 8, أغسطس: 8, اب: 8, آب: 8,
  sep: 9, sept: 9, september: 9, سبتمبر: 9, ايلول: 9, أيلول: 9,
  oct: 10, october: 10, اكتوبر: 10, أكتوبر: 10, "تشرين الاول": 10,
  nov: 11, november: 11, نوفمبر: 11, "تشرين الثاني": 11,
  dec: 12, december: 12, ديسمبر: 12, "كانون الاول": 12,
};

function parseMonthYear(token: string, nowYear: number, nowMonth: number): number | null {
  const clean = token.trim().toLowerCase();
  if (/^(?:present|current|now|till\s*date|to\s*date|حتى\s*الان|حتى\s*الآن|الان|الآن|الحالي|الوقت\s*الحالي|مستمر)$/.test(clean)) {
    return nowYear * 12 + nowMonth;
  }

  const numSlash = clean.match(/^(\d{1,2})[/-](20[0-2]\d)$/);
  if (numSlash) {
    const m = Math.max(1, Math.min(12, Number(numSlash[1])));
    const y = Number(numSlash[2]);
    return y * 12 + m;
  }

  const yearSlash = clean.match(/^(20[0-2]\d)[/-](\d{1,2})$/);
  if (yearSlash) {
    const y = Number(yearSlash[1]);
    const m = Math.max(1, Math.min(12, Number(yearSlash[2])));
    return y * 12 + m;
  }

  const yearMatch = clean.match(/\b(20[0-2]\d)\b/);
  if (yearMatch) {
    const y = Number(yearMatch[1]);
    let m = 6;
    for (const [k, val] of Object.entries(MONTH_MAP)) {
      if (clean.includes(k)) {
        m = val;
        break;
      }
    }
    return y * 12 + m;
  }

  return null;
}

interface ExperienceAnalysis {
  years: number;
  roleCount: number;
  shortTenures: number;
  careerGapMonths: number;
}

// استخراج سنوات الخبرة وتحليل الاستقرار الوظيفي والفجوات الزمنية
function analyzeExperienceDetails(rawText: string, normCv: string): ExperienceAnalysis {
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const nowTotalMonths = nowYear * 12 + nowMonth;

  const expSectionMatch = rawText.match(
    /(?:الخبرات\s*(?:العمليه|العملية|المهنيه|المهنية)?|الخبره\s*(?:العمليه|العملية)?|التاريخ\s*الوظيفي|المسيره\s*المهنيه|work\s*experience|professional\s*experience|employment\s*history|career\s*history|experience)([\s\S]{25,4500}?)(?=(?:التعليم|المؤهلات|الدراسه|التحصيل\s*العلمي|الشهادات|الدورات|المهارات|اللغات|المعرفون|education|academic|qualifications|certifications|training|courses|skills|languages|references)\b|$)/i,
  );
  const targetText = expSectionMatch ? expSectionMatch[1] : rawText;

  const explicitMatches = [
    ...normCv.matchAll(/(?:خبره|experience)\s*(?:عمليه|مهنيه|لا تقل عن|اكثر من|تزيد عن|لمده|of)?\s*(\d{1,2})(?:\.\d)?\s*(?:\+|plus)?\s*(?:سنه|سنوات|اعوام|عام|years?|yrs?)/g),
    ...normCv.matchAll(/(\d{1,2})(?:\.\d)?\s*(?:\+|plus)?\s*(?:سنه|سنوات|اعوام|عام|years?|yrs?)\s*(?:من\s*)?(?:الخبره|خبره|experience)/g),
  ];
  let maxExplicit = 0;
  for (const m of explicitMatches) {
    const val = Number(m[1]);
    if (val > 0 && val <= 25 && val > maxExplicit) maxExplicit = val;
  }

  const datePart = `(?:(?:[a-z\u0621-\u064A]{3,12}\\s+)?20[0-2]\\d|\\d{1,2}[/-]20[0-2]\\d|20[0-2]\\d[/-]\\d{1,2})`;
  const endPart = `(?:${datePart}|present|current|now|till\\s*date|to\\s*date|حتى\\s*الان|حتى\\s*الآن|الان|الآن|الحالي|الوقت\\s*الحالي|مستمر)`;
  const rangeRegex = new RegExp(`(${datePart})\\s*(?:-|–|—|to|الى|إلى|حتى)\\s*(${endPart})`, "gi");

  const intervals: Array<[number, number]> = [];
  for (const m of targetText.matchAll(rangeRegex)) {
    const startM = parseMonthYear(m[1], nowYear, nowMonth);
    const endM = parseMonthYear(m[2], nowYear, nowMonth);
    if (startM && endM && endM >= startM && endM <= nowTotalMonths + 1) {
      const months = Math.max(1, endM - startM + 1);
      if (months <= 180) {
        intervals.push([startM, endM]);
      }
    }
  }

  if (intervals.length > 0) {
    intervals.sort((a, b) => a[0] - b[0]);

    let shortTenures = 0;
    let maxGap = 0;
    for (let i = 0; i < intervals.length; i++) {
      const dur = intervals[i][1] - intervals[i][0] + 1;
      if (dur < 10 && intervals[i][1] < nowTotalMonths - 1) shortTenures++;
      if (i > 0) {
        const gap = intervals[i][0] - intervals[i - 1][1] - 1;
        if (gap > maxGap) maxGap = gap;
      }
    }

    const merged: Array<[number, number]> = [intervals[0]];
    for (let i = 1; i < intervals.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = intervals[i];
      if (curr[0] <= prev[1] + 1) {
        prev[1] = Math.max(prev[1], curr[1]);
      } else {
        merged.push(curr);
      }
    }

    const totalMonths = merged.reduce((sum, [s, e]) => sum + (e - s + 1), 0);
    const calculatedYears = Math.round((totalMonths / 12) * 10) / 10;
    const finalYears =
      maxExplicit > 0 && Math.abs(maxExplicit - calculatedYears) <= 2 ? maxExplicit : calculatedYears;

    return {
      years: finalYears,
      roleCount: intervals.length,
      shortTenures,
      careerGapMonths: maxGap,
    };
  }

  if (maxExplicit > 0) {
    return { years: maxExplicit, roleCount: 1, shortTenures: 0, careerGapMonths: 0 };
  }

  if (expSectionMatch) {
    const years = [...targetText.matchAll(/\b(20[0-2]\d)\b/g)]
      .map((m) => Number(m[1]))
      .filter((y) => y >= 2008 && y <= nowYear);

    if (years.length >= 1) {
      const minYear = Math.min(...years);
      const hasCurrent = /(?:حتى الان|حتى الآن|الان|الحالي|present|current|now)/i.test(targetText);
      const maxYear = hasCurrent ? nowYear : Math.max(...years);
      const span = maxYear - minYear;
      if (span >= 0 && span <= 20) {
        return { years: span === 0 ? 1 : span, roleCount: 1, shortTenures: 0, careerGapMonths: 0 };
      }
    }
  }

  return { years: 0, roleCount: 0, shortTenures: 0, careerGapMonths: 0 };
}

// استخراج المسمى الوظيفي الحالي أو الأخير للمرشح من السيرة الذاتية
function extractCurrentTitle(rawText: string, jobTitle: string): string {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4 && l.length <= 75 && !/@/.test(l) && !/^\+?\d[\d\s-]{6,}$/.test(l));

  const titleKeywords = /(?:أخصائي|اخصائي|مدير|مشرف|محاسب|محلل|مهندس|مسؤول|منسق|مطور|مستشار|رئيس|مدقق|سكرتير|إداري|اداري|specialist|manager|supervisor|accountant|analyst|engineer|officer|coordinator|developer|consultant|head|director|lead|administrator)/i;

  for (const line of lines.slice(0, 25)) {
    if (titleKeywords.test(line) && !/(?:الخبرات|التعليم|المهارات|الملخص|الهدف|experience|education|skills|summary|objective)/i.test(line)) {
      return line.replace(/^[•\-–—*]+\s*/, "").slice(0, 100);
    }
  }

  return termExistsInCv(normalizeText(rawText), jobTitle) ? jobTitle : `متقدم لوظيفة ${jobTitle}`;
}

// استخراج الشهادات المهنية المعتمدة من السيرة
function extractCertifications(normCv: string): string[] {
  const certs = [
    { label: "SHRM", re: /\bshrm(?:-cp|-scp)?\b/i },
    { label: "CIPD", re: /\bcipd\b/i },
    { label: "PMP", re: /\bpmp\b/i },
    { label: "SOCPA (زمالة المحاسبين)", re: /\bsocpa\b|سوكبا/i },
    { label: "CPA", re: /\bcpa\b/i },
    { label: "CMA", re: /\bcma\b/i },
    { label: "CFA", re: /\bcfa\b/i },
    { label: "CIA", re: /\bcia\b/i },
    { label: "Six Sigma", re: /six\s*sigma|ستة\s*سيجما/i },
    { label: "IELTS / TOEFL", re: /\b(?:ielts|toefl)\b/i },
  ];
  return certs.filter((c) => c.re.test(normCv)).map((c) => c.label);
}

// استخراج المؤهل العلمي وتقييمه
function evaluateEducation(normCv: string, requiredEdu: string): { score: number; summary: string; rank: number } {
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
    return { score: found.rank > 0 ? 100 : 75, summary: found.label, rank: found.rank };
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
    return { score: matched ? 100 : 60, summary: found.label, rank: found.rank };
  }

  if (found.rank >= reqRank) return { score: 100, summary: found.label, rank: found.rank };
  if (found.rank === reqRank - 1) return { score: 75, summary: found.label, rank: found.rank };
  return { score: found.rank > 0 ? 45 : 20, summary: found.label, rank: found.rank };
}

export function nationalityMatches(job: Pick<Job, "nationalities">, nationality: string): boolean {
  return job.nationalities.length === 0 || job.nationalities.includes(ALL_NATIONALITIES) || job.nationalities.includes(nationality);
}

export async function analyzeCandidate(job: Job, candidate: Candidate, pdf: ArrayBuffer) {
  const cvText = await extractPdfText(pdf);
  const normCv = normalizeText(cvText);
  const hasReadableText = normCv.length >= 60;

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

  const skillsScore = hasReadableText
    ? Math.round((requiredRatio * 0.75 + descRatio * 0.25) * 100)
    : 0;

  // 2. تحليل سنوات الخبرة والاستقرار الوظيفي
  const expDetails = hasReadableText
    ? analyzeExperienceDetails(cvText, normCv)
    : { years: 0, roleCount: 0, shortTenures: 0, careerGapMonths: 0 };
  const years = expDetails.years;

  let experienceScore = 100;
  if (job.minExperience > 0) {
    experienceScore = years >= job.minExperience
      ? 100
      : Math.max(0, Math.round((years / job.minExperience) * 100));
  }

  // 3. تقييم المؤهل التعليمي
  const eduResult = hasReadableText
    ? evaluateEducation(normCv, job.education)
    : { score: 0, summary: "ملف غير قابل للاستخراج النصي (يتطلب مراجعة يدوية)", rank: 0 };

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
  const currentTitle = hasReadableText ? extractCurrentTitle(cvText, job.title) : `متقدم لوظيفة ${job.title}`;

  // ---------- توليد نقاط قوة ديناميكية ومخصصة لكل مرشح ----------
  const strengths: string[] = [];
  if (hasReadableText) {
    // 1. تقييم المهارات المتطابقة بصياغة متدرجة حسب النسبة
    if (matchedSkills.length > 0) {
      const pct = Math.round((matchedSkills.length / Math.max(1, requiredSkills.length)) * 100);
      if (pct === 100) {
        strengths.push(`تغطية كاملة (100%) لجميع المهارات الفنية والتخصصية المطلوبة: ${matchedSkills.join("، ")}`);
      } else if (pct >= 70) {
        strengths.push(`توافق مهاري مرتفع (${pct}%)؛ يمتلك ${matchedSkills.length} من أصل ${requiredSkills.length} مهارات أساسية (${matchedSkills.join("، ")})`);
      } else {
        strengths.push(`يمتلك قاعدة مهارية في (${matchedSkills.join("، ")}) بنسبة ${pct}% من متطلبات الوظيفة`);
      }
    }

    // 2. تقييم الخبرة العملية والاستقرار الوظيفي
    if (job.minExperience > 0 && years >= job.minExperience) {
      const extra = Math.round((years - job.minExperience) * 10) / 10;
      if (extra >= 3) {
        strengths.push(`خبرة مهنية متعمقة (${years} سنوات) تفوق الحد الأدنى المطلوب بـ ${extra} سنوات، مما يعزز جاهزيته الفورية`);
      } else if (extra > 0) {
        strengths.push(`خبرة عملية (${years} سنوات) تتجاوز الحد الأدنى المشترط للوظيفة (${job.minExperience} سنوات)`);
      } else {
        strengths.push(`يستوفي شرط الخبرة العملية بالكامل (${years} سنوات في سوق العمل)`);
      }
    } else if (job.minExperience === 0 && years > 0) {
      strengths.push(`يمتلك رصيد خبرة عملية سابقة تبلغ ${years} سنوات رغم عدم اشتراط خبرة مسبقة`);
    }

    if (expDetails.roleCount >= 2 && expDetails.shortTenures === 0 && years >= 3) {
      strengths.push(`استقرار وظيفي ملحوظ عبر ${expDetails.roleCount} محطات مهنية دون تنقلات سريعة`);
    }

    // 3. تقييم الصلة بالمسمى ومهام الوصف الوظيفي
    const directTitleMatch = termExistsInCv(normCv, job.title);
    const domainDepthPct = descKeywords.length > 0 ? Math.round((matchedDescKeywords.length / descKeywords.length) * 100) : 0;
    if (directTitleMatch && domainDepthPct >= 45) {
      strengths.push(`خبرة مباشرة في نفس الدور الوظيفي (${job.title}) مع تطابق ${domainDepthPct}% مع مهام الوصف الوظيفي`);
    } else if (directTitleMatch) {
      strengths.push(`مسار مهني مرتبط مباشرة بمسمى الوظيفة (${job.title})`);
    } else if (domainDepthPct >= 50) {
      strengths.push(`خلفية عملية وثيقة الصلة بمهام الوظيفة (تطابق ${domainDepthPct}% مع مصطلحات الوصف الوظيفي)`);
    }

    // 4. تقييم المؤهل الأكاديمي والشهادات
    if (eduResult.rank >= 3) {
      strengths.push(`تأهيل أكاديمي متقدم (${eduResult.summary}) يدعم الجوانب التحليلية والقيادية للدور`);
    } else if (eduResult.score >= 100 && eduResult.rank > 0) {
      strengths.push(`مؤهل علمي (${eduResult.summary}) متوافق مع اشتراطات الوظيفة`);
    }

    const certs = extractCertifications(normCv);
    if (certs.length > 0) {
      strengths.push(`حاصل على شهادات مهنية متخصصة: ${certs.join("، ")}`);
    }

    // 5. البرامج والأنظمة التقنية المذكورة فعلياً في سيرة المرشح
    const allTools = ["Excel", "SAP", "ERP", "Oracle", "Power BI", "SQL", "Python", "Odoo", "CRM", "قوى", "مدد", "GOSI"];
    const foundTools = allTools.filter((t) => termExistsInCv(normCv, t));
    if (foundTools.length > 0) {
      strengths.push(`خبرة في استخدام الأنظمة والبرامج المهنية: ${foundTools.join("، ")}`);
    }

    if (strengths.length === 0) {
      strengths.push(`السيرة الذاتية منظمة ومقروءة آلياً، لكنها تفتقر للمهارات التخصصية المطلوبة لهذا الدور`);
    }
  }

  // ---------- استخراج أبرز نقاط الضعف والفجوات لدى المرشح ----------
  const redFlags: string[] = [];
  if (!hasReadableText) {
    redFlags.push("تعذر استخراج نص واضح من ملف السيرة الذاتية (قد يكون محفوظاً كصورة أو بخط عربي مشفر الترميز)؛ يُنصح بمراجعة الملف يدوياً");
  } else {
    if (missingSkills.length > 0) {
      const missingPct = Math.round((missingSkills.length / Math.max(1, requiredSkills.length)) * 100);
      redFlags.push(
        `فجوة مهارية بنسبة ${missingPct}%: لم يُذكر في السيرة خبرة في (${missingSkills.join("، ")})`,
      );
    }

    if (years < job.minExperience) {
      const deficit = Math.round((job.minExperience - years) * 10) / 10;
      redFlags.push(
        years === 0
          ? `لم يتم رصد تواريخ خبرة عملية واضحة في السيرة، بينما تشترط الوظيفة خبرة لا تقل عن ${job.minExperience} سنوات`
          : `نقص في سنوات الخبرة بمقدار ${deficit} سنوات (الخبرة المرصودة ${years} سنوات مقابل ${job.minExperience} سنوات مطلوبة)`,
      );
    }

    if (job.education && eduResult.score < 100) {
      redFlags.push(
        `المؤهل العلمي المرصود (${eduResult.summary}) أقل من المؤهل المطلوب للوظيفة (${job.education})`,
      );
    }

    if (!termExistsInCv(normCv, job.title) && matchedDescKeywords.length < Math.ceil(descKeywords.length * 0.35)) {
      redFlags.push(`اختلاف نسبي في الخلفية الوظيفية؛ المسار السابق للمرشح (${currentTitle}) يبتعد جزئياً عن مهام (${job.title})`);
    }

    if (expDetails.shortTenures >= 2) {
      redFlags.push(`ملاحظة استقرار وظيفي: تكرر الانتقال بين الوظائف بمدد قصيرة (أقل من 10 أشهر في ${expDetails.shortTenures} محطات)`);
    }

    if (expDetails.careerGapMonths >= 12) {
      redFlags.push(`وجود فجوة انقطاع زمني بين الوظائف تبلغ نحو ${Math.round(expDetails.careerGapMonths / 12)} سنة`);
    }

    if (normCv.length < 300) {
      redFlags.push("محتوى السيرة الذاتية مختصر جداً ويفتقر لتفصيل المهام والمسؤوليات السابقة");
    }
  }

  const summary = hasReadableText
    ? `${verdict} (نسبة التطابق الكلية: ${matchScore}%). تطابقت ${matchedSkills.length} من ${requiredSkills.length} مهارات مطلوبة، مع خبرة عملية مستخرجة تبلغ ${years} سنوات ومؤهل (${eduResult.summary}). أبرز نقاط القوة: ${strengths[0] ?? "لا توجد نقاط بارزة"} | أبرز نقاط الضعف: ${redFlags[0] ?? "لا توجد فجوات جوهرية"}.`
    : `⚠️ تعذر قراءة نص السيرة الذاتية تلقائياً لأن ملف PDF محفوظ كصورة أو بخط مشفر الترميز. يُرجى تحميل الملف ومراجعته يدوياً.`;

  const extractedSkills = [...new Set([...matchedSkills, ...matchedDescKeywords])].slice(0, 25);

  const interviewQuestions: InterviewQuestion[] = missingSkills.slice(0, 4).map((skill) => ({
    question: `لم يظهر في سيرتك الذاتية ذكر واضح لمهارة (${skill})، هل لديك خبرة عملية فيها؟`,
    purpose: `التحقق من إلمام المرشح بمهارة ${skill} المطلوبة للوظيفة`,
  }));

  return {
    matchScore,
    scoreBreakdown: breakdown,
    meetsKnockout,
    knockoutReasons,
    yearsExperience: years > 0 ? years : null,
    currentTitle,
    educationSummary: eduResult.summary,
    extractedSkills,
    matchedSkills,
    missingSkills,
    summary,
    strengths: strengths.slice(0, 8),
    redFlags: redFlags.slice(0, 8),
    interviewQuestions,
  };
}
