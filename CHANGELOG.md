# Changelog

All notable changes to StylerBox are documented here. Format loosely follows
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/); dates are `YYYY-MM-DD`.

## [Unreleased]

### Added

- Speed Log has an Automatic setting: freezes and crashes are sent on their own, for anyone who turns it on.
- Every update is used like a phone before it goes live, and stays back if a screen freezes or crashes.
- Diary entries can be edited: the pencil beside an entry changes its day, occasion, pieces and notes, and the
  wear counts follow.
- The Evening occasion is now called Date, everywhere it's used.
- Each account's photos in the cloud stop at 100 MB (the owner has no limit), so one person can't fill the
  shared free space. Everything else keeps syncing, and Settings says what didn't fit. Existing cloud
  projects need `supabase/schema.sql` run again.
- StylerBox doesn't open inside another website's page, where clicks could be tricked onto it.
- My Style reads each photo of a collage on its own, and finds the tee or tank under an open shirt as
  its own piece ("Over" and "Under"). "Recreate this look" puts both on.
- Swap one piece of today's outfit for another and keep the rest. What you swap away teaches it a little.
- Leave a hoodie, jacket, hat or bag out of today's outfit with its X, and put it back. The next ideas
  leave that kind of piece out too.
- Your rules can say "always wear a hat" (or a bag): every outfit then has one, taking turns.
- StylerBox's own stylist. Today now picks on the device: instant, free, offline and with no daily limit.
  It scores the whole closet on color, shape, dressiness, weather and a taste model that learns from what
  you save, wear, skip and pass over, rests tops for two weeks, and follows common typed rules itself.
  Gemini is now a second opinion, asked only when you tap "Ask Gemini instead".
- A smarter stylist on Today. With a yes from whoever owns the closet, Gemini looks at each clothing
  photo once and notes its fit, length, fabric, warmth and how dressy it is; the notes are saved on
  the piece, sync with it and show on its page. Today asks the smartest free Gemini models first and
  keeps the one from Settings as backup. A second check drops outfits that break a rule, don't suit
  the weather or don't go together, before they show. The yes can be changed in Settings.
- Today's picks, tested on a real 134-piece closet: a spring and fall jacket can now go over a hoodie in
  the cold, thick jeans stay out on hot days, jackets, shoes and hats vary more, and tips that can't be
  right (zip up a buttoned jacket, wear it open in the rain, tuck in the pants) are dropped.
- Today, the first screen in Outfits: one full outfit for the day with a note on how to wear each
  piece. With a free Gemini key an AI stylist picks it from the closet, using the weather, what
  she saved and skipped, what she wore lately and her own rules; only names and colours are sent,
  never photos. Without a key, or once the free limit is used up, the app picks. "Wear this" logs
  it in the Diary, "Something else" shows another, and the pick stays for the day.
- Your rules: how she dresses, in her own words, for the AI stylist to follow. They go into
  backups and sync (existing cloud projects need `supabase/schema.sql` run again for that).
- Report a bug: a button next to Add, and on the crash screen, for anyone signed in. Reports are
  filed as issues on GitHub, without the sender's email (`docs/bug-reports.md`).
- Accounts: when the site has its own Supabase project, everyone signs in before using it, with
  a code sent to their email (no password). Each person's closet syncs to their own account, and
  the closet already on a device goes into the first account signed in there. Off until the
  project is set up (`docs/accounts.md`).
- Members, in Settings: who has an account, when they joined, when they were last active, and how
  many pieces and how much photo space they use. Only the owner can see it.
- Accounts sharing a device each have their own closet, settings, trips and AI keys on it.
- Signing out only signs out that device, not all of them.
- Signing in on a new device shows "Getting your closet" and the pieces as they arrive, instead of
  "Your closet is empty" until every photo was down. Pieces also download six at a time.

- Order import shows every colour of a colourway ("White/Black/Neutral Grey/Fire Red" gives
  White, then Black, Gray and Red), each removable, with a menu to add more.

- Every piece's photo is saved exactly 3:4, the shape of every frame it's shown in, so no
  screen has to fit it: plain backdrop is trimmed, or space is added in the photo's own edge
  colours. Photos already in the closet are converted once, automatically.
- Closet check: whenever pieces are added or synced, junk is cut off names on its own (a page
  title, a size, a date), and a piece whose name, category or colour still looks off is
  marked. A "Needs a look" filter lists them; the piece's details say what looks off, and
  "Looks right" clears it.

- Trainer, a new tab in Outfits: one outfit from your closet at a time, thumbs up or down (or
  the arrow keys). Each answer retrains your taste model on the device and Ideas re-rank
  straight away. It mostly asks about outfits the model is least sure of, where an answer
  teaches it most, and every third turn shows its best guess so you can correct it.
- The taste model learns how pieces look, not only their colours: with photo matching on, it
  finds the few directions your closet's looks vary along (shape, fabric, fit) and learns which
  way you lean on each, so a new piece is judged by its look before you've saved an outfit with
  it. My Style shows "Your kind of look": the pieces that fit it best.

- A personal taste model, trained on this device from saved and skipped ideas, days worn,
  hearted pieces and outfit photos. Outfit ideas lean on it more the more you teach it, and
  My Style shows what it learned ("You go for", and "You pass on" once you've skipped ideas).
- Photo matching on My Style (off until you turn it on; a one-time 116 MB download, then it
  works offline). It finds the top, bottoms, shoes and accessories in each outfit photo and
  shows the pieces in your closet that look most like them, under "In your closet" (colour
  counts as well as shape, so a black top doesn't match a white tee). "Recreate
  this look" shows outfits from your closet that copy the photo on the Ideas tab. Everything
  runs on the device; no photo leaves it.
- Hearted pieces now teach My Style: their colours count as colours you like, and outfit
  ideas that use them rank higher.
- Add from Link says why a link brought no photo: the store blocks link readers
  (Abercrombie, Hollister), the free link reader is used up for the day, or the page
  had none. Then it offers to add the piece without a photo, instead of quietly
  opening an empty one. Abercrombie and Hollister links no longer spend a free lookup.
- "Get sharp photos" and the Store photo button work for Abercrombie & Fitch pieces
  too, once a piece has its store photo id (`storeImageId`, like
  `KIC_118-5127-00264-336`). The photo comes from Abercrombie's open image server
  through the free weserv proxy, at 1000 x 1250, in place of the blurry crop from
  an order.
- Import Order reads PDFs too: a receipt or order email saved as a PDF. Each page
  is turned into a picture on the device and read like a screenshot, so names,
  prices, photos and the order date come out the same way. Up to 10 pages. Uses
  pdf.js (free, open source), loaded only when a PDF is picked.
- Trips sync between devices with cloud sync, packed ticks included. A cloud
  project set up earlier needs `supabase/schema.sql` run once more; until then
  everything else keeps syncing and Settings says what to do.
- Pieces have a "Bought on" date. Import Order reads the order date from the
  screenshot ("Dec 04, 2024", "Order date: 11/02/2025", "Ordered on 14 June
  2025"…), skipping shipping and delivery dates. Later screenshots of the same
  order take the first date found. It can be changed in the import review and in
  Add and Edit, shows on the piece, syncs, and Stats' spending by month uses it
  when it's set.
- Importing a screenshot of a piece you already own can fill in what that piece
  is missing (price, Bought on, SKU, Product ID, size, store, link, or a real
  photo in place of a colour swatch) instead of adding it twice. Nothing already
  filled in is changed.
- Order import checks its own work. Every piece is looked at beside its own lines and its
  photo: a name holding a date, size, price, web address or order status; a category its name
  contradicts; a colour its photo plainly contradicts; a size or price the order shows but that
  wasn't read. With an AI key, a piece that fails is read again by AI from its own lines only,
  and a fix is taken only if it passes and its words are in the order. Whatever still fails is
  outlined in amber with "Check this", and "Looks right" clears it.
- Order PDFs saved as text (American Eagle) are read from that text, exactly, instead of from
  a picture of it.
- Fixes made on the import screen (a name, a colour, a category) are remembered per store and
  used on the next order, in backups and synced across devices.
- Settings > Storage shows how much space your closet takes on this device
  (photos vs everything else, per kind) and, when cloud sync is on, how much of
  the free Supabase plan's 1 GB photo storage and 500 MB database it uses.
- Import Order takes several screenshots at once, for long orders: pick, drop or
  paste them together, or add more from the review screen. They're read one after
  another and merged into one list, and a piece that shows up in two overlapping
  screenshots is only listed once.
- Clean photos: a Clean background button on any piece (in its details or while
  adding or editing) cuts it out onto a white square, like a store page. It runs
  on your device with a free, open-source model, so photos never leave the
  phone, and works offline after the first use. The original photo is kept
  (also in backups) and "Original photo" puts it back. A checkbox in Add Piece
  cleans new photos automatically.
- Closet stats (Wardrobe > Stats): most worn, least worn, never worn and not
  worn in 90 days; best value and priciest per wear; average cost per wear;
  breakdowns by color, category, pattern and brand; and spending over the last
  12 months, with a table view of every chart.
- Outfit of the day by weather: Outfits > Ideas checks today's forecast for
  your location or a city you type (free Open-Meteo, no key), keeps pieces that
  don't suit the temperature or rain out, adds a layer when it's cold or wet and
  drops it when it's hot. Switch it off with Match weather. °F or °C.
- Trip packing: Outfits > Trips. Pick a place and dates, and StylerBox builds a
  short packing list from your wardrobe that mixes into a different outfit each
  day, with a checklist, day-by-day outfits and weather tips. Days past the
  16-day forecast use last year's weather. Trips are kept on the device and in
  backups.
- Keep your closet safe: StylerBox now asks the browser to keep its data even
  when the device runs low on space, and Settings shows whether it agreed.
  A backup reminder appears after 14 days or 10 new pieces without a backup
  (both adjustable, with "Remind me later"), and downloading a backup resets it.
- Optional free cloud sync (Settings > Cloud Sync) through your own Supabase
  project: sign in with the password you set there, and your pieces, outfits, diary and
  style board sync across devices, photos included. Only your account can read
  them. It is off until you set it up, and StylerBox still works fully offline
  and without an account. Setup guide: docs/cloud-sync.md.
- Polka dot and Colorblock patterns. Pick them when adding a piece; AI Auto-Tag
  and My Style now recognise them (including spellings like "polka dots" or
  "color-block"), outfit ideas treat them as prints so they are not stacked
  with other prints, and Wardrobe and Check search find them by name.
- Smarter seasons: new pieces, Find Clothes, link imports and order imports now
  guess seasons from the type and fabric words in the name (shorts, tanks,
  sandals and linen for spring and summer; coats, boots, wool and knits for fall
  and winter; tees and jeans all year) instead of always picking Spring + Fall.
  AI Auto-Tag can refine them, and a tap on a season chip makes it yours. The
  Wardrobe tab offers a one-tap "Re-guess seasons" for pieces still on the old
  default, leaving seasons you picked yourself alone. Outfit seasons now follow
  the pieces in them.
- My Style board (Outfits > My Style): paste, drop, upload or link photos of
  outfits you like. StylerBox reads their colors on your device, learns your
  favorite colors, color combos and overall feel, and leans Ideas toward looks
  from your own closet that match (marked with a sparkle and "Your style").
  Saving an idea teaches it what you like, and the new thumbs-down "Not my
  style" button hides an idea for good and teaches it what you don't. Colors
  can be fixed by hand when a photo reads wrong. With a free Gemini key it also
  picks up silhouettes, vibe and key pieces. Photos and saves/skips are kept in
  IndexedDB and included in backups; older backups still import.
- Styling tips: with a free Gemini key, tap "Styling tips" on any outfit idea
  for 2-3 short tips on wearing it (tuck, cuff, layer), shaped by your style
  board. Only the pieces' names and colors are sent, never photos. Saving the
  outfit keeps the tips in its notes.
- Import Order: drop, paste or upload a screenshot of an online order and every
  piece in it is filled in (name, Product ID, color code and color, size, price
  and photo), ready to check and edit before adding them all at once. The text is
  read on your device with Tesseract.js, which the app serves itself, so it's
  free, needs no key and the screenshot never leaves your device. Uniqlo pieces
  get the store's photo from their codes; others use the photo cut from the
  screenshot. Warns when a piece is already in your wardrobe.
- Product ID, Color Code and SKU on every piece. They fill in automatically from
  store search and pasted links (Shopify stores also fill the SKU when you pick a
  size), can be edited by hand, show on the item page, and are searchable.
- "Fill in photo & details" in the add and edit form: uses the product link, or
  for Uniqlo just the Product ID and Color Code from an order, to bring in the
  exact photo and name. Works for pieces already in your wardrobe too.
- Find Clothes: search real products from 12 brand stores as you type, with no
  API key. Pick a store, filter by category and price, and add any piece to your
  wardrobe with its photo. Shows popular pieces before you type. Typing a store
  name ("kith hoodie") searches that store. Typing a brand the app can't search
  yet ("uniqlo airism tee") says so, links to that brand's site, and shows close
  matches from the other stores instead of nothing.
- Automatic checks: lint (oxlint) and tests (Vitest) for outfit suggestions,
  photo matching, product parsing, AI settings, and backup import and export.
- A CI workflow that runs lint, tests and a build on every pull request.
- The app version now shows at the bottom of Settings.
- README, development guide and this changelog.

### Changed

- Phones: clothes start much higher on Wardrobe, all seven Outfits tabs show at once, buttons are bigger
  and small gray text is darker. Ideas and Trainer show the outfit first, with explanations below it.
- Outfit pictures show up to six whole pieces, then "+N" for the rest.
- Product ID, color code and SKU sit under "More details" when adding a piece or checking an order.
- Search, filters and your place on Wardrobe are kept when you visit another tab, and tabs open at the top.
- Deleting a style photo can be undone.
- Plainer words in Settings, which now says OpenAI is paid, and no keyboard hints on phones.
- Pieces, pop-ups and outfit pictures work with a keyboard and a screen reader.
- Outfit ideas have more variety: each idea gets its own bottom and its own cap when there
  are enough, similar colours (olive and green, cream and white, charcoal and gray) count as
  one look, and Shuffle shows the tops the last ideas didn't use before bringing any back.
- The "99% match" badge is gone: nearly every idea hit the cap, so it said nothing. Ideas
  that fit what My Style learned show a "Your style" badge instead.
- Stats no longer has the Patterns card; Top brands takes its place next to
  Colors and Categories.
- Stats' spending chart shows one calendar year at a time (January to December)
  with arrows to step back, year by year, to the year of your oldest priced
  piece. It opens on this year and shows that year's total and piece count.
- Stats no longer shows "Avg Cost / Wear". It divided everything spent by every
  wear logged, so one wear read as $1,452. Each piece's own cost per wear stays.
- Closet cards and the piece view are 3:4, the shape of store photos, so model
  shots keep their heads and pants keep their hems.
- Wardrobe cards no longer show the wear count (0×, 1×). It's still in the piece's
  details.
- The stores the app fetches sharp photos from (Uniqlo, Abercrombie & Fitch, American Eagle)
  are now one list read by one shared engine, instead of separate code per store. Adding a
  store is one entry.
- Order imports save each piece's product link, whatever the store, so pieces can get
  sharp photos later once their store is supported, without importing again. A missing store
  name is also worked out from those links.
- Photos cut from an order PDF are cut from a sharper copy of the page when the PDF holds
  them at a bigger size than it shows (about 30% more detail on Abercrombie and American Eagle
  orders).
- "Find by Brand" is now "Find Clothes". A Gemini key is optional and adds a
  "Search all shops" button.

### Removed

- Find Clothes store search (most wanted brands aren't Shopify stores,
  so it couldn't search them). The button is now "Add from Link": paste a
  product link from any store, Uniqlo included, to bring in the name, photo and
  product codes. "Fill in photo & details" and Import Order are unchanged, and
  saved pieces and backups are unaffected.
- The Serper key setting, since it's a paid service. A key saved before is
  cleared the next time settings are saved. Backups are unaffected.
- Unused and duplicated code left over from earlier changes.
- Deploys to GitHub Pages now run lint and tests first, and a failure stops the
  deploy.
- Node 22 for builds (Node 20 is no longer supported); Vite 8.
- `tsconfig.tsbuildinfo`, a build cache file, from the repository.

### Fixed

- Outfits and the Diary no longer freeze for seconds while photo matching reads new photos: the on-device
  models run in the background, one pass at a time, and only while Outfits is open. Removing a photo's
  background doesn't freeze the screen either.
- The bar at the bottom changes the moment you switch screens.
- Small, blurry photos swap to the store's own sharp one by themselves when a piece is added or given its code,
  whenever the store has a photo of that exact color.
- Blurry photos cut from wide phone screenshots count as blurry too, whatever their size in pixels, so they get swapped.
- A photo that plainly shows the wrong color (a blue tee with a pink tee's photo) is swapped for the store's own by itself.
- Once a day, cloud sync clears stored photos left behind by deleted pieces.
- Tall pieces (a Nike tank) keep their top and hem in the store photo; ones already cut off are fixed by themselves.
- The Air Jordan 1 "Black Toe" and Air Jordan 4 "Industrial Blue" get Nike's own sharp photos.
- Nike and Jordan pieces get sharp photos too, from the style code on the order (like AR5193-100) or the nike.com link.
- Outfit ideas no longer show black or white bars around photos: the photo's own backdrop carries on into the gap.
- Cards stay put while you scroll on a phone. The lift and zoom meant for a mouse was sticking under your finger.
- Store photo works for New Balance and Foot Locker shoes: put the style code from the box or the tongue label
  (like W9060EEI) in Product ID, or save the Foot Locker link, and the sharp photo replaces the blurry one.
- On Today, the last piece's name stays under its photo when a layer is left out, instead of jumping beside it.
- An order screenshot uploaded with Add no longer becomes the piece's photo. It's read like Import Order, so each
  piece gets its own photo, name, size and price, and the screenshot isn't sent to AI as a photo first.
- Foot Locker orders import properly: the shoe's own photo instead of the "Processing" icon, a clean name, Shoes as
  the category, and the maker (New Balance) as the brand.
- A notice above a piece that's wider than the text column ("You'll get a tracking number…") no longer joins its name.
- The camera opens at its full size on an iPhone, instead of small with black around it at first.
- Log Outfit no longer freezes on phones with a big closet: opening it, typing in its search, picking a piece and
  saving are all quicker. It and the Diary now show small copies of the photos, made once and kept on the device,
  and saving reads only the pieces worn. The Date box also stays inside the screen on iPhones.
- Check goes by brand, type, color and fit: "black boxy Uniqlo tee" finds that tee, and another brand's is a no
  that names the closest piece. Short names work too (A&F, AE). Gemini is asked to compare in the same order.
- Create and Log Outfit have a search box and a category filter over the pieces to pick from.
- A past day logged late counts as worn on that day, not today, and a day still to come can't be logged.
- The camera shows the whole picture it will take, upright on a phone.
- Clear All Data says everything it clears, and clears trips and rules too.
- An empty closet opens on how to add a first piece, without counts and filters full of zeros.
- Check answers right. It said "Yes, already owned" to nearly everything; now a red hoodie isn't a black one,
  and photos are compared as pictures instead of by their average colors. With Gemini it's told about
  every piece, not just the first 40.
- Wardrobe search takes words in any order and knows other names for things: "olive cargo", "black tee".
- A heart, a wear or an edit made while a new photo is loading is no longer undone when it arrives, and a
  piece deleted meanwhile doesn't come back.
- When something can't be saved (storage is full, say), the app says so and keeps what was typed.
- The app no longer waits for Google's fonts to open (they're its own files now), opens offline after a
  single visit, and opens the kept copy when the signal is too weak to load a new one.
- Create on a phone: the pieces to pick from are full size again. A big closet squeezed them into thin strips.
- A tap outside, or Escape, no longer closes Add Piece, an order being reviewed or Log Outfit once there's
  something in it. The X still does. Typing the first letter in a pop-up can't knock the cursor out either.
- Check on a phone fits the screen, and scrolls to the answer after each check.
- Tapping Wore Today twice counts one wear. Deleting a diary entry takes its wears back, and has an Undo.
- "In your closet" on My Style finds the right pieces far more often: it compares real colors, not just
  shape, so light blue jeans no longer match beige cargos and an olive shirt in a dim photo is still olive.
  Closet photos are cut out the same way as outfit photos. Everything is read once more on the device.
- Swapping a piece on Today no longer moves the buttons under it, and "zip it up" tips are gone.
- Today gives each kind of day its own outfit (neat for work, sharper for going out, easy for a weekend),
  and going back to one shows the same outfit again. Before, most of them got the same one.
- Today picks again by itself once Gemini has read the photos. Before, it kept outfits lined up without them.
- Today's AI stylist: on a day that needs a jacket, every outfit now has one; cropped tops are
  never told to be tucked in; tips are only shown when there's something real to say; and each
  outfit says how it suits the weather. On a chilly day, sports bras are only picked for a workout,
  in Ideas too.
- Ideas no longer labels its first outfit "Outfit of the day": only Today picks the day's outfit.
- Outfit ideas no longer put the same jacket and shoes on everything. Shoes, layers and extras are
  now shared out between the ideas and follow what the app has learned, so a jacket that keeps
  getting a thumbs-down stops showing up. Full-zip hoodies and cardigans count as layers, summer
  and winter pieces aren't mixed, and each idea's line describes its own pieces. The Trainer uses
  the same ideas.
- Saving an idea keeps every card where it is, and a thumbs-down swaps only that card.
- A photo replaced on one device could stay the old one on another, and later go back up over the
  new one: syncing could reuse a copy the browser had kept for up to an hour.
- A product link typed without `https://` opens the store instead of a broken StylerBox page.
- If the browser drops the database connection, as iPhones do in the background, the closet opens
  again without a reload.
- Files from earlier versions of the app no longer pile up on the device after each update.
- Photos: no more mismatched bands down the sides. A photo trimmed to the garment is widened
  back into its own studio backdrop before it's made 3:4, and any padding left is the
  backdrop's own colour, not an average with the garment. Photos already converted get
  their bands repainted once.
- Order import: a screenshot with an order summary above the piece (Nike's "Track
  Shipment" box) finds the piece's text column from its price, Size and Style words. The
  name no longer picks up photo bits ("AJ \ 2%"), the type, size and colour are read, and
  the photo is the piece's, not the map-pin icon.

- Order import names the store from the web address a browser prints on a saved order page
  ("https://www.nike.com/…"), so any store is found, listed or not. Nike was missing from
  the list. A Nike screenshot is known by its style codes.

- Order import: a browser extension's pop-up printed over an order page (a cashback
  "Special Terms" box) no longer ends up in a piece's name, and no longer stops the order
  date on the first page from being read.
- Order import: a colour on a line of its own ("Spring Green", "Ashen Slate") is read as the
  colour, not as part of the name. "Spring" no longer makes a tank jewelry ("ring").
- New type: Sports Bra. Nike's "Medium-Support" pieces are sports bras, not T-shirts.

- "Get sharp photos" no longer offers the same pieces again after every refresh. Photos are
  saved 3:4 now, so an Abercrombie or American Eagle store photo never had its store's own
  shape and was always taken for a crop. A swapped-in store photo is now marked as the
  store's, and only small photos are offered. Store photos are no longer trimmed when
  swapped in.
- Editing a piece's details no longer drops its saved store photo id (which Abercrombie
  photos need) or the problems marked as looking right.

- Order screenshots whose text sits right beside the photo (Nike) no longer pick up scraps of
  the photo's edge at the start of lines ("A Men's Shoes", "x y Size M7.5/W9"), which lost the
  size and colourway and put junk in the name.

- Photos that aren't 3:4 (square Nike and Abercrombie order photos) no longer leave beige
  bands above and below them in cards and the detail view. A photo now fills the frame when
  that only trims plain backdrop, and is shown whole (a wide cap) only when filling would cut
  the piece, always on its own edge colours, never the frame's.

- Order PDFs saved from a browser no longer put the page's title in a name ("Member Orders.
  Nike.com Nike Sportswear Club T-Shirt"): the printed header and footer rows are left out,
  and a line with a web address is never part of a name.
- A clothing colourway's colour comes from its first part only ("Game Royal/White" is Blue,
  not White); when that part isn't a colour the app knows, the photo decides.

- Clothes take only the main colour of a store colourway: "Black/Sail/Sail" is a black tee
  with a cream print, not a black-and-cream tee. Shoes keep every colour.

- Nike order PDFs: names no longer pick up a delivery date's scraps ("on, Dec 9") or the
  size ("SizeM7/W8.5"), which now fills Size; a pop-up laid over the price line no longer
  lands in the name; "Jordan Air T-Shirt" is a tee, not sneakers. Names are cleaned of any
  size or date scrap whatever the layout.
- Photos from a PDF keep the whole picture when trimming would cut it to a strip (a shoe on
  white), without the "Delivered" label Abercrombie draws into its pictures.

- Nike orders read right without the AI key: the product line and price above the
  description stay one piece (the price was lost), the colourway line fills Color instead of
  the name ("Aegean Storm" is Blue, "Alligator" Green), pale grey size and colour lines are
  kept, and "Shipment 1 of 1" stays out of names.
- "Fleece" no longer makes joggers or pants a jacket.

- A square photo on a shaded studio backdrop (Nike's) no longer shows flat bands above and
  below it in the detail view and grid: each gap takes the colour of the edge it touches.
- The detail view's Palette shows the piece's colours, not a shaded grey backdrop's. It's
  read from the photo when the piece is opened, so pieces already saved show it too.
- Shoe colourways keep all their colours ("White/Varsity Red/Sail/Black" lost Black).

- Import Order finds the photos on any order page, whatever the store: it looks for
  photo-like areas (not text, buttons or lines) and gives each piece the photo beside or
  above its name. PDFs say where they draw their pictures, so those spots are used as-is.
  New stores and AI-read layouts get photos without store-specific code, and two pieces
  side by side (Abercrombie returns) no longer both get the first one's photo.

- Pieces that Import Order's AI fallback read (layouts the built-in reader doesn't know,
  like Nike's) now get their photo: it's cut from beside each piece's name on the page.
- Shoe colourways ("White/Varsity Red/Sail/Black") are read in order, main colour first
  (they came out "Black"), and "Sail" is Cream. Import shows a Second color for shoes, or
  for any piece with two colours.

- My Style's "In your closet" no longer suggests shorts for a photo of full-length trousers,
  or trousers for shorts. Photo matching now reads whether the bottoms in a photo are shorts
  (bare leg showing below them) and only matches like with like. Photos are read again once.
- Outfit ideas no longer show the "Your style" badge.

- My Style photo colours were off: they came from the whole photo, so walls, floors and an
  app's buttons in a screenshot counted, and each piece's colour was the average of its
  pixels (a black shirt over a white tee came out grey). With photo matching on, a photo's
  colours now come only from the pieces found in it, each read from its main shades and named
  the way a person would (washed jeans are Light Blue, khaki in shade is Tan, a lit black bag
  is Black). Photos already on the board are read again once. Colours fixed by hand are kept.

- American Eagle and Aerie orders imported from a PDF now get the store's own sharp photo
  (1400 × 1796) instead of the small one printed in the order. The PDF links each piece to
  its product page, and that link names the photo. The id is kept on the piece, so
  "Get sharp photos" works for them too, and importing an old order again fills it in.

- After a new version goes live, an app that was already open no longer breaks when it
  needs a part it hadn't loaded yet (Import Order just closed). It reloads into the new
  version once instead; nothing saved is lost. The offline cache also never keeps a page in
  place of a script, so a part that went missing for a moment can't stay broken.

- A save that the browser accepted but couldn't commit (most often when storage is full) was
  shown as saved. Saves now wait until they're committed, and a full disk says so plainly
  ("StylerBox is out of storage on this device…") instead of losing the piece quietly.
- Cloud sync no longer deletes most of your cloud copy without asking. If this device is
  suddenly missing half or more of what's in the cloud (6 or more things), sync pauses and
  Settings > Cloud sync asks whether to bring them back or delete them there too.
- An OpenAI request that hangs now gives up after a minute instead of spinning forever.
- Lint now checks React hooks (rules of hooks, missing effect dependencies) and list keys,
  and fails the build on them.

- American Eagle order PDFs: the arrival dates ("November 13 - November 14") no longer end up
  in the first piece's name; a size "S" read as "§" is S again; store colours like Chocolate,
  Sandalwood, Dark Indigo Wash and Light Vintage pick the right colour; and the store is named
  American Eagle. Photos no longer carry the "Track Order" button's edge or a line from the
  page break, and pieces on a PDF's second page get their photo too.

- Outfit ideas no longer put the same top in every idea: each of the six uses a different look of
  top (not five black tees), and a bottom at most twice. Shuffle moves on to new tops.
- Outfit ideas are named after their pieces ("Olive Tee & Red Shorts") instead of all reading
  "Olive Everyday Edit", and no two ideas share a name.
- Get sharp photos accepts Abercrombie photo ids with a 4-digit style number, like the
  Relaxed Essential Tee's.
- Import Order no longer marks a piece as already owned when its SKU differs from the
  owned piece's (a Dark Coffee tee was taken for the Brown one of the same name and size).
- Import Order reads Abercrombie's order-confirmation emails: prices written as
  "12.33 USD", and sizes that repeat the colour ("Size: DARK GRAY wash S" is size S).
- The app could open blank right after an update: the browser kept the page for up
  to 10 minutes, and a kept page pointed at scripts the update removed. The offline
  worker now checks with the server for the page every time.
- Import Order reads Abercrombie & Fitch (and Hollister) order pages: name, size,
  colour and quantity from lines like "S, BLACK, Qty:1", the SKU, the store item
  number as Product ID and colour code, the price and the "Placed" date. The
  "Men's" and "Delivered" lines no longer join the name, and pieces the order
  marks Returned, Refunded, Exchanged or Cancelled start unticked. Pieces shown
  side by side are split apart, popovers count as hoodies and button-ups as
  button-downs.
- Photos cut from order screenshots: the last piece's photo no longer comes from
  a banner further down the page, and a white tee on a grey panel is kept whole
  instead of losing its shaded half.
- The margin round a photo cut from an order is now the photo's own backdrop colour,
  not copied from the page, so Abercrombie's dark "Delivered" tab and the page's
  white no longer show as a strip along the photo's edge.
- A photo taken whole from an order PDF is pulled in by 2 px, since its outer edge is
  blended with the white page and showed as a faint light line on the card.
- A thin light seam where a store's product picture meets its grey panel (seen on the
  Abercrombie hoodie and popovers) is painted over with the panel colour when the
  photo is cut out. White pieces are left alone.
- The colour picker on a piece shows every colour again. It stopped after the first 18,
  so Mustard, Terracotta, Rust, Red, Burgundy, Pink and Lavender couldn't be picked.
- Photos that aren't the store's 3:4 shape, like the wide '47 cap shots, show
  whole on wardrobe cards and in the detail view instead of losing both sides.
  The space above and below takes the photo's own backdrop colour.
- Order pages saved as a PDF from the browser: the print header ("12/19/26,
  9:41 PM  Details | UNIQLO US") no longer joins the first piece's name or
  passes for the order date, so Bought on is the real order date (12/21/2024),
  not the day the page was printed. Pages without a date take the first page's.
  The footer (page link, "1/3") is ignored too.
- "Get sharp photos", Import Order, Add from Link and the Product ID lookup now
  find Uniqlo photos that only live under the store's shared Western folder. That
  covers most AIRism tees, DRY tanks, polos and older cargo pants, so all 27 of
  the closet's small photos (the two "discontinued" colours included) can be
  swapped without the daily-limited Microlink lookup. Earlier misses are retried.
- Three-piece outfit collages no longer squash the first photo into a wide strip
  (a white tee showed as a blank band); every collage is the same square.
- Prices show their cents ($49.90, not $50) and Closet Value is whole dollars
  ($1,452, not $1,451.8).
- Stat numbers use lining figures, so 1 no longer reads as I and 0 as o.
- Stat boxes on phones split evenly instead of one narrow column; Diary's top
  piece wraps instead of being cut off.
- Closet card names get two lines, so pieces like "AIRism Cotton T-Shirt | Long
  Sleeve" and "| Sleeveless" can be told apart.
- "Style any piece" shows each piece's colour next to its name.
- Wording: "1 piece" (not "1 pieces"), "1 day" streak (not "1 d"), "an 84%
  match", "Pick pieces" when there are no saved outfits to pick instead, "500 MB"
  (not "500.0 MB"), and Settings no longer says everything stays on the device
  now that cloud sync exists.
- Pasting another screenshot on Import Order's review screen no longer throws
  away edits made there. All the paste-to-add spots now share one listener that
  always sees the current screen.
- Photos that older edge trims had shaved a strip off (pants cut off at one side,
  narrow model shots) are offered in "Get sharp photos" to swap back to the whole
  store photo, and the edge trim no longer touches whole store photos at all.
- The white band on the right (and sometimes the bottom) of photos is really gone
  now, including on pieces already in the closet. The edge trim gave up when the
  bottom of the photo was half garment, half backdrop, and that also stopped it
  trimming the right side. It now trims any white or black page band that clearly
  stops, and never cuts into a photo's own backdrop.
- Import Order names drop store notices like "This product is discontinued." or
  "Sold out", and "AlIRism" is read as AIRism. Names already saved with a notice
  are cleaned once.
- Photos from an order screenshot no longer get white bands on the right and
  bottom. The cut-out used the screen's top-left pixel as the page colour, which
  is inside the photo when it sits against the screen edge, so the white page was
  kept. It now reads the page colour beside the text and finds the photo's own
  rows and columns. The edge trim also handles off-white and noisy bands, and every
  new, synced or existing piece gets its edges checked once.

- Import Order photos and SKUs: each piece's photo is the picture next to it,
  trimmed to the product and never spanning two gallery photos (order history
  thumbnails used to show "No photo"). Faint grey text such as '47's SKU line is
  now read, so the SKU fills in.
- Import Order reads more stores, not just Uniqlo: order lines like "NAME - OSF /
  BLACK / A", SKU lines, and product pages with the price beside the name (e.g.
  '47 hats, now saved as Accessories > Hat). OSF, OS, O/S and One Size Fits All
  are all saved as "One Size", also when typed by hand. ALL-CAPS names are tidied.
  When the built-in reader finds nothing and an AI key is set in Settings, the
  text that was read (never the screenshot) is sent to it to pick out the pieces.
- Import Order: names drop stray marks the text reader picks up from photos and
  logos beside them ("ull = GE Wide Cargo Pants" is now "Wide Cargo Pants"), and
  prices are found even when the $ is read as an S, the price has no $, or it
  shares a line with the name or quantity.
- Import Order on phones: names no longer pick up button text like "WRITE A
  REVIEW" or "Buy it again", the bottom buttons fit on narrow screens, and each
  piece's photo sits beside its name instead of on its own row.
- Closet photos fill their cards: white strips left around photos cut from order
  screenshots are trimmed when a photo is added, and once for pieces already in
  the closet. A product photo's own plain background is left alone.
- Sharper photos: cards now show the full photo instead of the small thumbnail,
  and new photos are kept at up to 1400 px (thumbnails 720 px) instead of 900 px.
  Uniqlo pieces with small screenshot photos get a "Get sharp photos" banner, and
  any Uniqlo piece with a Product ID has a "Store photo" button, which swap in
  Uniqlo's own photo by Product ID and Color Code. The store photo replaces the
  old one outright to save space on the device and in cloud sync, and old
  photos kept by earlier swaps are removed.
- Get sharp photos now shows its progress ("3 of 19 done") and a summary of
  what it updated and which pieces it couldn't find, works on three pieces at a
  time, and falls back to the photo on the product's Uniqlo page when the exact
  color's photo is missing. When the free page lookup's daily limit runs out, it
  says how many pieces are left for tomorrow, and pieces Uniqlo has no photo
  for aren't looked up again until their Product ID or Color Code changes.
- Import Order now stops duplicates: pieces already in your wardrobe (same Product ID
  and color) start unticked with a clear warning, and so does the same piece listed
  twice in one screenshot. Before, it only showed a small note and added them anyway.
- AI Auto-Tag now tags the piece you're adding, not the whole outfit in the
  photo. Store photos often show a full look (a shirt over the shorts you
  bought), so the AI is told the piece's name, category, type and color code,
  and it no longer renames it, changes its category or brand, or replaces your
  notes.
- Opening a piece still on the old Spring + Fall default now shows the season
  guess (shorts: Spring + Summer) instead of the old default.
- New "Animal print" pattern, so leopard or zebra prints aren't read as solid.
- AI colors now come from the app's own color list (turquoise becomes Light
  Blue), so swatches and color matching work. My Style reads garment colors
  only, not bags or sunglasses.
- Styling tips only talk about the pieces in the outfit.
- Gemini switched to models new free keys can use: Google closed 2.5 Flash and
  2.5 Flash-Lite to new keys, so 3.5 Flash-Lite is the default. A busy or hanging
  model now moves on to the next free one, and the key is sent in a header
  instead of the web address.
- Removed the Gemini "Search all shops" button: Google Search grounding is no
  longer on Gemini's free tier, so it always hit a limit. The built-in store
  search and paste-a-link import are unchanged.
- Gemini model in Settings is now a dropdown of free models (2.5 Flash by
  default). The old default, Gemini 2.0 Flash, was retired by Google, so saved
  settings move to the new default. When a model hits its free daily limit, the
  app tries the next free one and explains the limit if all are used up. Settings
  links to Google AI Studio for a free key and notes how Google may use
  free-tier data.
- Pasting a Uniqlo (or other non-Shopify) product link now brings in the photo
  and name instead of a plain colour swatch, using free, no-account services.
- "Short Sleeve Tee" style items are filed as tops, not shorts, and zip hoodies
  as hoodies, not sweaters.

## [1.0.0] - 2026-12-19

### Added

- Wardrobe, duplicate checker, outfit studio, outfit diary, settings with
  backup and restore, offline support and app icons.
