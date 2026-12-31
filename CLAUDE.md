# Household Items App

## What we're building
A cross-platform mobile app (iOS + Android) that lets a household keep track of the items it has on hand: food, toiletries, cleaning supplies, and so on.

## Core concepts
- **Household**: a shared group. Family members or roommates join a household.
- **Members**: users who belong to a household and share its inventory. A person can belong to several households, with a separate display name and role in each.
- **Categories**: each household has subcategories such as Kitchen and Bathroom.
- **Spots**: optional places inside a category, such as Pantry or Fridge in Kitchen. A spot can have smaller spots inside it, such as a Vegetable drawer in the Fridge.
- **Items**: belong to a category, can be kept in one of its spots, and are tracked in one of two ways:
  - **Counter**: a quantity, e.g. "Eggs: 6"
  - **Yes/No**: simply have it or don't, e.g. "Dish soap: yes"

## Features
1. Create a household and invite/join members.
2. Create, edit, and delete categories and items.
3. Increment/decrement counters and toggle yes/no items, synced live across members.
4. Optional per-member notifications when an item runs out or is running low (low threshold set per item).
5. Auto-generated grocery list built from items that are out or low.

6. Import grocery lists of items already bought, which restocks the household. Typing or pasting into the app is the primary input, and text files are secondary. Each import has a review step that matches lines to items.

## Decisions
- Stack: Expo (React Native) with TypeScript, Supabase (Postgres, Realtime, Edge Functions), row-level security, Expo Push, TanStack Query.
- Auth: emailed 6-digit code.
- Invites: single-use and expire after 7 days. The owner picks the invitee's role. Each invite has a code and a tappable link, `https://household.dustshop.dev/join/<code>` (`EXPO_PUBLIC_INVITE_BASE_URL`, set in the committed `.env`). Android App Links open it straight in the app; otherwise the page in `site/` shows the code, an Open button, and a link to the site's download page for people without the app. The site is static files on Cloudflare Workers (`wrangler.jsonc`, `npm run site:deploy`). `site/.well-known/assetlinks.json` lists the release and debug signing keys.
- Domain: `dustshop.dev`, a general developer domain on Cloudflare (registrar and DNS), shared by future apps through subdomains. Hosted sign-in emails go through Resend over custom SMTP from "Household Tracker" `household@mail.dustshop.dev`. `mail.dustshop.dev` is the one domain verified in Resend (the free plan allows one); other apps send from their own address on it. The invite site is at `household.dustshop.dev`. `npm run start:hosted` runs the app against the hosted project, e.g. to test real emails.
- Roles: owner has full permissions; editor can change items, categories and stock, and import lists; viewer is read-only. All roles manage their own notifications. Each household has exactly one owner, who can't leave: they must transfer ownership first, or delete the household.
- Notifications: per-item opt-in, off by default, fired only when an item's status changes and never to the member who made the change. Each member can also turn on a daily household summary at a time they pick, sent only if something is low or out. An item notifies when it becomes low or out (including low to out), not when restocked. Changes queued within about 30 seconds go to each member as one combined notification. Summary times are in 15-minute steps, in the member's own time zone. A member manages all of this on one Notifications screen per household, opened from the household screen. The phone asks for notification permission the first time a member switches one on, not at sign-in. Tapping a notification opens that household's grocery list. Android only for now (iOS needs a paid Apple Developer account). Development builds are made on the laptop (`npx expo prebuild`, then Gradle), not in Expo's cloud; pushes go through Expo's push service and Firebase. `google-services.json` stays out of git, like `.env.production`.
- Items: status (out, low, OK) is derived, not stored. Out means a counter at 0 or a yes/no set to no. A counter is low at or below its threshold. Any item can be set to low explicitly by a user, and that flag clears on restock. Owners and editors can also clear it by hand.
- Grocery list: derived from items that are out or low. To put something on it, add the item as empty or low. Checking an item off restocks it (counters ask how many were bought, in a field that starts empty). It opens from a button on the household screen and groups items by category, out before low.
- Stock hamster: the household screen shows a hamster beside the household's name, whose belly is full when nothing is low or out, empty when at least half of the items are, and half full otherwise. Empty wins when both could apply, so a household with one item that's low shows empty. It counts every item, like the number on the Grocery list button, and the text beside it ("All stocked", "3 things to buy") says the same, because screen readers skip the picture. With no items it's half full, with no text. The pictures are supplied artwork (`assets/hamster-*.png`, 56 points), not drawn by a script; the house mark stays on the home and sign-in screens.
- Import: starts from the grocery list screen. Each line's quantity is a number at its start or end ("2 milk", "milk x2", "eggs (12)"), else 1; units like "2 lb" are ignored and count as 1; all editable in review. In review, an unmatched line can be pointed at an existing item, added as a new item, or skipped (the default). When a member picks the item for a line by hand, the household remembers that text as an alias of the item for future imports. An import is applied all at once or not at all.
- Categories and items: households start with no categories. Deleting a category deletes its items, after a warning. Item names are unique within a category. An item's tracking type is fixed once created.
- Spots: owners and editors add, rename and delete them; viewers can see them. A spot belongs to one category for good. An item can be in one spot of its own category, or none; item names stay unique within the category, whichever spot they're in. On the household screen spots come before the category's other items, listed by name, and start closed, showing how many items they hold and how many are low or out. A spot with no items stays, shown as empty. The grocery list, notifications and imports ignore spots.
- Inner spots: a spot can be inside another spot of the same category, and can be moved in or out later. Nesting stops at one level, which the database enforces with a foreign key so it also holds when two people make changes at once. A spot's name is unique within its place (the category itself, or one spot), so two spots can each have a "Drawer". A closed spot's counts include its inner spots. Item forms show "Fridge > Vegetable drawer". Deleting a spot moves its items and inner spots up one level (`private.move_spot_contents_up`). If an inner spot's name is already used there, nothing changes and the app says which name to change.
- Older app versions: version 1.0.0 doesn't know about spots and moves an item by sending only its new category, so the database clears a spot that's left behind (`clear_spot_on_move`) instead of refusing the move.
- Offline: cached data is saved on the phone and viewable, but changes need a connection.
- Live sync: database triggers announce changes on a private Realtime channel per household (`household:<id>`). Messages carry only the table and row ID, and the app refetches through row-level security.
- Distribution: for now a signed release APK, installed from `household.dustshop.dev/download`, whose button redirects to `household-tracker.apk` on the latest GitHub release (`npm run android:release`, then `npm run release:publish`). The release key is kept outside the repo in `~/.android-release/household-tracker/`. The Play Store comes later (it needs a closed test with 12 testers for 14 days, a privacy policy and account deletion); when moving to Play, give Google this same key so existing installs keep updating.
- Look: "Quiet Nordic". Warm off-white background, white list groups with hairline dividers, one deep teal accent, a small wood-toned house mark, the Manrope font and Feather icons. Out and low always show the word, not just a colour. Colours, fonts and shared pieces (buttons, fields, list groups, banners) live in `src/ui/`; screens use those rather than their own colours. App icon: "Chimney House" (the walls and floor beam make an H, the chimney a T), drawn by `scripts/make-icons.py`.

## Build order
1. Expo and Supabase projects, email sign-in (done)
2. Create or join a household, with roles and row-level security tests (done)
3. Categories and items (done)
4. Counters, toggles and live sync (done)
5. Low and out status, grocery list (done)
6. Push notifications, per-item preferences and the daily summary (done; item notifications and the daily summary tested on an Android phone)
7. Grocery list import (done)

## Working notes for Claude
- Build in small, testable steps.
- Ask before assuming on anything not covered above.
