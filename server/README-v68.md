# Versailles UMC Roku beta 137 / Status Worker v68.0

## Upload-driven recording feed (current beta)
- `/latest` and `/status` return the newest 36 eligible Cloudflare Stream assets in `latestServices.services`, using actual creation/upload timestamps. Query checks up to 1,000 most recent videos, with no weekday, title, service-type, or 45-day age filter. Retention on Stream still applies (the existing live inputs retain recordings for 30 days).
- A ready unsigned public upload/recording is included even if it is unnamed, a generic filename, uploaded manually, or doesn't match a Planning Center worship event. The title is a display label only. Calendar/sermon metadata is optional; event matching is restricted to live-recording start times.
- Public uploads are intended for automatic publication on Roku. For content that should remain off Roku, set signed-URL protection or `meta.rokuPublish=false` before it becomes ready; explicit private/unlisted/internal/draft visibility and private/unlisted/rehearsal/test flags also exclude assets. A filename alone is not a privacy control. An explicitly excluded live input also keeps its recordings out of the feed.
- Signed, expired, unfinished, zero-duration and opted-out recordings do not appear. No Stream upload, retention, key or live-input setting is modified by this Worker.
- Uploads and special/blended services start from the beginning by default. The 5:10 regular-service countdown is retained only for recognizable regular recordings on the two existing live inputs. Set `meta.startAtSeconds` to override.
- Legacy v136's two fixed input slots are preserved; generic uploads appear in the dynamic list on v137. No new app package is needed for changes to the server feed once v137 is installed. A Roku v137 beta package must still be tested, signed, and submitted through Roku before users of v136 can see the dynamic list.
- R2 MRSS Worship Library, podcasts and existing live destinations remain unchanged.

## Deployment
- Use `server/vumc-roku-status-v68.mjs`, superseding v67.0.
- Keep the six existing bindings (CF_ACCOUNT_ID, CF_API_TOKEN, PCO_APP_ID, PCO_SECRET, PCO_SERVICES_ID, PCO_SERVICES_PAT) as inherited bindings. No secrets should be written into source code.
- Test with `node server/test-v68.mjs`. Verify `/health`, `/latest`, `/status` and `/sermons` with real bindings, and confirm that the listing shows only intended public material. Keep version previews disabled unless explicitly approved; retain prior production version for rollback.
- Sideload the existing v137 ZIP to the developer Roku; test card navigation, generic upload playback from the beginning, regular countdown skip, live status, and existing archive. Package with the existing Roku signing identity and submit to beta before promoting to production.
- Optional metadata: serviceName/worshipTitle (display), serviceDate/worshipDate (YYYY-MM-DD), startAtSeconds, rokuPublish. Existing optional WORSHIP_INPUT_IDS and WORSHIP_SERVICE_TYPES remain useful for live discovery and sermon enrichment, not recording eligibility.

The older v67 source and its tests remain available for rollback/reference.
