---
title: 'Security headers for a static site (and why I added them anyway)'
emoji: '🔒'
description: 'CSP, HSTS, frame options and a permissions policy on a portfolio site — practical setup on Cloudflare, and why it matters even when you have nothing to protect.'
date: 2026-12-12
tags: [security, cloudflare, web]
draft: true
---

This site has no login, no user data, no payment form. It is a portfolio with some blog posts and a game. I added a full set of security headers anyway. Here is the setup and why I think it is worth it.

## Why bother

The obvious objection: there is nothing to protect. No session cookies to steal, no form submissions to intercept, no admin panel to break into (well, there is one, but it is token-authenticated and not linked from anywhere).

Three reasons I did it anyway:

1. **It protects visitors.** If someone injects a script through a dependency or a CDN compromise, CSP blocks it. The user does not get redirected to a phishing page.
2. **It signals competence.** A hiring manager who opens DevTools and sees security headers notices. Recruiters might not check, but the engineer interviewing you might.
3. **It is free.** On Cloudflare, security headers are a text file. No service to configure, no middleware to install, no cost.

## The setup on Cloudflare

Cloudflare reads a `public/_headers` file and applies the headers to matching paths. The format is simple:

```
/*
  Content-Security-Policy: default-src 'self'; ...
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  ...
```

The `/*` matches every request. You can add path-specific rules below — I use one for `/_astro/*` to set immutable caching on hashed assets. The file deploys with the site. No dashboard clicks, no Terraform, no API calls.

## Content-Security-Policy

CSP is the most powerful and most annoying header to get right. It tells the browser exactly which sources of scripts, styles, fonts, images and connections are allowed. Anything not on the list gets blocked.

My policy, directive by directive:

- **`default-src 'self'`** — start restrictive. Only this site's own resources are allowed unless a more specific directive overrides it.
- **`script-src 'self' 'unsafe-inline'`** — Astro inlines some scripts for the theme switch and hydration. I would love to use nonces instead, but Astro does not support them yet. This is the one compromise.
- **`style-src 'self' 'unsafe-inline'`** — Tailwind and Astro both inline styles. Same story.
- **`font-src 'self'`** — all fonts are self-hosted via Astro's Fonts API. No Google Fonts CDN call.
- **`img-src 'self' data:`** — images from this site plus data URIs (some SVGs use them).
- **`connect-src 'self'`** — fetch and XHR only to this site's own API.
- **`worker-src 'self' blob:`** — Pagefind's search uses a web worker loaded from a blob URL.
- **`script-src-elem` with `'wasm-unsafe-eval'`** — Pagefind runs WebAssembly for its search index. This directive allows it without opening up `eval()` for everything else.

If I ever add analytics, an embed, or a third-party script, I add its origin to the matching directive. The CSP makes that a conscious decision, not an invisible default.

## X-Frame-Options

```
X-Frame-Options: DENY
```

This prevents any other site from embedding mine in an iframe. The CSP equivalent is `frame-ancestors 'none'`, and I set both — older browsers read X-Frame-Options, newer ones read CSP.

For a portfolio site, there is no reason anyone should be iframing your pages. Blocking it prevents clickjacking, where someone overlays your site with invisible buttons.

## HSTS

```
Strict-Transport-Security: max-age=31536000
```

This tells browsers to only connect over HTTPS for the next year. After the first visit, the browser will refuse to load the site over HTTP even if someone types `http://` explicitly.

I deliberately left out `includeSubDomains` and `preload`. The domain has no subdomains yet, and HSTS preload is a one-way trip — once you are on the preload list, removing your site requires waiting for browser updates to propagate. For a personal site, the basic header is plenty.

## X-Content-Type-Options

```
X-Content-Type-Options: nosniff
```

This prevents MIME-type sniffing, where the browser guesses the content type of a response and potentially executes something that should not be executable. It is one line and there is no reason not to set it.

The Worker also adds this header to API responses. The `json()` helper function in `worker/index.ts` includes it automatically.

## Permissions-Policy

```
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
```

This disables browser APIs the site does not use. Even if an XSS attack gets through the CSP, it cannot access the user's camera, microphone, location or payment methods.

It is defence in depth. Each layer assumes the previous one might fail.

## Referrer-Policy

```
Referrer-Policy: strict-origin-when-cross-origin
```

When a visitor clicks a link to another site, this sends only the origin (`https://jalaj.fyi`) and not the full URL path. This protects URL structure — useful if you have unlisted pages like `/admin`.

## Immutable caching

For the Astro build output, all asset filenames include a content hash (`/_astro/Base.abc123.css`). These never change once published, so they get immutable caching:

```
/_astro/*
  Cache-Control: public, max-age=31536000, immutable
```

This is not a security header, but it lives in the same file and it is worth mentioning. Hashed filenames plus immutable caching means returning visitors never re-download unchanged assets.

## Testing

After every deploy, I check two things:

1. **securityheaders.com** — scan the URL and get a letter grade. The site currently scores an A.
2. **Chrome DevTools → Console** — look for CSP violation reports. If I accidentally added a script from a source not in the policy, the console tells me immediately.

The first time I deployed CSP, the page broke because I had forgotten `'wasm-unsafe-eval'` for Pagefind. The console showed the exact directive that blocked it. Five minutes to fix.

## Is it overkill?

Probably. A portfolio site is not a bank. But security headers are free in both cost and complexity. The file is 15 lines. It deploys automatically. It never needs maintenance unless I add a new external resource. The downside is zero and the upside is a site that respects its visitors and shows that I care about the details.

If you are building a site on Cloudflare, copy the headers file from [the repo](https://github.com/jalajcodes/jalaj) and adjust the CSP to match your resources. It takes ten minutes and you never think about it again.
