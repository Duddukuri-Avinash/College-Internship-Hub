# InternHub

InternHub is a college internship ecosystem for R.V.R & J.C College of Engineering. The full application runs on Next.js, React, TypeScript, Tailwind CSS, and shadcn/ui. Next.js route handlers provide the API, authentication, file handling, and integrations; they access the existing SQL Server database directly.

## Local setup

1. Install Node.js 22.13 or newer and Microsoft SQL Server. For Windows Integrated Authentication, install Microsoft ODBC Driver 17 or 18 and run the Next.js server under an authorized Windows account. SQL Authentication uses the standard JavaScript SQL Server driver and does not require the ODBC driver.
2. Install JavaScript dependencies:

   ```powershell
   npm install
   ```

3. Copy `.env.example` to `.env.local` in the project root. Set `DATABASE_URL` to the SQL Server URL, `JWT_SECRET_KEY` to a random value of at least 32 characters, and `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` as needed. For SQL Authentication, enable SQL Server mixed-mode authentication, create a least-privilege SQL login mapped to the `internhub` database, and set `DATABASE_URL` in this format:

   ```text
   mssql://internhub_app:YOUR_URL_ENCODED_PASSWORD@localhost:1433/internhub?encrypt=true&trustServerCertificate=true
   ```

   URL-encode special characters in the username or password. SQL Authentication uses the JavaScript SQL Server driver; Windows Integrated Authentication remains available through the existing `mssql+pyodbc://` or `odbc_connect` URL format and requires the ODBC driver.
   For skill quizzes, set `GEMINI_API_KEY`. `GEMINI_MODEL` selects the shared primary model and defaults to `gemini-3.1-flash-lite`. For market-roadmap research, set the separate server-only `ROADMAP_GEMINI_API_KEY`; it never falls back to the quiz API key. Roadmap research uses the Interactions API with Google Search grounding. If Google rejects that tool, the server retries the model without it. `GEMINI_FALLBACK_MODEL` selects the roadmap fallback model and defaults to `gemini-flash-lite-latest`. The primary model is retried up to three times on HTTP 429 or 503 responses before the fallback is tried. For GitHub sign-in and verification, set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_REDIRECT_URI` to `http://localhost:3000/api/github/callback`. `GITHUB_API_TOKEN` is optional and can raise GitHub API rate limits. Register that callback URL in the GitHub OAuth app.
   GitHub repository analysis uses `GITHUB_API_TOKEN` for API requests. Use a valid, unexpired token with read access to the repository, keep it server-side (never in `NEXT_PUBLIC_*` variables), and restart Next.js after changing it.

   To connect Gemini:

   1. Create an API key in Google AI Studio.
   2. Put the quiz key in the root `.env.local` as `GEMINI_API_KEY=...` and the separate roadmap-research key as `ROADMAP_GEMINI_API_KEY=...`; never expose either in `NEXT_PUBLIC_*` variables or browser code.
   3. Set `GEMINI_MODEL=gemini-3.1-flash-lite` and `GEMINI_FALLBACK_MODEL=gemini-flash-lite-latest`, or select other Interactions API models enabled for your account. `GEMINI_MODEL` is shared with skill quizzes; roadmap calls use the separate `ROADMAP_GEMINI_API_KEY`.
   4. Restart the Next.js server. The first quiz for each skill and level creates a Gemini-generated question bank; later attempts reuse the stored bank.
   5. Select Beginner, Intermediate, or Advanced in Skill Roadmap before starting a quiz. The selected level is included in the generation prompt and cached separately.
4. Create or update the SQL Server schema using the existing migration history. The Python backend has been replaced, but the Alembic migrations remain the schema history for existing installations. Apply the latest migration (`039_remove_hackathon_interest_tracking`) to enable notifications, persist student-submitted internships, store student roll numbers with notifications, remove derived profile/readiness score columns, add persistence structures for requests and announcement delivery, restore the student resume filename field, persist faculty opportunity states, store maximum stipend amounts, save student portfolio details, store role permissions, create hackathon and student-event tables, persist faculty group assignments and registration review decisions, save admin-managed academic configuration, retain sent-announcement history, add event dates and attendance records, track attendance at student-posted contests, and remove Hackathon interest tracking:

   ```powershell
   cd backend
   pip install -r requirements.txt
   alembic upgrade head
   ```

   This migration setup is only needed to create or update the database schema; the application itself no longer requires Python or a separate API server. Migrations `007`–`022` add password recovery, notifications, student requests and portfolios, role permissions, internship state, and hackathon support. Migration `023_student_event_posts` stores uploaded contest/event posters and participation options; `024_student_event_registration_url` stores poster-derived or manually entered registration links; `025_role_event_post_permission` adds the student posting permission; `026_faculty_group_assignments` persists faculty cohort assignments; `027_faculty_registration_review` records faculty registration decisions; `028_admin_config` persists admin-managed branches, sections, academic years, eligibility defaults, and platform settings; `029_admin_announcement_history` stores sent-announcement history; `030_student_activity_posts` stores student-created activity posts and their interest responses; `031`–`034` add roadmap completion, activity notifications, interest storage, and activity registration links; `035_student_activity_moderation` stores reports for student activities; `036_student_event_moderation` adds report and visibility controls for contests and events; `037_event_reporting_and_attendance` adds contest dates, hackathon interest tracking, and activity/hackathon attendance; `038_student_event_attendance` stores attendance for student-posted contests; `039_remove_hackathon_interest_tracking` deletes Hackathon interest records and removes that feature; `040_hackathon_external_attendance` tracks attendees from outside colleges; `041_student_event_post_details` stores contest rounds, prizes, venue, team size, and organizer details; `042_remove_student_event_description` removes the unused contest description column; and `043_rename_student_event_tables_to_contest` renames the student event post, branch, report, and attendance tables to `student_contest_*`. Profile completion and readiness are recalculated from saved student details and resume data when needed.
   For email, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in `.env.local`. For Gmail, use an App Password rather than your regular account password. Restart Next.js after changing environment variables. Password recovery links expire after 30 minutes. Faculty and admin announcements create in-app notifications and send email according to each recipient's saved notification preferences. Scheduled admin emails are unavailable in local mode because there is no background scheduler.
   India market research refreshes when no successful snapshot exists from the previous 24 hours and replaces the curated roles with 25 ranked roles based on recent hiring demand, with role-specific technical skills. Saved snapshots include Google Search citations. Failed refreshes are retried after one minute; after the primary model retries and the fallback model fail, the curated roadmap remains available.
Student posts publish immediately and create in-app notifications for students in their selected branches. Admin-managed active branches and sections are used by academic selectors and validated by the relevant APIs. Branch changes also update the SQL Server departments table so faculty registration stays aligned with Admin configuration.

5. Start the application:

   ```powershell
   npm run dev
   ```

   Visit <http://localhost:3000>.

Skill verification is server-authoritative. Resume extraction only updates the student's claimed skill list. Quiz answers and question keys remain on the server, and GitHub repository checks run from server-side code.

The student roadmap uses Next.js route handlers at `/api/student/verifications`, `/api/student/quiz/*`, and `/api/student/roadmaps/monthly`, plus GitHub integration routes under `/api/github/*`.

Internship autofill reads public HTML metadata and structured job-posting data, and accepts poster image/PDF uploads separately from the saved application link. Local English OCR reads uploads up to 5 MB (images up to 2 MB), up to two posting images on a page, or the first three PDF pages. It supports direct image/PDF links and text-based or scanned PDFs. The first OCR request downloads English language data from the Tesseract data host; posting images and PDFs are processed by the application server and are not sent to an AI service. Extraction is best-effort: pages that require login or JavaScript rendering, unsupported image formats, and non-English image text may need manual entry. Always review the suggested fields before publishing or submitting.

Verified faculty can create and manage hackathon announcements separately from internships. Published upcoming hackathons appear in the student Hackathons section with event details and external registration, problem-statement, and website links.

Contests, scheduled activities, and published hackathons remain visible to students for 10 days after their event date. Casual meetups are hidden after 10 days and deleted after one month when the student activities or admin reports API next runs; there is no background cleanup scheduler. Admin reports include completed contests and scheduled activities, while faculty reports summarize all completed hackathons without exposing participant names. Organizers can record actual attendees for contests, scheduled activities, and hackathons.

Do not run old mock/demo SQL seed data. `supabase/seed.sql` is for local/development setup only; it must not be run in production.

## Validation

```powershell
npx tsc --noEmit
npm run build
npm run test:notifications
```

The browser never receives SQL Server or integration credentials. Next.js stores the short-lived JWT and password-reset token in HttpOnly cookies.
