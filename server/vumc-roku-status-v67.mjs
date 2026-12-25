/**
 * VERSAILLES UMC ROKU STATUS WORKER
 * Version 66.1
 *
 * /health  - Configuration check
 * /sermons - Planning Center sermon metadata
 * /latest  - Latest Cloudflare recordings
 * /status  - Live status, Calendar, recordings
 *
 * Required Worker variables/secrets:
 * CF_ACCOUNT_ID
 * CF_API_TOKEN
 * PCO_APP_ID
 * PCO_SECRET
 * PCO_SERVICES_ID
 * PCO_SERVICES_PAT
 */
const VERSION = "v67.0";
const INPUTS = {
  traditional: {
    uid: "3e64f6da8ea1c4efef23ff9122a81e78",
    name: "Traditional Worship",
    scheduledTime: "9:30 AM",
    serviceTypeId: "1525584"
  },
  contemporary: {
    uid: "889e63d8f9e4f664d1dd06ce88eda755",
    name: "Contemporary Worship",
    scheduledTime: "10:30 AM",
    serviceTypeId: "1061239"
  }
};
const WORSHIP_TAG_ID = "244629";
const PCO_CALENDAR_BASE =
  "https://api.planningcenteronline.com/calendar/v2";
const PCO_SERVICES_BASE =
  "https://api.planningcenteronline.com/services/v2";
const CF_BASE =
  "https://api.cloudflare.com/client/v4/accounts/";
const CONFIG = {
  timezone: "America/New_York",
  maxPlansPerService: 16,
  minDescriptionLength: 40,
  cacheSeconds: 300
};
const HEADERS = {
  "Content-Type": "application/json; charset=UTF-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*"
};
/* =====================================================
   RESPONSES AND AUTHENTICATION
===================================================== */
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: HEADERS
  });
}
function pcoHeaders(env) {
  return {
    Authorization:
      "Basic " +
      btoa(`${env.PCO_APP_ID}:${env.PCO_SECRET}`),
    Accept: "application/json"
  };
}
function pcoServicesHeaders(env) {
  return {
    Authorization:
      "Basic " +
      btoa(
        `${env.PCO_SERVICES_ID}:${env.PCO_SERVICES_PAT}`
      ),
    Accept: "application/json"
  };
}
function cfHeaders(env) {
  return {
    Authorization: `Bearer ${env.CF_API_TOKEN}`,
    Accept: "application/json"
  };
}
async function fetchJSON(url, headers, timeout = 10000) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) {
    throw new Error(`Upstream HTTP ${response.status}`);
  }
  return response.json();
}
/* =====================================================
   DATE UTILITIES
===================================================== */
function easternTime(iso) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: CONFIG.timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).format(new Date(iso));
}
function easternDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CONFIG.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(value);
  const get = type =>
    parts.find(p => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function validISODate(value) {
  const match = String(value || "").match(
    /^(\d{4})-(\d{2})-(\d{2})$/
  );
  if (!match) return false;
  const date = new Date(value + "T12:00:00Z");
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}
function normalizeDate(value) {
  const match = String(value || "").match(
    /^(\d{4}-\d{2}-\d{2})/
  );
  if (!match) return "";
  return validISODate(match[1]) ? match[1] : "";
}
/**
 * Convert YYYY-MM-DD into:
 * November 8, 2026
 *
 * UTC prevents the date shifting backward
 * due to local timezone conversion.
 */
function formatWorshipDate(value) {
  const iso = normalizeDate(value);
  if (!iso) return null;
  const date = new Date(iso + "T12:00:00Z");
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(date);
}
/**
 * Supports Cloudflare's existing naming format:
 *
 * VUMC Traditional Service 08 Nov 26 14:25 UTC
 *
 * Also supports:
 * 2026-11-08
 * 2026/11/08
 * 08 November 2026
 */
function parseRecordingDate(value) {
  const text = String(value || "");
// First, look for YYYY-MM-DD or YYYY/MM/DD.
  const numeric = text.match(
    /(?:^|[^\d])(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/
  );
  if (numeric) {
    const year = numeric[1];
    const month = numeric[2].padStart(2, "0");
    const day = numeric[3].padStart(2, "0");
    const iso = `${year}-${month}-${day}`;
    if (validISODate(iso)) return iso;
  }
// Next, look for DD Mon YY.
  const named = text.match(
    /(?:^|[^\d])(\d{1,2})[\s-]+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[\s,-]+(\d{2}|\d{4})(?!\d)/i
  );
  if (!named) return null;
  const months = {
    jan: "01",
    feb: "02",
    mar: "03",
    apr: "04",
    may: "05",
    jun: "06",
    jul: "07",
    aug: "08",
    sep: "09",
    oct: "10",
    nov: "11",
    dec: "12"
  };
  const day = named[1].padStart(2, "0");
  const month =
    months[named[2].slice(0, 3).toLowerCase()];
  let year = Number(named[3]);
  if (named[3].length === 2) {
    year += year >= 70 ? 1900 : 2000;
  }
  const iso = `${year}-${month}-${day}`;
  return validISODate(iso) ? iso : null;
}
function recordingWorshipDate(video) {
  const meta = video.meta || {};
// Prefer an explicitly assigned worship date.
  const explicit =
    meta.serviceDate ||
    meta.service_date ||
    meta.worshipDate ||
    meta.worship_date;
  if (explicit) {
    const date =
      normalizeDate(explicit) ||
      parseRecordingDate(explicit);
    if (date) return date;
  }
// Otherwise extract the date from the video name.
  const name = String(
    meta.name ||
    meta.title ||
    video.name ||
    ""
  );
  return parseRecordingDate(name) || (Number.isFinite(Date.parse(videoDate(video))) ? easternDate(new Date(videoDate(video))) : null);
}
/* =====================================================
   SERMON UTILITIES
===================================================== */
function cleanTitle(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}
function extractScripture(title) {
  const match = String(title || "").match(
    /\(([^()]*\d+:\d+[^()]*)\)/
  );
  return match ? match[1].trim() : "";
}
function isRejectedTitle(title) {
  const normalized = title.toLowerCase();
  const rejected = new Set([
    "sermon",
    "sermon title",
    "message",
    "message title",
    "homily",
    "call to worship",
    "opening prayer",
    "pastoral prayer",
    "lord's prayer",
    "announcements",
    "welcome",
    "benediction",
    "offering",
    "scripture",
    "scripture reading",
    "communion"
  ]);
  if (rejected.has(normalized)) return true;
  return /^(call to worship|prayer|welcome|announcements|offering|benediction|communion|hymn|prelude|postlude|children)/i
    .test(title);
}
function findSermon(items) {
  const candidates = [];
  for (const item of items) {
    const a = item.attributes || {};
    const title = cleanTitle(a.title);
    const description =
      String(a.description || "").trim();
    const type =
      String(a.item_type || "").toLowerCase();
    if (!title || isRejectedTitle(title)) continue;
    if (/song|header|media/i.test(type)) continue;
    if (
      description.length <
      CONFIG.minDescriptionLength
    ) {
      continue;
    }
    candidates.push({
      title,
      description,
      scripture: extractScripture(title)
    });
  }
// Avoid attaching an ambiguous item.
  return candidates.length === 1
    ? candidates[0]
    : null;
}
/* =====================================================
   PLANNING CENTER SERVICES
===================================================== */
async function getServicesCollection(
  env,
  initialPath,
  limit = 100
) {
  const results = [];
  let url = new URL(
    PCO_SERVICES_BASE + initialPath
  );
  let pages = 0;
  while (url && results.length < limit && pages < 20) {
    pages++;
    const payload = await fetchJSON(
      url.toString(),
      pcoServicesHeaders(env)
    );
    if (!Array.isArray(payload.data)) {
      throw new Error("Invalid Services response");
    }
    for (const item of payload.data) {
      results.push(item);
      if (results.length >= limit) break;
    }
    const nextLink = payload.links?.next;
    if (!nextLink || results.length >= limit) {
      break;
    }
    const nextUrl = new URL(
      nextLink,
      PCO_SERVICES_BASE
    );
    if (
      nextUrl.hostname !==
      "api.planningcenteronline.com" ||
      !nextUrl.pathname.startsWith("/services/v2/")
    ) {
      throw new Error("Invalid Services pagination URL");
    }
    url = nextUrl;
  }
  return results;
}
async function getServiceTypeSermons(env, service) {
  const base =
    `/service_types/${service.serviceTypeId}/plans`;
  const plans = await getServicesCollection(
    env,
    base +
      "?filter=past&order=-sort_date&per_page=25",
    CONFIG.maxPlansPerService
  );
  const today = easternDate();
  const eligiblePlans = plans.filter(plan => {
    const a = plan.attributes || {};
    const date = normalizeDate(a.sort_date);
    return (
      date &&
      date < today &&
      a.public === true
    );
  });
  const results = await Promise.all(
    eligiblePlans.map(async plan => {
      const items = await getServicesCollection(
        env,
        `${base}/${encodeURIComponent(plan.id)}` +
          "/items?per_page=100",
        200
      );
      const sermon = findSermon(items);
      if (!sermon) return null;
      const date = normalizeDate(
        plan.attributes.sort_date
      );
      return {
        id: service.serviceTypeId + "-" + plan.id,
        planId: String(plan.id),
        serviceTypeId: service.serviceTypeId,
        serviceType: service.name,
        serviceKey:
          service.key || (service.serviceTypeId === "1525584" ? "traditional" : "contemporary"),
// Machine-readable matching date.
        date,
// Human-readable Roku display date.
        dateDisplay: formatWorshipDate(date),
        title: sermon.title,
        description: sermon.description,
        scripture: sermon.scripture
      };
    })
  );
  return results.filter(Boolean);
}
async function fetchSermonFeed(env) {
  const groups = await Promise.all(
    worshipServiceTypes(env).map(service => getServiceTypeSermons(env, service).catch(() => []))
  );
  const sermons = groups.flat();
  sermons.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.serviceType.localeCompare(b.serviceType)
  );
  return {
    success: true,
    source: "Planning Center Services",
    version: VERSION,
    generatedAt: new Date().toISOString(),
    count: sermons.length,
    sermons
  };
}
async function getSermonFeed(env) {
  if (
    !env.PCO_SERVICES_ID ||
    !env.PCO_SERVICES_PAT
  ) {
    return {
      success: false,
      status: "not_configured",
      count: 0,
      sermons: []
    };
  }
  try {
    const cache = caches.default;
    const key = new Request(
      "https://vumc-internal.invalid/sermons-v67-0"
    );
    const cached = await cache.match(key);
    if (cached) return await cached.json();
    const feed = await fetchSermonFeed(env);
    const response = new Response(
      JSON.stringify(feed),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control":
            `public, max-age=${CONFIG.cacheSeconds}`
        }
      }
    );
    await cache.put(key, response);
    return feed;
  } catch (error) {
    console.error(
      "Services metadata error:",
      error.message
    );
    return {
      success: false,
      status: "error",
      error: "Sermon metadata temporarily unavailable",
      count: 0,
      sermons: []
    };
  }
}
/* =====================================================
   CLOUDFLARE LIVE STATUS
===================================================== */
async function getLiveStatus(env, service) {
  try {
    const endpoint =
      `${CF_BASE}${env.CF_ACCOUNT_ID}` +
      `/stream/live_inputs/${service.uid}`;
    const data = await fetchJSON(
      endpoint,
      cfHeaders(env),
      8000
    );
    if (!data.success || !data.result) {
      throw new Error("Invalid Cloudflare response");
    }
    const input = data.result;
    const state =
      input.status?.current?.state || "unknown";
    return {
      name: input.meta?.name || service.name,
      uid: service.uid,
      scheduledTime: service.scheduledTime,
      live: input.enabled !== false && input.recording?.requireSignedURLs !== true && Boolean(input.playback?.hls) && (
        state === "connected" ||
        state === "reconnected"),
      status: state,
      hls: input.playback?.hls || null,
      error: null
    };
  } catch (error) {
    return {
      name: service.name,
      uid: service.uid,
      scheduledTime: service.scheduledTime,
      live: false,
      status: "unknown",
      hls: null,
      error: "Live status temporarily unavailable"
    };
  }
}
/* =====================================================
   PLANNING CENTER CALENDAR
===================================================== */
function calendarResult() {
  return {
    source: "Planning Center Calendar",
    filter: "worship",
    tagId: WORSHIP_TAG_ID,
    status: "not_configured",
    nextService: null,
    upcomingServices: [],
    countdownSeconds: null
  };
}
function isWorshipEvent(event) {
  return (
    event.relationships?.tags?.data || []
  ).some(
    tag => String(tag.id) === WORSHIP_TAG_ID
  );
}
async function getCalendar(env) {
  const result = calendarResult();
  if (!env.PCO_APP_ID || !env.PCO_SECRET) {
    return result;
  }
  try {
    const now = Date.now();
    const services = [];
    const seen = new Set();
    let url = new URL(
      `${PCO_CALENDAR_BASE}/event_instances`
    );
    url.searchParams.set("filter", "future");
    url.searchParams.set("include", "tags");
    url.searchParams.set("order", "starts_at");
    url.searchParams.set("per_page", "100");
    let pagesChecked = 0;
    let recordsChecked = 0;
    while (url && pagesChecked < 20) {
      pagesChecked++;
      const payload = await fetchJSON(
        url.toString(),
        pcoHeaders(env)
      );
      if (!Array.isArray(payload.data)) {
        throw new Error("Invalid Calendar response");
      }
      recordsChecked += payload.data.length;
      for (const event of payload.data) {
        if (!isWorshipEvent(event)) continue;
        const a = event.attributes || {};
        const startsAt =
          a.published_starts_at ||
          a.starts_at;
        if (!startsAt) continue;
        const startMs = Date.parse(startsAt);
        if (
          !Number.isFinite(startMs) ||
          startMs <= now ||
          seen.has(String(event.id))
        ) {
          continue;
        }
        seen.add(String(event.id));
        services.push({
          id: String(event.id),
          name: a.name || "Worship Service",
          startsAt,
          endsAt:
            a.published_ends_at ||
            a.ends_at ||
            null,
          displayTime: easternTime(startsAt)
        });
      }
      if (services.length >= 12) break;
      const nextLink = payload.links?.next;
      if (!nextLink) {
        url = null;
        break;
      }
      const nextUrl = new URL(
        nextLink,
        PCO_CALENDAR_BASE
      );
      if (
        nextUrl.hostname !==
        "api.planningcenteronline.com"
      ) {
        throw new Error(
          "Unexpected Calendar pagination URL"
        );
      }
      url = nextUrl;
    }
    services.sort(
      (a, b) =>
        Date.parse(a.startsAt) -
        Date.parse(b.startsAt)
    );
    result.upcomingServices =
      services.slice(0, 12);
    result.nextService =
      result.upcomingServices[0] || null;
    result.status = "connected";
    if (result.nextService) {
      result.countdownSeconds = Math.max(
        0,
        Math.floor(
          (
            Date.parse(
              result.nextService.startsAt
            ) - now
          ) / 1000
        )
      );
    }
    result.diagnostics = {
      pagesChecked,
      recordsChecked,
      worshipServicesFound: services.length,
      paginationLimitReached:
        pagesChecked >= 20 &&
        services.length < 12 &&
        url !== null
    };
  } catch (error) {
    result.status = "error";
    result.error =
      error.message || "Calendar request failed";
  }
  return result;
}
/* =====================================================
   CLOUDFLARE STREAM RECORDINGS
===================================================== */
function videoLiveInputUid(video) {
  const input =
    video.liveInput ||
    video.live_input ||
    video.input ||
    video.meta?.liveInput ||
    video.meta?.live_input;
  if (typeof input === "string") {
    return input;
  }
  if (input && typeof input === "object") {
    return input.uid || input.id || null;
  }
  return null;
}
function classifyVideo(video) {
  const input = videoLiveInputUid(video);
  if (input === INPUTS.traditional.uid) {
    return "traditional";
  }
  if (input === INPUTS.contemporary.uid) {
    return "contemporary";
  }
  const name = String(
    video.meta?.name ||
    video.meta?.title ||
    video.name ||
    ""
  ).toLowerCase();
  if (
    /traditional/.test(name) &&
    !/contemporary/.test(name)
  ) {
    return "traditional";
  }
  if (
    /contemporary/.test(name) &&
    !/traditional/.test(name)
  ) {
    return "contemporary";
  }
  return null;
}
function videoReady(video) {
  if (video.readyToStream === false) {
    return false;
  }
  const state = String(
    video.status?.state || ""
  ).toLowerCase();
  if (state && state !== "ready") {
    return false;
  }
  if (video.requireSignedURLs === true) {
    return false;
  }
  const expires =
    video.scheduledDeletion ||
    video.scheduled_deletion;
  if (
    expires &&
    Date.parse(expires) <= Date.now()
  ) {
    return false;
  }
  return Boolean(video.uid);
}
function videoDate(video) {
  return (
    video.created ||
    video.createdAt ||
    video.uploaded ||
    video.modified ||
    null
  );
}
function matchSermon(video, kind, feed) {
  if (!feed?.success) return null;
  const date = recordingWorshipDate(video);
  if (!date) return null;
  const matches = feed.sermons.filter(
    sermon =>
      sermon.date === date &&
      sermon.serviceKey === kind
  );
  return matches.length === 1
    ? matches[0]
    : null;
}
function toLatestVideo(video, kind, sermon = null) {
  const uid = video.uid;
  const hls =
    video.playback?.hls ||
    "https://customer-3a4f3x5payn9i3iw\.cloudflarestream.com/" +
      `${uid}/manifest/video.m3u8`;
  const originalTitle =
    kind === "traditional"
      ? "Traditional Worship"
      : "Contemporary Worship";
  const worshipDate =
    recordingWorshipDate(video);
  return {
    id: uid,
    uid,
// Keep the original title for Roku compatibility.
    title: originalTitle,
    name:
      video.meta?.name ||
      video.meta?.title ||
      video.name ||
      null,
    createdAt: videoDate(video),
    hls,
    url: hls,
    streamFormat: "hls",
    thumbnail: video.thumbnail || null,
    duration: video.duration || null,
// Date used internally for matching.
    worshipDate,
// Date displayed on Roku.
    worshipDateDisplay:
      formatWorshipDate(worshipDate),
// Planning Center sermon information.
    sermonTitle: sermon?.title || null,
    sermonDescription:
      sermon?.description || null,
    scripture: sermon?.scripture || null,
    pcoPlanId: sermon?.planId || null,
    metadataMatched: Boolean(sermon)
  };
}
// v67: Generic worship inputs, chronological recording array and legacy slots.
// No publishing or recording mutation; only read APIs. Never emit upstream credentials.
const LATEST_LIMIT = 36;
const SERVICE_NAME = /\b(?:worship|traditional|contemporary|blended|combined|christmas\s+eve|ash\s+wednesday|maundy\s+thursday|good\s+friday|easter\s+sunrise|candlelight)\b/i;
const EXCLUDED = /\b(?:test(?:ing)?|rehearsal|practice|private|setup|soundcheck|unlisted|do not publish)\b/i;
function truthy(value) { return value === true || /^(true|yes|1)$/i.test(String(value)); }
function falsey(value) { return value === false || /^(false|no|0)$/i.test(String(value)); }
function str(value) { return typeof value === "string" ? value.trim() : ""; }
function titleName(item) { return str(item.meta?.serviceName || item.meta?.worshipTitle || item.meta?.name || item.meta?.title || item.name); }
function specialName(name) {
  return /\b(?:christmas\s+eve|ash\s+wednesday|maundy\s+thursday|good\s+friday|easter\s+sunrise|candlelight|blended|combined|special)\b/i.test(name);
}
function cleanServiceName(name) {
  return String(name || "").replace(/^\s*VUMC\s*[-:–]?\s*/i, "")
    .replace(/\s+\d{1,2}\s+[A-Za-z]{3,9}\s+\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:UTC|ET|EST|EDT)?)?\s*$/i, "")
    .replace(/\s+\d{4}[-/]\d{1,2}[-/]\d{1,2}.*$/, "").trim();
}
function worshipServiceTypes(env) {
  const byId = new Map(Object.entries(INPUTS).map(([key, s]) => [s.serviceTypeId, {...s,key}]));
  // Optional JSON array of {serviceTypeId,name,key}; leave the existing types in place.
  try {
    const extra = JSON.parse(env.WORSHIP_SERVICE_TYPES || "[]");
    if (Array.isArray(extra)) for (const s of extra.slice(0, 6)) {
      if (/^\d+$/.test(String(s.serviceTypeId)) && str(s.name)) {
        byId.set(String(s.serviceTypeId), {...s, serviceTypeId:String(s.serviceTypeId),key:str(s.key) || String(s.serviceTypeId)});
      }
    }
  } catch (_) {}
  return [...byId.values()];
}
function approvedInputName(input) {
  const name = titleName(input);
  return truthy(input.meta?.rokuPublish) || (SERVICE_NAME.test(name) && !EXCLUDED.test(name));
}
async function discoverInputs(env) {
  const map = new Map(Object.entries(INPUTS).map(([key, s]) => [s.uid, {...s,key}]));
  map.denied = new Set();
  // Explicit list provides reliable approval even when input labels change.
  for (const uid of String(env.WORSHIP_INPUT_IDS || "").split(/[\s,]+/)) {
    if (/^[a-f0-9]{32}$/i.test(uid) && !map.has(uid)) map.set(uid,{uid, name:"Worship Service",key:uid});
  }
  try {
    const payload = await fetchJSON(`${CF_BASE}${env.CF_ACCOUNT_ID}/stream/live_inputs`,cfHeaders(env),8000);
    const inputs = Array.isArray(payload.result) ? payload.result : payload.result?.liveInputs || [];
    if (!payload.success || !Array.isArray(inputs)) throw new Error("Live input list unavailable");
    for (const input of inputs) {
      const uid = str(input.uid);
      if (!uid) continue;
      if (falsey(input.meta?.rokuPublish) || EXCLUDED.test(titleName(input))) { map.delete(uid); map.denied.add(uid); continue; }
      if (map.has(uid) || approvedInputName(input)) {
        const previous = map.get(uid) || {uid,key:uid};
        map.set(uid,{...previous, name:titleName(input) || previous.name || "Worship Service",enabled:input.enabled !== false});
      }
    }
  } catch (_) { /* Existing inputs and explicit IDs remain usable. */ }
  return map;
}
async function recentWorshipEvents(env) {
  if (!env.PCO_APP_ID || !env.PCO_SECRET) return [];
  try {
    const events = [];
    const recent = Date.now() - 45 * 86400000;
    let url = new URL(`${PCO_CALENDAR_BASE}/event_instances`);
    url.searchParams.set("where[starts_at][gte]",new Date(recent).toISOString());
    url.searchParams.set("where[starts_at][lte]",new Date().toISOString());
    url.searchParams.set("include","tags");
    url.searchParams.set("order","-starts_at");
    url.searchParams.set("per_page","100");
    for (let i=0; url && i<5; i++) {
      const payload = await fetchJSON(url.toString(),pcoHeaders(env),8000);
      if (!Array.isArray(payload.data)) break;
      let reachedOld = false;
      for (const event of payload.data) {
        const a = event.attributes || {};
        const startsAt = a.published_starts_at || a.starts_at;
        const time = Date.parse(startsAt);
        if (!Number.isFinite(time)) continue;
        if (time < recent) { reachedOld = true; continue; }
        if (!isWorshipEvent(event)) continue;
        events.push({id:String(event.id),name:a.name || "Worship Service", startsAt, endsAt:a.published_ends_at || a.ends_at || null});
      }
      const next = payload.links?.next;
      if (!next || reachedOld) break;
      const nextUrl = new URL(next,PCO_CALENDAR_BASE);
      if (nextUrl.hostname !== "api.planningcenteronline.com" || !nextUrl.pathname.startsWith("/calendar/v2/")) break;
      url = nextUrl;
    }
    return events;
  } catch (_) { return []; }
}
function matchCalendar(time, events) {
  if (!Number.isFinite(time)) return null;
  // Camera usually begins slightly before worship. Restrict matches to nearby
  // starts on the actual date; ambiguous matches are left unlabelled.
  const candidates = events.map(e=>({event:e,diff:time-Date.parse(e.startsAt)}))
    .filter(x=>x.diff>=-60*60000 && x.diff<=90*60000)
    .sort((a,b)=>Math.abs(a.diff)-Math.abs(b.diff));
  if (!candidates.length) return null;
  if (candidates.length>1 && Math.abs(candidates[1].diff)-Math.abs(candidates[0].diff)<10*60000) return null;
  return candidates[0].event;
}
function publicRecording(video, inputs, event) {
  const name=titleName(video);
  if (inputs.denied?.has(videoLiveInputUid(video))) return false;
  if (falsey(video.meta?.rokuPublish) || EXCLUDED.test(name)) return false;
  if (video.readyToStream !== true || !videoReady(video) || (typeof video.duration==="number" && video.duration<=0)) return false;
  if (truthy(video.meta?.rokuPublish)) return true;
  if (inputs.has(videoLiveInputUid(video))) return true;
  // A named worship recording with a corresponding tagged calendar event is safe
  // even when it used a newly-created input. Explicit church naming is also supported.
  return SERVICE_NAME.test(name) && (Boolean(event) || /^\s*VUMC\b/i.test(name) || specialName(name));
}
function dynamicVideo(video, inputs, event, feed) {
  const kind = classifyVideo(video);
  const input = inputs.get(videoLiveInputUid(video));
  const base = toLatestVideo(video, kind || "contemporary");
  const explicit = str(video.meta?.serviceName || video.meta?.worshipTitle);
  const candidateName = cleanServiceName(titleName(video));
  // Event name takes precedence over a reused Traditional/Contemporary input,
  // with an explicit per-recording label available as a manual override.
  const title = explicit || str(event?.name) || (specialName(candidateName) ? candidateName : "") ||
    (SERVICE_NAME.test(candidateName) ? candidateName : "") ||
    (input && SERVICE_NAME.test(input.name) ? cleanServiceName(input.name) : "") ||
    "Worship Service";
  const date = recordingWorshipDate(video);
  const matches = feed?.success ? feed.sermons.filter(s => s.date === date &&
    (str(s.serviceType).toLowerCase()===title.toLowerCase() || (!specialName(title) && s.serviceKey===kind))) : [];
  const sermon = matches.length === 1 ? matches[0] : null;
  const rawTrim = video.meta?.startAtSeconds;
  // Preserve the legacy countdown only for recognizable regular worship.
  // Special and blended services default to the beginning.
  const regular = /^\s*(?:traditional|contemporary)\s+(?:worship|service)\s*$/i.test(title);
  let trim = rawTrim === undefined || rawTrim === null || rawTrim === "" ? (regular ? 310 : 0) : Number(rawTrim);
  if (!Number.isFinite(trim) || trim < 0 || (video.duration > 0 && trim >= video.duration-5)) trim=0;
  return {...base, title, serviceName:title, serviceKey:kind || input?.key || "worship",
    worshipDate:date, worshipDateDisplay:formatWorshipDate(date),
    calendarEventId:event?.id || null, startAtSeconds:Math.floor(trim),
    sermonTitle:sermon?.title || null, sermonDescription:sermon?.description || null,
    scripture:sermon?.scripture || null, pcoPlanId:sermon?.planId || null, metadataMatched:Boolean(sermon)};
}
async function getLatestServices(env, inputs, events, feed) {
  const result = {source:"Cloudflare Stream",status:"not_configured",traditional:null,contemporary:null,services:[]};
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return result;
  try {
    const url = new URL(`${CF_BASE}${env.CF_ACCOUNT_ID}/stream`);
    // Cloudflare /stream uses RFC3339 before/after, not a video UID cursor.
    url.searchParams.set("limit","1000");
    url.searchParams.set("asc","false");
    url.searchParams.set("start",new Date(Date.now()-45*86400000).toISOString());
    const payload = await fetchJSON(url.toString(),cfHeaders(env));
    if (!payload.success || !Array.isArray(payload.result)) throw new Error("Invalid recording list");
    const seen = new Set();
    const recordings = [];
    for (const video of payload.result) {
      if (!video.uid || seen.has(video.uid)) continue;
      seen.add(video.uid);
      const event=matchCalendar(Date.parse(videoDate(video)),events);
      if (!publicRecording(video,inputs,event)) continue;
      recordings.push(dynamicVideo(video,inputs,event,feed));
    }
    recordings.sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
    result.services=recordings.slice(0,LATEST_LIMIT);
    // Keep old clients working without requiring a simultaneous app update.
    for (const kind of ["traditional","contemporary"]) {
      const entry=recordings.find(r=>r.serviceKey===kind);
      if (entry) result[kind]={...entry,title:INPUTS[kind].name};
    }
    result.status="connected";
    result.diagnostics={pagesChecked:1,recordsChecked:payload.result.length,traditionalFound:!!result.traditional,contemporaryFound:!!result.contemporary,servicesFound:recordings.length,limitReached:payload.result.length>=1000};
  } catch (_) {
    result.status="error"; result.error="Unable to list Cloudflare Stream recordings";
  }
  return result;
}
async function liveResponse(env, inputs, events, calendar) {
  const statuses=await Promise.all([...inputs.values()].filter(i=>i.enabled!==false).map(i=>getLiveStatus(env,i)));
  const choices=[];
  const now=Date.now();
  const event=matchCalendar(now,[...events,...(calendar.upcomingServices||[])]);
  for(const status of statuses) if (status.live && status.hls) {
    const name = statuses.filter(s=>s.live).length===1 && event?.name ? event.name : cleanServiceName(status.name);
    choices.push({uid:status.uid,title:name||"Live Worship",url:status.hls,hls:status.hls,live:true});
  }
  const fallback = s=>({name:s.name,uid:s.uid,scheduledTime:s.scheduledTime,live:false,status:"disabled",hls:null,error:null});
  const traditional=statuses.find(s=>s.uid===INPUTS.traditional.uid)||fallback(INPUTS.traditional);
  const contemporary=statuses.find(s=>s.uid===INPUTS.contemporary.uid)||fallback(INPUTS.contemporary);
  return {status:choices.length?"online":statuses.some(s=>s.error)?"degraded":"offline",traditional,contemporary,
    choices,activeServices:choices.map(c=>c.uid===INPUTS.traditional.uid?"traditional":c.uid===INPUTS.contemporary.uid?"contemporary":c.uid),
    viewerSelectionRequired:choices.length>1};
}
export default {
  async fetch(request, env) {
    const path=new URL(request.url).pathname;
    if (path==="/health") return jsonResponse({channel:"Versailles UMC",version:VERSION,status:"running",
      cloudflareConfigured:!!(env.CF_API_TOKEN&&env.CF_ACCOUNT_ID),
      planningCenterConfigured:!!(env.PCO_APP_ID&&env.PCO_SECRET),
      planningCenterServicesConfigured:!!(env.PCO_SERVICES_ID&&env.PCO_SERVICES_PAT)});
    if (path==="/sermons") {const feed=await getSermonFeed(env);return jsonResponse(feed,feed.success?200:503);}
    if (!["/","/status","/latest"].includes(path)) return jsonResponse({error:"Not found"},404);
    if (!env.CF_API_TOKEN||!env.CF_ACCOUNT_ID) return jsonResponse({error:"Cloudflare credentials not configured"},503);
    const [inputs,events,feed,calendar]=await Promise.all([
      discoverInputs(env),recentWorshipEvents(env),getSermonFeed(env),path==="/latest"?Promise.resolve(calendarResult()):getCalendar(env)]);
    const [latestServices,live]=await Promise.all([getLatestServices(env,inputs,events,feed),path==="/latest"?Promise.resolve(null):liveResponse(env,inputs,events,calendar)]);
    const result={channel:"Versailles UMC",version:VERSION,updatedAt:new Date().toISOString(),latestServices};
    if(path!=="/latest") {result.live=live;result.calendar=calendar;}
    return jsonResponse(result);
  }
};
// Named exports are for offline fixture tests only.
export {publicRecording, dynamicVideo, matchCalendar, discoverInputs, getLatestServices, liveResponse, recentWorshipEvents};
