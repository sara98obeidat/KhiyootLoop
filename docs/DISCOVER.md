# /discover customer-validation experiment

A short, mobile-first landing page that asks which crochet product people want
**before** showing prices, then shows test price estimates and records what
people do next. Everything is saved on the server in Supabase, in new tables
that are separate from the existing orders.

## What you need to do once (about 5 minutes)

No new passwords, keys or environment variables are needed. The page uses the
same Supabase project, founder login and `APP_SECRET` that the order site
already uses.

1. Open Supabase → **SQL Editor** → **New query**.
2. Open the file `supabase/migrations/20261202000001_discover_research.sql`
   from this repository, copy all of it, paste it in and press **Run**.
   It only **adds** tables whose names start with `research_`. It does not
   change or delete any order.
3. After Vercel has deployed the new version, open
   `https://khiyoot-loop.vercel.app/api/health` and check that it says
   `"researchDatabaseCheck": "ok"`. If it says
   `research_tables_missing_run_discover_research_sql`, step 2 has not run.

If saving still says the tables have not been created although step 2 ran:
`/api/health` shows `supabaseProject`, the id of the Supabase project the live
site uses. It must match the id in your Supabase dashboard address
(`supabase.com/dashboard/project/<id>`). If it matches, run
`notify pgrst, 'reload schema';` in the SQL editor and try again after a minute.

Until step 2 is done, /discover still opens, but saving shows an honest error
("the research tables have not been created… Nothing was saved") instead of a
false success.

## Links to share

- Instagram: `https://khiyoot-loop.vercel.app/discover?utm_source=instagram&utm_campaign=collection_v1`
- WhatsApp: `https://khiyoot-loop.vercel.app/discover?utm_source=whatsapp&utm_campaign=collection_v1`
- Classmates: `https://khiyoot-loop.vercel.app/discover?utm_source=classmates&utm_campaign=collection_v1`

`utm_source=direct` is also accepted. A link without `utm_source` is recorded
as **unknown** (the source is never guessed). Sources are recruitment labels
only; the site has no classroom-versus-voluntary field or classification.

## The visitor journey

1. Hero ("Your crochet piece, your choices.") with the unchanged logo.
2. **Before you start**: 18+ confirmation and a choice about saving answers as
   they go. Under-18 visitors see a polite ending and **nothing is sent or kept**.
3. **Product choice** (required first choice, optional different second
   choice). The six products appear in a random order that is fixed for the
   session; "Other" and "None of these" are always last. No prices yet. The
   first and second choice are frozen as soon as the visitor continues.
4. **Who is it for**: myself / gift / just exploring.
5. **Estimated prices** with the exact disclosure. Buttons: continue, explore a
   different product, finish for now (then an optional "What stopped you?").
6. **Options**
   - Bags and scarves: the existing stitches, yarns, colours, verified sizes
     (Small = old "Small", Large = old "Regular" dimensions) and the recoloured
     preview, with "No tag", leather or metal tag (12 characters, Arabic or
     English), defaults marked "Pre-selected", a Confirm button and "I would
     prefer a ready-designed piece".
   - Gloves, headbands, keychains, dolls: labelled **Concept under
     consideration**, a short optional preference form with "Not sure" / "No
     preference", and a clearly labelled "no preview image yet" placeholder.
   - Other: optional description, "Price to be discussed".
7. **Quick questions** (all optional): preview usefulness (only if a preview
   was really shown), longest acceptable wait, top two priorities.
8. **About you** (optional): gender and age group.
9. **Review**: "Request availability and a quote" (email + unticked permission
   box) **or** "Finish without requesting a quote". The success screen with
   the reference appears only after the server confirms it saved the request.

The classroom order pages (/, /customize, /info) and their 63/56 JOD test
prices are unchanged. /discover hides links to them so visitors never see two
different prices.

## Founder tools

Sign in at `/founder` as before, then use the buttons at the top:

- **Research dashboard** (`/founder/research`): counts with denominators,
  rates, distributions, price exposures and actions, funnels, quote requests,
  option preferences (pre-selected vs actively chosen), preview feedback,
  waiting time, priorities, demographics, sources, errors and unfinished
  visits. Filters: version, dates (Amman), source, product, buying purpose,
  include internal tests.
- **Research records** (`/founder/research/records`): every session and quote
  request (with emails), follow-up status, and buttons to mark internal tests.
  After testing /discover yourself, press **Mark this browser's sessions as
  internal tests** in the same browser.
- **Experiment log** (`/founder/research/log`): hypothesis, audience, metric,
  denominator, success criterion (time-stamped when written), dates, results,
  learning, decision, next changes. Nothing is filled in automatically.

### Excel downloads (dashboard → "Download Excel")

- **Anonymised workbook (.xlsx)**: Read_Me, Experiment_Log, Summary,
  Visitor_Journeys, Product_Preferences, Price_Exposures, Option_Selections,
  Feedback_Demographics, Events, Quote_Requests, Data_Dictionary. No emails,
  no request references, no typed text (only "text given: yes/no"). IDs are
  pseudonyms that cannot be matched to the contact export. Internal tests are
  excluded unless you tick the filter. This is the one for your assignment.
- **Contact export (confidential)**: emails, permission wording, selected
  design and follow-up status. For replying to people only.
- **Free-text review (confidential)**: everything visitors typed, with empty
  "redacted version" and "approved to quote" columns for your review.

## Definitions used everywhere

- **Measured visitors**: adults who agreed to "save my answers as I go".
  Counted as unique random browser IDs, which are not guaranteed unique people.
- **Customization start rate** = unique measured visitors who started
  customization / eligible measured landing visitors.
- **Quote request rate** = unique measured visitors with a saved quote request
  / eligible measured landing visitors (same filters).
- **Bag/scarf completion rate** = unique measured visitors with a saved bag or
  scarf quote after starting that customization / unique measured visitors who
  started bag or scarf customization.
- Saved requests from visitors who declined measurement are counted in the
  totals but never in these rates.
- **Inactivity rule**: no activity for 30 minutes and nothing saved =
  "apparently unfinished"; newer = "active or recent". Leaving is never
  treated as rejecting a price.

## Making V2 without losing V1

1. In `src/config/experiment.ts`, copy the whole `V1` object to a new `V2`
   object, set `version: "V2"`, and change only the copy.
2. Add it to `VERSIONS` (`{ V1, V2 }`) and set `CURRENT_VERSION = "V2"`.
3. Do **not** edit V1. An automated test fails if V1 changes, and the server
   flags a warning on the dashboard if a published version's content changes.
4. Deploy. New visits get V2; visits that already started stay on V1. Each
   version's content is stored once, frozen, in `research_experiment_versions`.
5. Pick the version in the dashboard filter. Versions are never mixed.

Changing the bag/scarf catalog (colours, sizes, stitches) also changes what
/discover shows, so it also needs a new version.

## Honest limitations

- Automated tests use a temporary in-memory database and a local PostgreSQL
  copy of the migration, not your live Supabase. The live check is the launch
  checklist below.
- No email is sent by the site. Quote requests are answered by hand.
- Step events are best-effort; a visitor who closes the page instantly may
  leave fewer events. Saved answers and quotes are always confirmed by the server.
- Visitors who decline measurement are invisible unless they press a save button.
- The four concept products have no images; a labelled placeholder is shown.
  Supply one concept image per product (same style and framing for all four)
  if you want pictures there; the product-choice cards deliberately use equal
  icons for all six products so no product looks more attractive.

## Launch checklist

1. Run the SQL migration (above) and confirm `/api/health` says
   `"researchDatabaseCheck": "ok"`.
2. Write your hypothesis, metric, denominator and success criterion in the
   experiment log **before** sharing links.
3. Do one test run on your phone through each path (a bag with a quote, a
   concept product, "None of these"), then mark this browser's sessions as
   internal tests in Research records.
4. Download the anonymised workbook and check your test rows are excluded.
5. Share the three links. Check the dashboard daily; reply to quote requests
   by hand from Research records and set their follow-up status.
6. At the end, fill in results, learning and decision in the log, then
   download the anonymised workbook for your submission.
