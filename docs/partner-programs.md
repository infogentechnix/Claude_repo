# Partners page: what to set up

The partners page (`partnerships.html`) reads everything from `data/partners.json`.
Forms on the site send through `js/forms.js`. Researched 2026-12-13; programs and
rates change, so check each link before you sign up.

## 1. Make the forms deliver (needed before launch)

Until this is done, a submitted form opens the visitor's email app with the
enquiry filled in, addressed to info@infogentechnix.com.

Pick one free service and paste its values into `FORM_SETTINGS` at the top of `js/forms.js`:

| Service | Free tier | What to paste |
|---|---|---|
| [Web3Forms](https://web3forms.com) (recommended) | 250 submissions a month, unlimited forms | `endpoint: 'https://api.web3forms.com/submit'`, `accessKey: '<your key>'` |
| [Formspree](https://formspree.io) | 50 submissions a month per form | `endpoint: 'https://formspree.io/f/<form id>'` |

Both hosts are already allowed in the Content Security Policy in `vercel.json`.
The contact page and the partners enquiry form both use this one setting.
The careers form is not wired yet (it takes a CV upload, which needs a paid tier or a different approach).

## 2. Affiliate programs (optional, only if you want commission links)

None of these are joined yet. After joining, paste your tracking link into the
product's `affiliateUrl` in `data/partners.json` and set the partner's
`affiliate.active` to `true`. Links with an `affiliateUrl` are marked
`rel="sponsored"` automatically. Australian consumer law expects affiliate
links to be disclosed; add a line to the page legal note when you turn them on.

| Brand | Program (Australia) | Notes |
|---|---|---|
| Lenovo | [Lenovo AU affiliate program](https://www.lenovo.com/au/en/program/affiliate), run on Impact | Page lists a 4.55% base commission. Contact ANZaffiliate@lenovo.com |
| HP | [HP Store Australia on Tradedoubler](https://directory.tradedoubler.com/en/programs/361546-HP-store-Australia-AU) (program 361546) | Listed at 3.5%, 30-day cookie, deep links allowed. Confirm it is still open |
| Dell | Dell AU affiliate program on CJ | Directory listings disagree on whether the AU program is still active; check in CJ after signing up |
| Google Workspace | [Google Workspace Referral Program](https://workspace.google.com/intl/en_au/landing/partners/referral/countries/) | Australia supported; up to AUD 29 per user referred |
| Microsoft 365 | No affiliate link program for AU business plans | Resell through the Microsoft AI Cloud Partner Program via a distributor instead |

Affiliate links send buyers to the brand's own store. For corporate customers
who want a quote, invoice and setup from you, the reseller route below is the
better fit, and the page is built around enquiries first.

## 3. Live product data and pricing (reseller route)

Brands do not offer public product APIs for resellers' websites. Live catalogue,
price and stock data comes from your distributor once you have a trade account:

- **Ingram Micro Xvantage APIs** ([developer portal](https://developer.ingrammicro.com/reseller)): product catalogue, price and availability, quotes and orders. Needs an Ingram Micro reseller account.
- **Dicker Data** and **TD SYNNEX** (both major in Australia) offer reseller portals and data feeds to account holders; ask your account manager.
- Brand partner programs (Dell Technologies Partner Program, HP Amplify, Lenovo 360) give partner pricing and some quoting tools.

When you have a feed, set the partner's `feed.type` and `feed.url` in
`data/partners.json`. Pulling prices needs a small server function (for example
a Vercel function) so your API keys stay secret; it should not be called from
the browser. Do not show prices on the page until that is in place.

## 4. Logos, photos and videos

- The page shows brand names as text and simple drawn device illustrations, not
  brand logos or product photos. Using official logos needs permission under each
  brand's partner or trademark guidelines (usually via the partner portal).
- `ugcVideo` on a product takes a YouTube Shorts or Instagram Reel link and
  shows a "Watch the short" button. Use your own videos, or ones you have
  permission to link.
- `hot: true` shows a "Hot seller" badge. Only set it for products you really
  sell a lot of.

## 5. Adding a product

Copy an existing product block in `data/partners.json`, give it a new `id`,
set `partner` to one of the partner ids, and set `category` to `hardware`,
`software` or `services` and `type` to `laptop`, `workstation`, `server`,
`saas`, `cloud` or `service` (this picks the drawing). Set `verified` to
`false` if you have not checked the name on the brand's Australian site; the card
then shows an "Example" tag.
