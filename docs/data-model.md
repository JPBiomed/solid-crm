# CRM data model

Everything lives in your pod under `<pod root>/crm/`, one Turtle document per
collection. A record is a Thing at `<document>#<id>`; links between records
are plain IRIs.

| Document | Holds | Type |
|---|---|---|
| `contacts.ttl` | people | `vcard:Individual`, `schema:Person` |
| `organizations.ttl` | makerspaces, fablabs, partners, funders | `vcard:Organization`, `schema:Organization` |
| `projects.ttl` | projects and partnerships in the pipeline | `schema:Project` |
| `interactions.ttl` | the timeline: notes, emails, meetings, calls, chats | `crm:Interaction`, `schema:CommunicateAction` |
| `tasks.ttl` | follow-ups | `ical:Vtodo` |
| `settings.ttl` | pipeline stages | `crm:Stage` |

Prefixes: `vcard:` http://www.w3.org/2006/vcard/ns#, `schema:` https://schema.org/,
`ical:` http://www.w3.org/2002/12/cal/ical#, `dct:` http://purl.org/dc/terms/,
`crm:` https://w3id.org/solid-crm/vocab# (this app's own terms, only for what
no standard vocabulary says; terms are only ever added, never renamed).

Every record carries `dct:created` and `dct:modified` (xsd:dateTime).

**Other apps' fields are kept.** Saving a record replaces the fields listed
below and nothing else: a predicate or a type another app added stays, and so
does a value under one of these predicates that the CRM cannot read, such as a
`vcard:hasEmail` pointing at a Thing instead of a `mailto:`. Deleting a record
deletes all of it.

**Calendar days** (a due date, a start date, connected-on) are stored as
xsd:dateTime at local noon, not xsd:date: solid-client writes xsd:date with
the UTC offset of the instant, which moves the day for anyone not on UTC.

## Contact

| Field | Predicate | Notes |
|---|---|---|
| name | `vcard:fn` | |
| emails | `vcard:hasEmail` | `<mailto:…>`. Used to match Gmail threads. |
| phones | `vcard:hasTelephone` | `<tel:…>` |
| role / headline | `vcard:title` | |
| organizations | `schema:worksFor` | org IRIs |
| LinkedIn | `schema:sameAs` | normalized to `https://www.linkedin.com/in/<slug>/`; the dedup key |
| LinkedIn status | `crm:linkedinStatus` | `interesting`, `request-sent`, `connected`, `met` |
| connected on | `crm:connectedOn` | day |
| Matrix ID | `crm:matrixId` | `@user:server`. Used to match Matrix chats. |
| other links | `vcard:url` | |
| tags | `schema:keywords` | lower case |
| note | `vcard:note` | |
| source | `dct:source` | `manual`, `linkedin`, `google`, `gmail`, `matrix`… |
| ids elsewhere | `schema:identifier` | `<system>:<account>:<id>`, e.g. `google:me@gmail.com:people/c123`. An import recognises someone it brought in before by it. |
| card in Contacts | `crm:person` | the person's address in the Contacts app |

### People from the Contacts app

A contact with `crm:person` shows name, role, email, phone, LinkedIn, Matrix ID
and websites live from their card in the Contacts app (JPBiomed/solid-contacts).
The CRM only reads that file. Its own record stays, with the same address, so
projects, tasks and the timeline keep pointing at it.

- What Contacts says wins. An email, phone or website only the CRM has is shown
  beside it, and is what the CRM's form can change.
- Saving also writes what was shown into the CRM's record. That copy is used if
  Contacts cannot be read or the card is gone.
- Someone Contacts imported from the CRM carries `schema:identifier
  "crm:<contact address>"` there, and is linked without asking. Anyone else is
  linked by "Add from Contacts" or by accepting the suggestion on their page
  (same LinkedIn, Matrix ID or email).
- `dct:isReplacedBy` is followed, so a merge in Contacts keeps the link.
- The file is looked up in the pod's type index (`src/lib/typeIndex.ts`,
  [ADR 013](adr/013-type-index-says-what-is-where.md)), then at
  `<pod root>/contacts/people.ttl`.
- Organizations stay the CRM's own records. Contacts only knows a company name.

## Organization

`vcard:fn` name, `schema:url` website, `schema:location` (text),
`schema:keywords` tags, `vcard:note`.

## Project

`schema:name`, `crm:stage` (a stage *key*, so renaming a stage moves nothing),
`schema:description`, `schema:member` (contact and organization IRIs),
`schema:startDate` / `schema:endDate` (days), `schema:keywords`.

## Interaction

`crm:channel` (`note`, `email`, `meeting`, `call`, `chat`, `linkedin`,
`event`), `schema:startTime`, `schema:name` (summary), `schema:description`
(details), `schema:about` (every contact, organization and project it
concerns), `schema:identifier` (the id in the source system — a Gmail message
id, a Matrix event id — so an import never logs the same thing twice).

Logging on a contact also links their organizations; logging on a project
also links its members. So each timeline shows everything relevant without a
query across documents.

## Task

`ical:summary`, `ical:due` (day), `ical:status` (`NEEDS-ACTION` /
`COMPLETED`) mirrored by `crm:done` (boolean), `schema:about`,
`ical:description`.

## Google settings

`settings.ttl#google` holds `crm:googleClientId`: the OAuth client ID the
import screen signs in to Google with, typed on that screen. Not a secret.

## Stage

`crm:key` (stable), `schema:name` (label), `schema:position`. With no stage in
`settings.ttl`, the app uses Idea, Discussing, Proposal, Active, Done, Paused
without writing them.

## Links into the app

Routes are hash-based. `#/contacts/new` takes query parameters to prefill the
form, for the LinkedIn bookmarklet and the phone's share menu: `name`, `role`
(or `headline`), `linkedin`, `text` / `url` (any text containing a LinkedIn
URL), `email`, `org` (matched by name, created if new), `tags`, `note`,
`status`, `matrix`, `source`. A LinkedIn URL already in the contacts opens that
contact instead of making a duplicate.

Plugins add screens with `registerRoute` from `src/crm/routes.ts`; see the
comment there.

### LinkedIn plugin

`#/linkedin` (`src/crm/views/linkedin.ts`) shows contacts that have a
`crm:linkedinStatus`, by status. It writes nothing new to the pod. Moving
someone saves the contact's status. Moving them to Connected or Met also sets
`crm:connectedOn` to today if it is empty. Each move past Interesting logs a
`crm:Interaction` with `crm:channel "linkedin"` on the contact and their
organizations.

Capture (`src/crm/linkedin/capture.ts`) ends on the prefill route above, with
`source=linkedin&status=interesting`. Android's share menu opens
`/share-target?title=&text=&url=` (the `share_target` in
`public/manifest.webmanifest`), which `main.ts` turns into that route. A deep
link survives sign-in because `main.ts` keeps the hash in `sessionStorage`
while the browser goes to the provider and back.

### Import (Google accounts and contact files)

`#/import` (`src/crm/views/import.ts`, logic in `src/crm/google/`), reached
from Contacts and Settings. Sources are dropped vCard/CSV files and Google
accounts read with the People API (saved contacts with their labels, and
"Other contacts"). The same person in several sources is joined by a shared
email (Gmail dots and `+tags` ignored), phone (last nine digits), LinkedIn URL
or Google id. Each is matched to the CRM by Google id, email, LinkedIn, then
phone; a full name alone is only suggested. A match only gains what it lacks:
nothing typed in the CRM is overwritten or removed. New people get
`dct:source "google"`. Each source can tag everyone from it (`personal` for a
Gmail, the domain name for a work account), and Google labels become tags
prefixed with that source tag (`mapsofmaking/partners`). New organizations are
created by name. Nothing is ever written to Google. Setup: docs/google-contacts.md.
