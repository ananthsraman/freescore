# Checking Dropbox / OneDrive sign-in in the installed iPad app

This checks one open question. When Standlight is added to the iPad Home Screen, does the Dropbox (or OneDrive) sign-in come back into the app and finish?

**What can go wrong:** the sign-in page opens outside the app. On iPadOS, a Home Screen app keeps its own storage, separate from Safari. If the sign-in returns in Safari instead of the app, the half-finished sign-in is stored in the app, and Safari can't finish it.

**Time needed:** about 15 minutes. Ten of those are the one-time Dropbox setup.

## What you need

- An iPad with Standlight added to the Home Screen (Safari › Share › *Add to Home Screen*).
- A Dropbox account (the free plan works).
- A Dropbox folder with at least one PDF in it, and its share link (in Dropbox: *Share* › *Copy link*).

## 1. One-time setup: a Dropbox app key

Standlight has no server, so it signs in with an app key that belongs to you. Follow **Settings › Dropbox & OneDrive (Shared Hubs) › Dropbox: how do I get this?** in Standlight. In short:

1. On a computer, open dropbox.com/developers/apps › *Create app* › *Scoped access* › *Full Dropbox*.
2. *Permissions* tab: tick `files.metadata.read`, `files.content.read` and `sharing.read`, then *Submit*.
3. *Settings* tab, under *Redirect URIs*: add the exact address Standlight shows in that help sheet. It is `https://ananthsraman.github.io/standlight/`, including the final `/`. Also set *Allow public clients* to *Allow*.
4. Copy the *App key* (not the secret) into Standlight › Settings › *Dropbox app key*. Do this inside the Home Screen app, not in Safari: the two keep separate settings.

## 2. The test

Open Standlight from the **Home Screen icon**, not from Safari.

1. In the sidebar, open *Shared Hubs*, then choose *Subscribe with a link*. Paste the Dropbox folder's share link.
2. Tap *Sync* on the new hub. Standlight says it isn't signed in yet, and the sign-in opens.
3. Watch where the Dropbox page appears. Note which of these you see:
   - **A.** inside the Standlight window;
   - **B.** a Safari sheet sliding over the app, with a *Done* button;
   - **C.** the full Safari app.
4. Sign in to Dropbox and tap *Allow*.
5. Watch where you land.

## 3. What a pass and a fail look like

**Pass:** you end up back in the Standlight Home Screen app. Within a few seconds, the hub starts syncing and the PDFs from the folder appear.

**Fail, one of these:**

- **Lands in Safari:** you're in Safari (a tab of the Standlight website), not the app. Safari may show an error like "sign-in expired" or "couldn't finish", or the hub list is empty there.
- **Hub didn't sync:** you're back in the app, but the hub still says it isn't signed in.
- **Stuck:** a blank page or a spinner that never finishes.

## 4. What to report back

- Pass or fail.
- Which of A, B or C you saw in step 3.
- If you had a fail: what was on screen, in your words or as a screenshot. Leave out the address bar if it shows a long `?code=…` address, because that code is single-use and private.
- Your iPadOS version (Settings › General › About).

OneDrive works the same way, if you want to check it too. Use **Settings › Dropbox & OneDrive (Shared Hubs) › OneDrive: how do I get this?** for the setup. In step 3, Microsoft's sign-in page appears instead of Dropbox's.

## Cleaning up afterwards (optional)

- In Standlight: leave the hub (its menu › *Leave Hub…*). You can keep or delete the scores it brought in.
- At dropbox.com/account/connected_apps: remove the app's access. Or delete the app at dropbox.com/developers/apps.
