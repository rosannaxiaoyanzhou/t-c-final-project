(function () {
  var config = window.LETTER_BOTTLE_CONFIG || {};
  var supabaseUrl = String(config.supabaseUrl || "").replace(/\/+$/, "");
  var supabaseKey = String(config.supabaseAnonKey || "");
  var shared = Boolean(supabaseUrl && supabaseKey);
  var localStorageKey = "anonymous-drift-bottles-v2";
  var visitedKey = "anonymous-drift-bottles-visited";
  var pollInterval = 15000;
  var maxLetterLength = 2000;
  var firstLetter = "Hi friend, this is the first letter in the bottle for this project. Hope you like it. Nice to meet you stranger.";
  var stageWidth = 1280;
  var stageHeight = 832;
  var physicsStep = 1 / 120;
  var scene = document.getElementById("scene");
  var landingScreen = document.getElementById("landing-screen");
  var letterScreen = document.getElementById("letter-screen");
  var fallingField = document.getElementById("falling-field");
  var writeBottle = document.getElementById("write-bottle");
  var backButton = document.getElementById("back-button");
  var letterContent = document.getElementById("letter-content");
  var letterForm = document.getElementById("letter-form");
  var letterInput = document.getElementById("letter-input");
  var sendButton = letterForm.querySelector(".send-button");
  var formFeedback = document.getElementById("form-feedback");
  var landingFeedback = document.getElementById("landing-feedback");
  var letters = [];
  var knownIds = {};
  var physics = [];
  var returnFocus = writeBottle;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var rafRunning = false;
  var previousFrame = 0;
  var physicsBacklog = 0;
  var feedbackTimer = 0;
  var latestCreatedAt = "";
  var sending = false;

  function finiteOr(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function normalizeLetter(raw) {
    if (!raw || raw.id === undefined || raw.id === null || typeof raw.text !== "string" || !raw.text.trim()) {
      return null;
    }
    return {
      id: String(raw.id),
      text: raw.text,
      x: finiteOr(raw.x, 606),
      size: finiteOr(raw.size, 68),
      rotation: finiteOr(raw.rotation, 0),
      vx: finiteOr(raw.vx, 0),
      spin: finiteOr(raw.spin, 0),
      createdAt: typeof raw.created_at === "string" ? raw.created_at : ""
    };
  }

  function makeFirstLetter() {
    return normalizeLetter({ id: "first-letter", text: firstLetter, x: 606, size: 68, rotation: -8 });
  }

  // ---- Shared storage (Supabase REST API) ----

  function remoteRequest(path, options) {
    var settings = options || {};
    var headers = {
      apikey: supabaseKey,
      Authorization: "Bearer " + supabaseKey,
      "Content-Type": "application/json"
    };
    if (settings.prefer) {
      headers.Prefer = settings.prefer;
    }
    return fetch(supabaseUrl + "/rest/v1/" + path, {
      method: settings.method || "GET",
      headers: headers,
      body: settings.body ? JSON.stringify(settings.body) : undefined
    }).then(function (response) {
      if (!response.ok) {
        return response.text().then(function (detail) {
          throw new Error("Supabase request failed (" + response.status + "): " + detail);
        });
      }
      return response.json();
    });
  }

  function fetchRemoteLetters(since) {
    var pageSize = 1000;
    var collected = [];
    var filter = since ? "&created_at=gt." + encodeURIComponent(since) : "";

    function fetchPage(offset) {
      var path = "letters?select=id,text,x,size,rotation,vx,spin,created_at" +
        "&order=created_at.asc,id.asc" + filter +
        "&limit=" + pageSize + "&offset=" + offset;
      return remoteRequest(path).then(function (rows) {
        collected = collected.concat(rows);
        return rows.length === pageSize ? fetchPage(offset + pageSize) : collected;
      });
    }

    return fetchPage(0);
  }

  function insertRemoteLetter(letter) {
    return remoteRequest("letters", {
      method: "POST",
      prefer: "return=representation",
      body: {
        text: letter.text,
        x: letter.x,
        size: letter.size,
        rotation: letter.rotation,
        vx: letter.vx,
        spin: letter.spin
      }
    }).then(function (rows) {
      var saved = normalizeLetter(rows[0]);
      if (!saved) {
        throw new Error("Supabase did not return the saved letter.");
      }
      return saved;
    });
  }

  // ---- Browser-only storage (used when Supabase is not configured) ----

  function readLocalLetters() {
    try {
      var parsed = JSON.parse(window.localStorage.getItem(localStorageKey) || "[]");
      return Array.isArray(parsed) ? parsed.map(normalizeLetter).filter(Boolean) : [];
    } catch (error) {
      console.error("Could not read saved letters:", error);
      return [];
    }
  }

  function writeLocalLetters() {
    try {
      window.localStorage.setItem(localStorageKey, JSON.stringify(letters.filter(function (letter) {
        return letter.id !== "first-letter";
      })));
      return true;
    } catch (error) {
      console.error("Could not save letters:", error);
      return false;
    }
  }

  function isFirstVisit() {
    try {
      var visited = window.localStorage.getItem(visitedKey);
      window.localStorage.setItem(visitedKey, "1");
      return visited === null;
    } catch (error) {
      return true;
    }
  }

  function trackCreatedAt(letter) {
    if (letter.createdAt && letter.createdAt > latestCreatedAt) {
      latestCreatedAt = letter.createdAt;
    }
  }

  function addLetters(newLetters, shouldFall) {
    newLetters.forEach(function (letter) {
      trackCreatedAt(letter);
      if (knownIds[letter.id]) {
        return;
      }
      knownIds[letter.id] = true;
      letters.push(letter);
      createBottleElement(letter, shouldFall);
    });
  }

  function fit() {
    var scale = Math.min(1, window.innerWidth / stageWidth, window.innerHeight / stageHeight);
    var compact = window.innerWidth < 600;
    var heroPhysicalSize = compact ? 50 : 85;
    var heroTop = compact ? 50 / scale : 270;
    var paperScale = Math.min(
      1,
      Math.max(0.2, (window.innerWidth - 32) / 444),
      Math.max(0.2, (window.innerHeight - 150) / 329)
    );
    var paperLayoutScale = paperScale / scale;
    var paperWidth = 444 * paperLayoutScale;
    var paperHeight = 329 * paperLayoutScale;
    var feedbackWidth = Math.min(stageWidth, (window.innerWidth - 32) / scale);
    var stageLeft = (window.innerWidth - stageWidth * scale) / 2;
    var stageTop = (window.innerHeight - stageHeight * scale) / 2;

    document.documentElement.style.setProperty("--stage-scale", scale);
    document.documentElement.style.setProperty("--hero-top", heroTop + "px");
    document.documentElement.style.setProperty("--hero-size", heroPhysicalSize / scale + "px");
    document.documentElement.style.setProperty("--hero-half-size", heroPhysicalSize / 2 / scale + "px");
    document.documentElement.style.setProperty("--caption-size", 29 / scale + "px");
    document.documentElement.style.setProperty("--back-left", (28 - stageLeft) / scale + "px");
    document.documentElement.style.setProperty("--back-top", (28 - stageTop) / scale + "px");
    document.documentElement.style.setProperty("--back-size", 48 / scale + "px");
    document.documentElement.style.setProperty("--back-icon-size", 32 / scale + "px");
    document.documentElement.style.setProperty("--back-stroke-size", 1.5 / scale);
    document.documentElement.style.setProperty("--paper-width", paperWidth + "px");
    document.documentElement.style.setProperty("--paper-height", paperHeight + "px");
    document.documentElement.style.setProperty("--paper-left", 640 - paperWidth / 2 + "px");
    document.documentElement.style.setProperty("--paper-top", 416 - paperHeight / 2 + "px");
    document.documentElement.style.setProperty("--paper-art-width", 329 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-art-height", 444.15 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-text-left", 53 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-text-top", 52 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-text-width", 338 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-text-height", 237 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--paper-font-size", 29 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--send-top", 369 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--send-font-size", 18 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--send-padding-block", 8 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--send-padding-inline", 18 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--send-border-size", paperLayoutScale + "px");
    document.documentElement.style.setProperty("--feedback-top", 423 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--feedback-width", feedbackWidth + "px");
    document.documentElement.style.setProperty("--feedback-font-size", 16 * paperLayoutScale + "px");
  }

  function showLandingMessage(message) {
    window.clearTimeout(feedbackTimer);
    landingFeedback.textContent = message;
    landingFeedback.classList.add("is-visible");
    feedbackTimer = window.setTimeout(function () {
      landingFeedback.classList.remove("is-visible");
      landingFeedback.textContent = "";
    }, 6000);
  }

  function setScreen(mode) {
    scene.classList.toggle("is-writing", mode === "writing");
    scene.classList.toggle("is-reading", mode === "reading");
    landingScreen.setAttribute("aria-hidden", String(mode !== "landing"));
    letterScreen.setAttribute("aria-hidden", String(mode === "landing"));
    letterScreen.setAttribute(
      "aria-label",
      mode === "reading" ? "Anonymous letter" : "Write an anonymous letter"
    );
  }

  function openComposer() {
    returnFocus = writeBottle;
    letterContent.hidden = true;
    letterForm.hidden = false;
    formFeedback.textContent = "";
    backButton.setAttribute("aria-label", "Back to the bottles");
    setScreen("writing");
    letterInput.focus({ preventScroll: true });
  }

  function openLetter(bottle) {
    var letter = letters.find(function (item) {
      return item.id === bottle.dataset.letterId;
    });

    if (!letter) {
      console.error("Bottle references a missing letter:", bottle.dataset.letterId);
      return;
    }

    returnFocus = bottle;
    letterContent.textContent = letter.text;
    letterContent.hidden = false;
    letterForm.hidden = true;
    backButton.setAttribute("aria-label", "Back to the bottles");
    setScreen("reading");
    backButton.focus({ preventScroll: true });
  }

  function returnToLanding(focusTarget) {
    setScreen("landing");
    var target = focusTarget || returnFocus;
    if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  // The fall is simulated with a fixed time step, so the same letter always
  // comes to rest in the same place for every visitor.
  function makeBody(letter) {
    var width = Math.max(40, Math.min(100, letter.size));
    var height = width * 143 / 85;
    return {
      letter: letter,
      x: Math.max(0, Math.min(stageWidth - width, letter.x)),
      y: -height - 140,
      width: width,
      height: height,
      vx: letter.vx,
      vy: 0,
      angle: letter.rotation,
      angularVelocity: letter.spin
    };
  }

  function stepBody(state, delta) {
    var gravity = 980;
    var floor = stageHeight - state.height;

    state.vy += gravity * delta;
    state.x += state.vx * delta;
    state.y += state.vy * delta;
    state.angle += state.angularVelocity * delta;

    if (state.x < 0) {
      state.x = 0;
      state.vx = Math.abs(state.vx) * 0.2;
      state.angularVelocity *= -0.65;
    } else if (state.x + state.width > stageWidth) {
      state.x = stageWidth - state.width;
      state.vx = -Math.abs(state.vx) * 0.2;
      state.angularVelocity *= -0.65;
    }

    if (state.y >= floor) {
      state.y = floor;
      if (state.vy > 42) {
        state.vy = -state.vy * 0.16;
        state.vx *= 0.82;
        state.angularVelocity *= 0.55;
      } else {
        state.vy = 0;
        state.vx *= 0.78;
        state.angularVelocity *= 0.55;
      }

      if (Math.abs(state.vy) < 30 && Math.abs(state.vx) < 8 && Math.abs(state.angularVelocity) < 10) {
        state.vy = 0;
        state.vx = 0;
        state.angularVelocity = 0;
      }
    }

    return state.y >= floor && state.vy === 0 && state.vx === 0 && state.angularVelocity === 0;
  }

  function restingBody(letter) {
    var state = makeBody(letter);
    for (var steps = 0; steps < 20000 && !stepBody(state, physicsStep); steps += 1) {}
    return state;
  }

  function placeBody(state) {
    state.element.style.transform =
      "translate3d(" + state.x + "px, " + state.y + "px, 0) rotate(" + state.angle + "deg)";
  }

  function createBottleElement(letter, shouldFall) {
    var button = document.createElement("button");
    var image = document.createElement("img");
    var state = shouldFall && !reduceMotion ? makeBody(letter) : restingBody(letter);

    state.element = button;
    button.className = "falling-bottle";
    button.type = "button";
    button.dataset.letterId = letter.id;
    button.setAttribute("aria-label", "Read an anonymous letter");
    button.style.width = state.width + "px";

    image.src = "assets/bottle.svg";
    image.width = 85;
    image.height = 143;
    image.alt = "";
    button.appendChild(image);
    fallingField.appendChild(button);
    placeBody(state);

    if (shouldFall && !reduceMotion) {
      physics.push(state);
      startPhysics();
    }

    return button;
  }

  function physicsFrame(timestamp) {
    if (physics.length === 0) {
      rafRunning = false;
      previousFrame = 0;
      physicsBacklog = 0;
      return;
    }

    physicsBacklog += previousFrame === 0 ? 0 : Math.min((timestamp - previousFrame) / 1000, 0.05);
    previousFrame = timestamp;

    while (physicsBacklog >= physicsStep) {
      physicsBacklog -= physicsStep;
      for (var index = physics.length - 1; index >= 0; index -= 1) {
        if (stepBody(physics[index], physicsStep)) {
          placeBody(physics[index]);
          physics.splice(index, 1);
        }
      }
    }

    physics.forEach(placeBody);
    window.requestAnimationFrame(physicsFrame);
  }

  function startPhysics() {
    if (!rafRunning) {
      rafRunning = true;
      window.requestAnimationFrame(physicsFrame);
    }
  }

  function createId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }

  function setSending(isSending) {
    sending = isSending;
    sendButton.disabled = isSending;
    sendButton.textContent = isSending ? "Sending..." : "Send letter";
  }

  function launchLetter(letter) {
    addLetters([letter], true);
    letterInput.value = "";
    formFeedback.textContent = "";
    var bottle = fallingField.querySelector('[data-letter-id="' + CSS.escape(letter.id) + '"]');
    returnToLanding(bottle);
  }

  function submitLetter(event) {
    event.preventDefault();
    if (sending) {
      return;
    }

    var text = letterInput.value.trim();
    if (!text) {
      formFeedback.textContent = "Write something before sending your letter.";
      letterInput.focus();
      return;
    }
    if (text.length > maxLetterLength) {
      formFeedback.textContent = "Your letter is too long. Please keep it under " + maxLetterLength + " characters.";
      letterInput.focus();
      return;
    }

    var letter = {
      id: createId(),
      text: text,
      x: randomBetween(0, stageWidth - 76),
      size: randomBetween(54, 76),
      rotation: randomBetween(-22, 22),
      vx: randomBetween(-170, 170),
      spin: randomBetween(-55, 55),
      createdAt: ""
    };

    if (!shared) {
      letters.push(letter);
      var saved = writeLocalLetters();
      letters.pop();
      launchLetter(letter);
      if (!saved) {
        showLandingMessage("This browser could not save your letter. It will disappear when you close the page.");
      }
      return;
    }

    setSending(true);
    formFeedback.textContent = "";
    insertRemoteLetter(letter)
      .then(function (savedLetter) {
        launchLetter(savedLetter);
      })
      .catch(function (error) {
        console.error("Could not send letter:", error);
        formFeedback.textContent = "Your letter could not be sent. Check your connection and try again.";
      })
      .then(function () {
        setSending(false);
      });
  }

  function pollForNewLetters() {
    if (document.hidden) {
      return;
    }
    // Look back a minute so letters committed slightly out of order are not missed;
    // letters already on screen are skipped by id.
    var since = latestCreatedAt
      ? new Date(new Date(latestCreatedAt).getTime() - 60000).toISOString()
      : "";
    fetchRemoteLetters(since)
      .then(function (rows) {
        addLetters(rows.map(normalizeLetter).filter(Boolean), true);
      })
      .catch(function (error) {
        console.error("Could not check for new letters:", error);
      });
  }

  function start() {
    var firstVisit = isFirstVisit();

    if (!shared) {
      addLetters([makeFirstLetter()].concat(readLocalLetters()), firstVisit);
      return;
    }

    fetchRemoteLetters("")
      .then(function (rows) {
        var loaded = rows.map(normalizeLetter).filter(Boolean);
        addLetters(loaded.length ? loaded : [makeFirstLetter()], firstVisit);
      })
      .catch(function (error) {
        console.error("Could not load letters:", error);
        addLetters([makeFirstLetter()], firstVisit);
        showLandingMessage("The other letters could not be loaded right now. Try refreshing the page.");
      })
      .then(function () {
        window.setInterval(pollForNewLetters, pollInterval);
        document.addEventListener("visibilitychange", pollForNewLetters);
      });
  }

  fit();
  window.addEventListener("resize", fit);

  writeBottle.addEventListener("click", openComposer);
  backButton.addEventListener("click", function () {
    returnToLanding();
  });
  fallingField.addEventListener("click", function (event) {
    var bottle = event.target.closest("[data-letter-id]");
    if (bottle) {
      openLetter(bottle);
    }
  });
  letterForm.addEventListener("submit", submitLetter);
  letterInput.addEventListener("input", function () {
    formFeedback.textContent = "";
  });
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && (scene.classList.contains("is-reading") || scene.classList.contains("is-writing"))) {
      returnToLanding();
    }
  });

  start();
})();
