CREATE TABLE "candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"job_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"nationality" text NOT NULL,
	"cv_key" text NOT NULL,
	"cv_filename" text NOT NULL,
	"cv_size" integer NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"analysis_status" text DEFAULT 'pending' NOT NULL,
	"analysis_token" text,
	"analysis_error" text,
	"analyzed_at" timestamp with time zone,
	"match_score" integer,
	"score_breakdown" jsonb,
	"meets_knockout" boolean DEFAULT true NOT NULL,
	"knockout_reasons" jsonb DEFAULT '[]' NOT NULL,
	"extracted_skills" jsonb DEFAULT '[]' NOT NULL,
	"matched_skills" jsonb DEFAULT '[]' NOT NULL,
	"missing_skills" jsonb DEFAULT '[]' NOT NULL,
	"years_experience" real,
	"education_summary" text,
	"current_title" text,
	"summary" text,
	"strengths" jsonb DEFAULT '[]' NOT NULL,
	"red_flags" jsonb DEFAULT '[]' NOT NULL,
	"interview_questions" jsonb DEFAULT '[]' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"invite_code" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"skills" jsonb DEFAULT '[]' NOT NULL,
	"min_experience" integer DEFAULT 0 NOT NULL,
	"education" text DEFAULT '' NOT NULL,
	"nationalities" jsonb DEFAULT '["ALL"]' NOT NULL,
	"nationality_mode" text DEFAULT 'preferred' NOT NULL,
	"weights" jsonb NOT NULL,
	"is_open" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"user_id" text PRIMARY KEY,
	"company_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "candidates_job_idx" ON "candidates" ("job_id");--> statement-breakpoint
CREATE INDEX "candidates_company_idx" ON "candidates" ("company_id");--> statement-breakpoint
CREATE INDEX "jobs_company_idx" ON "jobs" ("company_id");--> statement-breakpoint
CREATE INDEX "members_company_idx" ON "members" ("company_id");--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_job_id_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_company_id_companies_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_company_id_companies_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;