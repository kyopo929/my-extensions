# My Chrome extensions

| | Download (always the newest) |
|---|---|
| **Adios**: ad and tracker blocker, refuses tracking cookies, skips YouTube sponsors | [adios-ad-blocker.zip](https://github.com/kyopo929/my-extensions/releases/latest/download/adios-ad-blocker.zip) |
| **Drops Helper**: finds eligible Twitch streamers, tracks and claims drops | [drops-helper.zip](https://github.com/kyopo929/my-extensions/releases/latest/download/drops-helper.zip) |

**Install:** unzip, open `chrome://extensions`, turn on Developer mode, click Load unpacked and pick the folder.
**Update:** unzip over the same folder, then click the extension's reload arrow.

Every change to `main` builds a new release, and one is built every Monday with fresh filter lists.

Build it yourself: `npm install`, `git clone --depth 1 https://github.com/uBlockOrigin/uBOL-home ubol`, `node build/build.mjs ubol 1.0.0`.

## Credits and license
GPL-3.0. Adios uses the rules and page-side engine of [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home) (GPL-3.0) with EasyList and other public lists, cookie refusal from [DuckDuckGo autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0), and sponsor times from [SponsorBlock](https://sponsor.ajay.app) (CC BY-NC-SA 4.0).
