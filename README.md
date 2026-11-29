# Steam Points Shop Filter

A userscript that adds a proper filter panel to the [Steam Points Shop](https://store.steampowered.com/points/shop). It lets you find avatars, frames, backgrounds and more by **colour**, **animated / still**, **price**, **game** and **name**.

![Points Shop Filter showing animated avatars filtered by blue](screenshot.jpg)

## Install

1. Install the **[Tampermonkey](https://www.tampermonkey.net/)** extension (Chrome, Edge, Firefox, Opera).
2. Click **[➜ Install Points Shop Filter](https://raw.githubusercontent.com/SamElTourist/Steam-points-store-filter/main/steam-points-filter.user.js)** and press **Install** in the Tampermonkey tab that opens.
3. Open the [Points Shop](https://store.steampowered.com/points/shop) and click the **🎨 Filter Shop** button in the bottom-right corner.

Updates install automatically through Tampermonkey.

## Features

- **Type:** Avatars, Avatar Frames, Backgrounds, Mini-Profiles, Stickers, Chat Effects, Emoticons, Keyboards, Startup Movies
- **Motion:** show only animated or only still items
- **Colour:** 12 colours plus a **black & white** swatch, with a "minimum share" slider, **Together / Any** mode for multi-colour picks, and sorting by "most of this colour"
- **Price:** minimum and maximum points
- **Search:** by item name or game name
- **Sort:** newest, oldest, price, name or colour match
- **Live previews:** animated avatars, frames and stickers move, and animated backgrounds and mini-profiles play as muted previews (hover over any card to play it)
- **One click to buy:** each card opens that item's own Points Shop page
- **18+ content filter:** hide, show, or show only adult items (uses Steam's own maturity descriptors and keyword detection)
- **Performance settings:** items per page, colour-check speed, and how many video previews play at once

## How the colour filter works

When you pick a colour (or sort by colour), the script looks at a small still image of each item that matches your other filters and works out its colours. Results show up as they come in, at about a minute per few thousand items. They're saved in your browser, so later visits are instant. Colour checking pauses while the panel is closed.

> **Tip:** Backgrounds (~64k) and Emoticons (~84k) are huge sets. Narrow them down first (Animated / Still, price, search) so the colour check only has to look at what you care about.

## Privacy

The script collects no data and sends nothing anywhere. It only reads Steam's public Points Shop data and images, and saves colour results and settings in your own browser (IndexedDB and `localStorage`).

## Disclaimer

This is a fan-made tool by **ElTourist**. It is not affiliated with, endorsed by, or connected to Valve Corporation or Steam. Steam and the Steam logo are trademarks of Valve Corporation. The script relies on Steam's public shop data, which Valve may change at any time.

## License

[MIT](LICENSE) © ElTourist (SamElTourist)
