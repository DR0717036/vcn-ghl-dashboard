# Owner decisions log

Decisions made by the project owner that are not derivable from the code or
the build brief. Newest at the bottom. Each entry has the date it was decided.

## 2026-10-11 — Pipeline and stage interpretation (after first connection test)

1. **"Supervisor Approval (5 days)"** in the Army CA Pipeline means
   *awaiting* supervisor approval, not approved. The milestone metric is
   labeled **"Awaiting Supervisor Approval"** everywhere it appears.

2. **"IAU App Signed (FS2)"** in the Veteran G.I. Bill pipeline is *not* one
   of the six milestone metrics. It is excluded from the milestone cards and
   the leaderboard milestone columns, but included in program funnels and
   current-in-stage counts.

3. **"Intelagent Partner Inquiry"** is not a program pipeline. It is excluded
   from the Army and Veteran scorecards. It is included only in the
   **"Entire CRM"** won-opportunity total, and that total's scope label must
   say it includes this pipeline.

## 2026-10-11 — Login method

4. **Sign in with Google** is the login method. The owner confirmed
   intelagentmedia.com runs on Google Workspace. Only the three allowed
   addresses in CLAUDE.md may sign in. Requires a one-time Google Cloud OAuth
   client set up by the owner (free). Until it is wired in, the app runs
   locally only and the sync endpoint refuses to run in production mode.

## 2026-10-11 — Reporting groups, classification tags, calendars (after first mapping sync)

5. **Fiscal year comes from contact tags.** The `fy27` contact tag is the
   reliable marker for which fiscal year a CA 101 / Supervisor Approval
   contact belongs to; `fy26` works the same way for FY26. The FY27 rule for
   those two Army stages is now **verified**. "Won/Submitted (Fy 27)" carries
   its year in the stage name. Contacts in an Army milestone stage with no
   fy tag are reported as unclassified, never assumed FY27.

6. **Army / Veteran classification** uses the `army` and `veteran` contact
   tags. Buckets are mutually exclusive: Army, Veteran, Both / Needs Review
   (both tags), Untagged (neither).

7. **All calendars count** toward appointment metrics, active or inactive.
   No calendar is excluded.

8. **Mapping page scope.** It is an admin page, not for the team: no custom
   fields section, only the mapped tags listed (with total tag count), no
   further styling effort.

## 2026-10-11 — Branding and design system (proposed, pending owner review)

9. **Intelagent Media branding, not VCN.** Tokens were extracted from the
   live site stylesheet (intelagentmedia.com, `:root` block) rather than
   chosen by eye:
   - Dark-first. Page background obsidian `#05080D`, elevated `#071426`,
     cards deep-navy `#0C1D33`, raised `#13263D`, borders `#223750`.
   - Text: white headings at weight 800 with -0.03em tracking; body
     light-gray `#B8C2CF`; secondary `#93A1B2`; muted `#738094`.
   - Accents: blue `#1677FF`, cyan `#19C6F4`, yellow `#FFD51F`, and the
     site's blue→cyan gradient. Primary button is yellow with dark text.
   - Font: Manrope (400–800), self-hosted through Next.js so no request to
     Google Fonts leaves the page.
   - Radii: buttons 8px, cards 14px, large 18px. Spacing on a 4px grid.
     Content width 1320px.
   - Hierarchy: numbers big (36px, tabular figures), labels small (12px,
     bold, uppercase, tracked), matching the site's kicker style.
   - Chart palette (fixed order, validated for colorblind separation and
     3:1 contrast on the card surface): blue `#1677FF`, yellow-dark
     `#A88900`, magenta `#D55181`, cyan-dark `#0C9FCB`, orange `#D95926`,
     violet `#9085E9`. Army is always slot 1, Veteran always slot 2. The
     UI yellow and cyan are too bright for chart marks on dark, so charts
     use darker steps of the same hues. Status colors (good/warn/bad) are
     reserved and never used as a series.
   - Files: `src/styles/tokens.css`, `src/styles/base.css`,
     `src/lib/design.ts`. One shared system; pages define no colors or
     fonts of their own.
   - Status: written but not yet switched on. Applying it is a one-line
     change in the root layout once the owner approves the summary.

## 2026-10-13 — Edits round 1: global look, header, Primary KPIs, goals

10. **Light cards on the dark page.** The first scorecard was hard to read
    (dark text on dark navy). Cards, the status bar, and the range picker
    now use the site's "Soft Slate" light surfaces (#F4F7FB card, #FFFFFF
    raised, #E4EAF1 inset, #D0D9E4 borders) with dark text (#182536
    headings, #2F3F52 body, #46566A secondary, #5B6B7F muted). The page
    itself stays obsidian. Every text token has a dark-page value and a
    light-card value, applied automatically by the card classes, so no
    component sets its own color. Root cause of the unreadable text was a
    token name collision (`--text-body` declared as both a color and a font
    size); the font size is now `--fs-body`.
11. **Section headings** ("Primary KPIs", "Program milestones", …) use the
    Intelagent yellow (#FFD51F) on the dark page. Headings inside cards
    stay dark.
12. **Header** shows the VCN logo (public/vcn-logo.png, 44px circle on a
    white disc) left of "VCN Sales Dashboard", keeping the "by Intelagent
    Media" gradient mark. The logo is also the browser tab icon.
13. **Chart palette re-validated on the light surface.** Order unchanged;
    two steps darkened so every series clears 3:1 on white: cyan-dark is
    now #0A8DB4 (was #0C9FCB) and violet #8178E0 (was #9085E9). Grid
    #DDE5EE, axis text #5B6B7F. A neutral gray (#9AA8B8) is reserved for
    prior-period overlays and is never a series color.
14. **Goals are rates, scaled to the elapsed period** (config/goals.json,
    owner decision 2026-10-13). Per rep per day: Calls Made 100, Talk Time
    2 hours. Per rep per week: Appointments Booked 7, Appointments Completed
    (showed) 4, Appointments Confirmed at least 4, Program Submissions
    (CA 101 + IAU App Submitted FS2) 5. Team-wide per week: Total Leads
    Assigned 200, New Leads 200. The six sales reps live in
    config/sales-reps.json (Michael Nieves, Miguel Torres, Isabela Estrada,
    William Bobier, Sam R., Anthony N.), matched to GHL users by email; the
    team version of a per-rep goal is the rate × 6. Everyone else counts in
    team totals but not in rep goals. For a selected range the goal is
    rate × reps × days in the period (weekly rates pro-rated by 7); the
    pill compares the value with that goal scaled to the elapsed time:
    **Met** = at or above the full-period goal, **On Track** = at or above
    the elapsed-portion goal while the period is still running, **Missed**
    = below it. A finished period can only be Met or Missed. Appointments
    Confirmed is a stage snapshot, so it is compared with the full weekly
    team goal (24) without scaling. No goal (and no pill) on Appointments
    Cancelled, FS1 Application Submissions, Awaiting Supervisor Approval,
    the individual CA 101 and IAU App Submitted cards, the six program
    milestone cards, and the won totals.
15. **Date math bug fixed (2026-10-13).** The New York wall-clock helper
    over-corrected the UTC offset, so every day boundary sat 8 hours late
    (midnight came out as 8 AM Eastern) and multi-day ranges skipped days.
    All period counts shown before this fix (including the stage 1–4
    numbers reported on 2026-10-11/13) used those shifted boundaries and
    should be re-read now. Verified: Today/Yesterday/This Week/Last Week/
    This Month/Last Month/This Year start at Eastern midnight, weeks have
    7 days, October has 31, and the DST edges (Mar 8 and Nov 1, 2026)
    resolve correctly.
16. **Prior-period overlays** on the Calls Made and Talk Time charts use the
    scorecard's comparison period (same length, same elapsed portion),
    aligned day for day (hour for hour on a one-day range). When the range
    is This Week or Last Week that is exactly the prior week.
17. **Cancellation time.** GHL does not store when an appointment was
    cancelled. The Appointments Cancelled card uses the appointment's
    last-updated time as the cancellation time and also shows the same
    cancelled appointments counted by scheduled start and by booking date.
18. **FS1 submissions are event-tracked.** "IAU App Submitted (FS 1)" was
    added to the tracked stages for the KPI card only (not a program
    milestone card). The 35 opportunities sitting in that stage were
    backfilled as baseline events dated by GHL's stage-entry time
    (Jun 30 – Aug 28, 2026); earlier pass-throughs are unknown.

## 2026-10-13 — Edits round 2: Primary KPIs layout and visual polish

19. **One card anatomy** for every Primary KPI card (src/app/KpiShell.tsx):
    title and one-line subtitle; big number with the status pill on the
    same line at the right; one goal line ("Goal 4,200 · 12% of goal ·
    986 by now"); one change-vs-prior line; an optional chart area at a
    fixed 236px; and a collapsed "Details" toggle holding the breakdown
    tables and "How this is counted". Long lines are truncated with an
    ellipsis and carry the full text as a tooltip, so nothing wraps and
    cards in a row stay aligned. Rows are CSS grids with stretched items,
    never a masonry flow. Charts render at the card's measured width and a
    fixed pixel height, so axis text never stretches.
20. **Row order:** Leads (Total Leads Assigned, New Leads) · Activity
    (Calls Made, Talk Time, with charts) · Appointments (Booked,
    Completed, Confirmed, Cancelled) · Submissions (Army CA 101,
    Awaiting Supervisor Approval, FS1 Application Submissions, each with
    the two-axis chart; then the full-width Program Submissions table).
    Each row has an eyebrow sub-heading (short rule + small caps).
21. **Alternating bands** like intelagentmedia.com: the page title sits
    on the dark hero; sync bar, range picker and Leads on a light band
    (#E4EAF1 ground, white cards, dark text); Activity on a dark band;
    Appointments light; Submissions dark; the rest of the page continues
    on dark. Dark-band cards use the site's gradient card (135° from
    #0F2342 through #091730 to #060D19, 1px #223750 border, 14px radius).
    Every text, border, status, and chart token has a dark-band value, so
    the same components and charts read correctly on both surfaces; the
    chart palette was validated on both. The yellow eyebrow becomes the
    dark gold step (#7A6200) on light bands, where pure yellow is
    unreadable.
22. **Spacing:** 24px gutters between cards, 28px padding inside, 64px
    band padding top and bottom, 36px headline numbers everywhere.

## 2026-10-13 — Edits round 3: control bar, row order, FS2 card, card titles

23. **No page title block.** The scorecard starts directly under the header.
24. **Sticky glass control bar** (src/app/ControlBar.tsx) holds the sync
    details (one small-text line) and the date-range picker (second line).
    It is pinned under the header, which is now sticky too. Style: a 14%
    white layer over a dark translucent base with a 24px backdrop blur,
    a thin translucent border, 18px radius, and an inner highlight. The
    bar watches which band is scrolling beneath its bottom edge and
    switches to a light glass with dark text over light bands; over the
    dark page and the white cards further down it stays dark glass with
    light text. Both cases were checked in screenshots. (Pure 10–15%
    white alone was unreadable once white cards scrolled beneath it,
    hence the dark base.)
25. **Row order:** Submissions (dark) · Activity (light) · Appointments
    (dark) · Leads (light). "Primary KPIs" is an eyebrow above the
    headline-sized yellow "Submissions" heading; the other rows keep
    eyebrow headings.
26. **FS2 replaces FS1 on the KPI row.** The third submissions card is now
    "FS2 Application Submissions": contacts reaching "IAU App Submitted
    (FS2)", reporting group FS2, the current semester. FS1 stays in
    config as a tracked historical group (its events keep accumulating)
    with no card.
27. **Card titles** on every KPI card are 17px, bold, title case, in the
    yellow accent (#FFD51F on dark cards, the dark gold step #7A6200 on
    light cards where yellow is unreadable). The combined Program
    Submissions title is headline-sized (20px). In its table the Rep goal
    column is right-aligned and the Status column has a fixed width with
    left padding.
28. **Round 4 control bar.** 20px gap under the header, 24px padding
    inside, 16px between the sync line and the range row, 8px between
    range buttons. "Timezone" and "Tracking since" are gone from the bar
    (the timezone stays America/New_York; "Tracking since" is still on
    the mapping page).
29. **"Primary KPIs" is a centered, white, H1-sized page title** at the
    top of the Submissions band; the "Submissions" row heading is white
    at headline size. The other rows keep their small yellow eyebrows.
30. **Card motion.** Every KPI card renders with a `reveal` class
    (opacity 0, 14px low) and `src/app/Reveal.tsx` adds `is-visible`
    when it enters the viewport (400ms fade and drift, 90ms stagger per
    position in its row). Hover lifts a card 3px, brightens its border,
    and adds a blurred brand-blue glow over 150ms. Reduced motion turns
    both off; with scripting unavailable, cards show immediately. The
    reveal offset uses the `translate` property and the hover lift uses
    `transform`, so the two never fight.
31. **Program Submissions (combined) table.** The headline shows contacts
    and the team's Opportunity Value side by side (sum of the two parts'
    opportunity values at event time), with the status pill at the
    right. "Johnny M" has his own named row after the six reps and
    before "Other users": matched on his GHL display name in
    `src/lib/submissions.ts` (NAMED_NON_REPS), not in
    config/sales-reps.json, with no rep goal or status. The table uses
    fixed columns (name 300px, numbers 124px, rep goal 172px, status
    takes the rest) so numbers sit next to the names; 52px rows, zebra
    striping, 16px tabular numbers, Combined bold and white, thin 7%
    white dividers, reps sorted by Combined descending, team total
    pinned last.
32. **Round 5 drilldowns.** The three Submissions KPI cards and every rep
    row in Program Submissions (combined) open one shared modal
    (`src/app/Drilldown.tsx`): title, the card's count/value/status line,
    the same two-axis chart at full width, a sortable contact table,
    "How this is counted", and "Download CSV" (exactly the rows shown, in
    the order shown). Esc, the close button, and a click outside close
    it. Those three cards no longer have an inline Details expander, so
    their height never changes.
33. **Drilldown data stays server-side and read-only.** GET
    /api/drilldown builds rows from the cache with the same firstEvents()
    selection the cards use (one row per contact), so a KPI modal's row
    count equals the card and the rep modals add up to the team total.
    Email and phone are not in the sync; they come from GHL GET
    /contacts/{id} for only the listed contacts and are kept in
    contact_details for 15 minutes. Missing fields show a dash. Like the
    sync route, the endpoint is disabled in production until login
    exists, because it returns personal data.
34. **Column meanings.** Assigned user is the opportunity owner at the
    time of the event (the credited user); Stage is the opportunity's
    current stage; Opportunity Value is the value at the event. The GHL
    link is app.gohighlevel.com/v2/location/{locationId}/contacts/detail/
    {contactId}; a white-label domain can be set with GHL_APP_BASE_URL.
    "Other users" in a drilldown means the same set as the table row:
    not a configured rep and not a named row, including unassigned.
35. **Round 6 reps and goals.** Seven reps in config/sales-reps.json,
    matched by GHL user id, each with kpiMultiplier (Sam R. 0.5, all
    others 1.0), monthlyQuota (20; Sam 12), commissionPlan, and optional
    goalOverrides (Sam: programSubmissions 3 per week). Every per-rep
    goal rate is base × multiplier or the override, and the team goal is
    the SUM of each rep's goal (combined submissions 33 per week today),
    so it updates when reps or multipliers change. Johnny M is now a rep;
    the separate named row from round 4 is gone. The only submissions
    goal is Program Submissions (combined); the Army CA 101, Awaiting
    Supervisor Approval, and FS2 cards never carry a goal.
36. **Commission estimates** live in config/commission.json (every rate
    and threshold) and src/lib/commission.ts. Always month-to-date for
    the current calendar month regardless of the selected range. Won =
    status won, first won transition once per opportunity id, Army CA or
    Veteran G.I. Bill pipeline, credited to the owner at the won event
    (the same query the Won section uses). Plans: submission-retro ($75
    per combined submission, $100 retroactively at 21+), per-won-flat
    ($250 per won), won-tiered ($500 for the first 13 won, then $250).
    Shown as estimates; the official calculation happens outside the
    dashboard.
37. **Program Submissions table** gained Monthly quota ("5/20": green at
    100%+, yellow 50–99%, red below 50% once more than half the month
    has elapsed, otherwise neutral), Won (MTD), and Est. commission with
    a plan label. The team total row is brand gold and bolder, sums the
    commission as "Total est. commission (MTD)", and the same total is
    repeated under the table in large text. Rep drilldowns show quota,
    won, and commission in the header, and won-based reps (and Other
    users) get a second table of the won opportunities counted. Drilldown
    tables use 56px rows, 16px cell padding, 14px text, lighter dividers.
    Reconciled: rows = Combined per rep, quota MTD = Combined with This
    Month, won table = Won (MTD) per rep, rep modals sum to the team
    total.
38. **Round 7: commission follows the selected range.** Est. commission
    is the commission earned on the submissions or wins inside the
    selected date range, each event priced by its place in its own
    calendar month: a submission pays the retro rate when the rep's
    submissions in that month, through the end of the range (or now for
    an open range), reach the threshold; a won pays the first-tier rate
    when it is among the rep's first N wons of that month by won date;
    flat plans pay per won. Ranges that span months are priced month by
    month. The sub-label shows the calculation ("8 × $100 (retro)",
    "4 won × $250", "1 × $500 + 2 × $250") instead of a plan name. The
    column is "Est. commission (selected range)" with a header tooltip
    describing the three plans; the team total and the standalone figure
    read "Total est. commission · <range>". Monthly quota and Won (MTD)
    stay month-to-date, and the rep drilldown header shows both the
    range commission and the month-to-date commission. Verified: This
    Month equals the previous month-to-date figures for every rep;
    Today and Yesterday equal that day's events priced per plan.
39. **Round 8 (owner "edits round 7") layout and chart style.** Content
    width is 1600px with 32px side padding, applied to the header, the
    sticky glass bar, every band, and the lower page. The Submissions
    row is two rows of two half-width cards: Army CA 101 Submissions ·
    Awaiting Supervisor Approval, then FS2 Application Submissions · FS2
    Accepted (new: contacts reaching "IAU App Accepted (FS2)", group
    FS2, no goal, same anatomy and drilldown; its modal reconciles with
    the card). Program Submissions (combined) stays full width. Line
    charts use monotone cubic (Fritsch–Carlson) smoothing, which never
    overshoots between points or dips below zero, 2.5px lines, hollow
    markers, 260px plots on the four cards (360px in the modals); the
    Calls Made chart is smoothed too and keeps its dashed muted prior
    overlay.
40. **Round 9 (owner "edits round 8") Rep Call Activity.** The Activity
    heading is headline-sized. A full-width card under Calls Made and
    Talk Time lists every configured rep (sorted by dials), an "Other
    users, not sales reps" row (including calls with no user), and a
    gold team total. Dials = outbound human call attempts, one per call
    id, automated/campaign calls excluded (= the Calls Made card's
    Outbound line). Talk time = recorded duration of completed/answered
    human calls in either direction (= the Talk Time card). Avg talk per
    call = talk time ÷ connected calls. First call (avg) = the rep's
    first outbound attempt on each New York day with any outbound call,
    averaged over those days only. Goal pills use each rep's own
    calls-per-day and talk-time goals (Sam at 0.5). Clicking a row opens
    the user's calls (contact, direction, outcome, duration, time) with
    sorting and CSV, plus a per-day table of dials, talk time, and first
    outbound call. Reconciled: team dials = Calls Made Outbound, team
    talk = Talk Time card, per-day dials = row dials for every row.
    Note: the rep table judges dials (outbound only) against the calls
    goal, so its "% of goal" is slightly below the Calls Made card,
    which counts inbound attempts too.
41. **Round 10 (owner "edits round 9") answered calls and recordings.**
    The Rep Call Activity table shows "Answered / Dials · %": answered =
    outbound human call with status completed or answered and duration
    > 0 (busy, no-answer, failed, voicemail excluded); GHL cannot tell a
    human pickup from an answering machine, so answered means connected.
    The call drilldown gained an Answered column ("Yes · completed",
    "No · voicemail", "n/a · … (inbound)"), an All / Answered / Not
    answered toggle, the answered count checked against the table row,
    Answered in the CSV, and a Recording column. Recordings: GET
    /api/recording?id=<message id> streams the audio from GHL's
    documented recording endpoint (GET /conversations/messages/{id}/
    locations/{locationId}/recording, Version 2021-04-15) with the token
    kept server-side; verified 2026-10-14 that the existing token
    returns audio/x-wav for connected calls using the message id (altId
    is rejected) and HTTP 422 when no recording exists, so no scope
    change was needed. Nothing loads until "Load recording" is clicked;
    the id must be a human call in the cache; the route is disabled in
    production until login exists; recordings are never put in the CSV.
42. **Hourly chart labels (bug fix, 2026-10-15).** Investigation: hour
    buckets were already grouped in America/New_York (raw timestamps
    landed in the right New York hour key), and the cache was fresh (the
    newest call was 4 minutes older than the last sync), but each hourly
    label was produced by formatting the bucket's hour number as a UTC
    instant in New York time, so every label printed five hours early
    ("7 PM" for the midnight bucket, "1 PM" for 6 PM). Labels are now
    built from the New York key itself (hour → "12 AM" … "11 PM"; day →
    "Oct 15" via a UTC formatter), which fixes every hourly and daily
    chart at once (Calls Made, Talk Time, the four submissions charts and
    their modals, New Leads). Hour keys are de-duplicated across the
    daylight-saving fall-back hour. Verified: the Calls Made per-hour
    series sums to the card for Today, Yesterday, and This Month; Today
    runs 12 AM to the current New York hour; First call (avg) values
    were never affected and are unchanged.
43. **Call outcomes (2026-10-15).** Each outbound dial gets one outcome:
    Conversation = GHL status completed with recorded duration ≥
    callOutcomes.conversationMinSeconds in config/goals.json (default
    60), estimated by duration because GHL marks human pickups and
    undetected answering machines alike as completed; Short pickup /
    likely machine = completed but shorter; Voicemail = status voicemail;
    No answer = no-answer or ringing; Failed = failed or busy; anything
    else (null, initiated, in-progress) is "Other / unknown status",
    shown only when non-zero. When a call's legs disagree, a connected
    leg wins (src/lib/callOutcomes.ts). The Rep Call Activity main column
    is "Conversations / Dials · %"; the five-way split appears in each
    rep's drilldown (header facts, an outcome filter with counts, an
    Outcome column with the raw status, and in the CSV) and in the card's
    Details. Talk time is unchanged. Reconciled: modal Conversation rows
    = table figure and outcomes sum to dials for every row; team dials
    and talk time still match the Calls Made and Talk Time cards. First
    look at the data: outbound calls never carry a voicemail status in
    this account, so machines show up as short completed calls (about
    73% of dials this month at the 60s threshold; 11% are conversations).
44. **"Conversations / Connected / Dials" (2026-10-15).** The Rep Call
    Activity main column shows three figures ("70 / 954 / 1,123") with
    both rates beneath: conversation rate = conversations ÷ dials, answer
    rate = connected ÷ dials, where connected = conversations + short
    pickups (every completed call, machines included). The rep drilldown
    header shows the same three figures and both rates. Reconciled
    against the modals for every row.
45. **Best times to call heat map (2026-10-15).** Weekday (Mon–Sun) ×
    hour (America/New_York) grid of outbound dials, in every rep's call
    drilldown below the call list and, team-wide, in the Rep Call
    Activity card's Details. Each slot is colored on a single-hue
    sequential scale (brand blue at rising opacity, so it reads on light
    and dark surfaces) by conversation rate, connected rate, or dial
    volume (toggle); a second toggle switches between the selected range
    and the last 90 days. Slots with no dials are empty; slots under
    callHeatmap.minDials (config/goals.json, default 5) are hatched and
    excluded from the top-3 list. The shown hour window is
    callHeatmap.startHour–endHour (default 7 AM–8 PM, inclusive); dials
    outside it still count in totals and the footer says how many. Cell
    tooltip: "Tue 10 AM · 9 conversations / 41 dials · 22%". Reconciled:
    cell dials, connected, and conversations sum to each row's figures
    for the selected range, and the team grid's footer matches the team
    total.
46. **"How this is counted" style (2026-10-15).** Every note is a plain
    string in one of three shapes, rendered by src/app/Notes.tsx on all
    cards, modals, the program milestone cards, and the Won section:
    "Term — explanation" (bold term, dash, text), "Limitation: …"
    (gathered into one italic Limitations line at the end, each
    sentence capitalized), or plain text. Bullets that explained several
    terms were split (Conversation, Short pickup, Voicemail, No answer,
    Failed each have their own line). Lists use 15px text at 1.6 line
    height, 12px between items, lines capped near 90 characters, and
    flow into two columns past six items on screens 1000px and wider.
    Text is the lighter secondary gray on dark surfaces (#aab6c4 on the
    navy modal, about 8:1) and #46566a on white cards (about 7.5:1),
    with terms in the surface's primary color. The long "GHL cannot
    distinguish…" caveats now appear once, in Limitations.
47. **Note labels in yellow (2026-10-15).** The bold term at the start of
    each "How this is counted" / Details bullet, and the "Limitations"
    label, use the brand yellow on dark surfaces (#ffd51f) and the dark
    gold step (#7a6200) on light cards via --accent-yellow-text; the
    limitation text itself stays italic gray.
48. **Note labels back to white (2026-10-15).** Decision 47 reversed at
    the owner's request: term labels and the "Limitations" label use the
    surface primary color again (white on dark surfaces, near-black on
    light cards); the Limitations label stays upright while its text is
    italic gray.
49. **Conversations section, stage 1 (2026-10-15).** Verified against the
    official docs and live data (read-only): the conversation search
    (GET /conversations/search, Version 2021-04-15) returns unreadCount,
    lastMessageDirection, lastMessageDate (epoch ms), lastMessageType,
    assignedTo, lastManualMessageDate, lastOutboundMessageAction, tags,
    and a per-row sort token for paging; the message export carries
    source (workflow / app / none for inbound) and userId but NO
    workflow, campaign, or template id anywhere (export or per-
    conversation messages); workflows can be listed read-only (72) but
    cannot be linked to a message; the location has no saved templates
    (templates endpoint returns none), so "templates" are clusters of
    normalized outbound text. All scopes needed are already on the token.
    Two new sync phases: messages (SMS + email export since HISTORY_START,
    checkpointed per page; ~142k rows on first load, ~20 minutes) and a
    conversations snapshot (every unread, inbound-last conversation,
    replaced each sync). The HTTP wrapper now times out a stalled GHL
    request after 90 s and retries (a stalled export had hung the first
    run). Cards: Stale Conversations (snapshot: unread + inbound-last +
    older than staleAfterMinutes, per assigned user, Unassigned row, other
    users, team total; drilldown with channel, last inbound preview,
    waiting time, GHL link) and Response Time by Rep (inbound episodes =
    consecutive inbound SMS/email until the next human outbound; business
    minutes only, Mon–Sat 7 AM–8 PM New York by default; median, average,
    % replied within 60 business minutes; rep = replier, else last
    outbound user before the episode, else Unassigned). Settings live in
    config/conversations.json. Message bodies are stored only in the
    local cache and appear only inside drilldowns. Reconciled: stale rows
    sum to the team total and match the cache; every stale and response
    drilldown equals its table row.
50. **Conversations section, stage 2 (2026-10-15).** Four more cards in
    the Conversations band, all on the selected range and all read-only
    from the local message cache. Attribution is BEST MATCH: a template
    is the first ten words of an outbound message after lower-casing and
    removing URLs, numbers, punctuation, HTML, and the contact's name;
    one-off texts typed by a rep (fewer than 3 sends of the same
    opening) are grouped as "Manual messages"; media-only sends as "No
    text". A reply is attributed to the most recent outbound in the same
    conversation within replyWindowDays. "Sent by" comes from GHL's
    message source (workflow vs app); GHL does not expose which workflow
    sent a message, so workflow names are not shown. Opt-outs and
    Interest replies: whole-word keyword matches on inbound SMS/email
    (config/conversations.json; a keyword written in capitals such as IT
    is case-sensitive, because the bare word "it" matched 166 ordinary
    replies), one per contact, split Army/Veteran/Both/No tag, ranked
    by template with sends and rate, drilldown to contacts and their
    message. Reply rate by template: sends, replies (first inbound after
    the send within the window and before the next outbound), reply,
    opt-out, and interest rates, Army and Veteran splits; the 25 largest
    templates are listed and the rest summed into one row. Inbound by
    channel: SMS, email, inbound human calls, other, with shares,
    after-hours share, and median time to first reply in business and
    clock time. Template labels are built only from the normalized text
    (never a raw message), duplicates are numbered "(variant n)", and
    message text appears only in drilldowns. Reconciled: opt-out and
    interest contacts in the drilldowns equal the card counts, template
    rows (plus the summed remainder) equal the card totals, every
    template drilldown equals its row, reply-rate totals equal the row
    sums, and channel rows add up.
51. **Workflow names on the template cards (2026-10-15).** GHL records no
    workflow on a message, so names come from an owner-maintained map,
    config/workflow-templates.json: each entry pairs a template's opening
    words (as the cards show them) with the workflow's name; the cards
    match on "starts with", longest entry wins. The file was pre-filled
    with the 60 largest workflow-sent templates (sends, channels, dates,
    and a longer opening in a note) with blank names for the owner to
    fill; unmapped templates read "Not mapped yet" and manual rep
    messages "Manual (rep), no workflow". The Opt-outs card shows an
    Opt-out level pill (High red / Medium orange / Low green) and the
    Interest card an Interest level pill (High green / Medium orange /
    Low red) against thresholds in config/conversations.json
    (optOutRateLevels 2.5% / 1%, interestRateLevels 2% / 1%). The
    Workflow column replaces Sent by on all three template cards.
52. **Workflow map filled from the owner's template list (2026-10-15).**
    config/workflow-templates.json now holds the owner's 18 templates
    with their workflow names (Tier 1–6 *Army, Tier 1–7 *Veteran,
    Appointment Confirmation + Reminder, Applied for GI Bill). Entries
    are the template text as written in the workflow; the matcher
    normalizes it like a sent message and treats {{contact.first_name}}
    as a removed name and {{user.first_name}} as any one word, because
    sent messages carry the rep's name. About 30% of this month's
    workflow sends map to a name; the rest are email campaigns and SMS
    templates not in the list, which show "Not mapped yet" until added.
    The email normalizer now decodes a double-escaped "&amp;lt;" before
    stripping tags.
53. **Reply rate split by channel (2026-10-15).** The Reply Rate by
    Template card is now two cards, "SMS Reply Rate by Template" and
    "Email Reply Rate by Template", each covering only its channel's
    sends and attributed replies, with a blue (SMS) or purple (Email)
    top edge and a matching "SMS only" / "Email only" pill. Manual and
    media-only buckets are per channel.
54. **Collapsible reply-rate tables (2026-10-15).** Both reply-rate
    cards keep their table inside a 440px scroll area with a sticky
    header; "Expand full list" shows every row, "Collapse list" returns
    to the scroller. No numbers changed.
55. **Card charts (2026-10-15).** Program Submissions (combined): a
    horizontal stacked bar per rep (CA 101 in Army blue, IAU App FS2 in
    Veteran gold), sorted by Combined, with a thin yellow marker at the
    rep's pro-rated goal and "name · total" at the end of the bar; the
    team total is not charted. Opt-outs and Interest replies: a 160px
    donut of the top five templates plus Other with the contact total in
    the center and a legend with name (workflow name when mapped), count,
    and rate. Response Time by Rep: horizontal bars of median business
    minutes, fastest first, green under 15, yellow under 60, red at or
    above (config/conversations.json responseLevels), a dashed line at
    the 60-minute target, reps without a median omitted. All charts are
    inline SVG at a fixed 220px, use the shared palette, and carry a
    data-check attribute; reconciled against their tables.
56. **Chart fixes and email tiles (2026-10-15).** Program Submissions now
    uses a vertical grouped bar chart (CA 101 Army blue, IAU App FS2
    Veteran gold per rep, sorted by Combined) with value labels above,
    names below (abbreviated when narrow), a short yellow tick per group
    at the pro-rated goal, a 0-based integer y axis, and a tooltip kept
    inside the card. Response Time bars scale so the longest reaches
    about 85% of the width; the 60-minute line is drawn where it falls or
    pinned at the right edge with an arrow when every median is under it.
    Email Reply Rate gained four stat tiles for the selected range:
    Emails sent (equals the table total); Bounced, Delivery rate, and
    Opt-out rate are "unavailable" with the reason, verified against the
    docs and the data: GHL's export leaves 99.9% of this account's
    emails at status "sent" (31 delivered and 24 failed out of 54,000
    all-time, never "bounced" or "opt_out"), and contacts carry no email
    DND entry or opt-out date. Nothing is estimated.
57. **Submissions chart marker and tooltips (2026-10-15).** The pro-rated
    goal marker is a short dashed light-gray line. Chart tooltips on the
    grouped-bar and horizontal-bar charts render in a portal on
    document.body with position: fixed and flip left/up near the
    viewport edges, so no card or chart box can clip them; the portaled
    tooltip carries its own dark-card colors.
58. **Email template drilldown (2026-10-15).** Verified first: GHL's API
    exposes no delivery, open, click, bounce, unsubscribe, or spam
    figures for this account's emails (the export keeps them at status
    "sent"; GET /emails/schedule and GET /campaigns are empty because the
    emails are sent by workflows; workflows expose only id/name/status;
    no scope is missing). Template HTML IS readable: GET /emails/builder
    lists 50 templates with a signed previewUrl serving the rendered
    HTML, so a new sync phase (emailTemplates) caches name, folder path,
    HTML, and a normalized text key, refetching only when lastUpdated
    changes. The four stat tiles were removed; each Email Reply Rate row
    opens a modal with the template name, mapped workflow (and the
    matched builder template), sends; a stats row where Delivered,
    Opened, Clicked, Soft/Hard bounced, Unsubscribed, and Spam read
    "unavailable in API" with a "View in GHL" link to the marketing
    emails page, and Replied is computed; a daily sends/replies chart; a
    sandboxed iframe preview (no scripts, forms, or non-image requests;
    HTML sanitized server-side with a CSP) of the builder template whose
    rendered text opens like the cluster (name match preferred, at least
    six opening words required), else the latest send's body labeled
    "preview from last send"; the subject of the latest send read with a
    narrow export; and How this is counted. Message content is served by
    GET /api/email-template, disabled in production until login exists.
59. **Email engagement from the single-email endpoint (2026-10-15).** The
    second verification showed GET /conversations/messages/email/{id}
    carries live engagement (delivered, opened, clicked, failed with the
    provider's error text) while the export stays at "sent"; GET
    /emails/schedule stats cover only email campaigns (none here); the
    Workflows API has no steps; the LCEmailStats webhook is limited to
    marketplace apps; the per-contact unsubscription endpoint needs a
    scope this token lacks; the sender is GHL's built-in LC Email
    (Mailgun under GHL's account), so there is no third-party key to
    add. A new emailStatus sync phase reads emails one at a time, four in
    flight, at most 1,200 per run, re-reading the last 14 days every 6
    hours and freezing older ones as final; a workflows phase caches
    workflow names. The Email Reply Rate table gained Delivered (of
    sends), Opened (of delivered), and Bounced (of sends) columns; the
    template modal shows Delivered, Opened, Clicked, Bounced (hard / soft
    / unclassified from the error text), Pending (not yet reported or
    not yet read), Unsubscribed and Spam as "unavailable in API" with
    View in GHL, and Replied, with an "as of" time and the share of
    emails checked. Workflow names: config/workflow-templates.json first,
    else the email builder template whose text opens like the cluster is
    matched to the workflow with the same normalized name (punctuation,
    case, and spacing ignored), shown with a dotted underline as "best
    match by template name"; "Not mapped" only when nothing matches.
    Reconciled on 20 templates: delivered + bounced + pending = sends in
    every modal, and the table columns equal the modal figures.
60. **Appointments row rebuilt (2026-10-17, owner request).** Four status
    cards (Booked, Completed, Confirmed snapshot, Cancelled) show the total
    with Army and Veteran side by side; Army / Veteran come from the
    contact's tags, except on the Confirmed snapshot where they are the
    program pipeline whose stage the contact sits in (the tag split is in
    Details). Goals apply to the total. Each card opens the appointments
    it counted. A Rates card shows show, no-show, cancel, confirm, and
    reschedule rates plus "attendance not yet marked" for Army, Veteran,
    and total. Definitions: show rate = Showed ÷ (Showed + No-show) among
    appointments scheduled in the period; cancel rate = of bookings
    created in the period, the share now cancelled (one cohort, so it
    cannot exceed 100%; the Cancelled card counts by cancellation time, so
    the two numbers can differ); confirm rate = contacts with an
    appointment scheduled in the period whose opportunity sits in
    Appointment Confirmed (VCN) now ÷ such contacts. Rescheduled uses
    GHL's rescheduledAt stamp, present on 404 of 2,503 cached
    appointments (the owner expected none); masterEventId is empty on
    every event, so a reschedule cannot be linked to the slot it
    replaced and is counted once per appointment. Rep Appointments table:
    Booked (as host = assigned user), Booked by them (GHL createdBy;
    booking-widget bookings have no creator), Showed, No-show, Cancelled,
    show rate, calls per booking (the host's outbound dials to the contact
    in the 14 days before the booking, config/appointments.json; team =
    all dials ÷ all bookings), Army / Veteran split, Leader badges for
    most bookings and best show rate (at least 5 marked appointments).
    Row click opens the rep's appointments with a segment filter whose
    counts reconcile with each column. Verified: card totals equal the
    rep-table totals, every drilldown row count equals its headline, and
    every rep segment equals its column (this month).
61. **Appointment → outcome cohorts and charts (2026-10-17, owner
    request, stages 2–3).** Cohort = distinct contacts with an appointment
    scheduled in the range, anchored to their earliest one, judged as of
    the last sync. Outcomes since the appointment: CA 101 submitted and
    IAU App Submitted (FS2) from milestone events (GHL stage-entry
    times); Appointment Booked (NGT) from the stage history the sync
    observes (time = when seen, within 15 minutes) plus GHL's stage-entry
    time for opportunities already in the stage at the first sync and
    still there (config/appointments.json names the stage); Won / Lost
    from opportunity status with GHL's status-change time. Converted =
    any of the three, first achievement per contact. Contacts whose
    appointment was before the first core sync (2026-10-11) are "history
    unavailable" for the conversion step and excluded from its %, but
    still counted for Showed, Won, and Lost. The funnel steps (Booked →
    Showed → Converted → Won, Lost as a side branch) each count cohort
    contacts on their own, so a no-show can still convert. Post-
    Appointment Losses: contacts lost after a Showed appointment, listed
    with the stage they were lost from (the opportunity's current stage,
    which GHL keeps on a lost opportunity), plus NGT entries in the range
    and what they became (FS2 / won / lost / still open; a contact can
    appear under more than one). Army vs Veteran compares show rate,
    cancel rate, calls per booking, conversion, and won; lower is better
    for cancel rate and calls per booking; within 0.05 points is a tie.
    Charts: grouped bars of Booked / Showed / No-show / Cancelled per rep
    (status colors from the shared palette, dashed tick = booking goal
    pro-rated), a paired horizontal funnel with Army blue and Veteran
    gold, and a Booked vs Showed line (booked by booking time, showed by
    scheduled time). Verified this month: every cohort table figure
    equals its drilldown segment (Army, Veteran, and total), no outcome
    or loss is dated before its appointment, the comparison card equals
    the rates and outcome cards, and every chart equals the table beside
    it.
62. **Leads row rebuilt (2026-10-17, owner request).** New leads = contacts
    created in the selected range (GHL dateAdded), one per contact id;
    the row now follows the selected range rather than defaulting the
    New Leads card to Today. Program = current tags (Army / Veteran /
    Both / No tag). Campaign = current tags matching config/leads.json
    (vcn26, missioncyber, ccnusa, ccusa, ccusa26, ccn26, vcn26 referral;
    ccusa26 added because it is the tag actually on contacts); a lead
    with several campaign tags counts in each column but once in any
    total. Source = GHL's contact source, trimmed and case-insensitive,
    blank = Unknown (73% of this month's leads). Outcomes are judged as
    of the last sync: working stage = live opportunity open and not in
    New Lead or a dead-end stage (DND, Not interested, Unqualified,
    Wrong number, Flagged; program pipelines preferred when a contact
    has several opportunities); touched = any outbound human call, SMS,
    or email in the last 7 days (workflow sends included, person-only
    count shown); appointment booked = any non-deleted appointment;
    submitted = first CA 101 / FS2 milestone, with leads created before
    the first sync marked history unavailable and excluded from that %;
    won / lost = opportunity status; stale = still in New Lead for more
    than 2 days, timed from GHL's stage-entry time, else from creation
    and marked estimated. Headline cards keep their goals and gain a
    daily line with the prior period muted. Cards: program × campaign
    matrix with a donut; outcomes with a horizontal bar chart, campaign
    chips, and a segmented drilldown; new leads by current assigned user
    (reps, other users, Unassigned) with a grouped bar chart; stale new
    leads by user with a drilldown; a source report (leads, share,
    program split, appointment, submitted, won, lost, conversion =
    submitted ÷ leads with history) with a donut of the top 6 sources and
    a conversion bar chart, plus the same table by campaign tag. Verified
    this month: matrix Total, assigned-by-user total, source total, and
    every drilldown equal New Leads Created; outcome rows equal their
    drilldown segments and never exceed the cohort; stale ⊆ still New
    Lead.
63. **Won Opportunities row rebuilt (2026-10-17, owner request).** Won =
    opportunity status = won, once per opportunity id; every dollar is
    Opportunity Value, never cash. Two modes behind a client toggle,
    default Currently Won (snapshot: status won now, current value and
    stage) and Became Won During Period (first won event per
    opportunity in the range, value and stage at the event, reversals
    listed never subtracted). Headline: every pipeline in the connected
    sub-account with Army CA, Veteran G.I. Bill, and Partner Inquiry
    side by side and a donut. Current Programs: Won/Submitted (Fy 27) +
    Enrolled Won (FS2), with a discrepancy pill for opportunities in
    those stages whose status is not won, and a list of other won stages
    so the card plus past semesters equals the program pipelines. Past
    Semesters: FS1, Summer Session 1, Summer Session 2 with the contacts
    assumed to have reached the application stage (current stage in the
    semester's path or lost from it; SS1 and SS2 share one application
    stage, shown on both rows and counted once). Won by Campaign uses
    the leads campaign list, Army / Veteran by pipeline, a contact with
    two tags under each but once in the total. Application → Close Rate:
    FS2 tracked (milestone events plus current stage), FS1 and SS assumed
    from current stage (application / accepted / signed stages, the
    Enrolled/Won stage, and lost opportunities whose last stage was one
    of those); Lost reads zero because GHL moves lost opportunities to
    Not Interested / DND / Unqualified, which is stated on the card. Won $
    by month for 12 months from the first won event per opportunity. The
    old four-card Won section and src/lib/won.ts were removed; stage ids
    live in config/won.json. Verified this month in both modes: headline
    = sum of pipelines (count and $), programs + past semesters = Army +
    Veteran pipelines, every drilldown equals its card, the campaign
    total equals the headline, and each close-rate cohort equals won +
    lost + still + other and its drilldown segments.
64. **Won row scope and chart clipping (2026-10-17, owner edits).** Total
    Won Opportunity Value now covers the Army CA + Veteran G.I. Bill
    pipelines only (headline, donut, pipeline table, drilldown); Entire
    CRM (every pipeline, including Intelagent Partner Inquiry) is listed
    in the card's Details with its own drilldown. Won $ by Month sits
    directly under the headline. Current Programs uses two vertical bars
    (Army FY27 blue, Veteran FS2 gold) with the value and count above
    each. Past Semesters highlights the best semester by won Opportunity
    Value (gold row border, Best badge, brighter bar; the tooltip also
    gives its rank by count). Clipping fixed globally: every chart
    tooltip now renders through the document-body portal with position
    fixed and edge flipping (LineChart, BarChart, StackedBarChart, and
    DonutChart converted; GroupedBarChart, HBarChart, PairedHBarChart,
    MiniDonut, and VBarChart already did); chart containers size to
    their content (.kpi-chart and .chart-wrap no longer use a fixed
    height or overflow: hidden, keeping only a minimum height so cards
    in a row align); the line chart's right-axis label and the last
    x-axis labels of line and bar charts are kept inside the SVG box. A
    programmatic audit of all 24 chart areas at 1440px and 1024px finds
    no SVG, legend, or label outside its container, and screenshots of
    every chart card at both widths were reviewed.
65. **Navigation, section icons, and motion (2026-10-17, owner request).**
    A slide-in glass side nav (same liquid-glass style as the control
    bar, 280px, fixed left) opens when the pointer enters the leftmost
    24px on hover-capable screens at least 900px wide and closes 400ms
    after the pointer leaves it (250ms ease); on touch or narrow screens,
    and for keyboard users via Tab, a small glass edge tab toggles it.
    It lists the six sections with an animated icon, name, and a
    one-line description; clicking scrolls smoothly to the band and the
    band in view is highlighted by IntersectionObserver; Escape closes
    it; prefers-reduced-motion disables the slide and the smooth scroll.
    Section icons are inline SVG with CSS keyframes (envelope into a
    mailbox, ringing handset, chat bubbles with alternating typing dots,
    calendar check drawing in, org tree connecting node by node, coin
    into a piggy bank), each under 2KB, playing once when the band
    heading enters view and looping while hovered or focused in the nav.
    Band headings are 32px / 800 with the icon on the left and the
    description beneath. Chart visuals animate once per page load at a
    20% IntersectionObserver threshold: bars grow from the baseline
    (400ms, 40ms stagger capped at 14 steps), lines draw left to right
    (600ms stroke-dash via pathLength), donuts sweep from zero (500ms
    conic mask), heat-map cells fade in staggered; everything is CSS
    keyed off an "anim" class on <html> that is only added when JS runs
    and reduced motion is off, so numbers, labels, tooltips, and the
    no-JS render are never affected. Current Programs is back to two
    horizontal bars in a card that keeps its own height. Measured: the
    added client code is about 13KB of source (5KB gzipped) plus 10KB of
    CSS; scrolling the full page at 1440px produced 116 frames with a
    worst frame of 19ms and none over 33ms.
66. **Dock navigation (2026-10-17, owner request, replaces the slide-in
    panel).** A macOS-style dock fixed to the left edge and always
    visible: a slim vertical glass strip (about 58px wide, vertically
    centred) with the six section tiles at 32px and no labels. When the
    pointer enters it the tiles grow to a 52px base, the tile under the
    pointer magnifies to 1.6× (about 84px) and its two neighbours to
    1.25× with a 150ms spring-like easing, and the hovered section's name
    and description appear in a small glass label to its right. A white
    dot under a tile marks the band in view. Touch devices keep the rest
    size: one tap shows the label (with a "Tap again to go" hint), a
    second tap navigates. The tiles are buttons, so Tab focuses and
    magnifies them and Enter navigates; prefers-reduced-motion removes
    the transitions and the smooth scroll. Icons were redrawn as 64×64
    app-style tiles (rounded square with a brand blue, gold, or cyan
    gradient and gloss, 2px-aligned strokes, consistent weight) with the
    same hover animations; the band headings use the same tiles with no
    box around them. The page content keeps an 84px left gutter so the
    dock never overlaps a card: measured at 1440px and 1024px the dock's
    right edge is at 70px and the first card starts at 108px.
67. **Dock hidden behind a dot-grid handle (2026-10-17, owner request).**
    At rest only a handle shows on the left edge, vertically centred: a
    2×6 grid of 3px gray dots at 60% opacity inside a 20×64px glass pill
    that pulses once about half a second after the page loads. Hovering
    the handle, or moving the pointer into the leftmost 24px, slides the
    dock in from the left (250ms ease) while the handle fades out; the
    dock is otherwise unchanged (52px base, 1.6× / 1.25× magnification,
    glass labels, active dot). The dock slides out and the handle returns
    400ms after the pointer leaves it. Touch: tap the handle to open, tap
    it again or outside to close. Keyboard: the handle is focusable,
    Enter or Space opens the dock and moves focus to the first tile,
    Escape closes it and returns focus to the handle; tiles are only in
    the tab order while the dock is open. Reduced motion removes the
    slide, the pulse, and the smooth scroll. The content gutter shrinks
    to 28px since only the handle sits in it at rest.
68. **Dock polish (2026-10-17, owner request).** The container behind the
    dock tiles is gone; the tiles float over the page with a soft drop
    shadow (stronger in the dock than on band headings) so they read on
    dark and light bands, and the hover label keeps its glass pill.
    Spacing is 28px between tiles at rest and 18px while magnified. Tile
    colors: Won Opportunities emerald (#22c55e → #15803d) with a white
    piggy bank outlined in gold and a gold coin; Appointments red
    (#ef4444 → #b91c1c) with a white calendar and white check;
    Conversations green (#34d399 → #059669) with white bubbles; Leads
    teal; Submissions blue and Activity cyan unchanged. Every tile has a
    macOS-style gloss: a white top-half gradient at 25% fading out by the
    middle, a 1px lighter inner line along the top edge, and a faint
    darker inner shadow at the bottom, all vector so it stays crisp on
    Retina.
69. **Rep Performance band (2026-10-18, owner request).** A seventh band
    after Won Opportunities, with its own dock tile (person with a bar
    chart, gold / blue). One card per sales rep in config/sales-reps.json
    (reps with no activity still appear), three across, sorted by a
    selectable metric (default combined submissions) with a rank badge
    and a crown for #1. Each card shows a circular photo from the rep's
    new "photo" field (public/reps/…; initials on a brand gradient when
    the file is missing, as for Isabela Estrada), a Full-time /
    Part-time tag from kpiMultiplier, a stats grid with goal pills, a
    daily combined-submissions sparkline, and a goals-met count over the
    six per-rep goals (dials, talk time, bookings, showed, combined
    submissions, quota pacing). Every figure is the rep's row in the band
    it comes from: Rep Call Activity (dials, conversations / connected,
    talk time, first call), Rep Appointments (bookings, show rate, calls
    per booking), Program Submissions (CA 101, FS2, combined vs weekly
    goal, quota pacing, est. commission), New Leads Assigned by User
    (new leads assigned), Response Time (median). Three are computed
    with the same rules as their bands: leads assigned in the range
    (assignment events; unavailable before tracking began), won in the
    range (first won event per opportunity credited to the owner at the
    event, Opportunity Value), and close rate (of the contacts the rep
    submitted in the range, the share whose opportunity is won now).
    Clicking a card opens a modal whose tabs reuse the submissions,
    calls, appointments, and won drilldowns; the drilldown modal was
    split into a shell and a body for this. A leaderboard below lists
    every rep, sortable by any column (click again to reverse), with a
    gold team-average row (mean over reps with a value) and an "Other
    users" row, and the best value per column tinted (ties all tinted;
    lower is better for first call, calls per booking, and median
    response). The old Program Milestones cards and the Charts section
    were removed from the page; their data functions remain for reuse.
    Verified this month: 98 card figures equal their band rows and 119
    leaderboard cells equal the cards.
70. **Login with Sign in with Google (2026-10-18, owner request).** Auth.js
    (next-auth 5 beta, the release that supports Next.js 16) with the Google
    provider. The allow-list lives in `config/users.json` (three addresses:
    diego@, dante@, tonyn@intelagentmedia.com; matched ignoring case; the
    file is re-read when it changes, no restart needed). A Google account
    that is not listed, or whose email Google has not verified, is refused
    inside the sign-in callback, so no session is ever created; the visitor
    lands on `/login?error=AccessDenied` and sees "This dashboard is
    private." Sessions are signed JWT cookies lasting 30 days; the session
    callback re-checks the allow-list on every read so removing an address
    takes effect at once. Protection is two layers deep: `src/proxy.ts`
    (Next 16's middleware) redirects signed-out page requests to `/login`
    and answers `/api/*` with 401 JSON, and every page and route checks
    again through `src/lib/guard.ts` (`requirePageUser` / `requireApiUser`).
    The former "disabled in production until login exists" switches on the
    drilldown, recording, email-template, and sync routes were replaced by
    these session checks. Open without a session: `/login`, `/api/auth/*`,
    Next's own assets, the logo, and rep photos. The 15-minute sync runs
    from `src/instrumentation.ts` without HTTP, so it needs no session.
    Secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `AUTH_SECRET`
    live only in `.env` (names in `.env.example`; the provider is given these
    names explicitly because Auth.js defaults to `AUTH_GOOGLE_ID` /
    `AUTH_GOOGLE_SECRET`). Tested 2026-10-18: the owner signed in and landed
    on the scorecard, a non-listed Google account got the private page with
    no session, and signed-out calls to every API path returned 401.
    GHL access is unchanged
    and read-only. Header shows the signed-in name and a Sign out button;
    nav is hidden when signed out.
71. **Sync resilience after the first hosted run failed with "database or
    disk is full" (2026-10-19, owner request).** The Railway volume was too
    small for the message history. Changes: (a) the cache is checked with
    `PRAGMA quick_check` when the server opens it; a damaged file is moved
    aside as `cache.corrupt-<time>.sqlite` and a fresh cache starts (all data
    re-syncs from GHL). SQLite's journal makes a disk-full write roll back
    cleanly, so this is a safety net, not an expected path. (b) Rollbacks
    after a failed write no longer throw ("cannot rollback - no transaction
    is active" had hidden the real disk-full error). Messages were already
    committed per 500-row page with the cursor advanced per page, so a
    failure keeps everything loaded so far and the next run resumes.
    (c) A run now counts as a successful core sync when the five core
    phases (users, contacts, opportunities, calls, appointments) succeed,
    even if a messaging phase fails; `last_core_sync_ok_at` drives "Last
    successful sync", `last_core_sync_complete_at` records all-phase runs.
    (d) Each run logs cache size and free disk at start and stores a
    `disk_warning` below 1 GB free, shown on both pages. (e) Runs the
    server stopped mid-way are closed as "interrupted" at the next start.
    (f) `src/lib/syncStatus.ts` turns raw errors into plain-English
    sentences; the Mapping page gained an "Automatic data sync" section
    (last core/complete sync, last attempt, explanation, cache file size,
    free disk, integrity, last six runs). Size estimate from the local
    cache: 0.9 GB for Jan–Oct 2026, 80% of it email bodies, growing about
    0.3 GB per month at the October rate, so a 5 GB volume lasts roughly a
    year; trimming stored email HTML would cut that sharply (not done).
72. **Event history migrated from the owner's PC to the host (2026-10-19,
    owner request).** The hosted cache started on 2026-10-19; the PC had
    recorded milestone events, assignment events, and opportunity history
    since 2026-10-11. A login-protected route, `POST
    /api/admin/import-history` (allowed only for addresses under
    `historyImportAdmins` in `config/users.json`; `?dryRun=1` previews),
    merges an export of those three tables plus the first-sync marker.
    Rules in `src/lib/historyImport.ts`: milestone events are keyed by
    (kind, milestone key, opportunity, GHL event time), so the same event
    seen by both copies is one row; a host "baseline" row for an event the
    PC saw happen is upgraded to a real event; history and assignment rows
    are skipped when the host has the same row or one within 36 hours;
    `first_core_sync_at` moves back to the PC's date so "history available
    since" matches. Nothing touches GHL. A dry run against the PC itself
    reported every row as already present (427 / 509 / 13,960 skipped).
73. **"GHL could not be reached" now names the real cause (2026-10-20,
    owner request).** The owner saw every phase fail with "could not be
    reached" after the 1:44 AM run. Diagnosis: that was the dashboard on
    the owner's PC, not the host. Windows put the PC to sleep at 1:50 AM
    and woke it at 9:45 AM; the first sync fired 9 seconds after wake,
    before Wi-Fi was back, and every GHL request failed with "fetch
    failed" until the network returned at 9:49 AM. The live site never
    failed (every host run through 9:53 AM completed), the token worked
    from the PC (one read-only `GET /locations/{id}` returned 200), and no
    401/403/429 appeared anywhere. Two changes so this is obvious next
    time: `src/lib/ghl/http.ts` appends Node's hidden `err.cause` code
    (ENOTFOUND, ECONNRESET, certificate errors) or "timed out" to the
    error text, and `explainError` in `src/lib/syncStatus.ts` gives
    separate sentences for DNS/no-internet, TLS, timeout, refused/dropped,
    and GHL 5xx instead of one generic "network or GHL outage". 401/403
    and 429 were already reported as token permission and rate limit, not
    as outages; that order is unchanged.
74. **Spring Session 1 (SS1-2027) added as a second Veteran semester
    (2026-10-20, owner request).** GHL now has four Spring Session 1 stages
    in the Veteran G.I. Bill pipeline: IAU App Submitted, IAU App Accepted,
    IAU App Signed, and Enrolled Won. The first two and Enrolled Won are
    milestones (`vet_iau_app_submitted_ss1_2027`,
    `vet_iau_app_accepted_ss1_2027`, `vet_enrolled_won_ss1_2027`, reporting
    group `SS1-2027`, grouped by stage name like FS2); Signed is funnel-only
    like its FS2 twin. The sync records their events from this deploy on
    (the existing "newly tracked stage" backfill writes baseline rows for
    anything already sitting there; none were). The key `SS1-2027` was chosen
    because `SS` / `ss1` already mean the historical Summer Sessions in
    config/won.json. `config/ghl-mapping.json` gained a `semesters.list`
    (FS2 default, SS1-2027) and its pipeline dump was refreshed from GHL.
    Scorecard: a Semester dropdown above the two Veteran cards (URL
    `?semester=SS1-2027`; Fall Session 2 is the default and keeps the URL
    clean) drives those cards, the IAU column, chart, totals, goal status,
    and drilldowns of Program Submissions. Monthly quota and commission
    count every semester's IAU submissions whatever the dropdown shows (a
    submission is a submission; the quota must not drop when the page shows
    another semester). Won Opportunities: Enrolled Won (Spring Session 1) is
    a third current-program stage, the Application → Close Rate card gets a
    tracked SS1-2027 cohort, and the past-semesters chart compares against
    both current semesters. Appointment outcomes, NGT follow-up, Leads
    "submitted", and rep close rates treat an IAU App Submitted in any
    configured semester as a submission. Reconciliation before the push:
    GHL's opportunity search (read-only) returned 0 opportunities in each of
    the four Spring Session 1 stages, matching the cache (0 / 0 / 0 / 0);
    the FS2 control stages matched exactly (73 / 5 / 27).

75. **Semester dropdown moved into the first Veteran card (2026-10-20, owner
    request).** The standalone row between the Army and Veteran cards (note
    plus select) is gone. The dropdown now sits at the right end of the title
    row of the Veteran "Application Submissions" card, level with the yellow
    heading, as a small "Semester" label and a dark glass select that matches
    the card. The Goal badge stays where it was. The explanatory sentence
    became the dropdown's tooltip (also exposed to screen readers). Behaviour
    is unchanged: the choice still lives in the URL and still drives both
    Veteran cards, the IAU part of Program Submissions, and the drilldowns.
    Because the card opens a drilldown on click, the picker stops its own
    clicks from bubbling to the card (verified with real mouse events). The
    KPI shell gained an optional title-row slot (headRight) so other cards
    can take a small control the same way; every card's title row has the
    same minimum height so neighbouring cards still line up. On phone widths
    the dropdown wraps under the title at full width.

76. **All Railway secrets rotated on 2026-10-21 after Railway's
    environment-variable breach (owner).** Railway reported a breach of
    stored environment variables, so every secret the host held was treated
    as exposed and replaced: the GHL Private Integration token
    (GHL_PRIVATE_TOKEN), the Google OAuth client secret
    (GOOGLE_CLIENT_SECRET), and the host session secret (AUTH_SECRET on
    Railway, kept locally as AUTH_SECRET_PRODUCTION). The owner rotated the
    GHL token and Google secret at their sources and updated both .env and
    Railway Variables; the session secret was regenerated locally (32 random
    bytes, base64) and copied to Railway, which signs out every existing
    live session. Local verification after the rotation, with no secret
    printed: one read-only GET /locations/{id} with the new token returned
    200; Google's token endpoint accepted the new client id and secret
    (a deliberately fake authorization code was rejected as invalid_grant,
    not invalid_client); .env holds exactly one line per variable with no
    commented-out or duplicate old values. GHL_LOCATION_ID is an identifier,
    not a secret, and was not changed. ANTHROPIC_API_KEY is not stored on
    Railway and, per the owner, stays off it for now. Old values should be
    revoked at their sources (GHL token deleted, old Google secret removed)
    once the new ones are confirmed working.

77. **Hosting moves from Railway to Render (2026-10-22, owner decision after
    Railway's environment-variable breach).** The repo now carries a Render
    Blueprint, render.yaml: one Node web service named vcn-ghl-dashboard in
    Ohio on branch main, build "npm ci && npm run build", start "npm start",
    Starter plan, health check on "/", Node 24 pinned (NODE_VERSION, plus
    the existing .node-version and package.json engines), a 5 GB persistent
    disk at /data, and DATA_DIR=/data, TZ=America/New_York, PORT=3000 set in
    the file. The six secrets and host-specific values (GHL_PRIVATE_TOKEN,
    GHL_LOCATION_ID, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET,
    AUTH_URL) are declared with sync:false so they are typed into Render's
    dashboard and never live in the repo. railway.json was deleted and
    .env.example now describes Render; docs/DEPLOY.md holds the deploy
    steps. No app behaviour changed: the server already read PORT (Next
    reads it at start) and DATA_DIR (src/lib/db.ts), and a production build
    started against an empty data folder on a custom port created the cache
    in WAL mode, answered / with a redirect to /login (Render counts 2xx
    and 3xx as healthy, checked against its docs), and ran the scheduler's
    first sync five seconds after boot. Health check on "/" rather than
    "/login" is the owner's choice. Event history recorded on the old host
    is carried over through the import-history route after Render's first
    sync, then the Railway service is deleted.

78. **Mapping page sync times and honest phase counts (2026-10-22, owner
    request).** (a) The Mapping page's top bar said "Last successful sync:
    Oct 20, 10:47 AM" while its Automatic data sync section said Oct 22. The
    top bar was reading the last successful *account check* (the manual
    "Sync from GHL now" run, kind "mapping"); the section and the scorecard
    read the automatic core sync (sync_state last_core_sync_ok_at). The top
    bar now reads that same state, and the manual check is shown separately
    as "Account check (this page)" with its own attempt status. The coverage
    table's "Milestone achievements" row likewise now uses the first
    automatic sync, not the account check. (b) "calls 0" in a completed run
    summary did not mean "zero new calls since the last run". Calls and
    messages are read from one day before the previous run onward, so a
    normal run reported about 330 for calls even with nothing new, and a 0
    meant GHL's export answered with nothing for a window the cache already
    held records in (seen on local runs 465 and 472 for calls and 467 for
    messages, each between runs that returned ~334). The phase had not
    failed; the next run's overlap re-read filled the gap. Summaries now
    say "calls +N new (M re-checked)" for the incremental phases, and when
    the export returns nothing for a window with cached records the summary
    says so explicitly, the phase stays successful, and the cursor is held
    so the next run re-reads the window instead of assuming it was synced.
    The Mapping page explains how to read the counts and that pre-2026-10-22
    rows show the old plain count. (c) Bug fixed on the way: the sync's
    rollback helper called itself instead of SQLite's ROLLBACK, so an error
    inside a transaction would have left the transaction open; it now
    issues ROLLBACK.

79. **Sync run time budget, over-long warning, and a call/message re-pull
    route (2026-10-22, owner request after the host hung and dropped Oct 21
    calls).** Two problems on the live host at 11:30 AM. (a) A run that
    started 10:24 was still "running" at 11:42 (78 min for a normally
    6-minute job). The database lock treated any unfinished run younger than
    90 minutes as still running, so the 15-minute scheduler skipped every
    tick and no sync ran, with no warning until the 90-minute stale mark.
    There was no overall time budget on a run, so a phase looping against a
    flaky GHL (that morning GHL also threw 401s during the secret rotation
    window and returned empty call exports) could run far past the cycle.
    Fix: a run now self-stops after 20 minutes (RUN_BUDGET_MS) — the current
    phase returns what it has (incremental phases keep their per-page
    checkpoint and resume; full-read phases re-read next run), later phases
    are skipped, and the run finishes as partial, releasing the lock. The
    stale lock dropped from 90 to 30 minutes as a crash backstop. Both the
    scorecard and the Mapping page now flag a run still running past 30
    minutes (runningTooLong) instead of showing a plain "running" pill.
    (b) Oct 21 reconciled: GHL's Outgoing report (322 outbound calls; Sam R.
    76, Michael Nieves 61, Isabela Estrada 56, William Bobier 51, Miguel
    Torres 47, Anthony N. 31) matches a complete cache and a fresh read-only
    GHL export exactly, per rep. The counting rule is correct (outbound,
    non-automated, distinct call id, attributed to the owning user). The
    host showed only 148 because its calls cursor had advanced past Oct 21
    during empty-window runs (the bug fixed in #78/fc20495) compounded by
    the morning 401s, so the window was skipped. The time column differs by
    design: the dashboard sums connected talk time from each call's duration
    (8h 58m here) while GHL's report total includes ring/setup time (9h
    58m); the call counts are identical. To recover a skipped window, a new
    admin-only route POST /api/admin/resync (same auth as import-history,
    writes only the local cache's sync_state, never GHL) moves the calls
    and/or message cursors back to a date so the next automatic sync
    re-reads from one day earlier; the re-read upserts by id, so nothing
    duplicates. After deploy it is called once with from=2026-10-20 for
    calls and messages to re-pull the host.

80. **Weekly sales report email (owner request 2026-10-22).** A Monday-to-Sunday
    summary emailed every Sunday at 5:00 PM America/New_York from
    info@intelagentmedia.com over Gmail SMTP (GMAIL_USER / GMAIL_APP_PASSWORD
    in .env; smtp.gmail.com:465, a small SMTP client on Node's tls module so
    no mail library was added) to the recipients in config/weekly-report.json
    (diego@, dante@, tonyn@). Sections, in order: headline numbers this week
    vs last week vs goal with change arrows (combined submissions with CA 101
    and each semester's IAU part, dials, talk time, booked / completed / show
    rate, leads created / assigned, won count and Opportunity Value); the rep
    leaderboard ranked by combined submissions with goal attainment, week-
    over-week change, top performer and biggest improver; month-to-date pace
    (per rep and team submissions vs quota, projected month end at the
    current pace, needed per working day on a Monday-to-Friday calendar,
    semester totals for FS2 and Spring Session 1, estimated commission);
    funnel leads -> appointments -> submissions -> accepted -> won this week
    vs last plus the matched-cohort lines from Lead Outcomes; pipeline health
    (stale leads under the configured rule, untouched leads, Awaiting
    Supervisor Approval with aging buckets from GHL's stage-entry time,
    unassigned leads, dead-end / lost counts, stale conversations); a four-
    week trend table; flags (reps under 50% of goal, show-rate drops of 10+
    points, opt-outs and email bounces, past appointments still unmarked,
    sync problems, anything unavailable); three tips; a footer with the date
    range, data-as-of sync time, and links to the dashboard and Mapping page.
    Every number comes from the same functions the scorecard calls
    (src/lib/weeklyReport/data.ts reuses metrics, submissions, repCalls,
    appointments, leads, wonRow, commission, conversations, messaging, and
    repPerformance for the report week, the prior week, the four trend
    weeks, and the current month); nothing is re-implemented or estimated,
    and "unavailable" appears wherever the dashboard would show it. Two
    notes: submissions count every semester (the quota rule) rather than the
    semester chosen on the page, and the stale-lead rule is the dashboard's
    configured staleAfterDays (2 days in config/leads.json), with a separate
    "not touched in 7 days" line, so the owner's "7-day rule" is reported
    under its own label rather than silently redefining the card.
    Narrative: only the trend commentary, the projections wording, and the
    three tips come from the Anthropic Messages API (ANTHROPIC_API_KEY,
    model claude-sonnet-5-5 in config/assistant.json). The model receives
    the computed numbers as pre-formatted strings and may not compute or
    invent any; every number in its reply is checked against that payload
    and the whole narrative is dropped (numbers-only email, reason logged)
    if a number is new, the call fails, times out, is cut off, or is not
    valid JSON. Delivery: a one-minute scheduler tick (src/instrumentation.ts)
    sends when the week's send time has arrived and config enabled is true;
    the cache's weekly_report_sends table holds exactly one scheduled row per
    report week (partial unique index) claimed before the send starts, so a
    restart or redeploy can never send a week twice, and a server that was
    down at 5 PM still sends when it comes back within catchUpHours (48).
    One SMTP failure is retried once after 20 seconds; the result (scheduled
    or test, attempts, narrative included or why not, errors) is logged on
    the Mapping page. Testing: GET /api/admin/weekly-report?week=YYYY-MM-DD
    renders any week in the browser (format=html|text|json, narrative=0 to
    skip the API call); POST with {week, to} sends a [TEST] copy to one
    address, which must be a configured recipient or an allowed sign-in
    address; both require a historyImportAdmins user. The schedule ships
    with enabled: false until the owner approves the test send.
    Theme (owner request 2026-10-24): config/weekly-report.json has
    "theme": "light" | "dark". Light is the dashboard's light bands; dark is
    its dark bands (near-black navy page, deep-navy gradient cards with
    #223750 borders, white headings, yellow section kickers, cyan goal bars,
    green/red pills re-tinted for contrast, light-gray body text, all from
    src/styles/tokens.css). The layout is identical; only the palette in
    src/lib/weeklyReport/render.ts changes. The preview route takes
    ?theme=light|dark (and POST {theme}) to compare; test subjects carry
    [light] / [dark]. Default stays light until the owner chooses.
    Delivery (owner request 2026-10-24): the subject carries the week's range
    with the year ("VCN Weekly Sales Report · Oct 12 – Oct 18, 2026") so Gmail
    never threads one week's report under another's and trims "repeated"
    sections; test sends add "· sent <time>" so every test is unique. Gmail
    clips an HTML part over about 102 KB (measured as sent, encoding
    included), so the renderer keeps the HTML small: the font family is set
    once per table cell and inherited by the text inside it, labels are
    uppercased in code rather than with CSS, whitespace between tags is
    dropped, and photos stay inline CID attachments (never base64 in the
    HTML). The mailer sends the text parts as 8bit when the server advertises
    8BITMIME (Gmail does), falling back to quoted-printable; base64 would have
    added a third to the size. Last week's report rendered at about 80 KB per
    theme (81 KB on the wire); the section redesigns still to come must stay
    inside that budget.
    Trend charts (owner request 2026-10-24): section 6 shows two PNG line
    charts (submissions and won on one panel; dials and appointments booked
    as two panels with their own scales, never two axes on one plot) drawn by
    src/lib/weeklyReport/charts.ts with the image renderer that ships inside
    Next.js (next/og: Satori + resvg), so no dependency was added. The lines
    and dots are an SVG image, the labels real text in Manrope from the TTF
    files in public/fonts (OFL), rendered at 2x and shown 560 px wide, styled
    for the active theme, attached as inline cid: images (never base64 in the
    HTML). The curve is monotone (no overshoot), the current week is
    highlighted, and a compact caption row per week keeps the exact figures.
    Flags carry a short label and sort red, yellow, note; tips are numbered in
    the accent color; the footer has two buttons and one muted paragraph.

81. **Midweek check-in and the live schedule (owner approval 2026-10-24).**
    The Sunday report goes out at 5:00 PM New York in the dark theme to diego@,
    dante@, and tonyn@intelagentmedia.com (config/weekly-report.json:
    enabled true, theme dark). A second email, the Wednesday 3:00 PM midweek
    check-in (config midweek block, shipped with enabled false until the
    owner approves the test), covers Monday through the send time against the
    same Monday-to-Wednesday window last week, built by the same data module
    (buildWeeklyReport for the week so far) and rendered from the same pieces:
    the brief sentence, the six headline tiles with goal bars against the FULL
    weekly goal (not pro-rated), a "to finish the week" row (the gap to each
    weekly goal spread over the working days left, team and per rep, with
    "below pace" when a rep's submissions trail the goal spread evenly over the
    working days done), compact rep cards, the flags that need action before
    Friday (unmarked appointments, stale conversations, reps below pace, plus
    any sync or data flag), two model-written tips with the same grounding
    check, and the footer buttons. Same idempotency (a second unique index on
    kind = 'midweek'), the same single retry, and the same Mapping-page log,
    where both schedules show their next send time. The admin route takes
    report=weekly|midweek, a preview-only asOf instant, and action=check,
    which proves Gmail authentication, the Anthropic key, and the once-per-
    week guard (a rolled-back double insert) on the host without sending.

82. **Midweek check-in enabled (owner approval 2026-10-25).** After reviewing the
    test send and the Wednesday-3PM-as-of preview, the owner approved the
    check-in. config/weekly-report.json now has midweek.enabled true; the first
    scheduled send is Wednesday 2026-10-28 at 3:00 PM New York to the same three
    recipients, dark theme. Verified on the host with
    /api/admin/weekly-report?action=check after the deploy.

83. **Roles and the rep dashboard, step 1 (owner request 2026-10-26).**
    Two roles. Admins are the addresses under admins in config/users.json
    (diego@, dante@, tonyn@intelagentmedia.com; the old allowedEmails name is
    still read) and keep everything they had. Sales reps sign in with the
    Google account in the new signInEmail field of their entry in
    config/sales-reps.json (empty until the owner supplies the seven
    addresses; both files are read from disk with a change check, so no
    restart is needed). The role is looked up on every request, never stored
    in the session cookie. src/proxy.ts and src/lib/guard.ts enforce it: a
    rep may open only /me, /invoices, and /api/me/*; every other page sends
    them to /me and every other route answers 403, so a rep can only ever
    receive their own data (?as= is ignored for reps). Admins open any rep's
    view with "View as rep" on the Rep Performance cards and leaderboard
    (/me?as=<GHL user id>). /me uses the same design system (control bar
    with the date-range picker, bands, dock) and its first section, My
    scorecard, shows Today / This Week / This Month (plus the selected range
    when it is a different period) for dials, talk time, appointments booked,
    completed, show rate, submissions split Army CA 101 / Veteran IAU per
    semester, and won with Opportunity Value, each figure taken from the
    rep's own row of the team scorecard's functions with the rep's own goals
    (multiplier or override). A weekly-rate goal is shown as text on the
    Today column instead of a one-day share. GET /api/me/whoami returns the
    caller's own role for checking a new sign-in.

84. **Rep dashboard, step 2: the remaining sections (owner request 2026-10-26).**
    /me now has all eight sections. My pace: month-to-date combined
    submissions vs the monthly quota (the Program Submissions month-to-date
    columns) with an even-pace marker, projected month-end and needed per
    working day (the weekly report's working-day arithmetic), and a weekly
    goal streak judged week by week with the rep's own weekly submissions
    goal. My commission: this month's estimate with the calculation beside it
    and six months of history, priced by commissionBetween month by month,
    every amount labeled estimated. My leads: four action lists over the
    rep's current assignments (replies waiting from the unread inbound
    conversation snapshot; untouched for touchWindowDays; stale in New Lead;
    awaiting supervisor approval with age), judged by buildLeads with the
    Leads section's rules, each row linking to the contact in GHL. My
    appointments: upcoming this week as host, and past Confirmed/New
    appointments of the last 60 days to mark in GHL. My pipeline: live
    opportunities by stage per program pipeline (snapshot, open/won/lost,
    Opportunity Value). Team leaderboard: the admin's Leaderboard component
    on computeRepPerformance with the same inputs, the rep's row tinted and
    tagged "You", drilldown links stripped (full visibility is the owner's
    decision). Best call times: the rep's own heat map (heatBundle filtered
    to their dials), opening on the connected rate. The semester picker and
    range picker are path-aware so they stay on /me.

85. **Invoices (owner request 2026-10-26).** A rep's invoice for a month is
    the commission estimate from their plan for that month, itemized by the
    contacts that earned it (src/lib/invoices/lines.ts prices each
    submission or won with the same rules as commissionBetween and reconciles
    its total against it; a mismatch blocks sending). Months become available
    on the 1st of the following month; the current month is a live preview;
    a month with nothing to invoice cannot be sent. "Send for review" (rep
    only, never an admin viewing as the rep) freezes the amount and the
    lines, renders a PDF with a dependency-free writer (src/lib/invoices/
    pdf.ts: Letter, Helvetica, WinAnsi), stores it with status Submitted in
    the new invoices / invoice_events tables, and emails it from the
    configured sender (config/invoices.json; Gmail setup as the weekly
    report) to the review recipients with an approve link and the PDF
    attached (src/lib/mailer.ts gained attachments). Every approver listed
    in config/invoices.json (diego@ and dante@) must approve before the
    status becomes Approved; any admin may then mark it paid. The rep is
    emailed (at their signInEmail) when it is sent, at each approval, when
    approved, and when paid; failures are recorded as events and shown on
    the invoice. Pages: /invoices (reps: their months and statuses; admins:
    every rep × month with Draft / Submitted / Approved / Paid, the live
    draft estimate, Approve / Mark paid / PDF; ?as=<user id> opens a rep's
    view) and /invoices/<YYYY-MM> (the itemized invoice with its status
    history). Routes: POST /api/me/invoices, GET /api/me/invoices/pdf, POST
    /api/admin/invoices. All invoice data lives in the dashboard's cache;
    nothing touches GHL.

86. **Rep dashboard edits (owner request 2026-10-27).** Header: photo at
    144 px, the block left-aligned with the content. New first section "My
    overview" with three tiles: commission earned this month (the month-to-
    date estimate with its calculation), the next milestone under the rep's
    plan (submission-retro: submissions left to unlock the retro rate with a
    progress bar to the threshold, "Retro unlocked" once reached; won-tiered:
    wons left at the first-tier rate; per-won-flat: the current rate), and
    the rep's rank by combined submissions this month with the change vs
    last month. Order is now overview, pace, scorecard, then the rest. My
    pace: the quota bar is green when at or above the even pace (yellow /
    red only when behind), the hero shows the Opportunity Value behind the
    month's submissions and the commission estimate, and the week tiles are
    replaced by a bar chart of combined submissions per week (last 8 weeks
    plus the current one, dashed line at the weekly goal, green when met)
    with a this-week-vs-last-week pill; the streak tile stays. My scorecard:
    one tile per KPI for the range selected in the control bar (default This
    Week) with the goal pro-rated to the range, the Met / On Track / Missed
    pill, the "by now" mark, and the previous-period change inline, as the
    team's KPI cards do.

87. **Rep dashboard edits, round 2 (owner request 2026-10-27).** My overview:
    the commission figure counts up from $0 and the milestone bar fills from
    0 on first reveal (1.2 s, eased; src/app/me/Animate.tsx), both skipped
    under prefers-reduced-motion. Bands on /me alternate every two sections
    (overview and pace dark, scorecard and commission light, and so on); the
    admin scorecard is unchanged. My pace: the quota bar is the accent blue
    with the even-pace mark; the headline is "15 of 20" plus this month's
    commission estimate with its calculation as the sub-line (the
    Opportunity Value line is gone); a "Potential" line states what the
    month pays at the plan's next threshold (retro threshold for
    submission-retro reps, the first-tier count for won-tiered reps, none
    for per-won-flat) and how much more than today; the weekly chart
    (src/app/me/WeekChart.tsx, client) brightens and lifts a hovered bar with
    a tooltip (week, count, commission earned that week) and opens a modal in
    the admin drilldown style listing the week's submissions with the
    commission each earned, priced by its month's rules (lines.ts
    repSubmissions plus the invoice line pricing), with a monotone trend
    curve across the bar tops; a motivational line from a set of 30 original
    lines (src/lib/me/mottos.ts) rotates daily under the chart title in the
    yellow accent.

88. **Reporting group follows the contact's current tags (owner report
    2026-10-28).** Myles Daniels' opportunity "MD Goated" was moved into
    "CA 101 submitted" at 8:04 PM ET on Oct 27 and the 8:07 PM sync recorded
    the milestone event, but the contact did not carry the fy27 tag until
    10:46 AM the next morning, so the event was filed "unclassified" and the
    Army CA 101 card never counted it: the reporting group used to be
    evaluated once, at the moment the event was first observed, and never
    again. Now every sync, after the opportunities phase, re-evaluates every
    milestone and won event in a tag-based stage (CA 101 submitted,
    Supervisor Approval) against the contact's tags as cached in that run
    (contacts are re-read before opportunities) and re-files the ones that
    differ, in either direction (src/lib/sync/core.ts refileTagBasedEvents).
    The server log and the manual sync route's reply say how many moved. The card's "not counted" line now
    says the contact has no FY27 tag yet and that it counts once the tag is
    added in GHL; the counting notes explain the tag timing. Opportunities
    created directly in a milestone stage were already recorded (the first
    sighting of an opportunity in a tracked stage records the event, dated by
    GHL's stage-entry time or the creation time; the per-run backfill catches
    any still missing) — verified against the cache: no opportunity in the
    CA 101 stage lacks an event. Nothing is written to GHL; the dashboard
    cannot add the tag for a contact that lacks it.

89. **Rep start and end dates (owner request 2026-11-17).** A rep entry in
    config/sales-reps.json may carry startDate and/or endDate (New York
    calendar days, inclusive). Isabela Estrada left on 2026-11-08 and keeps
    her entry with that endDate; nothing is deleted. The rule everywhere: a
    rep is on the roster for a range when they are on the team on the range's
    last day (today for a period still in progress), so Rep Performance, the
    leaderboard, Program Submissions rows, the per-rep rows of calls,
    appointments, response times, leads, the drilldowns, and the Sunday report
    and midweek check-in (both go through the same roster functions) list the
    same people for the same dates. A former rep's activity inside a range
    that ends after their last day sits under "Other users, not sales reps",
    named as a former rep, and their own card returns for any range ending on
    or before their last day; their commission, invoices (months through
    their last one), and drilldowns stay correct. Goals: every per-rep goal is
    the rep's rate applied to the days they were on the team inside the
    period (src/lib/goals.ts repGoals), and the team goal is the sum, so the
    weekly combined-submissions goal and the other per-rep sums follow the
    roster on each date instead of a head count; the basis text names reps
    counted for part of the period. The monthly quota is pro-rated the same
    way (configured quota × days on the team ÷ days in the month, whole
    submissions) and the pacing colors judge against the rep's own elapsed
    tenure; pace projections and needed-per-day use the rep's own working
    days; the /me streak and weekly chart mark weeks before a start date as
    not judged. Sign-in works only while on the team (checked on each request
    against today's New York date). The team-wide weekly goals in
    config/goals.json teamPerWeek (leads assigned 200, new leads 200) are fixed
    totals, not sums per rep, and are unchanged; converting them to a per-rep
    rate is an owner decision. (Jorge A., start 2026-11-16, is added in the
    following commit once the owner confirms the GHL user match.)
    Jorge A. added 2026-11-17 with startDate 2026-11-16, mapped to GHL user
    R8AguELhlH1L0Pfw8nEk ("Jorge C." in GHL, same email; the owner confirmed
    the match), full-time (kpiMultiplier 1), monthly quota 20, plan
    submission-retro, sign-in Consistentjorge@gmail.com, photo
    public/reps/jorge-a.jpg (initials until the file is added). His November
    quota and goals are pro-rated from Nov 16 (15 of 30 days: quota 10).

90. **IAU App Submissions tile follows the semester dropdown; Spring Session 1 is
    the default semester (owner request 2026-11-17).** The default semester in
    config/ghl-mapping.json semesters.list is now SS1-2027 (Spring Session 1),
    so the two Veteran cards, the IAU column of Program Submissions, the IAU
    tile on every Rep Performance card ("IAU App Submissions · SS1 '27"), the
    rep submissions drilldown, and the rep's /me scorecard open on Spring
    Session 1; the Semester dropdown (Submissions section on the scorecard;
    above the scorecard and the leaderboard on /me) switches all of them
    together, and Fall Session 2 stays one choice away. The /me scorecard
    gained its own "IAU App Submissions · <semester>" tile (no goal) with the
    other semesters' count noted under it; its Submissions tile, the combined
    goal, the monthly quota, commission, and the weekly reports keep counting
    every semester. The Rep Performance tile label carries the semester's
    short name instead of "(semester shown)".

91. **My overview redesign and bounties (owner request 2026-11-18).** The
    rep dashboard's first section has three taller cards. Card 1, Momentum:
    this week's combined submissions against the rep's weekly goal with a
    thin bar, what the next submission is worth under the plan (the retro
    rate once unlocked), the pay ladder (what the month pays at the quota and
    at the retro threshold; won plans show their tier), the Army / Veteran
    split this month, and the last submission; once the month's commission
    estimate reaches $1,000 the card becomes "Commission earned this month"
    with the count-up and keeps the smaller lines. Card 2, Next milestone: the
    plan's threshold as a donut (the admin cards' DonutChart) with the count
    in the centre and the "N more to unlock" line beside it, green once
    reached, plus the projected month-end and the needed per working day
    (the My pace arithmetic, shared through monthPaceFor). Card 3, Bounties:
    the rank line first ("#3 of 7 this month"), then the bounties from the
    new config/bounties.json: the weekly bounty ($200, first rep in the
    Monday-to-Sunday New York week to reach 6 combined submissions, CA 101 +
    IAU App for every semester) with the rep's own mini bar, the leader,
    "ends Sunday 11:59 PM", and "Claimed by <name> on <day>" once someone
    reaches the target; and the semester bounty ($1,500, most IAU App
    Submissions for Spring Session 1 since tracking began) with the rep's
    count, place, the leader's count, and the gap. Counts are the same
    first-entry-per-contact milestone events as Program Submissions,
    credited to the opportunity owner at the event; standings cover the reps
    on the team on the day. Weekly winners are stored in the cache table
    bounty_claims the first time a claim is seen (from the week containing
    the config's "since"), so the record survives later re-filing; earlier
    weeks are backfilled from events. The admin Rep Performance section shows
    the same board as a compact card above the leaderboard, and the Sunday
    report's leaderboard section carries a bounties line. Nothing here
    writes to GHL; the payout decision stays with the owner.

92. **Rep dashboard rounds 1-7 and the payroll invoicing system (owner
    requests 2026-11-19 to 2026-11-25).** Rep views never show Opportunity
    Value: every rep API response passes through src/lib/me/repSafe.ts,
    which strips the value keys (and recording ids) and warns if one slips
    through, and tests/rep-views.test.mjs (npm test, against a running dev
    server) signs in as the admin and every active rep, fetches /me, the
    invoice pages and every /api/me/drilldown kind, and fails on any value
    key or "Opportunity Value" phrase while confirming the admin still sees
    it. The /me page is now overview, submissions, pace, activity (Calls
    Made, Talk Time, the rep's own call activity row and heat map; no
    recordings), appointments (upcoming, outcomes to mark, rate cards, a
    clickable outcomes donut, NGT and losses, Army vs Veteran, Booked vs
    Showed), pipeline (a fixed stage set per program with "View all stages",
    plus the Needs a call card: open leads in the configured stages with no
    outbound human call for 14 days, measured from the last call or the
    stage entry; config/leads.json needsCall; also a Rep Performance metric
    and a midweek check-in flag), and My invoices. My scorecard, My
    commission, My leads and the Team leaderboard were removed from /me.
    Payroll: config/payroll.json holds base pay per rep, bi-weekly periods
    from Mon Nov 30 2026, the 20-dial worked-day rule, the unpaid holiday
    list (Nov 27 optional: paid at the daily rate as an extra line when
    worked), recipients (To info@, Cc the admins as a real Cc header),
    numbering (VCN-<initials>-YYYYMMDD-BASE|COMM) and payment terms. The
    daily rate is the monthly base over the weekdays in the month minus
    holidays; a base invoice is half the monthly base minus a deduction per
    non-paid day plus weekly bounties won in the period; a commission
    invoice is the month's plan commission (commission-only reps carry
    bounties there). Attendance overrides (PTO, sick, company holiday,
    excused) pay the day and are logged; a day on a sent base invoice is
    refused. The rep sees an attendance calendar and their invoices with a
    Send button once the period ends; sending freezes lines and total,
    stores the branded PDF and emails it. The admin Invoices page has due
    tiles, every rep's invoices with filters, Approve (Diego and Dante),
    Mark paid, PDF, Preview PDF (rendered live, never stored) on every row,
    CSVs, the attendance strips with clickable red days that pre-fill the
    override form, and the log; the rep is emailed at each status change,
    and a monthly summary goes to the owner on the 1st at 9 AM New York
    (once per month, guarded in sync_state). The two invoices from the old
    flow were migrated into payroll_invoices and marked as such. Nothing
    here writes to GHL.

93. **One submission ledger; the rep pages reconcile with the admin table
    (owner request 2026-11-25).** The owner compared William's admin
    Program Submissions row (8 this month) with his rep page (6). The two
    pages were read from different caches: the live host had seen two CA 101
    submissions (Nov 13 and Nov 15) that the local development cache never
    observed because its server was off while those opportunities passed
    through the stage; each environment agreed with itself. Two things were
    still wrong and are fixed. (1) The admin table's Combined column counted
    only the selected semester's IAU App submissions while the rep page, the
    goal, the quota, commission and the invoices count every semester; the
    Combined column now counts every semester (William's October row went
    from 8 to 18, matching his $1,350 commission), the IAU column keeps the
    selected semester with "+N other sem." under it, and the per-rep
    drilldown lists every semester. (2) Counting paths are unified:
    firstEvents() returns one row per contact in time order for every
    caller; submissionLedger() in src/lib/submissions.ts is the single list
    of counted submissions and the table rows, submissionEvents (commission,
    bounties, Rep Performance), repSubmissions and the invoice lines, and
    the semester bounty are counts or filters of it; the rep's Combined card
    carries the range's est. commission from the same computeCommission
    call as the admin cell, with a note for paid wons that sit on no card
    (Veteran-pipeline wons outside every semester's Enrolled Won stage,
    which is how Johnny's October cards summed to $3,250 against a $4,000
    total). src/lib/reconcile.ts + /api/admin/reconcile compare, for every
    rep and for Today / This Week / This Month / Last Month, the admin row
    (combined, CA 101, IAU App, commission; rank and month-to-date for this
    month) with every figure the rep pages compute, and
    tests/reconcile.test.mjs fails on any difference and also compares the
    rendered HTML of both pages through data-* hooks. `npm run check`
    (typecheck + the suite) is the deploy gate; `npm run build` runs the
    reconciliation first when a dashboard is reachable and says so when it
    is not (the Railway build machine has no data).

94. **Google Sheets tracker cross-check, read-only (owner request
    2026-11-30).** The team logs every submission in a Google Sheets
    enrollment tracker (one tab per rep, weekly blocks of 15 slots). The
    whole tracker is published to the web and config/tracker-sheets.json
    holds that address; the dashboard discovers the tab ids from the pubhtml
    page and reads each tab as CSV (pub?gid=<id>&single=true&output=csv), so
    no Google account, API key or Railway variable is needed. Tabs map to
    reps by name (Tony N, Michael Nieves, Miguel, William, Jorge A); Jesse,
    Sebastian, Bryan Herrera, Legacy (Other Reps), Sync Log and Lists are
    ignored; any other tab is listed as "needs a decision" on the Mapping
    page, on the card and in the alert, and is not compared. A row is a
    logged submission when First Name, Last Name and Submission Date are
    filled. After every automatic sync (outside the sync's phases, so a
    Google outage never marks a sync partial) src/lib/tracker/run.ts
    compares each tab with the submission ledger (decision 93) for the
    current and the previous calendar month: a logged row and a counted
    submission match when phone or email agree, or the names agree (exact,
    same last name and first initial, or a small spelling distance), and the
    dates are at most 3 days apart; each side is used once. What is left is a
    mismatch with a likely reason from the cache: wrong GHL stage, wrong
    pipeline, missing fy27 tag, different owner at the event, date off,
    logged twice, no stage-entry event on record, no opportunity, not found
    in GHL (logged but not counted); not logged, logged on another rep's tab,
    date off (counted but not logged). For this the contacts sync now also
    stores each contact's email and phone (GHL's contact list carries both;
    verified 2026-11-30), two new columns on the contacts table. Results are
    stored in tracker_checks; every mismatch ever seen is kept in
    tracker_mismatches with first/last seen, resolved and alerted times. The
    admin Rep Performance section gets a "Tracker vs dashboard" card (per
    rep: matched / logged-not-counted / counted-not-logged for each month,
    status, and a Details drilldown of the unmatched rows with reasons and
    GHL links, plus the matched pairs); the Mapping page gets a "Tracker
    cross-check" section (sheet, tabs, last checks, alert log).
    /api/admin/tracker returns the last report, ?run=1 runs a check now,
    ?preview=1 renders the alert email, POST {action:"test-email"} sends it
    to the signed-in admin only. Alerts: once a day at 7:00 PM New York an
    email from info@ to diego@ and tonyn@ lists the mismatches not carried by
    an earlier email, grouped by rep with the reason; skipped (and the skip
    logged in tracker_alert_sends) when there is nothing new; 4-hour catch-up
    window; production only unless TRACKER_SCHEDULER=1. The sheet is
    reference only: it never changes a dashboard number, and nothing is ever
    written to the sheet or to GHL.
    Same day: sheet rows whose Pipeline Stage is "No Submission" or "Lost"
    are not logged submissions (notLoggedStages in the config), so they are
    neither compared nor flagged.

95. **Rep rollout preparation (owner request 2026-11-30).** (1) Payroll /
    invoicing sits behind the environment flag INVOICES_ENABLED
    (src/lib/features.ts, default off): when it is not "true" the Invoices
    nav items, the My invoices section on /me and the admin Invoices page are
    hidden (404 for the pages), every invoice, attendance-override and
    payroll API route answers 404, and the monthly payroll summary scheduler
    is skipped. Attendance keeps building from the synced calls and the
    overrides, so the history is complete when the flag goes on. The flag is
    set to true only in the local .env; the owner leaves it unset on Railway
    until the rollout. tests/rep-views.test.mjs reads the same flag and, when
    off, asserts the 404s and that /me never mentions invoices. (2) Custom
    domain mydashboard.veterancareers.net: Auth.js already trusts the request
    host, so both the railway.app address and the custom domain serve the
    app; the hard-coded railway.app dashboardUrl in config/weekly-report.json
    is gone, so every email link (weekly report, midweek check-in, tracker
    alert) and the Google sign-in callback follow AUTH_URL. docs/DEPLOY.md
    lists the CNAME record, the Google OAuth origin and redirect URI, and the
    order of steps (AUTH_URL changes last, once the domain serves https).
    (3) The seven reps' Google sign-in addresses are filled in
    config/sales-reps.json (signInEmail); a signed-in rep lands on /me with
    no invoices anywhere while the flag is off. Johnny's sign-in address
    (jessemargarini@gmail.com) differs from the address on his GHL user
    record (jessemargarini1@gmail.com); the sign-in one is what the owner
    supplied.

96. **Mark the outcome lists: one row per appointment, grouped, capped (owner
    request 2026-11-30).** The rep card and a new admin card in the
    Appointments band share one list (src/lib/markOutcome.ts + the client
    piece src/app/ApptList.tsx). Every row shows the appointment title as GHL
    shows it (the title is now stored by the appointment sync from the same
    read-only calendar-events call; rows synced earlier show it after the next
    sync), the calendar and the date / time, with the hint "Each row is one
    appointment, not one contact". When the same contact has a later
    appointment that is already marked (Showed / No-show / Cancelled) the row
    moves to a "Probably superseded" group at the bottom and notes that later
    appointment; a later appointment that is itself still open is noted but
    does not move the row. The rest stay on top as "Needs marking". Both the
    Mark the outcome and the Upcoming this week cards show 8 rows by default
    with a "Show all N" button that expands in place ("Show less" collapses).
    The admin card lists every host (Host column), last 30 days, fixed window;
    its count is the same rule as the Appointment Rates row "Attendance not
    yet marked" but one row per appointment. Unmarked = start time passed and
    status not Showed / No-show / Cancelled / Invalid, which equals the old
    Confirmed-or-New rule for every appointment in the cache. Nothing is
    written to GHL; marking happens there.

97. **Admin Enrolled / Won cards (owner request 2026-12-07).** The Submissions
    section's Army row ends with "Enrolled / Won · Army" (Army CA pipeline,
    opportunity status = won, first won transition per opportunity id inside
    the period) and the Veteran row with "Enrolled / Won · <semester>" (wons
    in the selected semester's "Enrolled Won (<semester>)" stage, following
    the semester dropdown; Spring Session 1 by default). Same anatomy as the
    milestone cards: won count and Opportunity Value, change vs prior, goal
    pill (config/goals.json; both keys sit in noGoal until the owner sets a
    rate), per-bucket chart, clickable with a Details drilldown of the won
    opportunities and per-owner lines. Both are filters of wonOpps("period"),
    the Won Opportunities section's own list (src/lib/wonCards.ts,
    wonListFor), and the rep cards (repWonIn) are that list narrowed to the
    opportunity owner at the won event, so the Army card equals the Won
    section's Army CA pipeline total, the semester card equals its Current
    Programs row, and the rep cards plus any off-roster owners add up to each
    card. /api/admin/reconcile reports these checks (won) and
    tests/reconcile.test.mjs fails on any difference, also checking the
    rendered admin page. Nothing is written to GHL.

98. **Left sidebar replaces the dock; pages and per-page access (owner
    request 2026-12-07).** Every signed-in view has a persistent left sidebar
    (src/app/Sidebar.tsx) in the design system: dark navy, Manrope, a yellow
    marker beside the active entry, the animated tiles from SectionIcon.tsx
    (six new page tiles alongside the seven section tiles). Admin entries:
    Dashboard, Marketing, Training, Ask AI, Invoices (only while
    INVOICES_ENABLED is on), Settings. Rep entries: Dashboard (/me),
    Training, Invoices (same switch). Dashboard expands to the sections of
    the page being looked at (the scorecard's seven bands, or the rep page's
    bands); on the dashboard a click scrolls to the band and the band in
    view is highlighted while scrolling; from any other page the sections
    link back to the dashboard's anchors. The sidebar collapses to an icon
    rail (hover shows a label, or the sections as a flyout under Dashboard);
    the choice is kept in localStorage under a key per account and applied
    before the first paint by an inline script in the layout. On phones
    (900px and narrower) it is a slide-over opened from a menu button in the
    top bar. The top bar keeps the brand, the sync status and date range
    stay in the sticky control bar; the old Scorecard / Mapping / Invoices
    header links are gone; name and Sign out stay. Marketing ("Coming
    soon"), Training and Ask AI are placeholder pages with no data. Settings
    is a tabbed page: Mapping (the former /mapping page, unchanged; /mapping
    redirects there, so emailed links keep working) and Access (read-only
    view of who may open which page). Access is config/pages.json
    (src/lib/pages.ts): per page, the roles that may open it and extra
    sign-in addresses, read on every request with a modification-time check
    so the owner can grant a rep a page (e.g. Ask AI) without code. Admins
    always see everything. A rep who may not open a page gets a 404 from
    src/proxy.ts (rewritten to /denied, a route that answers 404 with
    src/app/not-found.tsx; a path no route answers gave a 500 on the host) and again from the page's own requirePage guard;
    the entry is also left out of their sidebar. tests/rep-views.test.mjs
    checks, for the admin and every rep who can sign in, which entries the
    sidebar shows and which pages answer 200 or 404, driven by the same
    config file. Nothing here reads or writes GHL.

99. **Next.js security upgrade 16.4.0 → 16.5.1 (owner approval 2026-12-08).**
    Both `next build` and `next dev` had started stopping once with a
    notice that 16.4.0 was affected by a published security advisory. With
    the owner's go-ahead the upgrade ran in the current checkout: only
    package.json / package-lock.json moved (no code or dependency changes
    beyond Next itself; npm audit reports 0 vulnerabilities), and
    next.config.ts gained `experimental.agentUpgrade: "security"`, the
    setting the upgrade flow asks for so future security patches arrive the
    same way (it also makes `next dev` keep a short upgrade-reminders block
    in AGENTS.md). Verified before pushing: clean production build with no
    warnings, typecheck, the 410-test suite against the dev server, and the
    admin / rep route matrix (200 / 404 / redirects, sidebar entries) on a
    local production build on port 3100. Nothing here touches GHL.

100. **Team pace card in the admin Submissions section (owner request
    2026-12-09).** The rep My pace card scaled up to the team, placed right
    after Program Submissions (combined): month-to-date combined submissions
    against the team quota (the sum of the roster reps' monthly quotas,
    pro-rated for joiners and leavers exactly as the table's Monthly quota
    column), the blue goal bar with the even-pace mark, projected month-end,
    needed per working day, working days left, the Army / Veteran split, and
    one mini bar per rep (each rep's own My pace figures and even-pace mark).
    Below it a comparison chart with a toggle: Week over week (the last 12
    completed Monday-to-Sunday weeks plus the week in progress, dashed line =
    the team's weekly goal per week), Month over month (last 12 months plus
    this month, dashed line = the team quota per month), Year over year
    (this month vs the same calendar days last year, and year to date vs the
    same days last year; the summed year-to-date quota is given in the
    tooltip rather than drawn so it does not dwarf the bars). Bars are
    stacked Army (CA 101 submitted) / Veteran (IAU App Submitted, every
    semester) with the combined total above, a smooth curve across the bar
    tops, a hover tooltip, a change pill against the same elapsed portion of
    the prior period (the dashboard's comparison rule), and a click-through
    drilldown (GET /api/drilldown?kind=teamSubs, custom range) listing that
    period's submissions with the credited rep and per-user facts that add
    up to the bar. Periods that start before milestone tracking began are
    hatched and labelled partial; periods before the history window show
    n/a; a change pill whose comparison period predates full tracking says
    "comparison unavailable" rather than compare against a partial count.
    Everything is the submission ledger (src/lib/teamPace.ts →
    submissionLedger): /api/admin/reconcile now carries a teamPace check and
    tests/reconcile.test.mjs fails when the headline differs from the
    table's Team total, a rep bar from the rep's row, the team quota from the
    summed quota cells, a bar's Army + Veteran or per-user counts from its
    total, the bar for the period in progress from the table total, the
    drilldown row count from the bar, or the rendered page's data-* hooks
    from the functions. The monotone curve helper moved to
    src/app/charts/smooth.ts, shared with the rep weekly chart. Nothing here
    reads or writes GHL beyond the drilldown's existing read-only contact
    detail lookups.

101. **Rep goals and quotas revised; Anthony N. becomes manager; settings
    are dated so history keeps its goals (owner decision 2026-12-10).**
    Jorge A., William Bobier, Michael Nieves and Miguel Torres stay at 5
    submissions per week and a 20 monthly quota; Johnny M and Sam R. are 3
    per week and 12 per month (Johnny down from 5 / 20); Anthony N. is a
    manager with no submissions goal and no monthly quota. The team weekly
    goal and monthly quota derive from these as before (5+5+5+5+3+3 = 26
    per week, 104 per month). A manager's submissions still count on the
    leaderboard, in Team pace (per-rep list and team total), Rep Performance
    and both reports, but the rep shows "no goal" / "no quota" instead of a
    goal bar, a Behind / On pace status or a streak, adds nothing to the team
    goal or quota, and is never flagged below goal or below pace; the role
    label reads Manager; the commission plan is unchanged; other KPI goals
    (dials, talk time, appointments) are unchanged. History as it was: a rep
    entry in config/sales-reps.json now holds today's values plus an
    optional `previously` list of earlier eras (a `through` day and only the
    fields that differed), and every goal, quota and pace figure reads the
    settings in force on the day the period is judged on (its last day;
    today for a period in progress) — the same rule the roster already
    follows — so the weeks and months closed before Dec 10 keep the goals
    they were judged by (team 33 per week, 132 per month) while the week and
    month in progress use the new ones. Code: `repSettingsOn`,
    `monthlyQuotaFor`, `repRoleLabel` and a day-aware `repRate` (null for a
    manager's submissions goal) in src/lib/reps.ts, used by goals.ts,
    commission.ts, teamPace.ts, me/pace.ts and the reports; the rep weekly
    goal line and streak follow the rate as of this week. The reconcile test
    now also checks that the page's team quota is the sum of its per-rep
    quota hooks (a manager's 0 included) and equals the function's. Nothing
    here touches GHL.

102. **Team pace chart: one straight yellow goal line at the current goal
    (owner request 2026-12-10).** The comparison chart no longer steps the
    dashed goal line period by period. It draws one straight dashed line in
    the dashboard yellow (`--accent-yellow`) across the whole chart at the
    team's current goal — the goal of the period in progress (26 a week on
    Week over week, this month's 104 quota on Month over month and Year
    over year), or of the latest period with a drawable goal when none is in
    progress — and the chart's scale follows that line rather than the old
    per-period goals. The label ("team weekly goal 26") is a small tag with
    a dark navy backing and yellow text just above the line at the right
    edge, drawn last so nothing runs through the text; if the rightmost
    bar's total would sit under it, the tag moves up above that number. The
    legend swatch is the same yellow dash. History is unchanged: each bar's
    tooltip and drilldown still give the goal that period was judged by
    (the rates in force at its end), so earlier weeks still read 33 in the
    tooltip while the line shows 26. The rendered page carries the drawn
    goal as `data-team-goal-line`. Nothing here touches GHL.

103. **New rep Bryan Herrera (owner request 2026-12-14).** Added to
    config/sales-reps.json with startDate 2026-12-14, matched to the GHL
    user "Bryan Herrera" (userId npghsdDthQ5TcLkWJIwC, the only user of that
    name in GHL's user list; the address on the GHL record is the same
    Gmail address he signs in with — the match was confirmed by the owner).
    Part-time (kpiMultiplier 0.5) with an explicit weekly submissions goal of
    3 and a monthly quota of 12, the same shape as Sam R.; commission plan
    per-won-flat ($250 per won opportunity, submissions do not pay);
    commission-only, so no entry in config/payroll.json basePay (an unlisted
    rep gets no base invoice by that file's rule); photo path
    reps/bryan-herrera.jpg set now so dropping the file in later shows it,
    with initials until then; sign-in with his Gmail address, landing on
    /me like every rep. Everything else follows from the roster: his first
    month is pro-rated to the days on the team (December: 12 × 18/31 = 7),
    weeks before his start are not judged (not missed) on his streak, he
    joins the team weekly goal (29 from the week of Dec 14) and the team
    monthly quota (111 for December with the pro-rated 7; 116 from January),
    the weekly and midweek reports, both bounties, Rep Performance, Team
    pace and the leaderboards. Tracker sheet: his "Bryan Herrera" tab moved
    from ignoredTabs to tabs in config/tracker-sheets.json, so the daily
    cross-check now compares it. Nothing here touches GHL.

104. **Marketing page (Meta ads) — owner request 2026-12-14.** A new
    admin-only page at /marketing (config/pages.json) that puts Meta ad
    spend next to what it produced in GHL. **Meta is read-only, like GHL:**
    src/lib/meta/http.ts has one function, a GET; src/lib/meta/read.ts
    reads accounts, campaigns, ad sets, ads (with the creative's thumbnail)
    and daily insights; nothing in the codebase can write to Meta. The
    token (ads_read) and the ad account ids live only in .env as
    META_ACCESS_TOKEN and META_AD_ACCOUNT_IDS; the Mapping page reports the
    token's length and the account count, never the values, and account ids
    are shown masked (act_…last4) everywhere, the first account's Meta
    "name" being its numeric id. **Sync** (src/lib/meta/sync.ts): runs after
    every 15-minute GHL sync, outside its phases so a Meta failure never
    marks a GHL sync partial; per account it re-reads the objects, re-reads
    the last 3 days of daily insights at every level (Meta revises recent
    days as late attribution lands), and backfills history newest-first in
    31-day windows, up to 6 windows a run, until 12 months back, resuming
    from sync_state after a restart (the first local run loaded all 12
    months in three runs at 7% of Meta's usage limit). Rate limits: the
    X-Business-Use-Case-Usage header is read on every reply and the run
    stops at 90%; a throttling error pauses the sync for the time Meta
    reports. One sync_runs row per run (kind "meta"), shown on Settings ›
    Mapping with a "Sync from Meta now" button (POST to this app's own
    /api/admin/meta-sync). **Attribution** (config/marketing.json): each
    entry is one marketing campaign ("group") with a name pattern for Meta
    campaigns and the GHL tags and sources that mark a contact as coming
    from it (ccusa26 / ccusa / ccusa25 / ccnusa; vcn26; missioncyber /
    missoncyber, plus the matching sources). A contact belongs to the first
    entry whose tag or source it carries, so the campaign rows plus "No
    campaign" add up exactly to the dashboard's own totals, which the
    reconcile check asserts. Meta campaigns matching no pattern are listed
    as unmapped on the page and in the report and left out of every cost
    figure. Lead flow (owner answer 2026-12-14): both Meta lead forms and
    landing pages, so Meta leads are the umbrella "lead" action (forms plus
    pixel leads) and GHL leads match by tag or source, either one. The
    Meta campaign names carry no campaign marker ("New Leads Campaign -
    Static", "LG Test | CA") while their ad set and ad text does ("Veterans:
    Learn if You Qualify for Cyber Training", "Cyber Certs for Army
    Soldiers"), so when no pattern matches the campaign name the first
    pattern matching the campaign's ad set names, ad names, titles and
    bodies decides, and the tables say "by ad text" for those rows. The
    patterns shipped are the campaign markers only (ccusa / cc usa /
    credential; vcn / veteran careers / GI Bill; cyber / mission), not the
    program words army and veteran, which GHL also uses as program tags.
    With these both campaigns delivering in December map to Mission Cyber,
    which is also where GHL puts most of the month's leads; the owner
    confirms or edits the patterns, and anything matching nothing stays
    unmapped until assigned. **Page**
    (src/app/marketing): overview tiles (spend; Meta leads vs GHL leads;
    cost per lead, appointment, submission, enrollment; ROAS on Opportunity
    Value; true cost incl. estimated rep commission, each rep's estimate
    shared across campaigns by the rep's paying events), every count a
    filter of the list the dashboard already counts (contacts created,
    appointments booked, the submission ledger, first won transitions) with
    drilldowns to the contacts; the funnel table by campaign with the cost
    at each step; spend vs submissions by week (one chart, two axes, the
    owner's wording); sortable campaign / ad set / ad tables with creative
    thumbnails and "submissions per $1k" (the mapped campaign's figure,
    marked * when several Meta campaigns share it, because GHL records the
    campaign a contact came from, never the ad); lead quality by campaign
    (% reached a tier, % booked, % submitted, % dead-end); alerts (spend up
    while submissions down, cost-per-lead spike, no leads on spend, account
    with an active campaign not spending, unmapped campaigns, sync stale or
    paused) over the last 7 days ending yesterday against the 7 before,
    thresholds in config/marketing.json. A campaign with GHL outcomes but no
    spend in the range shows "—" for its costs, not $0. **Sunday report:**
    new section "7 · Marketing (Meta ads)" (spend, leads Meta vs GHL, cost
    per submission and enrollment with change pills, one row per campaign,
    the unmapped list, the alerts); flags and tips moved to 8 and 9; the
    warn/bad marketing alerts also appear under Flags. **Reconcile:**
    /api/admin/reconcile carries a Marketing check for every range (rows add
    up to the New Leads card, the Appointments Booked card, the Program
    Submissions team total and the Became Won During Period count;
    campaign-level spend within 1% of Meta's account-level spend) and
    tests/reconcile.test.mjs fails if any differs or if the rendered page's
    rows, funnel headline or mapped-submissions drilldown disagree. Nothing
    here writes to GHL or Meta. The owner adds the two Meta variables on
    the host before the deploy that carries this.

105. **Marketing: campaigns map by ad account, pages as a breakdown (owner
    correction 2026-12-15).** The two connected ad accounts (the Cyber Careers
    Network page and the Veteran Careers Network page) both generate leads
    tagged vcn26, so every Meta campaign in them belongs to VCN by default,
    whatever its name or ad text says; CCUSA and Mission Cyber have no
    connected ad account yet, so no Meta campaign can map to them. In
    config/marketing.json an "accounts" list names each connected account by
    the last four digits of its act_ id (the full ids stay in .env and are
    never shown or committed), the Facebook page it advertises, and its
    default campaign; a campaign entry's name pattern is now optional and
    empty for CCUSA and Mission Cyber. A Meta campaign belongs to the first
    campaign whose pattern matches its name, else to its account's default,
    else by ad text (the earlier fallback, now only for accounts without a
    default). Campaigns with no Meta mapping still show their GHL outcomes in
    the funnel, marked "no ad account connected", and are left out of the
    mapped total, the tiles, the trend and the alerts. The page (ad account)
    is a breakdown of the Meta side only: a "By page" table under the funnel
    (spend, share, impressions, clicks, CTR, CPM, CPC, Meta leads, cost per
    Meta lead), the Spend / Leads / Cost per lead tiles split by page in
    their details, a per-page cost-per-lead alert, a "By page" table in the
    Sunday report, and the page label and default campaign on Settings ›
    Mapping. GHL records the campaign tag, never the page, so appointments,
    submissions and enrollments are not split by page and the page says so.
    The reconcile check now also requires the page rows to add up to the
    campaign spend and Meta leads, each account's campaigns to match Meta's
    account-level spend within 1%, and no unmapped campaign in an account
    that has a default. Since the morning of Dec 15 Meta answers every read
    with "API access blocked" (code 200, subcode 5258005) for both accounts;
    the sync records the failure, the page shows "last Meta attempt partial"
    with the data loaded on Dec 14, and nothing in the dashboard changed on
    Meta's side (reads only).

106. **Marketing: third ad account (Mission Cyber) connected, mapping by
    account comes first, per-account history start (owner request
    2026-12-15).** The owner added a third ad account to META_AD_ACCOUNT_IDS,
    the Cyber Careers' account that Meta names "Mission Cyber"; its campaigns
    produce the GHL contacts tagged missioncyber (3,463 contacts since April,
    plus 176 with the misspelt tag missoncyber and the sources Missioncyber /
    missioncyber, all already in the Mission Cyber campaign entry), and its
    monthly Meta leads sit close to the GHL count month by month (April 116
    vs 120, May 560 vs 497, November 970 vs 903), so the match is clear.
    config/marketing.json gains the account (suffix 8185, label "Mission
    Cyber page", default campaign missioncyber) and a per-account
    `backfillFrom` day: 2026-04-01, the month it started spending, instead
    of the 12-month rule; the sync reads the start day from the account's
    entry and moves an existing backfill target when the config changes.
    The mapping order changed so an account can never leak into another
    account's campaign: a Meta campaign belongs to its ad account's default
    campaign first, whatever its name or ad text says (the Mission Cyber ads
    mention the GI Bill, which the VCN name pattern would otherwise catch);
    only in an account with no default does the name pattern apply, then ad
    text. Mission Cyber is therefore a mapped campaign now, with spend and
    cost figures, and CCUSA stays "no ad account connected". The by-page
    table, the tiles' per-page breakdown, the alerts, the Sunday report and
    the reconciliation check carry all three accounts with no code change
    beyond the mapping order. Verified locally: typecheck, the full test
    suite, the history loaded for April to December equal to Meta's own
    monthly account totals, the reconcile check clean for this month and
    last month. Read-only against Meta and GHL. The Railway variable
    META_AD_ACCOUNT_IDS has to carry the third id too (the owner sets it).

107. **Marketing: per-ad attribution and a duplicate-contact check (owner
    request 2026-12-16).** GHL's native Facebook lead integration now fills
    three contact custom fields on every new lead, "AD ID", "Adset ID" and
    "Campaign ID" (Meta's numeric ids). The contacts sync looks the three
    field ids up once per run by name, case-insensitive, from the read-only
    custom-fields endpoint (one extra GET per sync, none per contact: the
    contacts list already carries each contact's customFields, verified
    against the live account and the GET /contacts/{id} docs), keeps the
    last good answer in sync_state for a run where that read fails, and
    stores the three values on the contact row (meta_ad_id, meta_adset_id,
    meta_campaign_id). The contacts phase re-reads every contact each run,
    so existing contacts were filled on the first run after the deploy,
    inside the existing 20-minute budget. The join (src/lib/marketing/
    adjoin.ts, pure and unit-tested): the contact's AD ID first, then its
    Adset ID, then its Campaign ID, the first non-empty id winning whether
    or not the Meta cache knows it (an unknown id makes a row marked
    "unknown to Meta" with no name or spend, never a guess); a contact with
    none of the three falls back to the campaign its tag or source maps to
    (the funnel's own attribution), so every contact lands in exactly one
    row and the "By ad" table adds up to the funnel in every grouping, which
    /api/admin/reconcile and tests/reconcile.test.mjs check (function and
    rendered page). The "By ad" card sits under the funnel on the Marketing
    page: ad name, ad set, campaign, page, spend, Meta leads, GHL leads,
    submissions, cost per submission and won (a count; no Opportunity Value
    anywhere new), sortable, submissions first by default, with a toggle to
    group the same contacts by ad set or by campaign; Meta objects with
    spend and no contact still show; a row that is not a Meta object at the
    grouping shown (a contact known only to a coarser level, or the tag
    fallback) shows "—" for spend rather than $0, since its spend sits under
    the ads above it. The page column is the Facebook page named in the
    contact's GHL source ("Facebook form lead (<page>)") when it carries
    one, else the ad account's page label from config/marketing.json. The
    "Possible duplicates (last 7 days)" card lists pairs of contacts that
    share an email (case-insensitive) or phone (last ten digits) and were
    created within 10 minutes of each other, with both created times and
    both sources, to confirm Zapier and the native integration are not both
    creating the same lead; read-only, nothing is merged or changed in GHL.
    Settings › Mapping shows whether the three custom fields were found by
    name. Admins only (the Marketing page); reps' pages are unchanged. Tests:
    tests/ad-attribution.test.mjs covers the field-id lookup, the three-level
    join and the duplicate detection without a server. Read-only against GHL
    and Meta.

108. **Marketing: Army vs Veteran split by lead outcome share, per-account
    cards, active ads, enrollments by ad, the NGT funder section, PDF exports
    and a Marketing section in both emails (owner request 2026-12-16).** The
    business figures live in a new config/marketing-business.json, read on
    every request: the dollars VCN earns per won (veteran 1,500, army 1,160),
    the funder (NGT, since 2026-07-20, every ad account, earning from the
    Veteran side; no payment details anywhere), the tags that make a contact
    an Army or a Veteran lead, and the Lost rule (the contact's live
    opportunity has status lost, the Leads band's rule). The split
    (src/lib/marketing/split.ts, pure): for each ad, count its GHL leads
    tagged army, veteran or neither, and divide the ad's spend in those
    proportions; the unknown leads' share, and an ad with spend but no lead,
    are "unattributed". Ad sets, campaigns, accounts and All accounts are
    sums of their ads, so the parts always add up. Per side: spend, leads,
    submissions, won, lost, cost per lead / submission / won, revenue = won x
    the enrollment value (never GHL's Opportunity Value) and ROAS = revenue /
    spend. A contact reaches an ad by the same join as the By ad table (AD
    ID, then Adset ID, then Campaign ID); a contact known only to an ad set
    or campaign adds to its account's counts without spend; a contact with no
    Meta id is outside the cards, and the page says how many (the cards plus
    those equal the funnel). A contact tagged both army and veteran is
    ambiguous and counted as unknown; the page says how many. Cards: one per
    ad account and one for All accounts, each with Army / Veteran /
    Unattributed / Total and the change against the prior period under every
    figure. Active ads: only ads Meta reports ACTIVE (effective_status), with
    budget (the ad set's, or the campaign's when the campaign holds it), days
    since Meta's created time, spend, leads by type, submissions, won, costs;
    cheapest submission first, the three best badged, and any ad with spend
    above twice its account's average cost per submission and no submission
    flagged. Enrollments by ad: every ad with a won in the range, with cost
    per won, revenue and ROAS. NGT: total spend funded since the funder's
    first day across every account, the Veteran share by outcome share,
    Veteran leads / submissions / won and cost per Veteran won, Army plus
    unattributed as "not NGT-earning", month by month (the first month starts
    on the funder's day, the current month runs to today). Exports: "Export
    PDF" (the cards, active ads, enrollments by ad and NGT for the page's
    range) and "Export NGT monthly PDF" (one month, Veteran figures and the
    not-earning total only), drawn on the server by src/lib/pdf/core.ts (no
    dependency; the payroll invoice now shares that writer) in the dark
    theme. Both emails gain month-to-date spend, leads, submissions, won,
    cost per submission and cost per won, Army vs Veteran, the three
    cheapest active ads and the flagged ads (the Sunday report inside its
    Marketing section, the Wednesday check-in in a new section). Admins only;
    reps' pages unchanged. /api/admin/reconcile and tests/reconcile.test.mjs
    check that the account cards add up to the All card in every part, that
    the All card plus the outside contacts equal the funnel, that the All
    card's spend equals the ad-level spend, that the NGT months add up to
    the headline and the range's month equals the All card, that the
    rendered page carries the same figures, that no new section mentions
    Opportunity Value, and that both PDF routes answer a PDF to an admin and
    refuse a visitor. tests/marketing-split.test.mjs covers the split
    (unknown leads, zero-lead ads, exact sums), the NGT day boundary and
    month windows, and the roll-up rule without a server. Read-only against
    GHL and Meta.

109. **Ask AI: CMO mode, recommend-only, with PDF exports in two themes
    (owner request 2026-12-16).** The Ask AI page (admins only,
    config/pages.json; a signed-in rep gets 404 for the page and for every
    CMO route, src/proxy.ts and src/lib/cmo/guard.ts) now holds a CMO chat.
    On every request the CMO receives: config/marketing-business.json; the
    new editable config/cmo-context.md (what VCN sells, the two lead types
    and what each won earns, the three ad accounts, how leads flow, the
    team, the funder NGT and why Army ads are kept, and a "Business Q&A"
    section); and the live numbers for the page's date range as one compact
    JSON (src/lib/cmo/data.ts from the same functions the Marketing page
    renders: the account cards with the Army / Veteran / unattributed split
    and the prior period, the active ads, the enrollments by ad, the NGT
    section month by month, the By ad table, and the reps' submissions →
    won → lost with goal and quota), capped at 120,000 characters
    (src/lib/cmo/context.ts: the top 50 ads of each table in full, the rest
    summed into one line, stepping down to 25, 10 and 0 until it fits, and
    cut at the cap with a marker if it still does not). The model
    (config/assistant.json: the same model as the reports unless cmoModel
    is set; cmoMaxTokens 16,000 because the model thinks before it writes
    and both count, so a 4,000 cap returned no text at all in testing;
    cmoEffort medium; cmoTimeoutSeconds 240) is called with no tools and as
    a streamed response read by src/lib/cmo/stream.ts (a silent non-streamed
    call was reset by the network at 60 seconds while the model thought), so it
    can only write; it cannot reach Meta, GHL or this dashboard, and the
    system prompt says it is recommend-only, speaks as a direct,
    numbers-first CMO, uses the funnel definitions as the dashboard computes
    them (they are in the data), says "I'd recommend", cites the numbers
    behind every recommendation, states the cost per won and ROAS it works
    from and flags small samples, says what it does not know rather than
    guessing, never invents ads or figures, and frames in terms of the
    offer, the lead magnet and the constraint only where it helps, in its
    own words. Four built-in prompts: Audit the dashboard, Weekly review,
    How to scale, NGT summary; free-form questions too; the chat is kept
    per tab. When the CMO needs facts it ends with "## Questions for you"
    and up to three "Q:" lines; the page shows an answer box per question
    with "Save answer to CMO memory", which POSTs to /api/admin/cmo/memory
    and APPENDS the pair to the Business Q&A section with
    fs.appendFileSync; nothing else writes to that file and nothing in it
    is ever rewritten by the dashboard. Every answer has "Download as PDF"
    (POST /api/admin/cmo/pdf, the answer's Markdown laid out by
    src/lib/cmo/pdf.ts). The PDF writer gained themes (src/lib/pdf/doc.ts:
    "dark" = the dashboard's screen theme, "light" = white page, dark
    text, for printing): the Marketing report keeps dark as its default,
    the NGT monthly PDF and the CMO PDF default to white, and every export
    has a selector for the other. The narrative's "Hormozi-style framing
    already used by the sales-director planning" named in the request does
    not exist in the code; the system prompt carries the offer / lead
    magnet / constraint framing in plain words instead. Tests:
    tests/cmo.test.mjs (no server: the context stays under the cap with 500
    ads per table and the summarised totals equal the rows left out, a
    smaller cap steps the limit down, the Q&A append text never repeats the
    file and appending on disk keeps every byte, the questions parser, the
    Markdown reader, the chat trimmer, the prompt) and
    tests/cmo-routes.test.mjs (against the server: admin 200 with the four
    prompts, rep 404 everywhere, visitor 401 / login, the dry run under the
    cap for three ranges without calling the model, a save with a missing
    field refused without touching the file, the CMO / Marketing / NGT PDFs
    in both themes with the right defaults). Read-only against GHL and
    Meta; the key is never logged.

110. **Marketing page + CMO follow-ups from the CMO audit (owner request
    2026-12-17).** Eleven changes, all read-only against GHL and Meta,
    admins only, reps' pages unchanged, no Opportunity Value anywhere new.
    (1) Lead type is pipeline-first: a contact's type is the pipeline of its
    most recently updated live opportunity (Army CA Pipeline → army,
    Veteran G.I. Bill → veteran, from config/ghl-mapping.json); tags
    (army / veteran) decide only for a contact with no program opportunity;
    unknown only when neither exists (src/lib/marketing/rules.ts
    leadTypeFrom, src/lib/marketing/leadType.ts contactTypes). One rule
    everywhere: the split cards, the ad tables, NGT, both emails and the
    CMO context; revenue per won follows it, so spend and revenue split the
    same way. (2) config/marketing-business.json gains
    funder.earnsPerWon.veteran = 9942 and attributionCompleteFrom =
    2026-12-16, plus economics (rep commission $250 per won) and every
    threshold the page uses. The NGT card shows NGT's return (Veteran won ×
    $9,942, and that ÷ all the spend funded as NGT ROAS) beside VCN's
    revenue, in total and month by month; every per-ad table carries the
    note "Per-ad attribution complete from Dec 16, 2026; earlier leads
    arrived via Zapier or manual upload without ad IDs". (3) Every ad row
    carries Meta leads, GHL leads and the match rate (GHL ÷ Meta); under
    70% the row has a "tracking gap" badge and no flagged / best verdict.
    Unattributed spend is split into "ads with no GHL leads" and "leads of
    unknown type" on every card, and a "Wons with unknown lead type" card
    lists the wons nobody can type, to be fixed in GHL. (4) Targets:
    Settings › Marketing targets (new tab, src/app/settings/TargetsPanel.tsx
    + TargetsForm.tsx, POST /api/admin/marketing/targets, table
    marketing_targets in SQLite) holds the target cost per submission and
    cost per won (Veteran, Army). Until set, the threshold per account is
    provisional = the median of the account's per-ad trailing-90-day cost ×
    1.5, labelled "provisional" on the page, in the emails and in the CMO
    context. The spend flag (spend > 2× threshold, no submission) and the
    three "best" badges (cheapest submissions at or under the threshold) use
    it, not the account average. The CMO has a fifth button, "Propose
    targets", that works the targets out from the economics in its context
    and tells the admin to enter them in Settings. (5) A confidence badge
    on every ad row: "low" under 10 submissions or under 5 wons; the system
    prompt makes the CMO state it on every recommendation. (6) A Cohort
    card: the leads created in the range followed to today (submissions and
    wons to date, by ad and by type), "still maturing" while the range ended
    under 45 days ago, the trailing-90-day cost per won per ad and
    submissions per $1,000 for ads under 30 days old; on a partial range the
    cards' won / revenue / ROAS deltas say "early". (7) Funnel per ad
    (appointments booked and held, lead→appointment, lead→submission, lost
    rate) and a Rep by ad table with a rep filter, so bad leads can be told
    from slow follow-up. (8) Fatigue: frequency, CTR and CPM per ad from the
    Meta insights already cached (impressions, link clicks, reach; nothing
    new read from Meta), last-7-days cost per submission vs the 7 before,
    and a "fatigue" badge when frequency > 3 and CTR fell more than 30%.
    (9) One unified ad table (src/lib/marketing/outcomes.ts adTable →
    AdTableRow, rendered by src/app/marketing/AdTable.tsx with presets) feeds
    By ad, Active ads, Enrollments by ad, Funnel per ad, Cohort and
    Fatigue, so they agree by construction: the same column set, Ad ID and
    start date on every row, budgets only on the row of the level that owns
    them, rows under $20 of spend collapsed into an expandable "small
    tests" row, and the last 4 of the ad id after a name several ads share.
    The three old table components were deleted. (10) The CMO context
    carries the match rate, confidence, tracking gaps, thresholds in force,
    the economics, the cohort and fatigue rows, the unknown-type wons and
    the attribution note; "How to scale" now requires holding any ad with a
    tracking gap, stating confidence and sizing increases in steps.
    (11) Tests: tests/marketing-rules.test.mjs (no server: the
    pipeline-first rule including a contact tagged both with an Army
    opportunity, the match rate and gap, confidence, the median and the
    provisional threshold, the cohort maturing rule, the small-tests
    collapse and its summed row, the fatigue rule, the name
    disambiguation); tests/cmo.test.mjs updated for the five prompts, the
    scale prompt's rules and the new context fields; /api/admin/reconcile
    and tests/reconcile.test.mjs now also check that every per-ad table
    agrees with the unified rows for the same ad (functions and rendered
    page, via data-ad-* hooks on every row), that no-lead + unknown-type =
    unattributed, that NGT earnings = Veteran won × $9,942 and the months
    add up, that the unknown-wons list and the attribution note are on the
    page, and that no ad with a tracking gap carries a verdict. The emails'
    month-to-date block shows confidence and vs-threshold on the top ads,
    lists tracking gaps, states the thresholds in force and the type rule.

111. **Account-level placement of leads without a Meta ad id (owner request
    2026-12-17).** The account cards were built from ad ids alone, which hid
    most Army leads: 598 of the 952 leads created in December carry no AD ID
    because they arrived through Zapier or manual upload before per-ad
    attribution was complete on Dec 16. Now every lead counts. (1) A lead
    with no usable Meta id is placed on an ad account by the first rule that
    matches (src/lib/marketing/placement.ts, pure; the maps live in
    config/marketing.json "placement"): page = the Facebook page named in the
    contact's source ("Facebook form lead (<page>)", or a source that is the
    page name) → account; source = the Zapier source / form name (the raw
    source value, case-insensitive) → account; tag = a contact tag → account
    (missioncyber → the Mission Cyber account; vcn26 → the Cyber Careers
    Network account by default, because the Veteran Careers Network account
    has had no spend since November; the suffix in the config is the
    default, so it can be moved without a code change). A lead matching no
    rule, or whose rule points at an account that is not connected, is
    "Unplaced": one row under the All accounts card with its counts, never
    guessed onto an ad or an account. Note: no contact source in the cache
    names a Facebook page or a Zapier form today (the sources are
    "missioncyber", empty, "Facebook" or "Facebook Ad"), so the page rule
    places nothing yet and the source rule catches the missioncyber source;
    the tag rule does the rest. GHL's "Created by" is not a field the
    contacts sync stores, so the rule reads the source only. (2) The account
    cards, the Army / Veteran / unattributed spend split, NGT, both emails
    and the CMO context use every lead: per account, the spend of ads with
    no GHL lead stays unattributed and the rest of the account's spend is
    divided by the type shares of all its leads (ad-id attributed, coarse
    ids and placed; src/lib/marketing/split.ts accountSplit), placed leads
    bringing counts and no spend; All accounts is the sum of the accounts.
    The per-ad tables, cohort, fatigue and match rate stay ad-id only and
    say so in their headers, so the cards carry more leads than the tables
    by design. (3) Each card's pill reads "ad-level attributed: N of M leads"
    and its goal line gives the by-AD-ID / by-Adset-or-Campaign-ID / placed
    counts. (4) The contacts sync ends with a placement pass
    (src/lib/marketing/placementSync.ts): every contact's rule and account
    suffix go into two new contact columns (place_rule, place_account; "ad"
    for a contact carrying an AD ID), the counts by rule (all contacts and
    the current month) go into the state table and the sync log, and
    Settings › Mapping shows them. The page applies the same pure rule at
    read time, so the two agree. (5) Tests: tests/marketing-placement.test.mjs
    (no server) covers each rule in order, the configurable vcn26 default,
    the Unplaced fallback, the suffix → account resolution and the
    account-level split (parts add up, no-lead spend stays unattributed,
    placed leads bring no spend, the All sum). /api/admin/reconcile and
    tests/reconcile.test.mjs now also prove that every card's leads equal
    its attributed counts, that the rules' placed total equals the cards'
    placed leads, that the "none" count equals the Unplaced row, that ad-id
    leads plus the placement counts equal the funnel, and that the page's
    attribution hooks and placement counts equal the functions; cards +
    Unplaced = funnel totals as before.

112. **No "Opportunity Value" anywhere on the Marketing surfaces (owner request
    2026-12-17).** The first Marketing build (decision #104) carried an
    Overview tile "ROAS on Opportunity Value" (the value GHL recorded on the
    enrollments at the won event, divided by spend) and, in the Funnel by
    campaign table, an "Opp. Value" column with a ROAS column beside it; the
    emails' Marketing section repeated the ratio under the cost-per-enrollment
    tile. Since decision #108 every Marketing dollar figure is revenue from
    the enrollment values in config/marketing-business.json, and the owner's
    rule for the Marketing work is "never show Opportunity Value anywhere
    new", so the leftovers are gone: the tile, the two columns and the email
    mention are removed, and nothing computes them any more (GhlTotals has no
    value field; the group rows have no roas). Nothing on the Marketing page,
    in the Marketing PDF (either theme), in the NGT monthly PDF or in the
    Marketing section of either email says "Opportunity Value", and the new
    tests/no-opportunity-value-marketing.test.mjs (needs the dev server)
    asserts exactly that, case-insensitively, for two page ranges, both PDF
    themes, the NGT PDF and the Marketing section of both emails in HTML and
    text. The sales sections of the emails and the sales dashboard keep the
    label, as the brief requires for every GHL dollar amount. The ROAS that
    remains on the Marketing page is revenue ÷ spend on the account cards,
    the enrollments table and the NGT section.

113. **Ask AI / CMO on claude-fable-5-2; weekly newer-model notice (owner
    request 2026-12-17).** The CMO mode now runs on claude-fable-5-2, set as
    cmoModel in config/assistant.json (the weekly narrative keeps model =
    claude-sonnet-5-5); nothing in the code names a model. Per Anthropic's
    Fable 5.2 migration guide the request we already sent is accepted
    unchanged: no thinking parameter (adaptive thinking is always on and
    cannot be disabled; a budget would be a 400), output_config.effort
    (all five levels; cmoEffort may now be xhigh or max too, medium stays
    the setting), no temperature / top_p / top_k, no prefill, no tools, the
    16,000-token cap and streaming. The answer header on the Ask AI page
    shows the model the API actually answered with plus the tokens in and
    out and an estimated cost, computed from pricingPerMillion in
    config/assistant.json (Fable 5.2: $8 in / $40 out per million; the
    server log carries the same line); the estimate is null for a model
    with no price there. The stream reader keeps the usage figures from
    message_start and message_delta. Server-side refusal fallbacks
    (fallbacks: "default", a beta) were considered and not added: the CMO
    is recommend-only and a refusal is reported in words; it can be added
    later if one ever occurs. Weekly check: when the Sunday report is built
    (the same scheduler and send as the email), src/lib/weeklyReport/
    modelCheck.ts reads Anthropic's models list once (GET /v1/models, read
    only, every page, cached six days in the state table so previews do not
    call it each time, the previous good result kept on an API error) and
    src/lib/modelVersions.ts compares the ids inside the configured model's
    family ("claude-<family>-<version>", versions compared numerically, an
    8-digit date suffix ignored, only active models): a newer one adds the
    footer line "Newer model available: <id> (configured: <id>)." to the
    Sunday email in HTML and text, and the host check (action=check) shows
    the last result. Nothing switches the model automatically. Tests:
    tests/cmo.test.mjs covers the usage capture and the version comparison
    (same family only, newest of several, deprecated ignored, dated alias
    not newer, configured newest → no notice).

114. **Ask AI: saved chats per admin, and prompt caching for the CMO (owner
    request 2026-12-17).** Every CMO chat is stored in the dashboard's
    SQLite (table `cmo_chats`: one row per chat with the admin's email, the
    title, the range, the model, the turns as JSON with each turn's time,
    model, questions, saved questions and tokens, and the saved-Q&A actions)
    and listed on the left of the Ask AI page, newest activity first, under
    Today / This week / Older (New York days, Monday-to-Sunday weeks, pure
    rules in src/lib/cmo/chatRules.ts). The title is the first question's
    first line cut to 60 characters; rename and delete sit on hover; "New
    chat" starts a fresh one. Opening a chat restores every turn with its
    header line, PDF button and the CMO's question boxes, with a box already
    marked saved when its answer went to CMO memory from that chat (the
    memory route notes the action on the chat it came from). The open chat
    is remembered in the browser (localStorage) and reopened after
    navigating away and back; `?chat=<id>` also opens one. Each admin sees
    only their own chats: every read and write is keyed by the signed-in
    email, and another admin's chat answers 404. The newest 200 per admin are
    kept; older ones are pruned when a new chat is created. There is no
    nightly backup job in this repo, so there is nothing to add chats to;
    they live in the same database file as the cache. Routes:
    /api/admin/cmo/chats (GET list, POST create) and /api/admin/cmo/chats/<id>
    (GET, PATCH rename, DELETE), all through requireCmoAdmin (rep 404,
    visitor 401); the ask route saves each exchange (chatId in, chatId and
    chatTitle out).
    Prompt caching: the request now carries two cache breakpoints
    (`cache_control: {type: "ephemeral"}`) per Anthropic's prompt-caching
    docs: the system prompt (voice, rules, business JSON, cmo-context.md) as
    one text block, and the live-numbers JSON as the first user turn's text
    block; the conversation turns after them are uncached. The live block is
    byte-identical between questions in the same sync cycle: `generatedAt`
    left the JSON (stable key order; the as-of times inside are the sync
    times, which change only when a sync runs), and the first-turn text is
    built by one function (cmoRequestMessages). Per-ad lists drop rows under
    $20 spend with no lead ("small tests"); their figures stay in each table's
    summarised rest row with a count. Pricing: config/assistant.json
    pricingPerMillion gains cacheWrite / cacheRead per model (Fable 5.2:
    $10 / $0.20 against $8 input), src/lib/cmo/pricing.ts prices the three
    input kinds separately, and the answer header shows "N uncached + N
    cached in / N out tokens · ≈ $x". Measured locally, two questions in one
    chat back to back: the first wrote 38,310 tokens to the cache (60
    uncached in, 1,669 out, ≈ $0.45); the second read all 38,310 from the
    cache (684 uncached in, 1,008 out, ≈ $0.05). The dry run reports a
    fingerprint of both blocks so the route test proves two builds are
    identical. Tests: tests/cmo.test.mjs (identical builds and blocks, no
    timestamp, merge rules, small-tests trim keeping the spend, cache
    prices, titles, list groups) and tests/cmo-routes.test.mjs (save and
    restore round-trip, rename, per-user isolation across two admins, rep
    404 and visitor 401 on every chat route, prune at 200 under an admin
    with an empty list, cleanup, identical cache fingerprints).

115. **Ask AI: the CMO answer streams to the browser from the first byte,
    with a heartbeat, a Retry button and partial answers kept (owner report
    2026-12-17).** At 4:58 PM ET the owner's "Audit the dashboard" showed
    "The CMO did not answer: Failed to fetch". The server had in fact
    finished all three attempts (asked 4:58:36, 4:59:36 and 5:02:36 PM;
    answered after 110 s, 134 s and 97 s; $0.80, $0.54 and $0.72) and saved
    them to the owner's chats, so the drop was between the browser and the
    server: the route sent nothing until the whole answer was ready, and an
    idle response of over a minute was closed on the way (the same 60-second
    idle pattern seen earlier between the server and the Anthropic API,
    decision #109). The deploy of 0c0791c had finished at about 4:55 PM, so
    it was not the restart. Railway's logs could not be read from this
    machine (no Railway CLI or token here); the GitHub commit statuses gave
    the deploy timing and the saved chats the request timing.
    Fix: a real ask now answers as newline-delimited JSON
    (src/lib/cmo/ndjson.ts) written from the first byte: a start frame, a
    ping every 10 seconds while the model thinks, a delta frame for each
    piece of text as the Anthropic stream delivers it, then one done frame
    carrying the same fields the JSON answer had (plus chatId and
    chatTitle). Headers: application/x-ndjson, cache-control no-store
    no-transform, x-accel-buffering no; the route exports maxDuration 300
    for hosts that enforce one (Railway does not). The exchange is saved to
    the chat before the done frame whether or not the browser is still
    listening; when the model call fails mid-answer (dropped connection,
    timeout, API error) the text that arrived is saved as a partial turn
    and returned as partialReply. The page shows the text live as it
    streams, shows a partial answer above the error when there is one, and
    every failed answer has a Retry button: it first reloads the saved chat
    and, if the server finished the answer meanwhile, simply shows it at no
    cost; otherwise it asks the same question again in the same chat,
    replacing the failed turn. dryRun: "stream" exercises the framing with a
    canned answer and no model call. Tests: tests/cmo.test.mjs (frames
    round-trip through chunks split at any size, foreign lines skipped,
    flush; the stream reader forwards each delta and keeps the text when
    the connection drops, with the reason) and tests/cmo-routes.test.mjs
    (the stream dry run: headers, start, deltas joined equal the reply, one
    done frame, nothing saved; rep 404 and visitor 401 before any stream).
    Measured locally: a short real question streamed 23 text frames and
    completed normally.

116. **Marketing: spend by ad, trailing cost per won as the headline,
    thresholds per lead type with a cap, NGT per ad, budgets, lead forms
    (owner request 2026-12-17, the second CMO audit's follow-ups).**
    Spend split (src/lib/marketing/split.ts `accountSplitByAd`): an ad's
    spend goes to the types of its own ad-id attributed GHL leads; a
    tracking-gap ad (Meta reports leads, GHL id-leads under the cutoff
    share) has its spend assigned to the account's no-id leads — the leads
    placed by source / form / tag plus the contacts known only to an ad set
    or campaign — by those leads' type shares, in proportion to each gap
    ad's Meta lead count (at the account level that is one pool, so the
    shares come out the same); an ad with spend and no Meta lead and no GHL
    lead stays unattributed, and so does the unknown-type leads' share.
    Lead-count share over every lead (the old rule, `accountSplit`) is used
    only when an account has no-id leads but no tracking-gap ad. The cards
    say "spend by ad; tracking-gap spend assigned to no-id leads" and show
    the gap-assigned amount (and the fallback amount when that rule ran);
    SplitTotals carries gapSpend, gapAds and fallbackSpend. Measured this
    month (Dec 1–17): Cyber Careers Network page $3,889.61 = Army $1,481.29
    / Veteran $2,388.71 / unattributed $19.61 (gap-assigned $1,698.46);
    Mission Cyber $9,488.86 = Army $3,020.60 / Veteran $6,468.26 (gap
    $3,128.22); VCN page $0; all accounts $13,378.47 = Army $4,501.89 /
    Veteran $8,856.97 / unattributed $19.61, gap-assigned $4,826.68, no
    fallback anywhere. Under the lead-count rule (read off the live site
    minutes earlier, same data) the same month was Army $7,649.78 /
    Veteran $5,160.06 / unattributed $573.84, so about $3,150 moved from
    Army to Veteran and the unattributed spend fell to $20: the
    id-attributed leads of the ads that carry most of the spend are mostly
    Veteran, while the Army leads arrive largely without ids and now
    receive only the tracking-gap ads' spend, where before every lead on
    the account shared every ad's spend. Caveat for the owner: if an id
    ad's Army leads reached GHL without their ids (Zapier, manual upload),
    that ad's spend is now credited by the leads that did carry ids, which
    leans Veteran; the per-ad attribution has been complete since Dec 16,
    so this fades as the month fills.
    Headline cost per won = trailing window (thresholds.trailingDays = 90,
    ending today): `trailingOutcomes` runs `adOutcomes` once per hierarchy
    and the ad table, cards, cohort, fatigue and thresholds all read it. Ad
    rows carry trailingSpend / trailingSubmissions / trailingWon (by type)
    and cpwTrailing, shown first; the range's cost per won stays, labelled
    "wons landed in range". Every card's headline tile and first cost row is
    the trailing cost per won (no prior-period delta: a trailing window has
    none). Median days from lead created to won by type (`daysToWonOf`) sits
    on the All accounts card and in the cohort view (Dec: Army 24.2, Veteran
    37, all 31.7 days).
    Confidence and "best" read the trailing window: low under 10
    submissions or 5 wons over the trailing 90 days; Active ads sort by
    trailing cost per won, cheapest first; best = the three cheapest at or
    under the cost-per-won threshold for the ad's majority lead type
    (`majorityType`, ties = none), never a tracking-gap row.
    Thresholds (`thresholdSet`): one set for every ad account, not per
    account: cost per submission, cost per won Veteran, cost per won Army. A
    target set under Settings › Marketing targets wins; otherwise the
    provisional value is the median of every account's per-ad cost over the
    trailing window × 1.5, and a provisional cost per won is capped at the
    revenue per won minus the $250 rep commission ($1,250 Veteran, $910
    Army; `capThreshold`, marked "capped" with the uncapped figure in the
    text). Today: cost per submission $359 provisional (16 ads), Veteran
    $739 provisional (10 ads, under the cap), Army $910 capped (median ×
    factor would be $1,330, 2 ads). Settings › Marketing targets shows the
    three with their medians, samples and caps.
    NGT per ad: ngtEarnings = Veteran won × funder.earnsPerWon.veteran on
    every ad / ad set / campaign row ("NGT earned" column); the cards carry
    "NGT earned" and "NGT ROAS" rows (earned ÷ the card's spend). The NGT
    card adds "Veterans from Army-targeted ads: N leads, N submissions, N
    wons" over the ads whose leads since the funder's first day are mostly
    Army (Dec 17: 25 leads, 0, 0).
    Budgets: the data was there (121 ad sets and 43 campaigns with a daily
    budget), the ad rows just never read it. An ad row now shows its
    owner's budget marked "ad set" or "campaign"; the ad set / campaign
    groupings show it on the owning row (budgetOwner on the row).
    Rep by ad: the lead's rep is the contact's assigned user in GHL, else
    the owner of its live opportunity, else "Unassigned" (it was
    opportunity-owner first). The page already showed leads here; the CMO
    audit saw none because its context carried the rep funnel without
    leads and no rep-by-ad rows — both added (reps[].leads, repByAd top 50
    rows, daysToWon, targets.inForce, per-ad cpwTrailing / cpwThreshold /
    ngtEarnings / budgetOwner, cards' spendRule / trailing / ngtReturn,
    ngt.vetFromArmyAds), with the definitions and the "How to scale" rule:
    rank by trailing cost per won, name the window, hold tracking-gap ads,
    state confidence, size increases in steps.
    Lead forms (item 8): the ads are read with
    creative{object_story_spec,asset_feed_spec}; the call to action's
    lead_gen_form_id, type and page id are stored on meta_ads
    (lead_form_id, cta_type, page_id). The sync then reads each new form
    once a week (GET /{form_id}?fields=id,name,status,locale, at most 25 per
    run) into meta_lead_forms and keeps Meta's answer. With this token
    (ads_read + public_profile only) Meta answers error 100 "missing
    permissions" for every form, so the names are unreadable; Settings ›
    Mapping › "Lead forms behind the live ads" lists every live ad with its
    form id (masked, last 5 digits), the call to action and the reason. The
    18 LG Test | CA ads (10 ACTIVE "Test 1–6", 8 paused by ad set) all point
    at one form, …00416, on the Cyber Careers Network page; across the
    three accounts 247 of 252 ads carry a form id, 9 distinct forms. Reading
    a form's name would need a token with pages_show_list / leadgen access
    to that page — a decision for the owner, not taken here.
    Emails: the thresholds line reads the single set (cost per submission,
    cost per won Veteran / Army, capped where it is) and the top-3 table
    gains "Cost / won (trailing 90d)". PDFs: the account cards gain the
    trailing cost per won row and the NGT rows; the badge legend reads the
    new rule.
    Reconcile (src/lib/reconcile.ts, tests/reconcile.test.mjs): the page's
    card hooks gain gap-spend, fallback-spend, trailing spend / won, NGT
    earned and the days-to-won figures; the function checks that gap and
    fallback spend never exceed the attributed spend, never both occur on
    one card, gap spend needs no-id leads, cards' gap / trailing figures sum
    to the All card, the All card's trailing spend equals the ad rows',
    NGT earned = Veteran won × earnings per won on every row and card, the
    best badges follow the trailing order and sit at or under the type's
    threshold, confidence follows the trailing rule, every ad row with a
    budget names its owner, provisional cost-per-won thresholds never
    exceed their caps and the caps are revenue minus commission.
    Tests: tests/marketing-split.test.mjs (id ads, tracking-gap ads,
    no-Meta-lead ads, the fallback, gap ads without no-id leads, isGapAd,
    roll-ups), tests/marketing-rules.test.mjs (caps $1,250 / $910, capped
    vs under, targets never capped, trailing confidence through sumRows,
    majorityType), tests/cmo.test.mjs (targets.inForce fixture).

117. **IAU Spring Session 2 everywhere Spring Session 1 exists (2026-12-17,
    owner request).** GHL read-only throughout; reps never see Opportunity
    Value; quotas and submission counts stay one per contact regardless of
    semester.
    Found in GHL (read-only mapping sync, 2026-12-18T00:36Z), Veteran
    pipeline: "IAU App Submitted (Spring Session 2)" 3396e616…, "IAU App
    Accepted (Spring Session 2)" 7d0a784c…, "Enrolled Won (Spring Session
    2)" 0922f9dc…; tag "spring 2" exists (0 contacts carry it yet), tag
    "spring session 2" exists (1 contact). Not found: an "IAU App Signed
    (Spring Session 2)" stage (SS1's funnel-only signed stage has no SS2
    counterpart; signedStageId is null for SS2 and the funnel copes). Also
    seen, untracked: "Claimed NGT Won (Spring Session 1)" (0 opps),
    "Claimed NGT Won FS2" (26), "Claimed NGT Won FS1" (33), "NGT Already
    Connected".
    Config: config/ghl-mapping.json gains the three SS2 milestones
    (vet_iau_app_submitted_ss2_2027, vet_iau_app_accepted_ss2_2027,
    vet_enrolled_won_ss2_2027, reporting group SS2-2027), the SS2-2027
    reporting group, and the semester list entry (tags "spring 2" /
    "spring session 2", submissionsFrom 2026-12-14). SS1 gains tags
    ["spring 1"], submissionsClosed 2026-12-15. Both carry conflictGroup
    "spring-2027" (FS2 is not in it). The per-family defaults live in
    semesters.defaults: submissions "SS2-2027"; outcomes { key "SS1-2027",
    through "2026-12-31", then "SS2-2027" } — the switch date is config,
    not code. config/goals.json noGoal, config/appointments.json
    outcomeMilestones and config/won.json (currentPrograms, closeRateGroups)
    gain the SS2 keys. The pipelines dump was refreshed from the live
    snapshot.
    Semester of a contact (src/lib/semesterRules.ts, pure): a submission,
    accepted or won belongs to the semester its stage or tag names, never a
    date window. With markers in two semesters of one conflict group, the
    most recent stage change decides; a tag never overrides a stage; two
    tags with no stage leave it undecided. Counting (src/lib/semesters.ts →
    firstEvents in src/lib/milestones.ts) skips a contact from the semester
    it no longer belongs to, so every card, ledger, bounty, commission and
    drilldown agrees. Settings › Mapping gains "Veteran G.I. Bill semesters"
    (stages with the live-name check, tags with the live-tag check,
    application window, what each is the default for today) and "Contacts
    with markers of two semesters" (markers newest first, decision, which
    counts leave the contact out). One such contact today: submitted SS1 on
    Dec 16 18:58Z, moved to the SS2 submitted stage at 22:23Z → SS2.
    Defaults (src/lib/mapping-config.ts semesterChoice / semesterDefaults):
    IAU App Submitted figures (rep "My submissions" Veteran row, admin
    submissions, team pace, leaderboard, quota progress, emails, CMO)
    default to SS2 now; IAU App Accepted and Enrolled / Won (won cards, the
    admin Enrolled / Won · semester card, IAU tile, commission previews)
    default to SS1 through Dec 31, 2026, then SS2 from Jan 1, 2027. One
    ?semester=KEY picks one semester for every figure; with none, each
    family shows its default and the dropdown shows a "Current: SS2 '27
    submissions · SS1 '27 accepted / won through Dec 31, 2026" option
    while the two differ. Every dropdown lists SS2, FS2 and SS1; choosing
    SS1 shows SS1 totals intact.
    Bounty (config/bounties.json semesters[], src/lib/bounties.ts): the SS1
    race keeps counting IAU App Submissions (history as it was) and closes
    with its final count at Dec 31, 2026 11:59 PM ET, then stays visible as
    "SS1 '27 — final" with the winner; the SS2 race starts Dec 14, 2026 and
    counts SS2 Enrolled / Won (the owner's words: "most IAU enrollments …
    counting SS2 enrollments"), credited to the opportunity's assigned user
    at the won. Rep Bounties card, admin Bounties card and the reports list
    both races.
    Emails: the Sunday semester tiles gain Won (month to date and to date)
    and say what each semester is the default for; the midweek check-in
    gains a "Veteran G.I. Bill by semester" line per semester. Invoice
    lines: Veteran wons read "Won · SS1 '27" / "Won · SS2 '27" from the
    stage they were recorded in (submission lines already named the
    semester). CMO context gains a semesters block (current defaults and
    per-semester submitted / accepted / won in range) and its definition.
    Sync: the existing newly-tracked-stage backfill wrote the 3 baseline
    events for the opportunities already sitting in the SS2 submitted stage
    (run 3404).
    Reconcile (src/lib/reconcile.ts semesters[], tests/reconcile.test.mjs):
    per semester, the admin IAU column = rep page card = ledger per rep and
    in total, admin Accepted card = rep page Accepted; the report names the
    defaults in force and the test checks them against the config rule.
    Tests: tests/semesters.test.mjs (defaults switchover at Dec 31 → Jan 1
    for accepted / won only, semester of a contact incl. both markers,
    exclusions, bounty race windows).
    Counts today: SS2 submitted 3, accepted 0, won 0; SS1 submitted drops
    111 → 110 contacts since tracking began because the both-markers
    contact now counts for SS2.

118. **Claimed NGT Won stages count as Enrolled / Won; the SS2 bounty counts
    submissions; compact semester control (2026-12-17, owner request).**
    GHL read-only throughout.
    Claimed stages (src/lib/semesterRules.ts claimedWonToken /
    matchClaimedToken, pure; src/lib/mapping-config.ts claimedWonStages /
    claimedWonStageIdsFor / wonStageAliases): every stage in a program
    pipeline whose name matches "Claimed NGT Won <semester>" (case, brackets
    and dashes ignored; generic, so a stage GHL adds later is picked up at
    the next mapping refresh) is an alias of the Enrolled Won stage of the
    semester its text names — by semester label, key or short name
    (semesters.list), else by reporting-group key or label (FS1, a
    historical group with no semester card). Unmatched text is shown as a
    warning on Settings › Mapping and counts for nothing beyond the
    program. Found today: "Claimed NGT Won (Spring Session 1)" → SS1-2027
    (0 opportunities), "Claimed NGT Won FS2" → FS2 (26, all won), "Claimed
    NGT Won FS1" → FS1 (33: 32 won, 1 open).
    Rule applied everywhere a semester's won stage was matched: the Enrolled
    / Won cards and their drilldowns (src/lib/wonCards.ts
    semesterWonStageIds / semesterWonStageNames, which=stage drilldown takes
    a comma-separated id list), the Won section's current programs, past
    semesters, close-rate groups and the "programs" / "past" / "stage"
    drilldowns (src/lib/wonRow.ts programStageIds / pastStageIds, wonConfig
    extends each group's wonStageIds), the rep page's Enrolled / Won card
    and its "other wons" list (src/lib/me/submissions.ts), semester bounty
    races that count wons (src/lib/bounties.ts), emails and the CMO context
    (they read wonListFor). Won still means opportunity status = won, once
    per opportunity id at its FIRST won transition: a contact won in
    Enrolled Won and then moved to Claimed counts once, under Enrolled Won;
    a contact first marked won while already in Claimed counts once, under
    the Claimed stage, for that semester. An open opportunity in a Claimed
    stage is never counted (brief: a stage named Won is never enough) and
    is listed on Settings › Mapping and in the reconcile report.
    Effect on the data (all history): FS2 +2 wons (bailey boyd and ray
    ross, both won 2026-10-30 while already in Claimed NGT Won FS2, owner
    Johnny M) — FS2 all-time Enrolled / Won 44 → 46; FS1 +1 (ryan sheffer,
    won 2026-10-29 in Claimed NGT Won FS1, owner Johnny M) in the Won
    section's FS1 row and close rate (FS1 has no semester card); SS1 / SS2
    unchanged (the SS1 Claimed stage is empty). 24 FS2 and 31 FS1 contacts
    were won in Enrolled Won first and sit in Claimed now: counted once, as
    before. Not counted: bryan celis, open in Claimed NGT Won FS1 since
    2026-03-16. Commission, invoices and payroll are unchanged: commission
    counts status-won opportunities in the program pipeline whatever the
    stage (src/lib/commission.ts wonEventsBetween), so the three were
    already paid lines; no figure moved, verified by the reconcile
    commission checks.
    Bounty: config/bounties.json SS2 race counts "submitted" (IAU App
    Submissions, like SS1), title and comment updated; the won-counting
    code path stays alias-aware for a future race.
    Compact semester control (src/app/SemesterPicker.tsx, src/styles/
    base.css .sem-pick*): a fixed-width (96px) button showing only the short
    label — "Current", "SS2 '27", "SS1 '27", "FS2 '26" (FS2's short gained
    its year in config/ghl-mapping.json and config/won.json) — with the full
    explanation as the tooltip ("Current: SS2 '27 for submissions · SS1 '27
    for accepted / won through Dec 31, 2026") and a menu whose options carry
    the short label, the full name and a description line (what it is the
    default for, the application window); never inline, so the card title
    row no longer stretches. SemesterOption gained short + description
    (semesterPickerOptions). The rep row reads "Veteran G.I. Bill · Current"
    (or the chosen short) with the full text as its tooltip. Card subtitles
    already truncate with an ellipsis and show the full text on hover
    (.kpi-sub, title attribute).
    Settings › Mapping: "Claimed NGT Won stages" table (stage with the
    live-name check, what it counts for, in stage now by status, first won
    in this stage with the contacts, won in Enrolled Won then moved here,
    open here with the contacts), src/lib/semesters.ts claimedStageSummary.
    Reconcile (src/lib/reconcile.ts claimedCheck, tests/reconcile.test.mjs):
    over all history, every status-won opportunity in a Claimed stage with a
    semester sits in that semester's Enrolled / Won list exactly once, no
    opportunity is in two semesters' lists, the wons first recorded in a
    Claimed stage are the ones listed under it, and open ones are never
    counted; part of allMatch. Tests: tests/semesters.test.mjs (token
    parsing, matching, counted-once model).
    Addendum (live check, 2026-12-18): on the live cache bailey boyd and
    ray ross were marked won on 2026-10-30 while sitting in the old
    "Enrolled/ Won (FS1)" stage and moved to Claimed NGT Won FS2 afterwards
    (the local cache had recorded the won in the Claimed stage itself), so
    attribution by the stage at the first won left them out of FS2 live.
    Rule completed: a status-won opportunity sitting in a Claimed stage
    counts for that stage's semester; its first won keeps its own stage
    only when that stage already belongs to the same semester (won in
    Enrolled Won, moved to Claimed later — once, under Enrolled Won),
    otherwise the won is attributed to the Claimed stage
    (src/lib/wonRow.ts wonOpps, period mode; src/lib/mapping-config.ts
    groupWonStageIds). The reconcile check flagged the gap before the rule
    was completed (26 status-won in the stage, 24 in the FS2 list).
