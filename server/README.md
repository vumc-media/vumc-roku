# Versailles UMC Roku beta 137 / Status Worker v67.0

## Changes
- Latest Worship lists up to 36 ready, public Stream recordings in newest-first order, any worship format. No weekday check.
- The church's existing Traditional/Contemporary inputs continue working. New worship-named inputs are discovered; other approved inputs can be added with `WORSHIP_INPUT_IDS`.
- Planning Center Calendar events tagged Worship supply names and scheduling; nearby recording start-time matching is conservative, with video metadata and input-name fallback. Existing sermon metadata is retained.
- Live selection and badges follow a dynamic array of active public worship streams. The old fields are retained for build 136 compatibility.
- Worship Library uses the existing R2 MRSS catalog. It does not automatically transfer Stream recordings to R2; upload archive MP4s as before.
- Existing podcasts, ministry sections, artwork, bookmarks, and original R2 content IDs remain.
- The 5:10 countdown skip stays for recognizable regular Traditional/Contemporary services. Special/blended services begin at the start unless an individual recording's metadata specifies `startAtSeconds`.

## Deployment (not automatically deployed)
1. In the church Cloudflare account, inspect **Stream → Videos** for the December 24 recording. Verify it is ready, publicly playable, was recorded, and is on the correct input (not a test or private recording). If it is missing, recover the existing recording rather than create a dummy entry.
2. Save a copy of the *currently deployed* `vumc-roku-status` Worker before changing it, including the deployment version. This beta was prepared from the saved v66.1 source, which matches the live reported version but was not inspected in the church account.
3. In the existing Worker settings retain the six current variables/secrets: CF_ACCOUNT_ID, CF_API_TOKEN, PCO_APP_ID, PCO_SECRET, PCO_SERVICES_ID, PCO_SERVICES_PAT. **Do not paste secret values into the script.**
4. Preview/test the provided v67 source with the church account's existing bindings and review `/health`, `/status`, `/latest`, and `/sermons`. Verify that the expected worship recordings, and no rehearsal/private/test recordings, appear. Then deploy the replacement and check the production URL.
5. Sideload the optimized beta ZIP on your developer Roku (not production channel). It will work with the old v66.1 endpoint, but only shows its two existing slots until v67 is deployed.
6. Test live/off-air countdown, multi-stream selector, latest recording order, special-service playback from the beginning, library series browsing, podcasts, back and left/menu navigation, and the existing R2 deep-link content ID. Use Roku's on-device developer log for any BrightScript errors.
7. Use the Roku device Packager with the existing signing identity to create a signed .pkg and upload it to the **beta** channel first. Submit the production version only after real-device validation. The ZIP is not itself a signed .pkg.

## Optional server-only configuration
- `WORSHIP_INPUT_IDS`: comma-separated Cloudflare Live Input UIDs. Retains the two previously configured inputs. Explicitly named inputs containing Worship, Traditional, Contemporary, Blended, Combined, Christmas Eve, Ash Wednesday, Maundy Thursday, Good Friday, Easter Sunrise, or Candlelight are discoverable automatically. Use metadata `rokuPublish:false` to exclude any input; names containing Test, Rehearsal, Practice, Private, Setup, Soundcheck, Unlisted, or Do Not Publish are excluded.
- Individual recording metadata: `rokuPublish:false` excludes a recording; `rokuPublish:true` explicitly approves a ready, public recording; `serviceName` or `worshipTitle` overrides the display name; `serviceDate` supplies a date; `startAtSeconds` overrides the default start.
- `WORSHIP_SERVICE_TYPES`: optional JSON list of additional Planning Center Services types, e.g. `[{"serviceTypeId":"12345","name":"Blended Worship","key":"blended"}]`. This enriches optional sermon titles; it does not control whether a recording is present.
- Do not enable or list private/unlisted recordings. Signed-URL, non-ready, expired, and explicit opt-out recordings are rejected.
- The `/latest` list reads up to 1000 cloud recordings in the most recent 45 days, then surfaces the most recent 36 matching recordings. R2 remains the durable library. Cloudflare automatic recording/retention and destination setup still need to be maintained.
- The original account's page limits and API permissions apply. Calendar event and sermon lookup failures do not prevent Stream recordings from appearing.

## Verification performed
- Offline fixture tests for special/combined worship, sorting, deduplication, legacy fields, countdown trim, signed and not-ready records, excluded recordings, dynamic live options, and endpoint contracts.
- Static XML/resource validation and packaged ZIP inspection. No physical Roku runtime or live church-account deployment was available in this session.
