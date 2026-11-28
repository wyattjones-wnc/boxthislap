import { encryptPushPayload } from "./web-push.js";

const OFFSETS = [
  { key: "2h", label: "in 2 hours", minutes: 120 },
  { key: "1h", label: "in 1 hour", minutes: 60 },
  { key: "start", label: "now", minutes: 0 },
];
const FORMULA_ONE_OFFSETS = [
  { key: "24h", label: "24 hours", minutes: 1440 },
  { key: "12h", label: "12 hours", minutes: 720 },
  { key: "1h", label: "1 hour", minutes: 60 },
  { key: "deadline", label: "", minutes: 0 },
];
const SUBSCRIPTION_PREFIX = "sub:";
const PENDING_PREFIX = "pending:";
const SENT_PREFIX = "sent:";

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), env);
    }

    const url = new URL(request.url);

    try {
      if (request.method === "POST" && url.pathname === "/internal/draft-events") {
        if (!env.DRAFT_PUSH_SECRET || request.headers.get("Authorization") !== `Bearer ${env.DRAFT_PUSH_SECRET}`) throw httpError(401, "Draft event authorization is invalid.");
        return json(await sendDraftEvent(await request.json(), env), env);
      }
      if (request.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, source: "box-this-lap-footy-push" }, env);
      }

      if (request.method === "GET" && url.pathname === "/vapid-public-key") {
        assertEnv(env, ["VAPID_PUBLIC_KEY"]);
        return json({ publicKey: env.VAPID_PUBLIC_KEY }, env);
      }

      if (request.method === "POST" && url.pathname === "/test") {
        return json(await sendTestNotification(request, env), env);
      }

      if (request.method === "POST" && url.pathname === "/subscribe") {
        return json(await subscribe(request, env), env);
      }
      if (request.method === 'POST' && url.pathname === '/subscription-status') {
        assertEnv(env, ['FOOTY_PUSH_KV', 'AUTH_SECRET']);
        const manager = await requireManager(request, env);
        const body = await request.json();
        const record = body.endpoint ? await getJson(env.FOOTY_PUSH_KV, `${SUBSCRIPTION_PREFIX}${await hashText(String(body.endpoint))}`, null) : null;
        const registered = record?.active && String(record.managerId) === String(manager.sub);
        return json({ ok: true, registered: Boolean(registered), topics: registered ? getSubscriptionTopics(record) : {} }, env);
      }

      if (request.method === "POST" && url.pathname === "/unsubscribe") {
        return json(await unsubscribe(request, env), env);
      }

      if (request.method === "POST" && url.pathname === "/preferences") {
        return json(await updatePreference(request, env), env);
      }

      if (request.method === "POST" && url.pathname === "/pending") {
        return json(await consumePending(request, env), env);
      }

      if (request.method === "GET" && url.pathname === "/debug") {
        assertAdminRequest(request, env);
        return json(await getFootyPushDebug(env), env);
      }

      if (request.method === "POST" && url.pathname === "/run") {
        assertAdminRequest(request, env);
        return json(await sendDueFootyAlerts(env), env);
      }

      return withCors(new Response("Not found", { status: 404 }), env);
    } catch (error) {
      const status = Number(error?.status || 500);
      return json({ error: status >= 500 ? "Footy notification service failed." : error.message, ok: false }, env, status);
    }
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(sendDueFootyAlerts(env));
    ctx.waitUntil(maybeRefreshMatchResults(env, controller.scheduledTime));
  },
};

export async function maybeRefreshMatchResults(env, scheduledTime = Date.now()) {
  const now = new Date(scheduledTime);
  // Four attempts at most; successful dispatch is deduplicated for the UTC day.
  // Outside this window the existing 15-minute notification tick has no extra IO.
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (minute < 630 || minute > 675) return false;
  const key = `footy-results-refresh:${now.toISOString().slice(0, 10)}`;
  if (await env.FOOTY_PUSH_KV.get(key)) return false;
  if (!env.RESULT_REFRESH) throw new Error("Result refresh service binding is missing.");
  await env.RESULT_REFRESH.dispatch();
  await env.FOOTY_PUSH_KV.put(key, "dispatched", { expirationTtl: 172800 });
  return true;
}

export async function sendTestNotification(request, env, send = sendWebPush) {
  assertEnv(env, ["FOOTY_PUSH_KV", "AUTH_SECRET"]);
  const manager = await requireManager(request, env);
  if (!String(env.ADMIN_MANAGER_IDS || "").split(",").map((id) => id.trim()).includes(String(manager.sub))) {
    throw httpError(403, "Only admins can send test notifications.");
  }
  const body = await request.json();
  const topic = normalizeTopic(body.topic);
  const endpoint = String(body.endpoint || "").trim();
  if (!endpoint) throw httpError(400, "Missing subscription endpoint.");
  const hash = await hashText(endpoint);
  const record = await getJson(env.FOOTY_PUSH_KV, `${SUBSCRIPTION_PREFIX}${hash}`, null);
  if (!record?.active || String(record.managerId) !== String(manager.sub)) {
    throw httpError(404, "Enable alerts with the bell first to register this device.");
  }
  if (!getSubscriptionTopics(record)[topic]) throw httpError(400, "Enable this alert with its bell before testing.");
  const cooldownKey = `test-cooldown:${hash}:${topic}`;
  if (await env.FOOTY_PUSH_KV.get(cooldownKey)) throw httpError(429, "Wait a minute before testing this alert again. You can test a different alert now.");
  const channel = getFootySubscriptionChannel(record);
  const label = { footy: "Footy", "formula-one": "Formula 1", "league-drafts": "Draft alerts" }[topic];
  const notification = {
    title: `${label} notification test`,
    body: "Your test push arrived on this device.",
    tag: `box-this-lap-test-${topic}-${crypto.randomUUID()}`,
    url: topic === "formula-one" ? getFormulaOneNotificationUrl(channel, env)
      : topic === "footy" ? getFootyNotificationUrl(channel, env)
      : getFootyNotificationUrl(channel, env).replace(/#.*$/, "#manager-hub"),
  };
  const pendingKey = `${PENDING_PREFIX}${hash}`;
  const pending = await getJson(env.FOOTY_PUSH_KV, pendingKey, []);
  await env.FOOTY_PUSH_KV.put(cooldownKey, "1", { expirationTtl: 60 });
  await env.FOOTY_PUSH_KV.put(pendingKey, JSON.stringify([...pending, notification]), { expirationTtl: 3600 });
  const result = await send(record, env, [notification]);
  if (!result.ok) {
    if (result.status === 404 || result.status === 410) {
      await env.FOOTY_PUSH_KV.delete(`${SUBSCRIPTION_PREFIX}${hash}`);
      await env.FOOTY_PUSH_KV.delete(pendingKey);
      throw httpError(410, "This device subscription expired. Turn alerts off and back on with the bell.");
    }
    throw httpError(502, "Push service rejected the test. Try again in a minute.");
  }
  return { ok: true, accepted: true };
}

async function subscribe(request, env) {
  assertEnv(env, ["FOOTY_PUSH_KV", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "AUTH_SECRET"]);
  const manager = await requireManager(request, env);
  const body = await request.json();
  const subscription = normalizeSubscription(body.subscription || body);
  const subscriptionHash = await hashText(subscription.endpoint);
  const existing = await getJson(env.FOOTY_PUSH_KV, `${SUBSCRIPTION_PREFIX}${subscriptionHash}`, null);
  const topic = normalizeTopic(body.topic || "footy");
  const record = {
    active: true,
    createdAt: new Date().toISOString(),
    endpoint: subscription.endpoint,
    keys: subscription.keys,
    managerId: String(manager.sub),
    pageUrl: String(body.pageUrl || "").trim(),
    updatedAt: new Date().toISOString(),
    userAgent: String(body.userAgent || "").trim(),
    topics: { ...getSubscriptionTopics(existing), [topic]: true },
  };

  await env.FOOTY_PUSH_KV.put(`${SUBSCRIPTION_PREFIX}${subscriptionHash}`, JSON.stringify(record));

  return { ok: true, subscriptionHash };
}

async function updatePreference(request, env) {
  assertEnv(env, ["FOOTY_PUSH_KV", "AUTH_SECRET"]);
  const manager = await requireManager(request, env);
  const body = await request.json();
  const endpoint = String(body.endpoint || "").trim();
  if (!endpoint) throw httpError(400, "Missing subscription endpoint.");
  const subscriptionHash = await hashText(endpoint);
  const key = `${SUBSCRIPTION_PREFIX}${subscriptionHash}`;
  const record = await getJson(env.FOOTY_PUSH_KV, key, null);
  if (!record || String(record.managerId) !== String(manager.sub)) {
    throw httpError(404, "Push subscription not found.");
  }
  const topic = normalizeTopic(body.topic);
  record.topics = { ...getSubscriptionTopics(record), [topic]: Boolean(body.enabled) };
  record.updatedAt = new Date().toISOString();
  await env.FOOTY_PUSH_KV.put(key, JSON.stringify(record));
  return { ok: true, topics: record.topics };
}

function normalizeTopic(value) {
  const topic = String(value || "").trim();
  if (!new Set(["footy", "formula-one", "league-drafts"]).has(topic)) throw httpError(400, "Unknown notification topic.");
  return topic;
}

function getSubscriptionTopics(record) {
  if (record?.topics && typeof record.topics === "object") return record.topics;
  return record ? { footy: true, "formula-one": false } : { footy: false, "formula-one": false };
}

export async function sendDraftEvent(event, env, send = sendWebPush) {
  assertEnv(env, [
    "FOOTY_PUSH_KV",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
  ]);
  const url = new URL(String(event.url || ""));
  const dev = event.environment === "dev";
  if (
    !event.id ||
    !event.managerId ||
    !["dev", "production"].includes(event.environment) ||
    url.origin !== "https://wyattjones-wnc.github.io" ||
    url.pathname !== (dev ? "/boxthislap/dev/" : "/boxthislap/") ||
    !/^#(?:fantasy-office|world-cup)-2027-draft\?draft=[a-zA-Z0-9-]+$/.test(
      url.hash,
    )
  )
    throw httpError(400, "Draft event is invalid.");
  const subscriptions = await listActiveSubscriptions(env.FOOTY_PUSH_KV);
  let sent = 0;
  let failed = 0;
  for (const subscription of subscriptions) {
    if (
      String(subscription.record.managerId) !== String(event.managerId) ||
      !getSubscriptionTopics(subscription.record)["league-drafts"]
    )
      continue;
    if ((getFootySubscriptionChannel(subscription.record) === "dev") !== dev)
      continue;
    // Deduplicate per device, so a manager's second device is not suppressed.
    const sentKey = `sent:draft:${event.id}:${subscription.hash}`;
    if (await env.FOOTY_PUSH_KV.get(sentKey)) continue;
    const pendingKey = `${PENDING_PREFIX}${subscription.hash}`;
    const tag = `box-this-lap-draft-${event.id}`;
    const notification = {
      title: String(event.title || "Draft alert").slice(0, 160),
      body: String(event.body || "").slice(0, 500),
      tag,
      url: event.url,
      managerId: String(event.managerId),
    };
    const existing = await getJson(env.FOOTY_PUSH_KV, pendingKey, []);
    await env.FOOTY_PUSH_KV.put(
      pendingKey,
      JSON.stringify([
        ...existing.filter((entry) => entry.tag !== tag),
        notification,
      ]),
      { expirationTtl: 3600 },
    );
    const result = await send(subscription.record, env, [notification]);
    if (result.status === 404 || result.status === 410) {
      await env.FOOTY_PUSH_KV.delete(
        `${SUBSCRIPTION_PREFIX}${subscription.hash}`,
      );
      await env.FOOTY_PUSH_KV.delete(pendingKey);
    } else if (!result.ok) {
      // Preserve the pending queue for a retry, including unrelated alerts.
      failed += 1;
    } else {
      await env.FOOTY_PUSH_KV.put(sentKey, new Date().toISOString(), {
        expirationTtl: 60 * 60 * 24 * 14,
      });
      sent += 1;
    }
  }
  return { ok: true, sent, failed };
}

async function unsubscribe(request, env) {
  assertEnv(env, ["FOOTY_PUSH_KV"]);
  const body = await request.json();
  const endpoint = String(body.endpoint || "").trim();

  if (!endpoint) {
    throw new Error("Missing subscription endpoint.");
  }

  const subscriptionHash = await hashText(endpoint);
  await env.FOOTY_PUSH_KV.delete(`${SUBSCRIPTION_PREFIX}${subscriptionHash}`);
  await env.FOOTY_PUSH_KV.delete(`${PENDING_PREFIX}${subscriptionHash}`);

  return { ok: true, subscriptionHash };
}

async function consumePending(request, env) {
  assertEnv(env, ["FOOTY_PUSH_KV"]);
  const body = await request.json();
  const endpoint = String(body.endpoint || "").trim();

  if (!endpoint) {
    throw new Error("Missing subscription endpoint.");
  }

  const subscriptionHash = await hashText(endpoint);
  const pendingKey = `${PENDING_PREFIX}${subscriptionHash}`;
  const notifications = await getJson(env.FOOTY_PUSH_KV, pendingKey, []);
  await env.FOOTY_PUSH_KV.delete(pendingKey);

  return { notifications, ok: true };
}

async function getFootyPushDebug(env) {
  assertEnv(env, ["FOOTY_PUSH_KV", "FOOTY_SCHEDULE_URL"]);
  const schedule = await fetchJson(env.FOOTY_SCHEDULE_URL);
  const fixtures = getUniqueFixtures(schedule);
  const dueAlerts = getDueFootyAlerts(schedule, env);
  const subscriptions = await listActiveSubscriptions(env.FOOTY_PUSH_KV);

  return {
    dueAlerts: dueAlerts.map((alert) => ({
      body: alert.body,
      key: alert.key,
      title: alert.title,
    })),
    fixtureCount: fixtures.length,
    nextAlertWindows: getNextFootyAlertWindows(fixtures, env).slice(0, 10),
    ok: true,
    scheduleGeneratedAt: schedule?.generatedAt || schedule?.updatedAt || "",
    scheduleUrl: env.FOOTY_SCHEDULE_URL,
    subscriptions: subscriptions.length,
  };
}

async function sendDueFootyAlerts(env) {
  assertEnv(env, [
    "DB",
    "FOOTY_PUSH_KV",
    "FOOTY_SCHEDULE_URL",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
  ]);

  const subscriptions = await listActiveSubscriptions(env.FOOTY_PUSH_KV);
  if (subscriptions.length === 0) {
    return { ok: true, dueAlerts: 0, fixtureCount: 0, nextAlertWindows: [] };
  }
  const schedules = await loadFootySchedulesByChannel(env, subscriptions);
  const dueAlertsByChannel = {
    main: getDueFootyAlerts(schedules.main, env),
    dev: getDueFootyAlerts(schedules.dev, env),
  };
  const needsFormulaOne = subscriptions.some((subscription) => getSubscriptionTopics(subscription.record)["formula-one"]);
  const formulaOneAlerts = needsFormulaOne ? await getDueFormulaOneAlertsFromEnvironment(env) : [];
  const dueAlertCount = dueAlertsByChannel.main.length + dueAlertsByChannel.dev.length + formulaOneAlerts.length;

  if (dueAlertCount === 0) {
    return {
      dueAlerts: 0,
      fixtureCount: getUniqueFixtures(schedules.main).length,
      nextAlertWindows: getNextFootyAlertWindows(getUniqueFixtures(schedules.main), env).slice(0, 5),
      ok: true,
    };
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let removed = 0;
  const followedTeamIdsByManager = new Map();
  const matchNotificationIdsByManager = new Map();

  for (const subscription of subscriptions) {
    const managerId = String(subscription.record.managerId || "").trim();
    if (!managerId) {
      skipped += 1;
      continue;
    }
    if (!followedTeamIdsByManager.has(managerId)) {
      const [followedTeamIds, matchNotificationIds] = await Promise.all([
        readManagerFollowedTeamIds(env, managerId),
        readManagerMatchNotificationIds(env, managerId),
      ]);
      followedTeamIdsByManager.set(managerId, followedTeamIds);
      matchNotificationIdsByManager.set(managerId, matchNotificationIds);
    }
    const followedTeamIds = followedTeamIdsByManager.get(managerId);
    const matchNotificationIds = matchNotificationIdsByManager.get(managerId);
    const channel = getFootySubscriptionChannel(subscription.record);
    const topics = getSubscriptionTopics(subscription.record);
    const dueAlerts = [
      ...(topics.footy ? dueAlertsByChannel[channel] : []),
      ...(topics["formula-one"] ? formulaOneAlerts : []),
    ];
    const pendingNotifications = [];
    const pendingSentKeys = [];

    for (const alert of dueAlerts) {
      if (alert.topic !== "formula-one" && !isFootyAlertSelected(alert, followedTeamIds, matchNotificationIds)) {
        skipped += 1;
        continue;
      }
      const sentKey = `${SENT_PREFIX}${alert.key}:${managerId}`;
      const wasSent = await env.FOOTY_PUSH_KV.get(sentKey);

      if (wasSent) {
        skipped += 1;
        continue;
      }

      pendingNotifications.push({
        body: alert.body,
        tag: `box-this-lap-${alert.topic || "footy"}-${alert.key}`,
        title: alert.title,
        url: alert.topic === "formula-one"
          ? getFormulaOneNotificationUrl(channel, env)
          : getFootyNotificationUrl(channel, env),
      });
      pendingSentKeys.push(sentKey);
    }

    if (pendingNotifications.length === 0) {
      continue;
    }

    await env.FOOTY_PUSH_KV.put(
      `${PENDING_PREFIX}${subscription.hash}`,
      JSON.stringify(pendingNotifications),
      { expirationTtl: 60 * 60 },
    );

    const result = await sendWebPush(subscription.record, env, pendingNotifications);

    if (result.status === 404 || result.status === 410) {
      await env.FOOTY_PUSH_KV.delete(`${SUBSCRIPTION_PREFIX}${subscription.hash}`);
      await env.FOOTY_PUSH_KV.delete(`${PENDING_PREFIX}${subscription.hash}`);
      removed += 1;
      continue;
    }

    if (!result.ok) {
      console.warn("Unable to send footy push", subscription.hash, result.status, await result.text());
      await env.FOOTY_PUSH_KV.delete(`${PENDING_PREFIX}${subscription.hash}`);
      failed += pendingNotifications.length;
      continue;
    }

    await Promise.all(pendingSentKeys.map((sentKey) =>
      env.FOOTY_PUSH_KV.put(sentKey, new Date().toISOString(), { expirationTtl: 60 * 60 * 24 * 14 })
    ));
    sent += pendingNotifications.length;
  }

  return {
    dueAlerts: dueAlertCount,
    failed,
    ok: true,
    removed,
    sent,
    skipped,
    skippedAlreadySent: skipped,
    subscriptions: subscriptions.length,
  };
}

function getFormulaOneNotificationUrl(channel, env) {
  if (channel === "dev") {
    return String(env.FORMULA_ONE_DEV_NOTIFICATION_URL || env.FORMULA_ONE_NOTIFICATION_URL || "./#formula-1-2026-weekly").trim();
  }
  return String(env.FORMULA_ONE_NOTIFICATION_URL || "./#formula-1-2026-weekly").trim();
}

async function getDueFormulaOneAlertsFromEnvironment(env) {
  if (!env.FORMULA_ONE_DB) return [];
  const year = Math.max(2026, Number(env.FORMULA_ONE_YEAR || 2026));
  const result = await env.FORMULA_ONE_DB.prepare(
    "SELECT year, round, name, race_date, deadline_at FROM f1_rounds WHERE year = ? AND deadline_at <> '' ORDER BY round",
  ).bind(year).all();
  const rounds = result.results || [];
  const dueWithoutSchedule = getDueFormulaOneAlerts(rounds, [], env);
  if (!dueWithoutSchedule.length) return [];
  let races = [];
  try {
    const schedule = await fetchJson(String(env.FORMULA_ONE_SCHEDULE_URL || "").trim());
    races = schedule?.MRData?.RaceTable?.Races || [];
  } catch (error) {
    console.warn("Unable to load Formula 1 race times", error);
  }
  return getDueFormulaOneAlerts(rounds, races, env);
}

export function getDueFormulaOneAlerts(rounds = [], races = [], env = {}, now = Date.now()) {
  const lookbackMs = Math.max(1, Number(env.NOTIFICATION_LOOKBACK_MINUTES || 16)) * 60 * 1000;
  const raceByRound = new Map(races.map((race) => [Number(race.round), race]));
  const alerts = [];
  for (const round of rounds) {
    const deadline = Date.parse(round.deadline_at || "");
    if (!Number.isFinite(deadline)) continue;
    for (const offset of FORMULA_ONE_OFFSETS) {
      const alertTime = deadline - offset.minutes * 60 * 1000;
      if (now < alertTime || now - alertTime > lookbackMs) continue;
      const race = raceByRound.get(Number(round.round));
      const raceTime = getFormulaOneRaceTime(race, round.race_date);
      const name = String(round.name || race?.raceName || `Round ${round.round}`).trim();
      alerts.push({
        body: offset.key === "deadline"
          ? `${name} picks are closed.${raceTime ? ` Race: ${formatFormulaOneRaceTime(raceTime)}` : ""}`
          : `${name} picks close ${offset.label === "1 hour" ? "in 1 hour" : `in ${offset.label}`}.`,
        key: `f1-${round.year || env.FORMULA_ONE_YEAR || 2026}-${round.round}:${offset.key}`,
        title: offset.key === "deadline" ? "Formula 1 deadline has passed" : `Formula 1 deadline in ${offset.label}`,
        topic: "formula-one",
      });
    }
  }
  return alerts;
}

function getFormulaOneRaceTime(race, fallbackDate = "") {
  const date = String(race?.date || fallbackDate || "").trim();
  const time = String(race?.time || "").trim();
  if (!date || !time) return NaN;
  return Date.parse(`${date}T${time}`);
}

function formatFormulaOneRaceTime(timestamp) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/New_York",
  }).format(new Date(timestamp));
}

async function loadFootySchedulesByChannel(env, subscriptions) {
  const mainUrl = String(env.FOOTY_SCHEDULE_URL || "").trim();
  const devUrl = String(env.FOOTY_DEV_SCHEDULE_URL || mainUrl).trim();
  const main = await fetchJson(mainUrl);
  const needsDev = subscriptions.some((subscription) => getFootySubscriptionChannel(subscription.record) === "dev");
  let dev = main;
  if (needsDev && devUrl !== mainUrl) {
    try {
      dev = await fetchJson(devUrl);
    } catch (error) {
      console.warn("Unable to load dev Footy schedule", error);
      dev = { teamSchedules: [] };
    }
  }
  return { dev, main };
}

function getFootySubscriptionChannel(record) {
  try {
    const pathname = new URL(String(record && record.pageUrl || "")).pathname;
    return pathname.includes("/boxthislap/dev/") ? "dev" : "main";
  } catch (_error) {
    return "main";
  }
}

function getFootyNotificationUrl(channel, env) {
  if (channel === "dev") {
    return String(env.DEV_NOTIFICATION_URL || env.NOTIFICATION_URL || "./#footy").trim();
  }
  return String(env.NOTIFICATION_URL || "./#footy").trim();
}

function getDueFootyAlerts(schedule, env) {
  const fixtures = getUniqueFixtures(schedule);
  const now = Date.now();
  const lookbackMs = Math.max(1, Number(env.NOTIFICATION_LOOKBACK_MINUTES || 16)) * 60 * 1000;
  const alerts = [];

  fixtures.forEach((fixture) => {
    const fixtureTime = getFixtureTime(fixture);

    if (!Number.isFinite(fixtureTime)) {
      return;
    }

    OFFSETS.forEach((offset) => {
      const notificationTime = fixtureTime - offset.minutes * 60 * 1000;

      if (now < notificationTime || now - notificationTime > lookbackMs) {
        return;
      }

      const title = offset.key === "start" ? "Match starting now" : `Match starts ${offset.label}`;
      const teams = `${fixture.home || "TBD"} v ${fixture.away || "TBD"}`;

      alerts.push({
        body: [teams, formatFixtureTime(fixtureTime)].filter(Boolean).join(" • "),
        key: `${getFixtureKey(fixture)}:${offset.key}`,
        matchId: String(fixture.matchId || fixture.id || "").trim(),
        teamIds: getFixtureTeamIds(fixture),
        title,
      });
    });
  });

  return alerts;
}

export function getFixtureTeamIds(fixture = {}) {
  return [...new Set([
    String(fixture.homeTeamId || "").trim(),
    String(fixture.awayTeamId || "").trim(),
  ].filter(Boolean))];
}

async function readManagerFollowedTeamIds(env, managerId) {
  const result = await env.DB.prepare("SELECT team_id, notifications_enabled FROM manager_followed_teams WHERE manager_id = ? ORDER BY priority")
    .bind(managerId).all();
  const defaultManagerId = String(env.DEFAULT_FOOTY_MANAGER_ID || "6").trim() || "6";
  const ownRows = result.results || [];
  const ownIds = ownRows.filter((row) => Boolean(row.notifications_enabled)).map((row) => String(row.team_id));
  if (ownRows.length || String(managerId) === defaultManagerId) return new Set(ownIds);
  const defaultResult = await env.DB.prepare("SELECT team_id FROM manager_followed_teams WHERE manager_id = ? AND notifications_enabled = 1 ORDER BY priority")
    .bind(defaultManagerId).all();
  return new Set(resolveFollowedTeamIds(ownIds, (defaultResult.results || []).map((row) => String(row.team_id)), managerId, defaultManagerId));
}

async function readManagerMatchNotificationIds(env, managerId) {
  const result = await env.DB.prepare("SELECT match_id FROM manager_match_notifications WHERE manager_id = ?")
    .bind(managerId).all();
  return new Set((result.results || []).map((row) => String(row.match_id)));
}

export function isFootyAlertSelected(alert = {}, followedTeamIds = new Set(), matchNotificationIds = new Set()) {
  return matchNotificationIds.has(String(alert.matchId || "")) ||
    (Array.isArray(alert.teamIds) && alert.teamIds.some((teamId) => followedTeamIds.has(String(teamId))));
}

export function resolveFollowedTeamIds(managerIds = [], defaultIds = [], managerId = "", defaultManagerId = "6") {
  return String(managerId) !== String(defaultManagerId) && managerIds.length === 0 ? [...defaultIds] : [...managerIds];
}

function getNextFootyAlertWindows(fixtures, env) {
  const now = Date.now();
  const lookbackMinutes = Math.max(1, Number(env.NOTIFICATION_LOOKBACK_MINUTES || 16));
  const lookbackMs = lookbackMinutes * 60 * 1000;
  const windows = [];

  fixtures.forEach((fixture) => {
    const fixtureTime = getFixtureTime(fixture);

    if (!Number.isFinite(fixtureTime)) {
      return;
    }

    OFFSETS.forEach((offset) => {
      const alertTime = fixtureTime - offset.minutes * 60 * 1000;

      if (alertTime + lookbackMs < now) {
        return;
      }

      windows.push({
        alertAt: new Date(alertTime).toISOString(),
        alertWindowEndsAt: new Date(alertTime + lookbackMs).toISOString(),
        home: fixture.home || "",
        away: fixture.away || "",
        key: `${getFixtureKey(fixture)}:${offset.key}`,
        matchId: fixture.matchId || fixture.id || "",
        offset: offset.key,
        startsAt: new Date(fixtureTime).toISOString(),
      });
    });
  });

  return windows.sort((left, right) => Date.parse(left.alertAt) - Date.parse(right.alertAt));
}

export function getUniqueFixtures(schedule) {
  const fixtureMap = new Map();

  const fixtureGroups = [
    ...(schedule?.teamSchedules || []).map((teamSchedule) => teamSchedule.fixtures || []),
    ...(schedule?.competitionSchedules || []).map((competitionSchedule) => competitionSchedule.fixtures || []),
  ];

  fixtureGroups.forEach((fixtures) => {
    fixtures.forEach((fixture) => {
      const key = getFixtureIdentity(fixture);

      if (!key || fixtureMap.has(key)) {
        return;
      }

      fixtureMap.set(key, fixture);
    });
  });

  return [...fixtureMap.values()];
}

function getFixtureIdentity(fixture) {
  return String(fixture.matchId || fixture.id || "").trim() || getFixtureKey(fixture);
}

function getFixtureKey(fixture) {
  return [
    String(fixture.matchId || fixture.id || "").trim(),
    String(fixture.date || "").trim(),
    `${fixture.home || ""}-${fixture.away || ""}`.toLowerCase(),
  ].filter(Boolean).join("|");
}

function getFixtureTime(fixture) {
  const timestamp = String(fixture.timestamp || "").trim();

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(timestamp)) {
    return Number.NaN;
  }

  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function formatFixtureTime(timestamp) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "America/New_York",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

async function listActiveSubscriptions(kv) {
  const subscriptions = [];
  let cursor;

  do {
    const result = await kv.list({ cursor, prefix: SUBSCRIPTION_PREFIX });
    cursor = result.cursor;

    for (const key of result.keys) {
      const record = await getJson(kv, key.name, null);

      if (!record?.active || !record.endpoint) {
        continue;
      }

      subscriptions.push({
        hash: key.name.slice(SUBSCRIPTION_PREFIX.length),
        record,
      });
    }
  } while (cursor);

  return subscriptions;
}

async function sendWebPush(subscription, env, notifications) {
  const endpoint = new URL(subscription.endpoint);
  const jwt = await createVapidJwt(endpoint.origin, env);
  const publicKey = getSecretValue(env.VAPID_PUBLIC_KEY, "VAPID_PUBLIC_KEY");
  let result;
  // One notification per record keeps each request within the 4096-byte limit.
  for (const notification of notifications) {
    const body = await encryptPushPayload(subscription.keys, { notifications: [notification] });
    result = await fetch(subscription.endpoint, {
      body,
      headers: {
        Authorization: `vapid t=${jwt}, k=${publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "900",
        Urgency: "normal",
      },
      method: "POST",
    });
    if (!result.ok) return result;
  }
  return result;
}

async function createVapidJwt(audience, env) {
  const vapidPublicKey = getSecretValue(env.VAPID_PUBLIC_KEY, "VAPID_PUBLIC_KEY");
  const vapidPrivateKey = getSecretValue(env.VAPID_PRIVATE_KEY, "VAPID_PRIVATE_KEY");
  const publicKey = base64UrlToBytes(vapidPublicKey);
  const privateKey = base64UrlToBytes(vapidPrivateKey);

  if (publicKey.length !== 65 || publicKey[0] !== 4) {
    throw new Error("VAPID_PUBLIC_KEY must be an uncompressed P-256 public key.");
  }

  if (privateKey.length !== 32) {
    throw new Error("VAPID_PRIVATE_KEY must be a 32-byte base64url P-256 private key.");
  }

  const key = await crypto.subtle.importKey(
    "jwk",
    {
      crv: "P-256",
      d: bytesToBase64Url(privateKey),
      ext: true,
      key_ops: ["sign"],
      kty: "EC",
      x: bytesToBase64Url(publicKey.slice(1, 33)),
      y: bytesToBase64Url(publicKey.slice(33, 65)),
    },
    { hash: "SHA-256", name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "ES256", typ: "JWT" })));
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: env.VAPID_SUBJECT,
  })));
  const unsignedToken = `${header}.${payload}`;
  const signature = await crypto.subtle.sign(
    { hash: "SHA-256", name: "ECDSA" },
    key,
    new TextEncoder().encode(unsignedToken),
  );

  return `${unsignedToken}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

function getSecretValue(value, name) {
  const normalized = String(value || "")
    .trim()
    .replace(new RegExp(`^${name}\\s*=\\s*`, "i"), "")
    .trim();

  if (!normalized) {
    throw new Error(`Missing required secret: ${name}.`);
  }

  return normalized;
}

function normalizeSubscription(subscription) {
  const endpoint = String(subscription?.endpoint || "").trim();
  const p256dh = String(subscription?.keys?.p256dh || "").trim();
  const auth = String(subscription?.keys?.auth || "").trim();

  if (!endpoint || !p256dh || !auth) {
    throw new Error("Invalid push subscription.");
  }

  return { endpoint, keys: { auth, p256dh } };
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });

  if (!response.ok) {
    throw new Error(`Unable to load ${url}: ${response.status}`);
  }

  return response.json();
}

async function getJson(kv, key, fallback) {
  const raw = await kv.get(key);

  if (!raw) {
    return fallback;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function hashText(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest)).slice(0, 32);
}

function base64UrlToBytes(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);

  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }

  return bytes;
}

function bytesToBase64Url(bytes) {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function assertEnv(env, names) {
  const missing = names.filter((name) => !env[name]);

  if (missing.length) {
    throw new Error(`Missing required binding or variable: ${missing.join(", ")}`);
  }
}

function assertAdminRequest(request, env) {
  if (!env.ADMIN_RUN_TOKEN) {
    return;
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";

  if (token !== env.ADMIN_RUN_TOKEN) {
    throw new Error("Unauthorized.");
  }
}

async function requireManager(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const payload = await verifyToken(env, token, "access");
  return payload;
}

async function verifyToken(env, token, type) {
  const [encoded, provided] = String(token || "").split(".");
  if (!encoded || !provided || provided !== await signature(env.AUTH_SECRET, encoded)) {
    throw httpError(401, "Manager authorization is invalid.");
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encoded)));
  } catch {
    throw httpError(401, "Manager authorization is invalid.");
  }
  if (payload.typ !== type || !payload.sub || Number(payload.exp || 0) <= Math.floor(Date.now() / 1000)) {
    throw httpError(401, "Manager authorization has expired.");
  }
  return payload;
}

async function signature(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

function decodeBase64Url(value) {
  return base64UrlToBytes(value);
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function json(data, env, status = 200) {
  return withCors(new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
    status,
  }), env);
}

function withCors(response, env) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Origin", env.ALLOWED_ORIGIN || "*");

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
