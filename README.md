# StylerBox

A personal wardrobe and outfit studio: photograph what you own, build outfits, log what you wore, and check whether you already own something before you buy it.

**Live at** [7iffvny.github.io/StylerBox](https://7iffvny.github.io/StylerBox/)

**Guides:** [Development](DEVELOPMENT.md) · [Changelog](CHANGELOG.md)

## What you can do

- **Wardrobe:** add pieces from a photo, the camera, or a product link, with category, colours, pattern, seasons and occasions.
- **Clean photos:** tap Clean background on a piece (or turn on automatic cleaning when adding) to cut it out onto a white background like a store page. It runs on your device with a free, open-source model (U²-Net via onnxruntime-web); the original photo is kept and can be put back.
- **Closet stats:** Wardrobe > Stats shows most, least and never worn pieces, cost per wear, the colors, categories and brands you lean on, and spending month by month, a year at a time, back to your oldest piece.
- **Import Order:** drop a screenshot or PDF of an online order (e.g. a Uniqlo order email) to add every piece in it at once. Text is read on your device with Tesseract.js; no key or paid service.
- **Check before you buy:** snap or upload a photo and StylerBox compares it against your closet to tell you if you already own something similar. Works on the device; AI (Gemini or OpenAI, your own key) is optional.
- **Today:** one full outfit for the day, with how to wear each piece, following the weather and your own rules.
- **Outfits:** get suggested outfits by occasion and season, shuffle them, build your own, and save favourites.
- **My Style and Trainer:** add outfit photos you like, save or skip ideas, and suggestions learn your taste. All of it runs on your device.
- **Weather and trips:** an outfit for today's weather, and packing lists for a trip.
- **Diary:** a calendar of what you wore each day.
- **Install it:** add it to your Home Screen and it works offline.
- **Your data stays with you:** everything is stored in your browser on this device. Use **Settings → Export backup** regularly (StylerBox reminds you), or turn on optional free cloud sync with your own Supabase project ([setup guide](docs/cloud-sync.md)). A site can also have everyone sign in and sync to one project ([accounts setup](docs/accounts.md)), with a [Report a bug](docs/bug-reports.md) form.

## Run it locally

```sh
npm install
npm run lint && npm test && npm run build
```

No keys are needed. `npm run dev` starts the app at http://localhost:5173.
