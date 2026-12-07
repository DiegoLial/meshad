<p align="center">
  <img src="assets/meshad-landing.png" alt="MeshAd product landing preview" width="920">
</p>

<h1 align="center">MeshAd</h1>

<p align="center">
  Privacy-first monetization for AI agents, coding CLIs and developer terminals.
</p>

<p align="center">
  <a href="https://meshad.io"><strong>Website</strong></a> ·
  <a href="https://api.meshad.io/healthz"><strong>API Health</strong></a> ·
  <a href="#product-screenshots"><strong>Screenshots</strong></a> ·
  <a href="#how-it-works"><strong>How it works</strong></a>
</p>

---

## The idea

AI agents spend real time thinking, planning, indexing and executing. MeshAd turns that idle window into a premium, privacy-safe ad placement:

- the CLI detects a wait from output timing and can show a campaign during that detected wait;
- removal is triggered when activity resumes;
- MeshAd never reads prompts, code or model responses;
- eligible sponsorships can generate publisher earnings;
- advertisers can reach developers during a detected wait;
- earnings enter a ledger and mature for 30 days. The implemented payout flow requires a request and admin approval: Stripe Connect requires KYC (US$10 minimum); USDC is sent manually (US$50 minimum). PayPal depends on availability. Methods require operational configuration;
- the owner keeps control over revenue share, publisher suspension, payout methods, moderation and payout settlement.

> Never spy. Never interrupt. Never degrade.

## Product screenshots

### Landing experience

![MeshAd landing](assets/meshad-landing.png)

### Advertiser dashboard

![MeshAd advertiser dashboard](assets/meshad-advertiser.png)

## Install the CLI

Install the CLI from [npm](https://www.npmjs.com/package/@meshad/cli) (version 0.5.0):

```bash
npm install -g @meshad/cli
meshad --version
```

Or use the website installer:

```bash
curl -fsSL https://meshad.io/install | sh
meshad init
```

Try it first, with no account: after install, `meshad demo` plays fictional ads
offline — no network, nothing saved.

The CLI includes ten games (three of them daily puzzles) and an optional news view.
To install from the public [`cli/`](cli) source instead:

```bash
git clone https://github.com/DiegoLial/meshad.git
npm install -g ./meshad/cli
meshad play
```

See [`cli/README.md`](cli/README.md) for usage, games and the privacy contract. Run `meshad --help` for commands.

## Embed the SDK

AI-tool vendors can embed MeshAd with [`@meshad/sdk`](https://www.npmjs.com/package/@meshad/sdk) (version 0.2.2):

```bash
npm install @meshad/sdk
```

`init()` is synchronous. Wrap any async model call with `withMeshAd`, or
iterate a stream with `trackStream` (the first item hides the ad; content is
never inspected). Lifecycle hooks (`onRequestStart`, `onFirstToken`,
`onRequestEnd`, …) carry timing only — the SDK never reads, stores or sends
prompts, code, responses, file paths or repository names. Every ad is
Ed25519-signed and verified before it is shown (`verifyAd`). New vendors
should pass `terminalType: 'other'` until registered.

Docs: [meshad.io/sdk](https://meshad.io/sdk) (quickstart, privacy allowlist,
API reference and signed-pack verification). The same content also lives at
[meshad.io/docs/sdk](https://meshad.io/docs/sdk).

## How it works

```txt
1. Install MeshAd in an AI-agent workflow.
2. The CLI uses output timing to detect a wait.
3. An eligible signed campaign can be rendered during that detected wait.
4. Renewed activity triggers removal of the campaign.
5. Valid impressions are recorded and publisher earnings accrue.
```

## Privacy contract

MeshAd does not collect:

- prompts;
- source code;
- generated answers;
- filenames or repository names;
- terminal output content;
- project context.

The telemetry schema requires `event`, `ts`, `anon_id`, `terminal_type` and
`sdk_version`; `duration_ms`, `ad_id` and `surface` are allowed for applicable
events. Other requests have their own data: device registration and linking,
ad retrieval, the optional news feed and voluntary leaderboard participation.
Game points never become money; news is not a paid ad format.

## Launch architecture

```txt
Developer CLI / SDK
        │
        ▼
MeshAd API ── campaign auction ── signed ad pack
        │
        ├─ privacy telemetry allowlist
        ├─ fraud/rate checks
        ├─ double-entry ledger
        └─ publisher / advertiser dashboards
```

## Repository model

This public repository is the launch/landing hub: screenshots, positioning,
public-facing documentation, and a mirror of the CLI's source (`cli/`) so it
can be installed without access to the private core.
The CLI mirror is version 0.5.0 and may differ from the private core.

The production core (API, auction, fraud detection, ledger, dashboard)
remains private.

## Domain

- Main site: https://meshad.io
- API: https://api.meshad.io

## Status

MeshAd is live at [meshad.io](https://meshad.io). Core main `dfa9eb2` was
deployed on 29 November 2026 at 15:55 UTC−3. Caddy routes meshad.io to the
dashboard, not this repository’s `index.html`.

- Try it with no account: `meshad demo` runs offline with fictional ads.
- Revenue share: 60% of net revenue goes to the developer; the first 1,000 developers get 70% for their first 12 months.
- Payout requests and admin approval are implemented. Earnings mature after 30 days; Stripe Connect requires KYC and has a US$10 minimum, while manual USDC has a US$50 minimum. PayPal depends on availability; all methods depend on configuration.

```bash
meshad demo  # after installing via npm, the website installer, or the local cli/ mirror
```

## Games, extensions and targeting

Visit [meshad.io](https://meshad.io) for the games showcase and extension
downloads when the landing PR is available. The VS Code and Chrome extensions
are beta and require manual installation. The Chrome extension has been tested
only on demo pages. The extensions are not part of this CLI mirror.

Experimental privacy-first targeting is opt-in and disabled by default.
Interests are chosen on the device; everyone receives the same candidate pack,
with selection performed locally. Health and medicine campaigns cannot target
interests and are for a general audience. Experimental candidates are not billed.
No revenue improvement is promised.

If you believe agent workflows deserve a business model that respects developers, star this repository.
