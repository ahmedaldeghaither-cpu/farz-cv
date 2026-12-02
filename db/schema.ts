import { pgTable, text, timestamp, integer, uuid, jsonb, boolean, real, index } from "drizzle-orm/pg-core";
import type { ScoreBreakdown, Weights, InterviewQuestion } from "../shared/constants.js";

/** A tenant: each customer company has its own isolated jobs and candidates. */
export const companies = pgTable("companies", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Links a Netlify Identity user to exactly one company. */
export const members = pgTable(
  "members",
  {
    userId: text("user_id").primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text().notNull(),
    name: text(),
    role: text().notNull().default("member"), // owner | member
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("members_company_idx").on(t.companyId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text().notNull(),
    description: text().notNull(),
    skills: jsonb().$type<string[]>().notNull().default([]),
    minExperience: integer("min_experience").notNull().default(0),
    education: text().notNull().default(""),
    nationalities: jsonb().$type<string[]>().notNull().default(["ALL"]),
    nationalityMode: text("nationality_mode").notNull().default("preferred"), // strict | preferred
    weights: jsonb().$type<Weights>().notNull(),
    isOpen: boolean("is_open").notNull().default(true),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("jobs_company_idx").on(t.companyId)],
);

export const candidates = pgTable(
  "candidates",
  {
    id: uuid().primaryKey().defaultRandom(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    email: text().notNull(),
    phone: text().notNull(),
    nationality: text().notNull(),
    cvKey: text("cv_key").notNull(),
    cvFilename: text("cv_filename").notNull(),
    cvSize: integer("cv_size").notNull(),
    status: text().notNull().default("new"), // new | shortlisted | interview | rejected
    notes: text().notNull().default(""),

    analysisStatus: text("analysis_status").notNull().default("pending"), // pending | processing | done | failed
    analysisToken: text("analysis_token"),
    analysisError: text("analysis_error"),
    analyzedAt: timestamp("analyzed_at", { withTimezone: true }),

    matchScore: integer("match_score"),
    scoreBreakdown: jsonb("score_breakdown").$type<ScoreBreakdown>(),
    meetsKnockout: boolean("meets_knockout").notNull().default(true),
    knockoutReasons: jsonb("knockout_reasons").$type<string[]>().notNull().default([]),
    extractedSkills: jsonb("extracted_skills").$type<string[]>().notNull().default([]),
    matchedSkills: jsonb("matched_skills").$type<string[]>().notNull().default([]),
    missingSkills: jsonb("missing_skills").$type<string[]>().notNull().default([]),
    yearsExperience: real("years_experience"),
    educationSummary: text("education_summary"),
    currentTitle: text("current_title"),
    summary: text(),
    strengths: jsonb().$type<string[]>().notNull().default([]),
    redFlags: jsonb("red_flags").$type<string[]>().notNull().default([]),
    interviewQuestions: jsonb("interview_questions").$type<InterviewQuestion[]>().notNull().default([]),

    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("candidates_job_idx").on(t.jobId), index("candidates_company_idx").on(t.companyId)],
);

export type Company = typeof companies.$inferSelect;
export type Member = typeof members.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Candidate = typeof candidates.$inferSelect;
