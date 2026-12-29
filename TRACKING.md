# Ad tracking and attribution

GA4 (`G-676QQYXN22`) is already live on production hosts. Meta Pixel and Google Ads stay **off** until the real IDs are added. Empty values are a no-op: no ad script is requested.

Do not commit placeholder, sample, or invented pixel IDs.

## Where to drop IDs when ready

Edit `js/analytics.js`:

```js
var META_PIXEL_ID = '';            // Meta Pixel ID, digits only
var GOOGLE_ADS_ID = '';            // Google Ads ID, format AW-XXXXXXXXX
var GOOGLE_ADS_LEAD_LABEL = '';    // conversion label from the Google Ads conversion action
```

Until those strings are non-empty and well-formed, the Meta and Google Ads hooks do nothing.

## Meta domain verification

Add **one** of the following after Meta Business Manager issues it:

1. HTML tag, copied into the `<head>` of public pages:

   ```html
   <meta name="facebook-domain-verification" content="PASTE_META_DOMAIN_VERIFICATION_TOKEN">
   ```

2. DNS TXT record on `assemble.capital`, using the exact host and value Meta shows.

Do not invent a token. Leave verification unset until Meta provides it.

## Privacy and host gating

- GA4 keeps its current production-host allowlist.
- GA4, Meta Pixel, and Google Ads load only after the visitor accepts analytics cookies.
- Consent is stored as `ac_consent` in `localStorage` (`accepted` or `rejected`).
- Meta Pixel and Google Ads load only on `assemble.capital` and `www.assemble.capital`.
- If `navigator.globalPrivacyControl === true`, analytics and ad pixels stay off.
- The footer “Do Not Sell or Share My Personal Information” link sets a reject and reopens the banner.
- Before turning pixels on, update `privacy.html` with counsel. The current policy says the site does not run advertising cookies.

## What fires after IDs are configured

- Meta: `fbevents.js`, then `PageView`.
- On a verified `investor_network` or `submit_a_deal` delivery, alongside GA4 `generate_lead`:
  - Meta: `fbq('track', 'Lead', { content_name: form_name })`
  - Google Ads: conversion event using `GOOGLE_ADS_ID/GOOGLE_ADS_LEAD_LABEL`

## Attribution

`js/analytics.js` stores first-touch (`localStorage`) and session (`sessionStorage`) values for:

`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `gclid`, `fbclid`, landing page, referrer

The investor-network and submit-a-deal forms send those fields as `attribution.first_touch` and `attribution.session`. `/api/lead` copies them into the Resend notification email. Existing required lead fields are unchanged.
