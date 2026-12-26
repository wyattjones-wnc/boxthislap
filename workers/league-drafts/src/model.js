export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function label(value, field, maximum = 160) {
  const text = String(value || "").trim();
  if (!text || text.length > maximum)
    fail(400, `${field} is required (maximum ${maximum} characters).`);
  return text;
}

export function choiceKey(value) {
  return String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en-US");
}
export function pickNeedsReview(pick) {
  return (
    !pick.reviewedAt &&
    (typeof pick.needsReview === "boolean"
      ? pick.needsReview
      : String(pick.optionId).startsWith("custom-"))
  );
}

function availableOption(state, option) {
  if (option.retired) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (
    state.league === "fantasy-office" &&
    state.movieResource?.policy === "unreleased-na-2027"
  ) {
    return Boolean(
      option.tmdbId &&
      option.worldwideReleaseDate &&
      option.worldwideReleaseDate > today &&
      (option.releaseDate
        ? option.releaseDate.startsWith("2027-")
        : option.worldwideReleaseDate.startsWith("2027-")),
    );
  }
  return !option.worldwideReleaseDate || option.worldwideReleaseDate > today;
}

function optionTaken(state, option, exceptNumber) {
  return state.picks.some((pick) => {
    if (pick.number === exceptNumber) return false;
    const previous = state.options.find((entry) => entry.id === pick.optionId);
    if (pick.optionId === option.id) return true;
    const tmdbId = pick.tmdbId || previous?.tmdbId;
    if (tmdbId && option.tmdbId) return tmdbId === option.tmdbId;
    return (
      choiceKey(previous?.name || pick.optionName) === choiceKey(option.name) ||
      (!option.tmdbId && choiceKey(pick.optionName) === choiceKey(option.name))
    );
  });
}

function verifiedLinks(value = {}) {
  const hosts = {
    letterboxd: "letterboxd.com",
    rottenTomatoes: "rottentomatoes.com",
    boxOfficeMojo: "boxofficemojo.com",
  };
  const result = {};
  for (const key of [
    "letterboxd",
    "rottenTomatoes",
    "boxOfficeMojo",
    "reference",
  ]) {
    const text = String(value?.[key] || "").trim();
    if (!text) continue;
    let url;
    try {
      url = new URL(text);
    } catch {
      fail(400, "Enter valid HTTPS source links.");
    }
    if (
      text.length > 1000 ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (hosts[key] && url.hostname.replace(/^www\./, "") !== hosts[key])
    )
      fail(400, "Use the matching website's HTTPS link for each source.");
    result[key] = url.toString();
  }
  return result;
}

function releaseDate(value) {
  if (!value) return "";
  const date = String(value);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    fail(400, "Use a valid release date in YYYY-MM-DD format.");
  return date;
}

export function scheduleFor(participants, rounds, includeSubstitute = false) {
  return Array.from(
    { length: rounds + Number(includeSubstitute) },
    (_, round) => {
      const order =
        participants.length >= 4 && round % 2 === 1
          ? [...participants].reverse()
          : participants;
      return order.map((manager, position) => ({
        number: round * participants.length + position + 1,
        round: round + 1,
        managerId: manager.id,
        ...(round === rounds ? { substitute: true } : {}),
      }));
    },
  ).flat();
}

export function configuration(body) {
  if (
    !["fantasy-office", "world-cup"].includes(body.league) ||
    body.year !== 2027
  ) {
    fail(
      400,
      "This draft service supports the 2027 Fantasy Office and World Cup leagues.",
    );
  }
  const participants = (
    Array.isArray(body.participants) ? body.participants : []
  ).map((manager) => ({
    id: label(manager.id, "Manager ID", 64),
    name: label(manager.name, "Manager name", 100),
  }));
  if (
    participants.length < 2 ||
    participants.length > 16 ||
    new Set(participants.map((manager) => manager.id)).size !==
      participants.length
  ) {
    fail(400, "Choose between 2 and 16 different managers in seed order.");
  }
  const rounds = Number(body.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 24)
    fail(400, "Choose between 1 and 24 rounds.");
  const options = (Array.isArray(body.options) ? body.options : []).map(
    (option) => ({
      id: label(option.id, "Option ID", 100),
      name: label(option.name, "Option name", 200),
      releaseDate: releaseDate(option.releaseDate),
    }),
  );
  if (
    options.length > 500 ||
    new Set(options.map((option) => option.id)).size !== options.length ||
    new Set(options.map((option) => choiceKey(option.name))).size !==
      options.length
  ) {
    fail(400, "Use at most 500 options with distinct IDs and names.");
  }
  return {
    league: body.league,
    year: 2027,
    name: label(body.name, "Draft name"),
    resourceLabel: label(body.resourceLabel || "Options", "Resource label", 80),
    participants,
    rounds,
    options,
    schedule: scheduleFor(participants, rounds, true),
  };
}

function audit(state, action, actor, reason = "") {
  state.audit.push({
    revision: state.revision,
    action,
    actor,
    reason,
    at: new Date().toISOString(),
  });
}

function turnMessage(state) {
  const turn = state.schedule[state.picks.length];
  return `${state.name}: ${turn?.substitute ? "sub pick" : `round ${turn?.round}`}, pick #${state.picks.length + 1}.`;
}

function notify(state, type, managerId) {
  const preference = state.preferences[managerId];
  if (
    !state.participants.some((manager) => manager.id === managerId) &&
    !preference?.enabled
  )
    return;
  const titles = {
    started: "Draft started",
    turn: "Your turn to draft",
    paused: "Draft paused",
    resumed: "Draft resumed",
    completed: "Draft completed",
    cancelled: "Draft cancelled",
  };
  state.events.push({
    id: crypto.randomUUID(),
    type,
    managerId,
    title: titles[type],
    body: type === "turn" ? turnMessage(state) : state.name,
    turnToken: state.turnToken,
    createdAt: new Date().toISOString(),
    deliveredAt: null,
  });
}

function notifyAll(state, type) {
  for (const managerId of new Set([
    ...state.participants.map((manager) => manager.id),
    ...Object.keys(state.preferences),
  ]))
    notify(state, type, managerId);
}

function nextTurn(state) {
  state.turnToken = crypto.randomUUID();
  if (state.picks.length === state.schedule.length) {
    state.status = "completed";
    notifyAll(state, "completed");
  } else {
    notify(state, "turn", state.schedule[state.picks.length].managerId);
  }
}

export function newDraft(body, actor) {
  const state = {
    ...configuration(body),
    id: crypto.randomUUID(),
    revision: 1,
    status: "setup",
    reason: "",
    picks: [],
    audit: [],
    events: [],
    preferences: {},
    requests: {},
    turnToken: "",
    createdAt: new Date().toISOString(),
  };
  audit(state, "created", actor);
  return state;
}

export function transition(
  original,
  action,
  body,
  actor,
  admin,
  performedBy = actor,
  associatedMovie = null,
) {
  const isPick = action === "pick";
  if (isPick && original.requests[body.requestId]) {
    const previous = original.requests[body.requestId];
    if (
      previous.managerId !== actor ||
      (body.optionId
        ? previous.optionId !== body.optionId
        : choiceKey(previous.requestedName || previous.optionName) !==
          choiceKey(body.optionName))
    )
      fail(409, "This retry key was used for another selection.");
    return original;
  }
  if (Number(body.revision) !== original.revision)
    fail(409, "The draft changed. Refresh and try again.");
  if (!["pick", "preferences"].includes(action) && !admin)
    fail(403, "Administrator access is required.");
  if (
    original.seasonReady &&
    ["undo", "associate-pick", "resource-dates"].includes(action)
  )
    fail(
      409,
      "The roster is prepared. Manage movies and sources in the league settings.",
    );
  const state = structuredClone(original);
  state.revision += 1;

  if (action === "configure") {
    if (!["setup", "published"].includes(state.status))
      fail(409, "A started draft cannot be reordered or reconfigured.");
    const config = configuration(body);
    if (config.league !== state.league || config.year !== state.year)
      fail(400, "A draft cannot move to another league or year.");
    const catalogOptions = state.options.filter(
      (option) =>
        option.tmdbId &&
        !config.options.some(
          (manual) =>
            manual.id === option.id ||
            choiceKey(manual.name) === choiceKey(option.name),
        ),
    );
    Object.assign(state, config, {
      options: [...config.options, ...catalogOptions],
    });
    for (const id of Object.keys(state.preferences)) {
      if (!state.participants.some((manager) => manager.id === id))
        delete state.preferences[id];
    }
  } else if (action === "prepare-season") {
    if (state.league !== "fantasy-office" || state.status !== "completed")
      fail(
        409,
        "Complete the Fantasy Office draft before preparing the league.",
      );
    if (state.seasonReady) return original;
  } else if (action === "publish" || action === "start") {
    if (action === "publish" && state.status !== "setup")
      fail(409, "Only unpublished setup can be published.");
    if (action === "start" && state.status !== "published")
      fail(409, "Publish the draft before starting it.");

    state.status = action === "publish" ? "published" : "active";
    if (action === "start") {
      notifyAll(state, "started");
      nextTurn(state);
    }
  } else if (isPick) {
    if (state.status !== "active")
      fail(409, "This draft is not accepting picks.");
    if (state.schedule[state.picks.length]?.managerId !== actor)
      fail(403, "It is not your turn.");
    const requestId = label(body.requestId, "Retry key", 100);
    const option = body.optionId
      ? state.options.find((entry) => entry.id === body.optionId)
      : state.options.find(
          (entry) => choiceKey(entry.name) === choiceKey(body.optionName),
        ) ||
        state.options.find((entry) =>
          (entry.previousNames || []).some(
            (name) => choiceKey(name) === choiceKey(body.optionName),
          ),
        ) || {
          id: `custom-${crypto.randomUUID()}`,
          name: label(body.optionName, "Pick name", 200),
        };
    if (!option) fail(400, "That resource option does not exist.");
    if (body.optionId && !availableOption(state, option))
      fail(
        409,
        "That option is no longer available. Enter its name to submit it for admin review.",
      );
    if (optionTaken(state, option))
      fail(409, "That option has already been taken.");
    const pick = {
      ...state.schedule[state.picks.length],
      optionId: option.id,
      optionName: option.name,
      needsReview:
        !state.options.some((entry) => entry.id === option.id) ||
        !availableOption(state, option),
      at: new Date().toISOString(),
      requestId,
      ...(performedBy !== actor ? { adminActor: performedBy } : {}),
    };
    state.picks.push(pick);
    state.requests[requestId] = {
      managerId: actor,
      optionId: option.id,
      optionName: option.name,
      ...(!body.optionId ? { requestedName: body.optionName } : {}),
    };
    nextTurn(state);
  } else if (action === "associate-pick") {
    const pick = state.picks.find(
      (entry) => entry.number === Number(body.pickNumber),
    );
    if (!pick) fail(400, "Choose an existing pick to review.");
    const links = verifiedLinks(body.links);
    const listed = body.optionId
      ? state.options.find((option) => option.id === body.optionId)
      : null;
    if (body.optionId && !listed)
      fail(400, "Choose an existing resource option.");
    const movie = associatedMovie || listed;
    if (!movie && !Object.keys(links).length)
      fail(400, "Associate a resource or provide a source link.");
    if (movie) {
      const matches = state.options.filter(
        (option) =>
          option.id === movie.id ||
          (movie.tmdbId && option.tmdbId === movie.tmdbId),
      );
      const ids = new Set(matches.map((option) => option.id));
      if (optionTaken(state, movie, pick.number))
        fail(
          409,
          "That movie or resource is already associated with another pick.",
        );
      const previousOption = state.options.find(
        (option) => option.id === pick.optionId,
      );
      const restored =
        previousOption?.tmdbId &&
        previousOption.tmdbId !== movie.tmdbId &&
        !previousOption.retired
          ? {
              ...previousOption,
              id: `resource-${crypto.randomUUID()}`,
              previousNames: (previousOption.previousNames || []).filter(
                (name) => choiceKey(name) !== choiceKey(pick.optionName),
              ),
            }
          : null;
      // Keep the submitted pick identity and its retry receipt. Re-key an unclaimed
      // catalog option to that identity so it immediately becomes taken everywhere.
      state.options = state.options.filter(
        (option) => !ids.has(option.id) && option.id !== pick.optionId,
      );
      state.options.push({
        ...movie,
        id: pick.optionId,
        previousNames: [
          ...new Set(
            [...(movie.previousNames || []), pick.optionName].filter(
              (name) => name !== movie.name,
            ),
          ),
        ],
      });
      if (restored) state.options.push(restored);
      if (movie.tmdbId) {
        pick.tmdbId = movie.tmdbId;
        links.tmdb = `https://www.themoviedb.org/movie/${movie.tmdbId}`;
      }
    }
    if (pick.tmdbId)
      links.tmdb = `https://www.themoviedb.org/movie/${pick.tmdbId}`;
    pick.sourceLinks = links;
    pick.needsReview = false;
    pick.reviewedAt = new Date().toISOString();
    pick.reviewedBy = performedBy;
  } else if (action === "resource-dates") {
    if (!Array.isArray(body.options) || body.options.length > 500)
      fail(400, "Choose resource dates.");
    const seen = new Set();
    for (const update of body.options) {
      const option = state.options.find((entry) => entry.id === update.id);
      if (!option || seen.has(update.id))
        fail(400, "Choose distinct existing resource entries.");
      seen.add(update.id);
      option.releaseDate = releaseDate(update.releaseDate);
      if (option.tmdbId) option.releaseDateOverride = option.releaseDate;
    }
  } else if (action === "pause") {
    if (state.status !== "active")
      fail(409, "Only an active draft can be paused.");
    state.reason = label(body.reason, "Pause reason", 500);
    state.status = "paused";
    state.turnToken = crypto.randomUUID();
    notifyAll(state, "paused");
  } else if (action === "resume") {
    if (state.status !== "paused")
      fail(409, "Only a paused draft can be resumed.");
    state.reason = "";
    state.status = "active";
    nextTurn(state);
    notifyAll(state, "resumed");
  } else if (action === "undo") {
    if (
      !["active", "paused", "completed"].includes(state.status) ||
      !state.picks.length
    )
      fail(409, "There is no latest pick to undo.");
    state.reason = label(body.reason, "Undo reason", 500);
    const pick = state.picks.pop();
    // Keep retry receipts: a delayed retry of an undone pick must never recreate it.
    state.status = "paused";
    state.turnToken = crypto.randomUUID();
    audit(
      state,
      "pick-undone",
      performedBy,
      `Pick #${pick.number}: ${pick.optionName}. ${state.reason}`,
    );
    notifyAll(state, "paused");
  } else if (action === "cancel") {
    if (["cancelled", "completed"].includes(state.status))
      fail(409, "This draft has already ended.");
    state.reason = label(body.reason, "Cancellation reason", 500);
    state.status = "cancelled";
    state.turnToken = crypto.randomUUID();
    notifyAll(state, "cancelled");
  } else if (action === "preferences") {
    if (!state.participants.some((manager) => manager.id === actor) && !admin)
      fail(403, "Only participants and administrators can subscribe.");
    if (state.status === "setup" && !admin)
      fail(403, "This draft has not been published.");
    if (typeof body.enabled !== "boolean" || typeof body.push !== "boolean")
      fail(400, "Choose notification preferences.");
    const previous = state.preferences[actor];
    state.preferences[actor] = {
      enabled: body.enabled,
      push: body.enabled && body.push,
    };
    if (
      body.enabled &&
      (!previous?.enabled || body.push) &&
      state.status === "active" &&
      state.schedule[state.picks.length]?.managerId === actor
    )
      notify(state, "turn", actor);
  } else {
    fail(404, "Unknown draft action.");
  }
  audit(
    state,
    performedBy !== actor ? "test-pick" : action,
    performedBy,
    action === "associate-pick"
      ? `Pick #${body.pickNumber}: source association updated.`
      : state.reason,
  );
  return state;
}

export function visibleDraft(state, managerId, admin = false) {
  const { preferences, events, audit: history, ...draft } = state;
  delete draft.requests;
  const currentTurn =
    state.status === "active" &&
    state.schedule[state.picks.length]?.managerId === managerId;
  const notifications = events
    .filter(
      (event) => event.managerId === managerId && eventIsCurrent(state, event),
    )
    .slice(-20);
  if (currentTurn && !notifications.some((event) => event.type === "turn"))
    notifications.push({
      id: `current-turn-${state.turnToken}`,
      type: "turn",
      title: "Your turn to draft",
      body: turnMessage(state),
    });
  return {
    ...draft,
    picks: draft.picks.map((pick) => ({
      ...pick,
      needsReview: pickNeedsReview(pick),
    })),
    preference: preferences[managerId] || { enabled: false, push: false },
    notifications,
    ...(admin ? { audit: history } : {}),
  };
}

export function eventIsCurrent(state, event) {
  if (event.type === "turn")
    return (
      state.status === "active" &&
      state.turnToken === event.turnToken &&
      state.schedule[state.picks.length]?.managerId === event.managerId
    );
  if (event.type === "paused")
    return state.status === "paused" && state.turnToken === event.turnToken;
  if (event.type === "resumed")
    return state.status === "active" && state.turnToken === event.turnToken;
  if (event.type === "completed") return state.status === "completed";
  if (event.type === "cancelled") return state.status === "cancelled";
  return !["setup", "published", "cancelled"].includes(state.status);
}
