# CMO context

This file is the business background the CMO mode of the Ask AI page reads on every request (owner request 2026-12-16; docs/DECISIONS.md #109). Edit the sections above "Business Q&A" freely in plain language. The "Business Q&A" section at the end is written by the dashboard itself when an admin saves an answer to a question the CMO asked; nothing else writes to this file, and a save only ever appends. Never put card numbers, bank details, passwords or API keys here: everything in this file is sent to the model.

## What VCN sells

Veteran Careers Network (VCN) sells cybersecurity training. A sale is a "won" opportunity in Go High Level: a student enrolled in a program.

## The two lead types

- Army CA: Army soldiers using Army Credentialing Assistance. VCN earns $1,160 per won.
- Veteran G.I. Bill: Veterans using G.I. Bill benefits. VCN earns $1,500 per won.
- A contact's lead type comes from the pipeline of its most recently updated opportunity: Army CA Pipeline → Army, Veteran G.I. Bill → Veteran. Tags ("army" / "veteran") decide only when the contact has no program opportunity, and a contact is unknown only when neither exists. Revenue per won follows the same rule. The exact figures live in config/marketing-business.json, which the CMO also receives.
- Per-ad attribution (the AD ID on the contact) is complete from 2026-12-16; earlier leads arrived via Zapier or manual upload without ad IDs, so per-ad figures before that date are incomplete rather than a tracking failure.
- NGT earns on average $9,942 per Veteran won; VCN pays its reps about $250 commission per won. These are the economics behind the cost targets.

## The ad accounts

Three Meta ad accounts are connected, read-only: the Cyber Careers Network page, the VCN (Veteran Careers Network) page, and Mission Cyber. The dashboard names them by their page label and never shows the full account ids.

## How leads flow

Facebook lead form (or a landing page) → the contact is created in GHL with the ad's AD ID, Adset ID and Campaign ID → a sales rep calls, books an appointment and submits the program application → the opportunity is won or lost. The dashboard's funnel is: leads → appointments → submissions → won, and lost is a lead whose live opportunity has status lost.

## The sales team

A small team of reps with weekly submission goals, monthly quotas and bounties. The CMO sees each rep's submissions, won and lost for the selected range.

## The funder (NGT)

NGT funds all ad spend since 2026-07-20, across every ad account, and earns only from Veteran results. Army is a separate vendor deal with its own economics but the same audience, so Army ads are kept: they also surface Veterans. The NGT section of the Marketing page shows what NGT's money produced on the Veteran side and what share of spend went to Army and unattributed leads ("not NGT-earning").

## Business Q&A

Answers the admin saved for the CMO. Each entry is appended by the dashboard; edit by hand only to correct a mistake.

- **Q (2026-12-17):** Do the contacts from the $189.10/day "New Leads Ad" in December arrive in GHL with no AD ID, and did that form or hidden-field setup change recently?
  **A:** Yes. Before Dec 16, 2026 all leads arrived through Zapier, which does not pass the Meta ad IDs, so they carry no AD ID. GHL's native Facebook lead integration went live Dec 16 and fills AD ID / Adset ID / Campaign ID on every new lead from the Veteran Careers Network and Cyber Careers Network pages. The Mission Cyber page is not yet connected natively, so its leads still arrive via Zapier without IDs. Nothing changed on the forms. Treat per-ad numbers before Dec 16 as incomplete, not as a tracking failure.

- **Q (2026-12-17):** What does NGT earn per Veteran won, so I can show their return instead of VCN's revenue?
  **A:** Ngt earns on average $9,942.

- **Q (2026-12-17):** What are your target cost per submission and cost per won, and are there refunds or rep costs (bounties) I should net out of ROAS?
  **A:** Im not sure what our target should be, can the CMO or any other agent help me determine that?
