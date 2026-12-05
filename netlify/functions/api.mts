import type { Config, Context } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { and, desc, eq, sql } from "drizzle-orm";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { db } from "../../db/index.js";
import { candidates, companies, jobs, members, type Job } from "../../db/schema.js";
import {
  ALL_NATIONALITIES,
  CANDIDATE_STATUSES,
  MAX_CV_BYTES,
  NATIONALITIES,
  type Weights,
} from "../../shared/constants.js";
import { analyzeCandidate, nationalityMatches } from "../lib/analyze.js";
import { cvStore } from "../lib/storage.js";

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAT_CODES = new Set<string>(NATIONALITIES.map((n) => n.code));
const STATUS_VALUES = new Set<string>(CANDIDATE_STATUSES.map((s) => s.value));

function assertUuid(id: string | undefined): string {
  if (!id || !UUID_RE.test(id)) throw new HttpError(404, "غير موجود");
  return id;
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, "بيانات الطلب غير صالحة");
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const inviteCode = () => randomBytes(4).toString("hex").toUpperCase();

const MASTER_LICENSE_SECRET = process.env.FARZ_MASTER_SECRET || "FARZ-OWNER-SECRET-2026";

function computeCompanyLicenseKey(companyName: string): string {
  const cleanName = companyName.trim().toLowerCase().replace(/\s+/g, " ");
  const hash = createHmac("sha256", MASTER_LICENSE_SECRET)
    .update(cleanName)
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();
  return `FARZ-${hash}`;
}

function parseStaffHeader(req: Request): { staffId: string; code: string } | null {
  const token = req.headers.get("x-staff-token");
  if (!token) return null;
  const idx = token.indexOf(":");
  if (idx <= 0) return null;
  const staffId = token.slice(0, idx).trim();
  const code = token.slice(idx + 1).trim().toUpperCase();
  if (!staffId.startsWith("staff_") || !code) return null;
  return { staffId, code };
}

async function resolveIdentityUser(req: Request) {
  try {
    const user = await getUser();
    if (user) return user;
  } catch {
    // fallback to Bearer header check
  }

  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) {
      const origin = new URL(req.url).origin;
      const res = await fetch(`${origin}/.netlify/identity/user`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        return {
          id: data.id,
          email: data.email,
          name: data.user_metadata?.full_name || data.email,
        };
      }
    }
  }
  return null;
}

async function requireMember(req: Request) {
  const staffAuth = parseStaffHeader(req);
  if (staffAuth) {
    const [row] = await db
      .select({ member: members, company: companies })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(and(eq(members.userId, staffAuth.staffId), eq(companies.inviteCode, staffAuth.code)))
      .limit(1);

    if (!row) {
      throw new HttpError(401, "تم إيقاف صلاحية دخولك أو تغيير رمز الدعوة من قبل مدير الموارد البشرية");
    }
    return {
      user: {
        id: row.member.userId,
        email: row.member.email,
        name: row.member.name || "أخصائي توظيف",
      },
      member: row.member,
    };
  }

  const user = await resolveIdentityUser(req);
  if (!user) throw new HttpError(401, "يجب تسجيل الدخول");
  const [member] = await db.select().from(members).where(eq(members.userId, user.id)).limit(1);
  if (!member) throw new HttpError(403, "لا توجد شركة مرتبطة بهذا الحساب");
  return { user, member };
}

function assertOwner(member: { role: string }) {
  if (member.role !== "owner") {
    throw new HttpError(403, "عذراً، هذا الإجراء متاح لمدير الموارد البشرية (المالك) فقط");
  }
}

async function loadJob(companyId: string, jobId: string) {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, assertUuid(jobId)), eq(jobs.companyId, companyId)))
    .limit(1);
  if (!job) throw new HttpError(404, "الوظيفة غير موجودة");
  return job;
}

async function loadCandidate(companyId: string, candidateId: string) {
  const [c] = await db
    .select()
    .from(candidates)
    .where(and(eq(candidates.id, assertUuid(candidateId)), eq(candidates.companyId, companyId)))
    .limit(1);
  if (!c) throw new HttpError(404, "المتقدم غير موجود");
  return c;
}

function parseJobInput(body: Record<string, unknown>, partial = false) {
  const out: Partial<Job> = {};

  if (!partial || "title" in body) {
    const title = str(body.title, 160);
    if (!title) throw new HttpError(422, "المسمى الوظيفي مطلوب");
    out.title = title;
  }
  if (!partial || "description" in body) {
    const description = str(body.description, 8000);
    if (description.length < 20) throw new HttpError(422, "الوصف الوظيفي قصير جداً (20 حرفاً على الأقل)");
    out.description = description;
  }
  if (!partial || "skills" in body) {
    const skills = Array.isArray(body.skills) ? body.skills : [];
    const clean = [...new Set(skills.map((s) => str(s, 60)).filter(Boolean))].slice(0, 40);
    if (clean.length === 0) throw new HttpError(422, "أضف مهارة مطلوبة واحدة على الأقل");
    out.skills = clean;
  }
  if (!partial || "minExperience" in body) {
    const n = Number(body.minExperience ?? 0);
    if (!Number.isFinite(n) || n < 0 || n > 50) throw new HttpError(422, "سنوات الخبرة غير صالحة");
    out.minExperience = Math.round(n);
  }
  if (!partial || "education" in body) {
    out.education = str(body.education, 300);
  }
  if (!partial || "nationalities" in body) {
    const list = Array.isArray(body.nationalities) ? body.nationalities.map((x) => String(x)) : [];
    const clean = list.includes(ALL_NATIONALITIES)
      ? [ALL_NATIONALITIES]
      : [...new Set(list.filter((c) => NAT_CODES.has(c)))];
    out.nationalities = clean.length ? clean : [ALL_NATIONALITIES];
  }
  if (!partial || "nationalityMode" in body) {
    out.nationalityMode = body.nationalityMode === "strict" ? "strict" : "preferred";
  }
  if (!partial || "weights" in body) {
    const w = (body.weights ?? {}) as Record<string, unknown>;
    const weights: Weights = {
      skills: Math.round(Number(w.skills) || 0),
      experience: Math.round(Number(w.experience) || 0),
      education: Math.round(Number(w.education) || 0),
      nationality: Math.round(Number(w.nationality) || 0),
    };
    const values = Object.values(weights);
    if (values.some((v) => v < 0 || v > 100)) throw new HttpError(422, "الأوزان يجب أن تكون بين 0 و 100");
    if (values.reduce((a, b) => a + b, 0) !== 100) throw new HttpError(422, "مجموع أوزان التقييم يجب أن يساوي 100%");
    out.weights = weights;
  }
  if ("isOpen" in body) out.isOpen = Boolean(body.isOpen);
  return out;
}

async function triggerAnalysis(_req: Request, candidateId: string) {
  const [candidate] = await db.select().from(candidates).where(eq(candidates.id, candidateId)).limit(1);
  if (!candidate) return;

  await db
    .update(candidates)
    .set({ analysisStatus: "processing", analysisError: null, updatedAt: new Date() })
    .where(eq(candidates.id, candidateId));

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
      .where(eq(candidates.id, candidateId));
  } catch (err) {
    console.error("analyze: failed", candidateId, err);
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(candidates)
      .set({
        analysisStatus: "failed",
        analysisToken: null,
        analysisError: message.slice(0, 500),
        updatedAt: new Date(),
      })
      .where(eq(candidates.id, candidateId));
  }
}

const publicCandidate = <T extends { analysisToken?: string | null; cvKey?: string }>(c: T) => {
  const { analysisToken: _t, cvKey: _k, ...rest } = c;
  return rest;
};

// ---------- route handlers ----------

async function generateLicense(req: Request) {
  const body = await readJson(req);
  const masterPassword = str(body.masterPassword, 120);
  const companyName = str(body.companyName, 120);

  if (masterPassword !== MASTER_LICENSE_SECRET) {
    throw new HttpError(401, "كلمة مرور مالك المنصة غير صحيحة");
  }
  if (companyName.length < 2) {
    throw new HttpError(422, "يرجى إدخال اسم الشركة المشترية");
  }

  return json({
    companyName,
    licenseKey: computeCompanyLicenseKey(companyName),
  });
}

async function staffLogin(req: Request) {
  const body = await readJson(req);
  const name = str(body.name, 120);
  const code = str(body.inviteCode, 30).toUpperCase();

  if (name.length < 2) throw new HttpError(422, "يرجى إدخال اسم أخصائي التوظيف الكامل");
  if (!code) throw new HttpError(422, "يرجى إدخال رمز الدعوة");

  const [company] = await db.select().from(companies).where(eq(companies.inviteCode, code)).limit(1);
  if (!company) throw new HttpError(404, "رمز الدعوة غير صحيح أو تم إيقافه من قبل مدير الموارد البشرية");

  const existingMembers = await db
    .select()
    .from(members)
    .where(and(eq(members.companyId, company.id), eq(members.role, "member")));

  const matchedExisting = existingMembers.find(
    (m) => m.userId.startsWith("staff_") && (m.name || "").trim().toLowerCase() === name.toLowerCase(),
  );

  let staffUserId = matchedExisting?.userId;
  if (!staffUserId) {
    staffUserId = `staff_${randomUUID()}`;
    await db.insert(members).values({
      userId: staffUserId,
      companyId: company.id,
      email: "دخول برمز الدعوة",
      name,
      role: "member",
    });
  }

  return json({
    staffToken: `${staffUserId}:${company.inviteCode}`,
    company,
    name,
  });
}

async function getMe(req: Request) {
  const staffAuth = parseStaffHeader(req);
  if (staffAuth) {
    const [row] = await db
      .select({ member: members, company: companies })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(and(eq(members.userId, staffAuth.staffId), eq(companies.inviteCode, staffAuth.code)))
      .limit(1);

    if (!row) throw new HttpError(401, "تم إلغاء صلاحية الدخول من قبل المدير");
    return json({
      user: {
        id: row.member.userId,
        email: row.member.email,
        name: row.member.name || "أخصائي توظيف",
      },
      member: row.member,
      company: {
        id: row.company.id,
        name: row.company.name,
        inviteCode: row.member.role === "owner" ? row.company.inviteCode : "",
      },
    });
  }

  const user = await resolveIdentityUser(req);
  if (!user) throw new HttpError(401, "يجب تسجيل الدخول");
  const [row] = await db
    .select({ member: members, company: companies })
    .from(members)
    .innerJoin(companies, eq(companies.id, members.companyId))
    .where(eq(members.userId, user.id))
    .limit(1);
  return json({
    user: { id: user.id, email: user.email, name: user.name },
    member: row?.member ?? null,
    company: row?.company ?? null,
  });
}

async function onboarding(req: Request) {
  const user = await resolveIdentityUser(req);
  if (!user) throw new HttpError(401, "يجب تسجيل الدخول");
  const [existing] = await db.select().from(members).where(eq(members.userId, user.id)).limit(1);
  if (existing) throw new HttpError(409, "حسابك مرتبط بشركة بالفعل");

  const body = await readJson(req);
  const name = str(body.name, 120) || user.name || null;
  const email = user.email ?? "";

  const code = str(body.inviteCode, 20).toUpperCase();
  if (code) {
    const [company] = await db.select().from(companies).where(eq(companies.inviteCode, code)).limit(1);
    if (!company) throw new HttpError(404, "رمز الدعوة غير صحيح");
    await db.insert(members).values({ userId: user.id, companyId: company.id, email, name, role: "member" });
    return json({ company }, 201);
  }

  const companyName = str(body.companyName, 120);
  const licenseKey = str(body.licenseKey, 40).toUpperCase();

  if (companyName.length < 2) throw new HttpError(422, "اسم الشركة مطلوب");
  if (!licenseKey) throw new HttpError(422, "مفتاح الترخيص مطلوب لتفعيل حساب الشركة");

  const expectedKey = computeCompanyLicenseKey(companyName);
  if (licenseKey !== expectedKey) {
    throw new HttpError(403, "مفتاح الترخيص غير صحيح أو غير مطابق لاسم الشركة. تواصل مع إدارة فرز للحصول على الترخيص.");
  }

  const [company] = await db.insert(companies).values({ name: companyName, inviteCode: inviteCode() }).returning();
  await db.insert(members).values({ userId: user.id, companyId: company.id, email, name, role: "owner" });
  return json({ company }, 201);
}

async function getCompany(req: Request) {
  const { member } = await requireMember(req);
  assertOwner(member);
  const [company] = await db.select().from(companies).where(eq(companies.id, member.companyId)).limit(1);
  const team = await db
    .select({
      userId: members.userId,
      email: members.email,
      name: members.name,
      role: members.role,
      createdAt: members.createdAt,
    })
    .from(members)
    .where(eq(members.companyId, member.companyId))
    .orderBy(members.createdAt);
  return json({ company, members: team, role: member.role });
}

async function updateCompany(req: Request) {
  const { member } = await requireMember(req);
  assertOwner(member);
  const body = await readJson(req);
  const patch: { name?: string; inviteCode?: string } = {};

  if ("name" in body) {
    const name = str(body.name, 120);
    if (name.length < 2) throw new HttpError(422, "اسم الشركة مطلوب");
    patch.name = name;
  }

  if (body.regenerateInvite) {
    patch.inviteCode = inviteCode();
    await db
      .delete(members)
      .where(and(eq(members.companyId, member.companyId), eq(members.role, "member")));
  }

  if (Object.keys(patch).length === 0) {
    const [current] = await db.select().from(companies).where(eq(companies.id, member.companyId)).limit(1);
    return json({ company: current });
  }

  const [company] = await db.update(companies).set(patch).where(eq(companies.id, member.companyId)).returning();
  return json({ company });
}

async function removeMember(req: Request, targetUserId: string) {
  const { member } = await requireMember(req);
  assertOwner(member);
  if (!targetUserId || targetUserId === member.userId) {
    throw new HttpError(422, "لا يمكن حذف حساب مدير الموارد البشرية");
  }

  const [target] = await db
    .select()
    .from(members)
    .where(and(eq(members.companyId, member.companyId), eq(members.userId, targetUserId)))
    .limit(1);

  if (!target) throw new HttpError(404, "الموظف غير موجود");
  if (target.role === "owner") throw new HttpError(403, "لا يمكن حذف مالك الحساب");

  await db
    .delete(members)
    .where(and(eq(members.companyId, member.companyId), eq(members.userId, targetUserId)));

  return json({ ok: true });
}

async function listJobs(req: Request) {
  const { member } = await requireMember(req);
  const rows = await db
    .select({
      job: jobs,
      total: sql<number>`count(${candidates.id})::int`,
      fresh: sql<number>`count(${candidates.id}) filter (where ${candidates.status} = 'new')::int`,
      topScore: sql<number | null>`max(${candidates.matchScore})`,
    })
    .from(jobs)
    .leftJoin(candidates, eq(candidates.jobId, jobs.id))
    .where(eq(jobs.companyId, member.companyId))
    .groupBy(jobs.id)
    .orderBy(desc(jobs.createdAt));
  return json({
    jobs: rows.map((r) => ({ ...r.job, stats: { total: r.total, fresh: r.fresh, topScore: r.topScore } })),
  });
}

async function createJob(req: Request) {
  const { user, member } = await requireMember(req);
  const input = parseJobInput(await readJson(req));
  const [job] = await db
    .insert(jobs)
    .values({ ...(input as Required<typeof input>), companyId: member.companyId, createdBy: user.id })
    .returning();
  return json({ job }, 201);
}

async function getJob(req: Request, id: string) {
  const { member } = await requireMember(req);
  return json({ job: await loadJob(member.companyId, id) });
}

async function updateJob(req: Request, id: string) {
  const { member } = await requireMember(req);
  await loadJob(member.companyId, id);
  const input = parseJobInput(await readJson(req), true);
  const [job] = await db
    .update(jobs)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(jobs.id, id), eq(jobs.companyId, member.companyId)))
    .returning();
  return json({ job });
}

async function deleteJob(req: Request, id: string) {
  const { member } = await requireMember(req);
  assertOwner(member);
  await loadJob(member.companyId, id);
  const keys = await db.select({ key: candidates.cvKey }).from(candidates).where(eq(candidates.jobId, id));
  await db.delete(jobs).where(and(eq(jobs.id, id), eq(jobs.companyId, member.companyId)));
  const store = cvStore();
  await Promise.allSettled(keys.map((k) => store.delete(k.key)));
  return json({ ok: true });
}

async function listCandidates(req: Request, jobId: string) {
  const { member } = await requireMember(req);
  await loadJob(member.companyId, jobId);
  const rows = await db
    .select()
    .from(candidates)
    .where(and(eq(candidates.jobId, jobId), eq(candidates.companyId, member.companyId)))
    .orderBy(sql`${candidates.matchScore} desc nulls last`, desc(candidates.createdAt));
  return json({ candidates: rows.map(publicCandidate) });
}

async function getCandidate(req: Request, id: string) {
  const { member } = await requireMember(req);
  return json({ candidate: publicCandidate(await loadCandidate(member.companyId, id)) });
}

async function updateCandidate(req: Request, id: string) {
  const { member } = await requireMember(req);
  await loadCandidate(member.companyId, id);
  const body = await readJson(req);
  const patch: { status?: string; notes?: string; updatedAt: Date } = { updatedAt: new Date() };
  if ("status" in body) {
    const nextStatus = String(body.status);
    if (!STATUS_VALUES.has(nextStatus)) throw new HttpError(422, "حالة غير صالحة");
    if (nextStatus === "rejected") assertOwner(member);
    patch.status = nextStatus;
  }
  if ("notes" in body) {
    const nextNotes = str(body.notes, 4000);
    if (
      nextNotes.includes("[قرار: مقبول]") ||
      nextNotes.includes("[قرار: مرفوض]") ||
      nextNotes.includes("تم إشعار المرشح بالقبول") ||
      nextNotes.includes("تم إشعار المرشح بعدم القبول")
    ) {
      assertOwner(member);
    }
    patch.notes = nextNotes;
  }
  const [candidate] = await db
    .update(candidates)
    .set(patch)
    .where(and(eq(candidates.id, id), eq(candidates.companyId, member.companyId)))
    .returning();
  return json({ candidate: publicCandidate(candidate) });
}

async function deleteCandidate(req: Request, id: string) {
  const { member } = await requireMember(req);
  assertOwner(member);
  const c = await loadCandidate(member.companyId, id);
  await db.delete(candidates).where(eq(candidates.id, c.id));
  await cvStore().delete(c.cvKey).catch(() => {});
  return json({ ok: true });
}

async function downloadCv(req: Request, id: string) {
  const { member } = await requireMember(req);
  const c = await loadCandidate(member.companyId, id);
  const data = await cvStore().get(c.cvKey, { type: "arrayBuffer" });
  if (!data) throw new HttpError(404, "الملف غير موجود");
  const safeName = encodeURIComponent(c.cvFilename || "cv.pdf");
  return new Response(data, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="cv.pdf"; filename*=UTF-8''${safeName}`,
      "cache-control": "private, no-store",
    },
  });
}

async function reanalyze(req: Request, id: string) {
  const { member } = await requireMember(req);
  const c = await loadCandidate(member.companyId, id);
  await triggerAnalysis(req, c.id);
  return json({ ok: true }, 202);
}

// ---------- public (no login) ----------

async function getPublicJob(id: string) {
  const [row] = await db
    .select({ job: jobs, companyName: companies.name })
    .from(jobs)
    .innerJoin(companies, eq(companies.id, jobs.companyId))
    .where(eq(jobs.id, assertUuid(id)))
    .limit(1);
  if (!row) throw new HttpError(404, "الوظيفة غير موجودة");
  const { job } = row;
  return json({
    job: {
      id: job.id,
      title: job.title,
      description: job.description,
      skills: job.skills,
      minExperience: job.minExperience,
      education: job.education,
      isOpen: job.isOpen,
      companyName: row.companyName,
      createdAt: job.createdAt,
    },
  });
}

async function apply(req: Request, id: string) {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, assertUuid(id))).limit(1);
  if (!job) throw new HttpError(404, "الوظيفة غير موجودة");
  if (!job.isOpen) throw new HttpError(410, "عذراً، تم إغلاق التقديم على هذه الوظيفة");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "تعذر قراءة بيانات النموذج");
  }

  if (str(form.get("website"), 200)) return json({ ok: true }, 201);

  const fullName = str(form.get("fullName"), 120);
  const email = str(form.get("email"), 160).toLowerCase();
  const phone = str(form.get("phone"), 30);
  const nationality = str(form.get("nationality"), 10);
  const file = form.get("cv");

  if (fullName.length < 3) throw new HttpError(422, "الاسم الكامل مطلوب");
  if (!EMAIL_RE.test(email)) throw new HttpError(422, "البريد الإلكتروني غير صالح");
  if (!/^[+\d][\d\s-]{6,}$/.test(phone)) throw new HttpError(422, "رقم الجوال غير صالح");
  if (!NAT_CODES.has(nationality)) throw new HttpError(422, "يرجى اختيار الجنسية");
  if (!(file instanceof File) || file.size === 0) throw new HttpError(422, "يرجى إرفاق السيرة الذاتية");
  if (file.size > MAX_CV_BYTES) throw new HttpError(413, "حجم الملف أكبر من 4 ميجابايت");

  const data = await file.arrayBuffer();
  const header = new TextDecoder().decode(new Uint8Array(data.slice(0, 5)));
  if (header !== "%PDF-") throw new HttpError(422, "يجب أن يكون الملف بصيغة PDF");

  const [dup] = await db
    .select({ id: candidates.id })
    .from(candidates)
    .where(and(eq(candidates.jobId, job.id), eq(candidates.email, email)))
    .limit(1);
  if (dup) throw new HttpError(409, "لقد تقدمت لهذه الوظيفة مسبقاً بنفس البريد الإلكتروني");

  const candidateId = randomUUID();
  const cvKey = `${job.companyId}/${job.id}/${candidateId}.pdf`;
  await cvStore().set(cvKey, data, { metadata: { filename: file.name, jobId: job.id } });

  const natOk = nationalityMatches(job, nationality);
  const strictFail = job.nationalityMode === "strict" && !natOk;

  await db.insert(candidates).values({
    id: candidateId,
    jobId: job.id,
    companyId: job.companyId,
    fullName,
    email,
    phone,
    nationality,
    cvKey,
    cvFilename: (file.name || "cv.pdf").slice(0, 200),
    cvSize: file.size,
    meetsKnockout: !strictFail,
    knockoutReasons: strictFail ? ["الجنسية خارج الجنسيات المطلوبة كشرط إقصائي"] : [],
  });

  await triggerAnalysis(req, candidateId);
  return json({ ok: true }, 201);
}

// ---------- router ----------

export default async (req: Request, _context: Context) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const m = req.method;
  const [a, b, c] = parts;

  try {
    if (a === "license" && b === "generate" && m === "POST") return await generateLicense(req);
    if (a === "staff-login" && !b && m === "POST") return await staffLogin(req);
    if (a === "me" && !b && m === "GET") return await getMe(req);
    if (a === "onboarding" && !b && m === "POST") return await onboarding(req);

    if (a === "company") {
      if (!b) {
        if (m === "GET") return await getCompany(req);
        if (m === "PATCH") return await updateCompany(req);
      }
      if (b === "members" && c && m === "DELETE") {
        return await removeMember(req, decodeURIComponent(c));
      }
    }

    if (a === "jobs") {
      if (!b && m === "GET") return await listJobs(req);
      if (!b && m === "POST") return await createJob(req);
      if (b && !c) {
        if (m === "GET") return await getJob(req, b);
        if (m === "PATCH") return await updateJob(req, b);
        if (m === "DELETE") return await deleteJob(req, b);
      }
      if (b && c === "candidates" && m === "GET") return await listCandidates(req, b);
    }

    if (a === "candidates" && b) {
      if (!c) {
        if (m === "GET") return await getCandidate(req, b);
        if (m === "PATCH") return await updateCandidate(req, b);
        if (m === "DELETE") return await deleteCandidate(req, b);
      }
      if (c === "cv" && m === "GET") return await downloadCv(req, b);
      if (c === "reanalyze" && m === "POST") return await reanalyze(req, b);
    }

    if (a === "public" && b === "jobs" && c) {
      if (parts.length === 3 && m === "GET") return await getPublicJob(c);
      if (parts[3] === "apply" && parts.length === 4 && m === "POST") return await apply(req, c);
    }

    return json({ error: "المسار غير موجود" }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error("API error", m, url.pathname, err);
    return json({ error: "حدث خطأ غير متوقع، حاول مرة أخرى" }, 500);
  }
};

export const config: Config = {
  path: "/api/*",
};
