CREATE TYPE "study_mode" AS ENUM ('CHINH_QUY', 'TAI_CHUC', 'LIEN_THONG', 'TU_XA', 'KHAC');

CREATE TABLE "researcher_education" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE,
  "institution_id" uuid NOT NULL REFERENCES "institutions" ("id") ON DELETE RESTRICT,
  "start_month" integer NOT NULL CHECK ("start_month" BETWEEN 1 AND 12),
  "start_year" integer NOT NULL CHECK ("start_year" BETWEEN 1 AND 9999),
  "end_month" integer CHECK ("end_month" BETWEEN 1 AND 12),
  "end_year" integer CHECK ("end_year" BETWEEN 1 AND 9999),
  "is_current" boolean NOT NULL DEFAULT false,
  "field_of_study" varchar(255),
  "degree_level" "academic_degree" NOT NULL CHECK ("degree_level" <> 'NONE'),
  "study_mode" "study_mode" NOT NULL,
  "country_code" varchar(2) CHECK ("country_code" ~ '^[A-Z]{2}$'),
  "city_code" varchar(255),
  CONSTRAINT "researcher_education_period_check" CHECK (
    ("is_current" AND "end_year" IS NULL AND "end_month" IS NULL)
    OR (NOT "is_current" AND "end_year" IS NOT NULL AND "end_month" IS NOT NULL
      AND ("end_year", "end_month") >= ("start_year", "start_month"))
  ),
  CONSTRAINT "researcher_education_city_check" CHECK ("city_code" IS NULL OR "country_code" IS NOT NULL)
);

CREATE INDEX "idx_researcher_education_user" ON "researcher_education" ("user_id");
CREATE INDEX "idx_researcher_education_institution" ON "researcher_education" ("institution_id");
