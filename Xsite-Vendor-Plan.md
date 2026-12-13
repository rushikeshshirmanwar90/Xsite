# Xsite Vendor Login and Material Ordering: Step-by-Step Plan

**As of:** 8 Dec 2026
**Repos:** `xsite` (React Native app, commit `ae797a4`) and `real-estate-apis` (Next.js API, commit `5a6ea62`)
**Goal:** Store owners (vendors) log in to Xsite, manage their products and stock, and receive orders. Builders order material for a project from inside the app, and a confirmed delivery becomes project stock automatically.

---

## How to use this file

- Do the steps in order. Each step can be built and tested on its own before the next one starts.
- Every step has the same parts:
  - **What it does**
  - **Work**, split into API and App
  - **Files**
  - **Done when**
  - **Needs from you**, if any
- Tick the `[ ]` boxes as you go.
- Estimates assume one developer who knows the codebase.

### Decisions

**Decided by you (8 Dec 2026)**

| # | Decision |
|---|---|
| D1 | **Open marketplace.** Builders see and order from any live vendor near the project site. They don't need to link a vendor first. |
| D2 | **Automatic approval.** No one reviews vendors before they go live. You (super-admin) can suspend a vendor afterwards. |
| D3 | **GSTIN is optional at sign-up and required to go live.** Because approval is automatic (D2), a vendor goes live on their own as soon as they verify their email and add a valid GSTIN. Until then they can build their catalogue, but builders can't see them. |
| D4 | **Staff order only with permission.** An admin turns on "Can place orders" for a staff member. Other staff send a request for an admin to approve. |

**Assumptions until you answer the open questions**

| # | Assumption |
|---|---|
| A1 | Vendors use Xsite free during the pilot. |
| A2 | The vendor always delivers. There is no pickup option. |
| A3 | Payments are only recorded (paid / partial / unpaid with a promised date), the same as Xsite today. Online payment comes later. |
| A4 | One store (one stock location) per vendor. |
| A5 | "Nearby" means the project site is inside the vendor's delivery radius. |

---

## Open questions: please answer these

Each answer changes the steps listed beside it.

| # | Question | Default if not answered | Affects |
|---|---|---|---|
| Q1 | Should vendors pay (subscription or commission per order)? | Free in the pilot | Phase 4 |
| Q2 | Vendor delivery only, or builder pickup as well? | Vendor delivery only | Steps 15, 17 |
| Q3 | Minimum order value and delivery charge: set by each vendor, or not used? | Each vendor sets them; both optional | Steps 2, 17 |
| Q4 | Which builders and vendors take part in the pilot? | Not decided | Step 26 |
| Q5 | Many projects in Xsite have no map location saved (`latitude` and `longitude` are optional). For nearby search, should we ask the builder to pin the site on a map once, or match vendors by city only? | Ask to pin the site once; use the city if they skip | Step 16 |
| Q6 | Builders can now see vendor prices from any vendor nearby. Should a builder see the vendor's exact stock quantity, or only "In stock / Low / Out"? | Only the label | Step 16 |

---

# Phase 1: Vendor accounts (about 1.5–2 weeks)

## Step 1: Add the `vendor` user type

**What it does:** Lets the existing login table hold vendor accounts.

**Work (API)**
- [ ] Add `"vendor"` to `LoginUserType` and `LOGIN_USER_TYPES`.
- [ ] Add `"vendor"` to `validUserTypes` in the password route so a vendor can set a password after OTP.
- [ ] Check that `/api/findUser` returns `userType: "vendor"`. It needs no code change.

**Files**
- `real-estate-apis/lib/models/Xsite/LoginUsers.ts`
- `real-estate-apis/app/api/password/route.ts`

**Done when:** A `LoginUser` with `userType: "vendor"` saves without a validation error.

**Needs from you:** Nothing.

---

## Step 2: Create the Vendor model

**What it does:** Stores each shop's details.

**Work (API)**
- [ ] Create `Vendor` with these fields:
  - `shopName`, `ownerName`, `email` (unique, lowercase), `phone`, `gstin`
  - `address { line, city, state, pincode }`
  - `location`, a GeoJSON point: `{ type: 'Point', coordinates: [lng, lat] }`
  - `categories[]`, `deliveryRadiusKm` (default 15), `minOrderValue` (paise), `deliveryCharge` (paise)
  - `upiId`, `bank { name, account, ifsc }`
  - `status` (`setup` | `active` | `suspended`), `liveAt`, `suspendedReason`
  - `ratingAvg`, `ratingCount`, `reportCount`, `createdAt`
- [ ] Add indexes: `email` (unique), `location` (`2dsphere`, for nearby search), and `status + address.city`.
- [ ] Register the model in `model-registry.ts`, the same way the other Xsite models are registered.

**Files**
- `real-estate-apis/lib/models/Xsite/Vendor.ts` (new)
- `real-estate-apis/lib/models/model-registry.ts`

**Done when:** A vendor document can be created and read in a quick script or test.

**Needs from you:** Q3. Should minimum order value and delivery charge exist? Is 15 km a good default delivery radius?

---

## Step 3: Vendor registration API

**What it does:** Lets a shop owner sign up from the app.

**Work (API)**
- [ ] `POST /api/vendor/register`. It needs no login.
  - [ ] Validate shop name, owner name, phone (10 digits), email, city, pin code (6 digits) and the shop's map location (required, because builders find vendors by distance).
  - [ ] If a GSTIN is sent, check its format against `^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` and verify its last character as a checksum. The first two digits must match the state of the shop address.
  - [ ] Refuse an email that already exists in `LoginUser`, and a GSTIN already used by another vendor.
  - [ ] Create the `Vendor` (status `setup`) and the `LoginUser` (`userType: "vendor"`, no password) in one transaction, using `lib/utils/transaction-helper.ts`.
  - [ ] Rate-limit by IP and email with Redis (`lib/redis.ts`).
- [ ] After sign-up the app uses the existing flow: `/api/auth/otp/send` → `/api/auth/otp/verify` → `/api/password`.
- [ ] **Going live automatically (D2, D3):** one helper, `tryGoLive(vendor)`, runs after the password is set and after every profile update. When the email is verified and the GSTIN passes the checks, it sets `status: 'active'` and `liveAt`. Nobody reviews it.

**Files**
- `real-estate-apis/app/api/vendor/register/route.ts` (new)
- `real-estate-apis/lib/utils/gstin.ts` (new: format, checksum and state-code check)
- `real-estate-apis/lib/services/vendorService.ts` (new: `tryGoLive`)

**Done when:**
- A new email can register, verify by OTP and set a password.
- With a valid GSTIN the vendor goes live at once. Without one, they stay in `setup`.
- A second registration with the same email or GSTIN is refused.

**Needs from you:** Nothing (D3 decided). A note for later: the format and checksum checks don't prove a GSTIN is active. Checking it against the GST portal needs a paid GSP/API provider. Tell me if you want that before launch.

---

## Step 4: Login and session support for vendors

**What it does:** Vendors log in through the same `/api/login`, and every request knows which vendor is calling.

**Work (API)**
- [ ] In `/api/login`, add `case 'vendor'`:
  - [ ] Load the Vendor by email. Refuse it if `status` is `suspended`, and show the reason.
  - [ ] Return `user: { id, email, shopName, ownerName, phone, userType: 'vendor', vendorId, status }`. A vendor in `setup` can log in, and the app shows an "Add your GSTIN to go live" banner.
- [ ] In `lib/auth/session.ts`:
  - [ ] Add `vendorId: string | null` to `UserSession`.
  - [ ] In `resolveAccount`, add `case "vendor"` returning `{ userId: vendorId, role: 'vendor', clientIds: [], vendorId }`. Return `vendorId: null` for every other type.
  - [ ] Add `vendorOnlyError(session)`, which returns 403 unless `userType === 'vendor'` and the vendor is not suspended.
  - [ ] Add `orderAccessError(session, order)`, which allows the order's vendor, or a user whose `clientIds` include `order.clientId`.
- [ ] Write a jest test in `lib/auth/session.test.ts` checking that a vendor token is refused by an existing builder route, such as `GET /api/project`.

**Files**
- `real-estate-apis/app/api/login/route.ts`
- `real-estate-apis/lib/auth/session.ts`
- `real-estate-apis/lib/auth/session.test.ts`

**Done when:** A vendor login returns a token. With that token, vendor routes work and all existing builder routes return 403 or 400.

**Needs from you:** Nothing.

---

## Step 5: Vendor sign-up screen in the app

**What it does:** Gives shop owners a way to register.

**Work (App)**
- [ ] Add a "Register as vendor" link on `app/login.tsx`, under the existing register link.
- [ ] Create `app/vendor-register.tsx` with these fields: shop name, owner name, phone, email, GSTIN (optional, with "add later" text), address, city, pin code, delivery radius, and categories as multi-select chips. Build the form from `CustomTextInput`, `AuthUI` and `KeyboardFriendlyForm`.
- [ ] Add a "Use my shop's location" button that uses `expo-location`, which is already in the app, then shows the pin on a small map to confirm.
- [ ] On submit, call `POST /api/vendor/register`, then reuse the OTP and set-password steps from `login.tsx` (`sendOtp`, `verifyOtp`, `addPassword` in `functions/login.ts`).
- [ ] Register the screen in `components/AppNavigator.tsx` as a `Stack.Screen`.

**Files**
- `xsite/app/vendor-register.tsx` (new)
- `xsite/app/login.tsx`
- `xsite/functions/vendor.ts` (new)
- `xsite/components/AppNavigator.tsx`

**Done when:** A shop owner can sign up on a phone, verify the email and end up logged in.

**Needs from you:** The categories list. The default is the 14 categories from the materials dataset: Cement, Aggregates, Bricks & Blocks, Steel, Chemicals, Wood & Plywood, Plumbing, Electrical, Tiles & Stone, Paints, Hardware, Roofing, Glass & Aluminium, Tools & Safety.

---

## Step 6: Send vendors to their own tabs

**What it does:** After login, vendors see vendor screens and builders never do.

**Work (App)**
- [ ] `contexts/AuthContext.tsx`: add a vendor branch in `checkAuthStatus` before the staff check. It sets `isAuthenticated`, `user`, `clientId = null` and calls `initializePushTokens`.
- [ ] `components/AppNavigator.tsx`:
  - [ ] When `user.userType === 'vendor'` and `segments[0] !== '(vendor)'`, call `router.replace('/(vendor)')`.
  - [ ] When a non-vendor user opens `(vendor)`, call `router.replace('/(tabs)')`.
  - [ ] Add `<Stack.Screen name="(vendor)" />`.
- [ ] Create `app/(vendor)/_layout.tsx` with `Tabs` and `FloatingTabBar`, and no `LicenseGuard`. It has 5 tabs: Home, Orders, Stock, Customers, Profile. Use placeholder screens for now.
- [ ] Show an "Add your GSTIN to go live" banner on vendor Home while `status === 'setup'`. Tapping it opens Profile.

**Files**
- `xsite/contexts/AuthContext.tsx`
- `xsite/components/AppNavigator.tsx`
- `xsite/app/(vendor)/_layout.tsx` (new)
- `xsite/app/(vendor)/index.tsx`, `orders.tsx`, `stock.tsx`, `customers.tsx`, `profile.tsx` (new placeholders)

**Done when:** Logging in as a vendor opens the vendor tabs, logging in as an admin opens the normal tabs, and neither can reach the other's screens.

**Needs from you:** Nothing.

---

## Step 7: Super-admin vendor list and suspension

**What it does:** Vendors go live without review (D2), so you need a way to watch them and stop bad ones.

**Work (API)**
- [ ] `GET /api/super-admin/vendors?status=&city=&q=` lists vendors with sign-up date, GSTIN, order count, rating and reports (super-admin session only).
- [ ] `PATCH /api/super-admin/vendors/[id]` takes `{ action: 'suspend' | 'reactivate', reason }`. Suspending hides the vendor's products at once, and the vendor gets a push and an email.
- [ ] Send an email to the super-admin each day listing vendors who went live that day.

**Work (Web admin)**
- [ ] Add a "Vendors" page in the super-admin area, next to `components/super-admin/clients.tsx`, with a table, filters, Suspend / Reactivate buttons, and reports shown first.

**Files**
- `real-estate-apis/app/api/super-admin/vendors/route.ts` (new)
- `real-estate-apis/app/api/super-admin/vendors/[id]/route.ts` (new)
- `real-estate-apis/components/super-admin/vendors.tsx` (new)
- `real-estate-apis/components/super-admin/sidebar.tsx`

**Done when:** You can find any vendor and suspend them. A suspended vendor disappears from builder search and can't log in.

**Needs from you:** Nothing (D2 decided).

---

# Phase 2: Catalogue and stock (about 2 weeks)

## Step 8: Product and stock-movement models

**What it does:** Stores each vendor's items and every stock change.

**Work (API)**
- [ ] Create `VendorProduct` with these fields:
  - `vendorId`, `masterSku` (from the 211-item dataset; optional for custom items), `name`, `category`, `subcategory`, `brand`, `grade`, `size`
  - `unit`, using the same unit strings as project MaterialAvailable (bag, kg, nos, cft, brass, sq ft, litre, metre, sheet, tonne)
  - `specs {}`, `price { amount (paise), gstRate, inclGst, asOf }`
  - `qtyOnHand`, `qtyReserved`, `reorderLevel`
  - `status` (`available` | `low` | `out`, worked out on the server), `images[]`, `searchTokens[]`, `isActive`
- [ ] Add indexes: `vendorId + category`, `vendorId + masterSku` (unique, sparse), and a text index on `name`, `brand`, `grade`, `searchTokens`.
- [ ] Create `StockMovement` with `vendorId`, `productId`, `type` (`inward` | `adjust` | `reserve` | `release` | `dispatch` | `return`), `qty`, `balanceAfter`, `refOrderId`, `note`, `byUserId` and `at`, indexed on `vendorId + productId + at`.
- [ ] Add one helper, `computeStatus(product)`: `out` if `qtyOnHand - qtyReserved <= 0`, `low` if it is `<= reorderLevel`, otherwise `available`.

**Files**
- `real-estate-apis/lib/models/Xsite/VendorProduct.ts` (new)
- `real-estate-apis/lib/models/Xsite/StockMovement.ts` (new)
- `real-estate-apis/lib/services/vendorStock.ts` (new)

**Done when:** Models save, and `computeStatus` has jest tests for the out, low and available cases.

**Needs from you:** Nothing.

---

## Step 9: Product API

**What it does:** Lets vendors add, edit, list and remove their products.

**Work (API)**
- [ ] `GET /api/vendor/products?category=&q=&status=&page=` returns only the calling vendor's products.
- [ ] `POST /api/vendor/products` creates a product. Starting stock is written as an `inward` movement.
- [ ] `PATCH /api/vendor/products/[id]` edits details and price. Stock can't be changed here; Step 10 handles that.
- [ ] `DELETE /api/vendor/products/[id]` sets `isActive: false` (soft delete).
- [ ] Every handler uses `getSession` and `vendorOnlyError`, and checks that `product.vendorId === session.vendorId`.
- [ ] Product photos go through the existing Cloudinary helper, `lib/services/imageUpload.ts`.

**Files**
- `real-estate-apis/app/api/vendor/products/route.ts` (new)
- `real-estate-apis/app/api/vendor/products/[id]/route.ts` (new)

**Done when:** A vendor can manage products through the API and can't see or edit another vendor's products.

**Needs from you:** Nothing.

---

## Step 10: Stock adjustment API

**What it does:** Records goods coming in and corrections, and keeps the status correct.

**Work (API)**
- [ ] `POST /api/vendor/stock/adjust` with `{ productId, type: 'inward' | 'adjust', qty, note }`.
  - [ ] In one transaction: update `qtyOnHand` with `$inc`, recompute `status`, and insert a `StockMovement` with `balanceAfter`.
  - [ ] Refuse any change that would take `qtyOnHand` below `qtyReserved`.
- [ ] `GET /api/vendor/stock/movements?productId=` returns the history for one product.

**Files**
- `real-estate-apis/app/api/vendor/stock/adjust/route.ts` (new)
- `real-estate-apis/app/api/vendor/stock/movements/route.ts` (new)
- `real-estate-apis/lib/services/vendorStock.ts`

**Done when:** Adding or removing stock updates the quantity, the status and the history together. Two adjustments at the same time can't leave wrong numbers.

**Needs from you:** Nothing.

---

## Step 11: CSV import of the materials dataset

**What it does:** A vendor loads their whole catalogue in one go.

**Work (API)**
- [ ] `POST /api/vendor/products/import` takes a CSV with these columns: `masterSku, name, category, subcategory, brand, grade, size, unit, price, gstRate, qtyOnHand, reorderLevel`.
  - [ ] Upsert by `vendorId + masterSku`, then return `{ added, updated, errors[] }`.
  - [ ] Write an `inward` movement for any opening stock.
- [ ] Prepare `materials-master.csv` from the 211-item dataset, with local search words such as saria, reti and gitti in `searchTokens`.

**Work (App)**
- [ ] On the Stock tab, add "Import CSV": pick the file with `expo-document-picker`, upload it and show the summary.

**Files**
- `real-estate-apis/app/api/vendor/products/import/route.ts` (new)
- `real-estate-apis/data/materials-master.csv` (new)
- `xsite/app/(vendor)/stock.tsx`

**Done when:** Importing the master CSV creates the products, and importing it again updates them without creating duplicates.

**Needs from you:** Should a new vendor start with the full 211-item list pre-filled at 0 stock, or start empty and import? The default is to offer the pre-filled list as one button.

---

## Step 12: Vendor Stock tab

**What it does:** The main screen a store owner uses every day.

**Work (App)**
- [ ] A category grid with green, amber and red counts.
- [ ] A search bar that matches name, brand, grade and local words.
- [ ] Product rows showing name, size, quantity with unit, a status chip and quick **+ / −** buttons that open a small quantity sheet calling Step 10.
- [ ] A product detail screen with an edit form, price, photos and movement history.
- [ ] An "Add product" form that starts from a master item or a custom item.
- [ ] Pull to refresh, plus the last loaded list cached in AsyncStorage for weak network.

**Files**
- `xsite/app/(vendor)/stock.tsx`
- `xsite/app/vendor-product/[id].tsx` (new)
- `xsite/components/vendor/*` (new)

**Done when:** A vendor can answer "do we have 12 mm TMT?" in under 5 seconds and update stock in 2 taps.

**Needs from you:** Nothing.

---

## Step 13: Vendor Home and Profile tabs

**What it does:** Gives the vendor a summary screen and a place to edit shop details.

**Work (API)**
- [ ] `GET /api/vendor/me` returns the profile and summary counts: new orders, orders to dispatch, low-stock items, this month's sales.
- [ ] `PATCH /api/vendor/me` edits shop details, GSTIN, location, delivery radius, minimum order, delivery charge, UPI and bank details. It runs `tryGoLive` after every save, so adding a valid GSTIN takes the vendor live at once.

**Work (App)**
- [ ] Home: 4 stat cards (reuse `StatCard`), a "Low stock" list and a "New orders" list.
- [ ] Profile: an edit form and Log out (reuse the existing `logout`).

**Files**
- `real-estate-apis/app/api/vendor/me/route.ts` (new)
- `xsite/app/(vendor)/index.tsx`
- `xsite/app/(vendor)/profile.tsx`

**Done when:** Home shows real numbers and profile edits save.

**Needs from you:** Nothing.

---

# Phase 3: Ordering (about 3–4 weeks)

## Step 14: Saved suppliers and customer relationships

**What it does:** In an open marketplace (D1), builders don't need a link before ordering. A link is still useful for favourites, credit and blocking, so it is created automatically.

**Work (API)**
- [ ] Create a `VendorLink` model with `vendorId`, `clientId`, `status` (`active` | `blocked`), `isFavourite`, `creditLimit`, `creditDays`, `firstOrderAt`, `orderCount` and `totalValue`. The pair `vendorId + clientId` is unique.
- [ ] Create the link automatically on a builder's first order with a vendor (Step 17), and update `orderCount` and `totalValue` on each received order.
- [ ] `PATCH /api/vendor/links/[id]`:
  - [ ] The builder can mark a vendor as a favourite or block them.
  - [ ] The vendor can set a credit limit and credit days, or block a builder (a blocked builder can't order from that vendor).
- [ ] A builder can invite their existing supplier by phone or email. The supplier gets an SMS or email invite to register, and is saved as a favourite once they go live.

**Work (App)**
- [ ] Builder: a "My suppliers" screen opened from Profile, with favourites, past suppliers and "Invite my supplier".
- [ ] Vendor: Customers tab listing builders who have ordered, with order count, amount outstanding and credit settings.

**Files**
- `real-estate-apis/lib/models/Xsite/VendorLink.ts` (new)
- `real-estate-apis/app/api/vendor/links/route.ts` and `[id]/route.ts` (new)
- `xsite/app/suppliers.tsx` (new)
- `xsite/app/(vendor)/customers.tsx`

**Done when:**
- A first order creates the link automatically.
- A builder can favourite or block a vendor, and a vendor can block a builder.
- An invited supplier appears in the builder's favourites after going live.

**Needs from you:** Nothing (D1 decided).

---

## Step 15: Order model and order numbers

**What it does:** Stores orders between builders and vendors.

**Work (API)**
- [ ] Create `MaterialOrder` with these fields:
  - `orderNo`, `clientId`, `projectId`, `sectionId`, `miniSectionId`, `vendorId`
  - `items[] { productId, name, unit, specs, qty, priceAtOrder, gstRate, qtyDelivered }`
  - `status` (`placed` | `accepted` | `rejected` | `packed` | `dispatched` | `delivered` | `partially_received` | `received` | `cancelled`)
  - `deliveryAddress`, `requiredBy`, `note`
  - `totals { subtotal, gst, delivery, grand }` (paise)
  - `payment { status, amountPaid, commitmentDate }`
  - `timeline[] { status, at, byUserId, byType, note }`
  - `dispatchInfo { vehicleNo, driverName, driverPhone }`
  - `deliveryProof { images, receivedBy, receivedAt }`
  - `materialActivityId`, `placedBy`
- [ ] Add indexes: `clientId + status`, `vendorId + status`, `projectId`.
- [ ] Order number format: `VND-<4-digit vendor code>-<6-digit counter>`, from a counter collection with `findOneAndUpdate` and `$inc`.

**Files**
- `real-estate-apis/lib/models/Xsite/MaterialOrder.ts` (new)
- `real-estate-apis/lib/models/Xsite/Counter.ts` (new)

**Done when:** Orders save with unique, readable numbers.

**Needs from you:** Q2 (pickup option?).

---

## Step 16: Nearby vendor and product search for builders

**What it does:** For a chosen project, the builder sees every live vendor who delivers to that site, what they have, and at what price (D1).

**Work (API)**
- [ ] **Project site location:** projects have optional `latitude` and `longitude` today. If they're missing, the app asks the builder to pin the site once and saves it with `PATCH /api/project/[id]`. If the builder skips, the search matches by the project's `city` instead (Q5).
- [ ] `GET /api/marketplace/vendors?projectId=&category=`:
  - [ ] Use `$geoNear` on `Vendor.location` from the project's location, with `status: 'active'`.
  - [ ] Keep only vendors whose `deliveryRadiusKm` reaches the site, and remove vendors this builder has blocked or who have blocked this builder.
  - [ ] Return the shop name, distance in km, categories, rating, minimum order, delivery charge and favourite flag. Show favourites first, then sort by distance.
- [ ] `GET /api/marketplace/products?projectId=&q=&category=&vendorId=`:
  - [ ] Search active products of those nearby vendors (all of them, or one vendor if `vendorId` is given).
  - [ ] Return the availability label (In stock / Low / Out; Q6), price with GST, unit, vendor name and distance.
- [ ] `GET /api/marketplace/compare?projectId=&masterSku=` returns the same item from every nearby vendor, cheapest first. This is the main benefit of an open marketplace for builders.
- [ ] Access check: `projectAccessError(session, projectId)`.
- [ ] Cache results for 60 seconds in Redis by project and query, and clear the cache when a vendor's stock or price changes.

**Work (App)**
- [ ] In `order-material.tsx` (Step 21), start with "Vendors near <project name>" and a search bar, plus a "Compare prices" view for an item.
- [ ] Add a "Pin site location" sheet for projects without coordinates (reuse `utils/locationPhoto.ts` and `expo-location`).

**Files**
- `real-estate-apis/app/api/marketplace/vendors/route.ts` (new)
- `real-estate-apis/app/api/marketplace/products/route.ts` (new)
- `real-estate-apis/app/api/marketplace/compare/route.ts` (new)
- `xsite/components/orders/PinSiteLocationSheet.tsx` (new)

**Done when:**
- A builder sees only live vendors who deliver to that site, nearest first.
- Comparing "OPC 53 cement" lists each nearby vendor's price.
- Suspended or blocked vendors never appear.

**Needs from you:** Q5 (pin the site or use city only) and Q6 (exact quantity or label only).

---

## Step 17: Place order API (reserve stock)

**What it does:** Creates an order and holds the stock for it.

**Work (API)**
- [ ] `POST /api/orders` with `{ clientId, projectId, sectionId?, vendorId, items[{ productId, qty }], requiredBy, note, deliveryAddress }`.
  - [ ] Check `projectAccessError` and the user's permission to order (Step 24).
  - [ ] Check that the vendor is `active`, delivers to this project's site (same rule as Step 16), and hasn't been blocked by either side.
  - [ ] Create the `VendorLink` if this is the first order between them (Step 14).
  - [ ] Recalculate prices from `VendorProduct`; never trust prices sent by the app.
  - [ ] Apply the minimum order and delivery charge (if Q3 says yes).
  - [ ] In one transaction: for each item, increase `qtyReserved` only if `qtyOnHand - qtyReserved >= qty`, then write a `reserve` movement and create the order with status `placed`.
  - [ ] If any item is short, fail the whole order with "Only N left of X".
- [ ] `GET /api/orders?clientId=&projectId=&status=` lists orders for the builder.

**Files**
- `real-estate-apis/app/api/orders/route.ts` (new)
- `real-estate-apis/lib/services/orderService.ts` (new)

**Done when:** Placing an order reserves stock. Two builders ordering the last units at the same moment can't both succeed.

**Needs from you:** Q3.

---

## Step 18: Vendor order actions

**What it does:** The vendor moves an order forward.

**Work (API)**
- [ ] `GET /api/vendor/orders?status=` returns the vendor's orders.
- [ ] `POST /api/vendor/orders/[id]/action` with `{ action, ... }`:
  - [ ] `accept`: `placed` → `accepted`
  - [ ] `reject` (reason required): `placed` → `rejected`, and the reservation is released
  - [ ] `pack`: `accepted` → `packed`
  - [ ] `dispatch` (vehicle, driver name and phone): moves reserved stock out of `qtyOnHand` with a `dispatch` movement
  - [ ] `deliver` (photo): `dispatched` → `delivered`
- [ ] Each action appends to `timeline` and is checked with `orderAccessError`.
- [ ] Moves out of order (for example, dispatching before accepting) return 409.

**Files**
- `real-estate-apis/app/api/vendor/orders/route.ts` (new)
- `real-estate-apis/app/api/vendor/orders/[id]/action/route.ts` (new)
- `real-estate-apis/lib/services/orderService.ts`

**Done when:** Every status change works, stock numbers stay correct, and moves out of order are refused.

**Needs from you:** Nothing.

---

## Step 19: Receiving an order adds project stock

**What it does:** Joins ordering to the existing Xsite stock, cost and payment features.

**Work (API)**
- [ ] **Refactor first:** move the add-stock logic out of `app/api/(Xsite)/material/route.ts` (POST) into `lib/services/materialStockService.ts`, keeping its behaviour the same. That logic covers the MaterialAvailable push and merge, the MaterialActivity entry, the payment commitment, partnership attribution and cache invalidation. The route then calls the service. Run the existing tests to confirm nothing changed.
- [ ] `POST /api/orders/[id]/receive` with `{ items[{ productId, qtyReceived }], images, billImages, paymentStatus, amountPaid, commitmentDate, paidBy }`:
  - [ ] Save `qtyDelivered` per item and set the status to `received`, or `partially_received` if anything is short.
  - [ ] Call `materialStockService.addStock` with `contractor_name = vendor.shopName`, `perUnitCost = priceAtOrder` (in rupees), the received quantities, the bill images and the payment details.
  - [ ] Save the returned activity id as `materialActivityId`.
- [ ] Shortfall: the vendor can dispatch the rest (back to `dispatched`) or close the shortfall with a reason.

**Files**
- `real-estate-apis/lib/services/materialStockService.ts` (new; refactored from the material route)
- `real-estate-apis/app/api/(Xsite)/material/route.ts`
- `real-estate-apis/app/api/orders/[id]/receive/route.ts` (new)

**Done when:** Confirming receipt makes the material appear in the project's Material Available list, in cost reports, and in payment reminders if it's unpaid.

**Needs from you:** Nothing.

---

## Step 20: Cancelling an order

**What it does:** Lets either side stop an order safely.

**Work (API)**
- [ ] `POST /api/orders/[id]/cancel` with `{ reason }`:
  - [ ] The builder can cancel while the status is `placed`, `accepted` or `packed`.
  - [ ] The vendor uses `reject` before accepting. After accepting, the vendor can cancel only with a reason, and the builder is notified.
  - [ ] Release reserved stock with a `release` movement.

**Files**
- `real-estate-apis/app/api/orders/[id]/cancel/route.ts` (new)

**Done when:** Cancelling releases stock, and cancelling after dispatch is refused.

**Needs from you:** Nothing.

---

## Step 21: Builder ordering screens

**What it does:** Builders order from the project screens they already use.

**Work (App)**
- [ ] Add an "Order material" button next to Add Stock on the project and section material screens.
- [ ] `app/order-material.tsx`:
  - [ ] Show vendors near the project, with favourites first (Step 16).
  - [ ] Search or browse by category, or compare one item's price across vendors.
  - [ ] Add items to a cart with quantities. One cart holds one vendor's items; ordering from two vendors creates two orders.
  - [ ] Review project, section, required-by date (reuse `CommitmentDateModal`), note and totals, then Place order.
- [ ] `app/orders.tsx`: a list with status chips, filterable by project and status.
- [ ] `app/order/[id].tsx`: order detail with timeline, items, a call-driver or call-vendor button, Cancel, and Confirm receipt.
- [ ] Receive screen: received quantity per item, photos (reuse `MaterialPhotoStep`), bill upload (`BillUploadCard`) and the payment step (`PaymentStep`), then call Step 19.

**Files**
- `xsite/app/order-material.tsx`, `xsite/app/orders.tsx`, `xsite/app/order/[id].tsx` (new)
- `xsite/components/orders/*` (new)
- Existing project and material screens, to add the button

**Done when:** An admin can order, track and receive material on a phone without help.

**Needs from you:** Nothing.

---

## Step 22: Vendor Orders tab

**What it does:** The vendor's daily order handling.

**Work (App)**
- [ ] Tabs for New, Active (accepted, packed, dispatched) and Done.
- [ ] Order detail with builder and site address, items, a map link and a call button.
- [ ] Buttons for each allowed action: Accept, Reject (reason), Pack, Dispatch (vehicle and driver form), Mark delivered (photo).
- [ ] A badge count on the tab for new orders.

**Files**
- `xsite/app/(vendor)/orders.tsx`
- `xsite/app/vendor-order/[id].tsx` (new)

**Done when:** A vendor can take an order from New to Delivered from the phone.

**Needs from you:** Nothing.

---

## Step 23: Notifications and deep links

**What it does:** Each side hears about changes at once.

**Work (API)**
- [ ] On each order event, send a push through the existing `pushNotificationService` with `data: { category: 'material_order', orderId, action }`:
  - [ ] **To the vendor:** new order, cancelled by builder, new invite.
  - [ ] **To the builder:** accepted, rejected, dispatched (with driver phone), delivered (please confirm).
- [ ] Send a daily low-stock summary to vendors, using the existing cron pattern in `app/api/cron/`.
- [ ] Optionally email new orders to vendors with a new template in `components/mail/`.

**Work (App)**
- [ ] In `navigateForNotification` in `AppNavigator`, route `category === 'material_order'` to the order detail screen (the vendor or the builder version, depending on `user.userType`).
- [ ] Show order events in the notification feed.

**Files**
- `real-estate-apis/lib/services/orderNotifications.ts` (new)
- `real-estate-apis/app/api/cron/vendor-low-stock/route.ts` (new)
- `xsite/components/AppNavigator.tsx`

**Done when:** Tapping each notification opens the right order on the right side.

**Needs from you:** Should vendors also get new orders by email, or only by push? Should they get WhatsApp or SMS later?

---

## Step 24: Staff permission to place orders

**What it does:** Controls which staff can order.

**Work (API)**
- [ ] Add a `canPlaceOrders` flag on the staff's client entry, or a project-level permission, to match how roles are stored today.
- [ ] Step 17 checks it. Staff without it create an order with status `requested`, which an admin approves into `placed` (reuse the `ApprovalButtons` pattern).

**Work (App)**
- [ ] Add a "Can place orders" toggle on the staff detail screen for admins.

**Files**
- `real-estate-apis/lib/models/users/Staff.ts`
- `real-estate-apis/lib/services/orderService.ts`
- `xsite/app/staff-detail.tsx`

**Done when:** A site engineer without the permission can only send a request, and the admin approves it into a real order.

**Needs from you:** Nothing (D4 decided).

---

## Step 25: Trust and safety

**What it does:** Vendors go live automatically in an open marketplace (D1, D2), so builders need ways to judge vendors and to flag bad ones.

**Work (API)**
- [ ] Create a `VendorReview` model with `vendorId`, `orderId`, `clientId`, `rating` (1–5), `onTime` (yes / no), `qualityOk` (yes / no), `comment` and `createdAt`. A review is allowed only after an order is received, and only one per order.
- [ ] Update `ratingAvg` and `ratingCount` on the vendor after each review.
- [ ] `POST /api/vendor/report` with `{ vendorId, reason, orderId? }` increases `reportCount`. Three or more reports from different builders hide the vendor until you review it in Step 7.
- [ ] Add a "New vendor" badge for the first 30 days after `liveAt`, and a "GST registered" badge.

**Work (App)**
- [ ] Show a rating prompt after Confirm receipt (Step 21).
- [ ] Show rating, number of orders completed and badges on vendor cards and in vendor search.
- [ ] Add "Report this vendor" in the vendor's detail sheet.

**Files**
- `real-estate-apis/lib/models/Xsite/VendorReview.ts` (new)
- `real-estate-apis/app/api/vendor/reviews/route.ts` (new)
- `real-estate-apis/app/api/vendor/report/route.ts` (new)

**Done when:** Builders see ratings in search, and a vendor with three reports is hidden until you review it.

**Needs from you:** Is three reports the right number to hide a vendor automatically?

---

## Step 26: Testing and pilot release

**What it does:** Proves the flow with real users before Phase 4.

**Work**
- [ ] Jest tests:
  - [ ] Stock reservation and race conditions
  - [ ] Invalid status moves
  - [ ] Access checks (vendor A can't see vendor B; builder X can't see builder Y's orders)
  - [ ] Nearby search (radius, suspended vendors, blocked pairs)
  - [ ] Automatic go-live (with and without a valid GSTIN)
  - [ ] Receipt creating MaterialAvailable
- [ ] Add the new routes to `postman-collection.json`.
- [ ] Run one complete test with two test accounts (builder and vendor) on the staging API (`EXPO_PUBLIC_API_URL`).
- [ ] Make a preview build with `npm run build:preview` and give it to the pilot users.
- [ ] Collect feedback for 2–3 weeks, then decide on the Phase 4 and 5 scope.

**Done when:** Pilot builders place real orders, vendors fulfil them, and the project stock numbers match.

**Needs from you:** Q4. Which builders and vendors take part, and when should the pilot start?

---

# Phase 4: Payments and documents (after the pilot, about 3 weeks)

- [ ] **Step 27: Online payment.** UPI collect or Razorpay on order or receipt, with payment status updated by webhook.
- [ ] **Step 28: GST invoice PDF.** Generated from the order using the existing PDF tools in `lib/pdf/`. If e-invoicing is used, include the ship-to GSTIN rules in force since 1 Aug 2026.
- [ ] **Step 29: Credit limits.** Enforce `creditLimit` and `creditDays` from `VendorLink`, with the outstanding balance per builder on the vendor's Customers tab.

**Needs from you:** Q1, and whether the vendors in the pilot need GST invoices from Xsite or already use Tally or Vyapar.

# Phase 5: Growth (choose from pilot feedback)

- [ ] Request for quotes, where one requirement goes to several nearby vendors and the builder picks the best quote
- [ ] GSTIN verification through the GST portal (paid GSP/API provider)
- [ ] Live delivery tracking
- [ ] Vendor sales analytics
- [ ] Several godowns per vendor (a `VendorStock` collection keyed by location)

---

## Summary of new files

| Repo | New files |
|---|---|
| real-estate-apis | **Models:** `Vendor`, `VendorProduct`, `StockMovement`, `VendorLink`, `MaterialOrder`, `Counter`, `VendorReview`<br>**Services:** `vendorService`, `vendorStock`, `orderService`, `materialStockService`, `orderNotifications`<br>**Utils:** `gstin`<br>**Route folders:** `api/vendor/*`, `api/marketplace/*`, `api/orders/*`, `api/super-admin/vendors/*`, `api/cron/vendor-low-stock` |
| xsite | **Screens:** `app/(vendor)/*` (5 tabs), `vendor-register.tsx`, `vendor-product/[id].tsx`, `vendor-order/[id].tsx`, `suppliers.tsx`, `order-material.tsx`, `orders.tsx`, `order/[id].tsx`<br>**Code:** `components/vendor/*`, `components/orders/*` (including `PinSiteLocationSheet`), `functions/vendor.ts` |

## Total estimate

The open marketplace with automatic approval adds nearby search, price comparison and trust features (Steps 16 and 25). That is about one more week than a closed network would take.

| Phase | Steps | Estimate |
|---|---|---|
| 1. Vendor accounts | 1–7 | 1.5–2 weeks |
| 2. Catalogue and stock | 8–13 | 2 weeks |
| 3. Ordering | 14–26 | 4–5 weeks |
| **MVP total** | **1–26** | **about 8–10 weeks** |
| 4. Payments and documents | 27–29 | about 3 weeks, after the pilot |
