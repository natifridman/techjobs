# TechJobsIL

An Israeli tech job board built with React, TypeScript, Express, Google OAuth, and Supabase.

Guests can search and filter the first **10 matching jobs** per result set, apply on employer websites, and save jobs in their browser. Signing in with Google unlocks available job descriptions, the remaining results, CSV export, and saved-job syncing. The backend enforces the preview limit for each search.

## Architecture

- `frontend/`: Vite/React app. Reads paginated jobs and public company/city summaries from the backend.
- `backend/`: Express API, Passport sessions stored in Supabase Postgres, and a private Storage feed reader.
- `scripts/convert_jobs.mjs`: converts source records into the versioned site payload.
- `scripts/publish_jobs.mjs`: validates and uploads that payload to private Supabase Storage.

The full feed is never bundled into the frontend or supplied as a public download URL. Backend instances cache validated snapshots for five minutes. A failed refresh preserves the last valid snapshot with a stale indicator; a cold-start failure returns a retryable 503.

## Local development

Use Node.js 24 LTS (at least 24.15.0). The `.nvmrc`, CI workflows, and Docker images use Node 24. With nvm, run `nvm install && nvm use` before installing dependencies:

```sh
npm --prefix backend ci
npm --prefix frontend ci
```

Copy `backend/.env.example` to `backend/.env` and configure:

| Backend variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Server-only service-role credential |
| `DATABASE_URL` | Supabase Postgres session-pooler connection string |
| `SESSION_SECRET` | Strong random session secret; required in production |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth credentials |
| `FRONTEND_URL` | Allowed OAuth return origin; use `http://localhost:5173` locally |
| `GOOGLE_CALLBACK_URL` | Use `http://localhost:5173/auth/google/callback` with the Vite proxy |
| `CORS_ORIGIN` | Frontend origin |
| `JOBS_STORAGE_BUCKET` | Private bucket, default `jobs-feed` |
| `JOBS_STORAGE_OBJECT` | Payload object, default `jobs.json` |

Run `backend/supabase-schema.sql` in the Supabase SQL editor for application tables and sessions. Configure Google OAuth with the exact callback URL above, then set up the private feed as described below.

Start the two development servers:

```sh
npm --prefix backend run dev
npm --prefix frontend run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/auth` to port 3001. Frontend `VITE_API_URL` defaults to `/api`; no frontend secret or job-feed URL is needed. Optional analytics/advertising configuration is documented in `frontend/.env.example`.

For the existing Make commands, configure the root `.env` instead; Make exports it to both processes. Do not put private configuration in a variable prefixed `VITE_`.

## Private jobs feed

1. Run `backend/private-jobs-storage.sql` in the Supabase SQL editor. It creates the private `jobs-feed` bucket and restricts browser-role access even if the project has broader Storage policies. If using a different bucket, update the bucket name in both the SQL and configuration.
2. Convert source data into a local payload outside the frontend's public directory:

   ```sh
   node scripts/convert_jobs.mjs /path/to/source-jobs.json /tmp/techjobs-feed.json
   ```

3. Set backend credentials in your shell (or load them from your deployment's secret manager), then publish:

   ```sh
   npm --prefix backend run publish:jobs -- /tmp/techjobs-feed.json
   ```

   The npm command builds the backend parser first. Publishing validates the version, count, and records before making a request, then refuses to upload unless the destination bucket is private. The command reads environment variables from its process; it does not automatically load a `.env` file.

4. Schedule your existing data publisher to run the conversion and private upload after each successful scrape. Feed changes do not require a frontend redeploy.

The old `VITE_JOBS_DATA_URL` integration has been removed. Do not retain public copies in a web server, frontend `public/`, static hosting, or a CDN. No signed full-feed URL should be supplied to browsers.

## API

| Method | Endpoint | Access and behavior |
| --- | --- | --- |
| GET | `/api/jobs` | First 10 matching jobs for guests; 20 per page when signed in |
| GET | `/api/jobs/catalog` | Public counts, facets, and company/city summaries without individual job records |
| GET | `/api/jobs/suggestions` | Up to six open job titles matching `q` and the selected facets |
| GET | `/api/jobs/company-matches` | Employer counts, cities and role categories from matching open jobs |
| GET | `/api/jobs/export` | Signed-in CSV export of all filtered matches |
| GET | `/auth/me` | Current session status |
| GET | `/auth/google` | Google sign-in; same-origin return destination |
| GET | `/auth/google/callback` | Return to the search and continuation point after OAuth |
| POST | `/auth/logout` | End session |
| GET/POST | `/api/saved-jobs` | Account-specific saved jobs; requires sign-in |
| PUT/DELETE | `/api/saved-jobs/:id` | Update/remove an account save; requires sign-in |
| GET | `/api/companies` | Existing company metadata API |

Job queries accept `search`, `company`, `page`, `showClosed`, and `sort=relevance|balanced|recent`. A keyword search defaults to Best match. A search such as `hybrid backend TLV` can match the work model, title and city on the same opening. Role phrases and structured fields rank above skills found only in descriptions. The catalog includes English and Hebrew city aliases, and the frontend uses canonical city names in filter URLs.

Browsing without keywords defaults to Employer variety, which rotates through employers while keeping each employer’s jobs in update order. Recently updated orders matches by update date. Pagination and CSV exports use the selected order. Repeat `category`, `city`, `region`, `workModel`, `employmentType`, and `seniority` for multiple selections. Closed listings are hidden by default. For an empty keyword result set, an optional `correction` contains a spelling suggestion that produces matches with the same filters.

The public catalog also includes open-only `categoryCounts` for role discovery; it never includes individual job records. Deploy these additive backend changes before the updated frontend.

Responses include `jobs`, `total`, `page`, `pageSize`, `access`, `previewLimit`, `requiresAuth`, `updatedAt`, and `stale`. Guests requesting later pages receive `401 AUTH_REQUIRED`. Client-supplied limits or access flags cannot expand the preview. Job and auth responses use private/no-store caching; browser query caches are isolated by access scope and cleared on sign-out.

Each job in `GET /api/jobs` has a `hasDescription` flag. Guests receive `description: null`. Signed-in users receive plain text when the feed supplies a readable description of up to 64 KiB in UTF-8. Jobs with larger descriptions still appear in results. Readers can expand available descriptions on the home page, in search results, or on a company profile. Signing in from a card returns the reader to the selected listing when it is still present. Deploy the API before the frontend when rolling out this feature.

Local guest saves and application tracking remain available and reconcile into the account after sign-in. Account data continues to live in Supabase Postgres; no jobs-table migration is required.

## Checks

```sh
npm test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix backend run build
```

Tests cover payload validation, guest limits and query tampering, catalog projections, private feed caching, authenticated exports, OAuth continuation, cache isolation, URL state, guest-save reconciliation, and the existing converter behavior. Browser QA should cover 360px, 390px, 768px, and 1280px viewports, keyboard navigation, long/Hebrew titles, reduced motion, and the tenth-result sign-in panel.

Dependency updates currently retain TypeScript 5.9 and Babel 7 for toolchain compatibility. Tailwind Typography's pinned selector parser is overridden to 7.1.6 or newer to address [GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf); remove the override once Typography uses a patched version directly.

## Deployment

The root Dockerfile builds the frontend and serves it from Express. `podman-compose.yml` alternatively runs nginx and the API separately; it requires the database, private Storage, session, and OAuth variables from root `.env`. Set production frontend/callback URLs to the actual HTTPS deployment.

Company profiles prefer `companies.website_url` when available and otherwise use the public catalog's `companies[].websiteUrl`. The backend derives corporate homepages from company-owned job-link domains, using public suffix rules so `careers.company.co.il` becomes `company.co.il`. Missing or invalid URLs hide the button. No database backfill is required; deploy the additive backend catalog field before the frontend.

Verified corporate homepage mappings in `backend/src/jobs/companyHomepages.json` cover shared hiring platforms and separate careers domains. These mappings come from employer-published website references on hiring boards, the upstream company registry, and company websites. Keep them current when adding employers hosted on a shared platform; use `null` for an unidentified employer rather than linking to a recruiter or investor. The November 2, 2026 feed audit resolved corporate homepages for 592 of 593 hiring companies; the anonymous "Cyber start up" entry has no identifiable corporate homepage.

Release order:

1. Provision private Storage and publish a validated feed.
2. Deploy the backend and verify guest requests return at most 10 records, later pages and exports require authentication, and catalog responses contain no individual jobs.
3. Deploy the matching frontend. Disable the old public full-feed delivery and purge any serving caches before marking the release complete.
4. Verify successful/cancelled live Google sign-in preserves filters, guest saves sync, and sign-out removes full results.
5. Monitor feed read errors, 503 responses, OAuth failures, preview views, and preview sign-in conversions using existing logging/analytics.

A rollback must retain the private feed and server-enforced limits. Do not restore the former frontend that fetches the complete public dataset.

## Browsing experience

The homepage combines keyword/location search, live catalog totals, hiring employers, role counts, and three job previews from the same access-aware jobs API. An unavailable catalog does not block keyword search. Company artwork uses the existing private build-time logo pipeline; local builds without its deploy key show letter avatars.

The company directory supports `search`, `category`, `city`, `sort=jobs|name`, and `page` in its URL, with 24 employers per page. Filtered cards count openings that satisfy the whole search, and profile links carry those filters into the company’s job list. Profile links retain the directory destination. Navigating between pages resets scroll and focus; browser Back restores the prior position without interrupting filter edits. The shared header remains mounted while secondary pages load.

Saved-job keyword search runs in the browser over the active shortlist, including saved notes, and combines with the application-status filter. Guest saves, notes and application status remain local until sign-in. Pending writes disable only the affected job. Failed note writes retain the draft, account read failures show a retry state, and removing a saved job offers Undo. Undo is bound to its initiating account and cancels queued offline deletions before restoring notes/status.

The location map uses the canonical OSM tile endpoint with an origin-only image referrer, clustering for nearby locations, and a list-first mobile view. Cluster numbers count locations, while individual markers count job matches; multi-location roles can contribute to several places. A failed tile request offers Retry without removing the location list.

Company suggestions use a labeled form and readable review step before opening the existing public GitHub issue destination. Advertising stays below primary content; blocked/unfilled slots are hidden. UI discovery analytics record selected public facets and whether search fields were used rather than raw keyword text.

## Identity

The TechJobsIL logo pairs a blue magnifying glass and chevron with a navy-and-blue wordmark. The header logo adapts to light, dark, and high-contrast settings. Brand assets live in `frontend/public/brand/`, with favicon, application icon, and social preview files in `frontend/public/`. The historical `/techjobsil-logo-64.png` URL serves the magnifying-glass mark.

Choose **Light**, **Dark**, or **System** from the header's color-theme control (inside the navigation menu on mobile). System is the default and follows the operating system. An explicit choice is saved on the device and synchronized between tabs. The theme is applied before the first paint, including the browser chrome color; if storage is unavailable, switching still works for the current page.

Both palettes use semantic colors for surfaces, controls, status messages, and legal text. Company artwork retains its original colors. Only the map tiles are adjusted in dark mode; map controls and popups use the interface palette. Accessibility high contrast remains independent of the chosen theme. Tests cover preference persistence, system changes, keyboard controls, and WCAG AA contrast for text and action colors.

## License

MIT
