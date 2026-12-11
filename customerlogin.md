# Plan: Customer login in xsite

Goal: a flat or house buyer signs in to the xsite app with their own **customer** account and sees:
1. information about the project they bought in,
2. the **construction progress** of their building or house, and
3. **updates (photos + notes)** that the site engineer or owner sends them through a new
   **"Update to Customer"** button.

Customers are **read-only**. They never see budgets, material costs, labor, contractors,
vendor payments, staff, or other customers.

---

## 0. Decisions (agreed)

| # | Decision |
|---|---|
| D1 | **My flat updates start empty.** The building structure is built first, so customers see **building-level progress**. A site engineer or owner can additionally send an update **explicitly to one flat's owner**, and only that person sees it. |
| D2 | **Row houses** get proper ownership in the **backend** (a buyer owns a whole house), not only in the app. |
| D3 | Customers **can see progress** (phase status and %). Every staff login (site-engineer, supervisor, manager) and the owner/admin get an **"Update to Customer"** button. The images sent through it are what customers see. |
| D4 | Customers see **only the projects they own a unit or house in**. There's no browsing of all projects. |
| D5 | Customers are **not blocked** when the builder's xsite license expires. |

Interpretation of D3: customers see the tracker's phase **names, status and %**. Internal
tracker fields (contractor remarks, delay reason, site issues, next action, documents, raw
tracker photos) stay hidden. Photos reach customers only when staff **choose** to send them.

---

## 1. What already exists

### Backend (`D:\app\real-estate-apis`, served at xsite.tech)

| Piece | Where | State |
|---|---|---|
| `LoginUser.userType = "customer"` | `lib/models/Xsite/LoginUsers.ts:11` | ✅ |
| `POST /api/findUser`, OTP, `POST /api/password` for customers | `app/api/findUser`, `app/api/password/route.ts:26` | ✅ first-time OTP and set-password already work |
| `POST /api/login` customer branch | `app/api/login/route.ts:263` | ⚠️ token OK, but returns `clientId = loginUser._id` (wrong) and no name or phone |
| `Customer.myFlats[] { buildingId, floorId, unitId, unitNumber, bookingId }` | `lib/models/users/Customer.ts` | ✅ flats only, no houses |
| Unit `customerInfo { customerId, name, phone, email }` | `Building.floors[].units[]` | ✅ |
| Row house = `RowHouse` doc + one `Building` per house (`Building.rowHouseId`) | `lib/models/RowHouse.ts`, `lib/models/Building.ts:178` | ❌ a house has no owner field |
| `GET /api/customer/my-flats?customerId=` | `app/api/customer/my-flats/route.ts` | ❌ partner/superadmin only; customer gets 403 |
| `POST /api/customer/login` | `app/api/customer/login/route.ts` | ❌ incompatible JWT; **don't use it** (leave it for the partner app) |
| Customer session | `lib/auth/session.ts:166` | `clientIds: []`, so all company routes return 403. **Keep it.** |
| Progress data | `ConstructionTracker` per mini-section; mini-section → building via `mainSectionDetails.sectionId` | ✅ |
| Photo upload | `POST /api/material/bill-upload` (multipart, `folder` param → Cloudinary) | ✅ reuse with `folder=customer-updates` |

### App (`D:\app\xsite`)

| Piece | Where | State |
|---|---|---|
| Login flow | `app/login.tsx` | ✅ generic over `userType` |
| `getUser` → `/api/${userType}?email=` | `functions/login.ts:38` | ❌ `/api/customer?email=` doesn't exist, so the session is wiped |
| `AuthContext.checkAuthStatus` | `contexts/AuthContext.tsx` | ❌ treats customers as admin (`userRole='admin'`) |
| `app/index.tsx`, `(tabs)/_layout.tsx` | — | ❌ customers would land in the admin UI |
| `CustomerUser`, `isCustomer()` | `hooks/useUser.ts:76, 247` | unused; detects by `verified` (fragile) |
| `LicenseGuard` | `components/LicenseGuard.tsx` | would call `/api/clients?id=` → 403 |
| Per-section option grid | `app/project-sections.tsx:43` `OPTION_CONFIG` | ✅ place for the new button |
| Floors and units admin | `app/building_floors/[id].tsx` | ⚠️ saves `customerInfo` name/phone/email but **no `customerId`**, so not linked to a login |
| Photo helpers | `utils/locationPhoto.ts` (`resizeCapturedPhoto`, upload pattern) | ✅ reuse |

---

## 2. Architecture rules

1. **Never give customers `clientIds`.** Company routes check only the tenant, not the role, so a
   customer with the builder's id could read **and write** projects, materials and costs.
   Customers get their own read-only routes under `/api/customer/me/*`.
2. **Ownership always comes from the token**, never from a `?customerId=` param.
3. **Separate app section:** `app/customer/…` with its own tabs. Admin and staff screens are untouched,
   except for adding the "Update to Customer" button.
4. **Recipients are fixed at send time.** A customer update stores the `customerIds` it was
   sent to. A flat that changes owner later doesn't leak earlier private updates to the new owner.

---

## 3. Backend changes (`real-estate-apis`)

### 3.1 Customer session and login
- [x] `lib/auth/session.ts` `resolveAccount`: add `case "customer"` →
      `Customer.findOne({ email })` → `{ userId: customer._id, role: null, clientIds: [] }`.
      Add `customerId` and `customerClientId` to `Session`.
- [x] `app/api/login/route.ts` `case 'customer'`: return the `Customer` record
      (`id, firstName, lastName, email, phoneNumber, userType:'customer'`) with
      `clientId = customer.clientId`.
- [x] New `lib/auth/customer.ts`:
      - `requireCustomer(req)`: 401/403 unless `userType === 'customer'`
      - `getOwnedProperties(customerId)` → flats (`myFlats`, fallback `floors.units.customerInfo.customerId`)
        **and** houses (`myHouses`, fallback `Building.ownerInfo.customerId`)
      - `ownsSection(customerId, buildingId)`, `ownsProject(customerId, projectId)`

### 3.2 Row-house ownership (D2)
- [x] `lib/models/Building.ts`: add a top-level
      `ownerInfo { customerId, name, phone, email, assignedAt, assignedBy }` (used only on house
      buildings, those with `rowHouseId`). Index `ownerInfo.customerId`.
- [x] `lib/models/users/Customer.ts`: add
      `myHouses[] { rowHouseId, buildingId, houseName, assignedAt, bookingId? }`.
- [x] `RowHouse.bookedHouse` is recomputed on assign and unassign (`lib/services/customerLinks.ts`).
- [x] Guards so a link is never left dangling (409 "unlink the customer first"): deleting a linked unit
      (`/api/building/units`, `/api/units`), un-booking it or clearing its buyer, deleting a building with
      linked flats/houses (`/api/building`), deleting a row house with linked houses (`/api/rowHouse`).
      Editing a linked unit's contact details keeps its `customerId` and prices.

### 3.3 Linking buyers to flats and houses (admin and owner)
Required for D1 to work, because today units booked in xsite are not linked to any login.
- [x] `POST /api/customer/assign` (admin/clients session, `clientAccessError` on the section's client):
      body `{ email, firstName, lastName, phoneNumber, buildingId, unitId? }`.
      - Find or create `Customer` (with the builder's `clientId`) and `LoginUser(userType:'customer')`
        **without a password**. The buyer then signs in via OTP and sets a password.
      - With `unitId`: set `unit.customerInfo.customerId`, `status='Booked'`, push `myFlats`.
      - Without `unitId` on a house building: set `ownerInfo`, push `myHouses`.
- [x] `DELETE /api/customer/assign?buildingId=&unitId=`: unlink both sides. A flat stays Booked with
      its contact details; only the login link goes.
- [x] Staff sessions get 403 (only `admin`/`clients`/`users` and super-admin may link). Refuses an email
      that is another builder's customer or an xsite staff/admin login, and a flat already linked to
      someone else. Clears the Redis building caches so lists update at once.
- [x] `scripts/backfill-customer-links.js` (dry run by default, `--apply` to write, `--client=<id>` for one builder):
      for **Booked** units with `customerInfo.email` but no `customerId`, create or link the customer + login.

### 3.4 Customer updates: the new feature (D1, D3)
New model `lib/models/Xsite/CustomerUpdate.ts`:
```ts
{
  clientId, projectId, projectName,
  sectionId,            // Building _id (apartment building OR a row-house house)
  sectionName,
  sectionKind: 'building' | 'house',
  audience: 'section' | 'unit',   // 'section' = all owners of that building/house
  unitId?, unitNumber?, floorId?,  // set when audience = 'unit'
  recipientCustomerIds: ObjectId[],// resolved at send time (rule 4)
  title, message,
  images: [{ url, publicId?, width?, height? }],   // 1–10
  phaseName?,                      // optional tag e.g. "Slab Work"
  postedBy: { userId, name, role: 'admin'|'site-engineer'|'supervisor'|'manager' },
  createdAt, updatedAt
}
indexes: { recipientCustomerIds: 1, createdAt: -1 }, { sectionId: 1, createdAt: -1 }
```

Routes (`app/api/customer-updates/route.ts`, for admin and staff sessions):

| Method | Who | Behaviour |
|---|---|---|
| `POST` | admin, clients, staff (all roles) | `projectAccessError` on `projectId`. `audience='unit'`: unit must exist and have a linked customer, otherwise 400 "This flat has no customer linked yet". `audience='section'`: recipients = every owner of that building/house, and 400 if there are none. |
| `GET ?sectionId=` | same | History of what was sent for a section (for the staff screen) |
| `DELETE ?id=` | poster or admin | Retract a mistaken update |

- [x] Allow `folder=customer-updates` in `/api/material/bill-upload`: folders aren't whitelisted, nothing to change.
- [x] v1.1: push notification to `recipientCustomerIds` on POST (step 9).

### 3.5 Customer read-only routes (`requireCustomer`, GET only)

| Route | Returns |
|---|---|
| `GET /api/customer/me` | profile + builder name + owned counts (used by xsite `getUser`) |
| `GET /api/customer/me/properties` | each owned flat/house: kind, project {id, name, address, city}, section {id, name, images}, floor {number, name}?, unit {number, type, area}?, house name?, `buildingProgress` |
| `GET /api/customer/me/project?id=` | name, address, city/state, description, images, projectType, start/end dates, isCompleted, sections [{name, type}], overall progress. 403 unless owned. **No** budget, spent, materials, labors or staff. |
| `GET /api/customer/me/progress?sectionId=` | `{ overallProgress, miniSections: [{ name, isCompleted, overallProgress, phases: [{ name, order, status, progress, subPhases:[{name,status,progress}] }] }] }`. Built from trackers **with internal fields stripped**. 403 unless owned. |
| `GET /api/customer/me/updates?sectionId=&scope=building\|mine&page=` | `CustomerUpdate` where `recipientCustomerIds` contains me. `scope=mine` → `audience='unit'` only (the "My flat" list, empty at first, D1). Newest first, 20 per page. |

---

## 4. App changes (`xsite`)

### 4.1 Auth plumbing
- [x] `functions/login.ts` `getUser`: `userType === 'customer'` → `GET /api/customer/me`.
- [x] `contexts/AuthContext.tsx`: add a customer branch **before** the admin branch: `clientId = data.clientId`,
      no `userRole='admin'`. `forceRefresh` uses `/api/customer/me`.
- [x] `hooks/useUser.ts`: `isCustomer = user?.userType === 'customer'`; add `'customer'` to `UserType`.
- [x] `app/index.tsx`: customer → `<Redirect href="/customer" />`.
- [x] `app/(tabs)/_layout.tsx`: customer → redirect to `/customer` (guards deep links; also skips LicenseGuard).
      `app/customer/_layout.tsx`: non-customer → redirect to `/(tabs)`.
- [x] `components/AppNavigator.tsx`: `/customer` is protected; signed-in customers are kept inside `/customer`,
      admin/staff are kept out of it; notification taps send customers to `/customer`.
- [x] `components/LicenseGuard.tsx`: not needed — customers never render `(tabs)`, the only place it's used (D5).
- [x] Login copy: make the email step read well for buyers too.

> Why `/customer` and not a `(customer)` group: route groups add no URL segment, so
> `(customer)/profile` would clash with `(tabs)/profile` (both `/profile`).

### 4.2 Customer screens (new)

```
types/customer.ts                       CustomerProfile, OwnedProperty, CustomerProject, SectionProgress, CustomerUpdate
services/customerService.ts             getMe, getProperties, getProject, getProgress, getUpdates
app/customer/_layout.tsx                Stack + customer-only guard
app/customer/(tabs)/_layout.tsx         Tabs: My Home · Updates · Profile
app/customer/(tabs)/index.tsx               My Home: owned flat/house cards with building progress ring
app/customer/(tabs)/updates.tsx             All updates sent to me, newest first (all my properties)
app/customer/(tabs)/profile.tsx             Name, email, phone, builder, logout
app/customer/property/[id].tsx          Property detail with 3 sections:
                                          1. Building progress (phases + %)
                                          2. My flat updates (audience='unit', empty state at first)
                                          3. Building updates (audience='section')
                                          + "About the project" link
app/customer/project/[id].tsx           Project info (images, address, description, sections, status)
components/customer/PropertyCard.tsx
components/customer/ProgressRing.tsx
components/customer/PhaseTimeline.tsx   per mini-section (Foundation, 1st slab…): phases with status chip + bar
components/customer/UpdateCard.tsx      title, message, photo strip, "by Site Engineer · 2 days ago", 'For your flat' badge
components/customer/PhotoViewer.tsx     full-screen swipeable images
```

Empty state for "My flat updates" (D1):
> "Your flat's own updates will appear here once interior work begins. Until then, follow the
> building's progress above."

### 4.3 "Update to Customer" button (staff and owner)
- [x] `app/project-sections.tsx`: add
      `customerUpdate: { icon: 'paper-plane', color: '#0EA5E9', bg: '#E0F2FE', label: 'Update to Customer' }`
      to `OPTION_CONFIG`, so it shows for every login (admin, site-engineer, supervisor, manager).
      For row houses, it shows per house.
- [x] `app/building_floors/[id].tsx`: on a **booked unit with a linked customer**, add
      "Send update to owner" → opens the compose screen pre-set to that flat.
      On a booked unit **without** a linked customer, show "Link customer", which opens the assign form (§3.3).
- [x] New `app/customer-update/new.tsx` (params: projectId, projectName, sectionId, sectionName, sectionKind, unitId?):
      1. **Send to:** `All owners of {Building}` | `A specific flat` → unit picker (only units
         with linked customers; shows owner name). Houses skip this step.
      2. **Photos** (1–10): camera or gallery → `resizeCapturedPhoto` → upload with
         `folder=customer-updates`, with a per-photo progress bar.
      3. **Title** (required), **message** (optional), **phase tag** (optional; picker from the tracker's phases).
      4. Preview "Customer will see:" → **Send** → toast "Sent to Rahul Patil (Flat 302)".
- [x] New `app/customer-update/history.tsx`: list of updates sent for this section, with delete
      (poster or admin).
- [x] `services/customerUpdateService.ts`: `send`, `listForSection`, `remove`.
- [x] Log an activity "Sent customer update": done on the server in `POST /api/customer-updates` (`lib/utils/activity-logger`).

### 4.4 Admin: link buyers
- [x] In `building_floors` unit cards (and on the row-house house row in `project-sections`):
      "Link customer" form (name, email, phone) → `POST /api/customer/assign`, then a toast
      "Rahul can now sign in with rahul@… using the code we email".
      Shared form: `components/customer/LinkCustomerModal.tsx`; API calls: `services/customerLinkService.ts`.
      Hidden for staff. Linked flats show a "Linked to customer app" badge and an Unlink action.
      Way in: Add Project tab → project → **Flats & Owners** on a building card (new button in
      `app/manage_project/[id].tsx`; the old "Building Details" button there is hidden with
      `display: "none"` and only matched type `'Buildings'`, while the API saves `'building'`).
      Row houses: same screen → **Open Buildings** → tap a house → **Link customer**.

### 4.5 Admin: Customers in Profile (scan & add) ✅
- Profile (owner/admin only) → **Customers**: "Scan & Add", "Add Customer", "All Customers".
- `app/customers/index.tsx`: every buyer of the builder with their linked homes, search, reloads on focus.
- `app/customers/add.tsx`: buyer (scanned or typed) + project → building/row house → flat/house →
  `POST /api/customer/assign`. Flats/houses linked to someone else are disabled.
- `components/customer/CustomerQRScannerModal.tsx`: reads `{ customerId, mobile, timestamp }` QR codes
  (xsite customer Profile tab **and** the real-estate-app use the same format).
- Backend `GET /api/customer/directory` (owner/admin/super-admin): no params → list with homes;
  `?customerId=&mobile=` → one customer from a QR (both must match; 409 if another builder's customer).
- Customer Profile tab shows **My customer QR** (`qrCodeData` from `/api/customer/me`, created once and kept).

---

## 5. Build order

1. ✅ **Backend auth** (§3.1) + `GET /api/customer/me`. Verify login with a test customer in Postman.
2. ✅ **App auth plumbing** (§4.1) + empty `/customer` tabs. A customer lands on their own Home,
   and admin/staff login is unchanged.
3. ✅ **Ownership:** row-house fields (§3.2), `POST/DELETE /api/customer/assign` (§3.3), and the
   "Link customer" UI (§4.4). Without this, no customer has anything to see.
4. ✅ `me/properties` + `me/project` → Home, Property detail shell, Project info.
   Ownership is read from the Building documents (`lib/services/customerProperties.ts`), not from
   `Customer.myFlats/myHouses`. Building progress = average of its mini-sections' tracker
   `overallProgress` (a completed mini-section counts 100); `null` when no stages exist yet.
   `me/properties?id=` returns one home (id = unitId for a flat, buildingId for a house).
   Done in the app: `types/customer.ts`, `services/customerService.ts`, `PropertyCard`, `ProgressRing`,
   `CustomerHeader`, `app/customer/property/[id].tsx` (progress summary + empty update sections),
   `app/customer/project/[id].tsx` (photos, status, place, description, sections, builder call/email).
   Route paths for the customer section live in `constants/customerRoutes.ts`.
5. ✅ `me/progress` → PhaseTimeline on Property detail.
   Backend: `getSectionProgress` in `lib/services/customerProperties.ts` + `app/api/customer/me/progress/route.ts`
   (403 unless the customer owns a home in that building). Stages = mini-sections oldest first; each stage
   returns only name, status, %, current phase name and phases/sub-phases (name, status, %).
   App: `components/customer/PhaseTimeline.tsx` (vertical timeline, tap a stage to see its phases; the first
   unfinished stage starts open), `getMyProgress` in `services/customerService.ts`, wired into
   `app/customer/property/[id].tsx` under the progress ring (loading, error + Retry).
6. ✅ **CustomerUpdate** model and routes (§3.4) → compose and history screens and the buttons (§4.3).
   Backend: `lib/models/Xsite/CustomerUpdate.ts`, `lib/services/customerUpdates.ts` (sender check, owners of a
   building/house, postedBy name/role, phase names), `app/api/customer-updates/route.ts` (POST/GET/DELETE; GET items
   carry `canDelete`), `app/api/customer-updates/recipients/route.ts` (linked owners + phase names for the compose screen).
   App: `types/customerUpdate.ts`, `services/customerUpdateService.ts` (incl. photo upload with progress),
   `app/customer-update/new.tsx`, `app/customer-update/history.tsx`, route helpers in `constants/customerRoutes.ts`.
   Buttons: "Update to Customer" on building sections and on houses in row-house mode (a whole row house asks which
   house first); "Send update" on linked flats in `building_floors` (all logins). The "Link customer" prompt on
   unlinked flats already existed (§4.4).
7. ✅ `me/updates` → the My flat / Building update lists and the Updates tab.
   Backend: `app/api/customer/me/updates/route.ts`: only updates whose recipients include the customer AND whose
   building they still own (unlinking hides them); `scope=mine|building`, `unitId`, 20 per page; staff names are
   hidden (role only, "By Site Engineer"); each item carries `property {id, label}` for linking.
   `getOwnedProperties(id, { withProgress: false })` skips the tracker queries for this.
   App: `components/customer/UpdateCard.tsx` (badges, Read more, up to 3 photo tiles with +N),
   `components/customer/PhotoViewer.tsx` (full-screen swipe, iOS pinch-zoom), `components/customer/UpdatesSection.tsx`
   (in-page list + "Show older updates"), property screen sections, and the Updates tab feed (reloads on focus,
   infinite scroll, tap the home line to open the property).
8. ✅ Backfill script, polish, empty and error states, pull-to-refresh.
   `real-estate-apis/scripts/backfill-customer-links.js`: same rules as `POST /api/customer/assign`; lists every
   skipped flat with the reason; clears the building Redis caches after `--apply`. A dry run on 2026-12-05 found
   0 flats to link.
   App polish: `CustomerEmptyState` takes an optional `action` button. Property and project screens show
   "Try again" on network errors and "Back to My Home" on 403/404 (unlinked home). Profile has pull-to-refresh
   (re-reads `/api/customer/me`). My Home reloads on tab focus.
9. ✅ (v1.1) Push notification to recipients when an update is sent.
   Backend: `PushToken.userType` allows `customer`; `POST /api/notifications/register-token` accepts customer
   sessions (userId must be their Customer _id; clientId = their builder) and switches off other logins' rows that
   share the same device token. `POST /api/customer-updates` fires `PushNotificationService.sendToUsers` to the
   recipients without awaiting it (title "Update for your flat 302" / "New update: Tower A", body = update title,
   data `{ type: 'customer_update', updateId, sectionId, propertyId? }`). Builder broadcasts filter
   `userType: admin/staff`, so customers never get builder notifications; the two direct-send paths now skip
   inactive tokens. App: customer branch in `SimpleNotificationService.registerToken`, `AuthContext` registers
   customers, and `AppNavigator` opens the property (flat/house updates) or the Updates tab on tap.

---

## 6. Later / out of scope for v1
- Push notifications for new customer updates and phase completions (register customer push tokens).
- Payment schedule and booking documents (`Booking`, `PaymentSchedule`, `Registry` models exist).
- Customer replies or feedback on updates.
- Self-registration and referral leads.
- Rooms or interior view (the old app's `room-info`); xsite has no rooms model.

---

## 7. Test checklist
**Auth**
- [ ] A new customer (no password) goes email → OTP → set password → lands on the `/customer` Home.
- [ ] A returning customer goes email → password → Home. Logout, and a 401 from a revoked token, both return to login.
- [ ] Admin and staff login and tabs are unchanged.
- [ ] A customer is not blocked when the builder's license is expired (D5).

**Security**
- [ ] A customer token on `/api/project`, `/api/building`, `/api/mini-section` or `/api/construction-tracker` gets 403.
- [ ] A customer requesting another person's `sectionId` or `projectId` on `/me/*` gets 403.
- [ ] `/me/project` and `/me/progress` contain no cost or internal fields.
- [ ] A customer can't POST or DELETE `/api/customer-updates`.

**Ownership**
- [ ] Linking a flat from `building_floors` makes it appear on that customer's Home.
- [ ] Linking a row house makes it appear with its progress (D2).
- [ ] A customer with 2 properties in different projects sees both, and only those projects (D4).

**Customer updates**
- [ ] The "Update to Customer" button is visible for admin, site-engineer, supervisor and manager.
- [ ] Sent to **Flat 302**: only 302's owner sees it, under "My flat updates", and a neighbour doesn't.
- [ ] Sent to **all owners**: every owner in that building sees it under "Building updates".
- [ ] Before any flat update, "My flat updates" shows the empty state (D1).
- [ ] A flat re-assigned to a new owner doesn't show the old owner's private updates (rule 4).
- [ ] Sending to a flat with no linked customer gives a clear error and a "Link customer" prompt.
- [ ] A deleted update disappears for customers.

**Before release**
- [x] `lib/domain.ts`: now picks the API automatically (dev computer in development, https://xsite.tech in release builds), from the teammate's main-branch update.
- [ ] Fill in `constants/support.ts` (support phone or email) so the "Contact Support" button appears.
- [ ] Backend changes deployed to xsite.tech; `SMTP_PASS` on the server is a valid Gmail App Password.
