(function () {
  var config = window.LETTER_BOTTLE_CONFIG || {};
  var supabaseUrl = String(config.supabaseUrl || "").replace(/\/+$/, "");
  var supabaseKey = String(config.supabaseAnonKey || "");
  var shared = Boolean(supabaseUrl && supabaseKey);
  var localStorageKey = "anonymous-drift-bottles-v2";
  var pollInterval = 15000;
  var maxLetterLength = 2000;
  var maxStamps = 8;
  var maxPressSeconds = 4;
  var firstLetter = "Hi friend, this is the first letter in the bottle for this project. Hope you like it. Nice to meet you stranger.";
  var stageWidth = 1280;
  var stageHeight = 832;

  // Floating bottle drawing (assets/bottle-float.svg) and where its waterline sits.
  var bottleArtWidth = 136.5;
  var bottleArtHeight = 183.75;
  var bottleWaterline = 0.75;
  // Far bottles are drawn at 80.6px wide, near ones at 136.5px, as in the design.
  var farScale = 80.6 / 136.5;
  var oceanTopRatio = 320 / 832;
  // The font's BLUR axis runs from Regular (0) through Blur, Soaked and Drowned
  // to Dissolved (400). Hovering over a letter's words washes them toward
  // Dissolved: five seconds under the hover area takes a word all the way.
  var maxBlur = 400;
  var blurPerSecond = maxBlur / 5;
  var blurSaveInterval = 2500;
  var firstLetterBlurKey = "anonymous-drift-bottles-first-letter-blur";
  // The paper looks fully worn once this many people have read the letter.
  var fullWearReads = 12;
  var waterlineFraction = 134.4 / 183.75;

  var scene = document.getElementById("scene");
  var landingScreen = document.getElementById("landing-screen");
  var letterScreen = document.getElementById("letter-screen");
  var seaScreen = document.getElementById("sea-screen");
  var writeBottle = document.getElementById("write-bottle");
  var seaLink = document.getElementById("sea-link");
  var backButton = document.getElementById("back-button");
  var seaBack = document.getElementById("sea-back");
  var seaWrite = document.getElementById("sea-write");
  var seaFeedback = document.getElementById("sea-feedback");
  var driftField = document.getElementById("drift-field");
  var letterContent = document.getElementById("letter-content");
  var letterForm = document.getElementById("letter-form");
  var letterInput = document.getElementById("letter-input");
  var sendButton = letterForm.querySelector(".send-button");
  var formFeedback = document.getElementById("form-feedback");
  var stampLayer = document.getElementById("paper-stamps");
  var stampPad = document.getElementById("stamp-pad");
  var stampTray = document.getElementById("stamp-tray");
  var stampUndo = document.getElementById("stamp-undo");
  var blurLens = document.getElementById("blur-lens");
  var aboutScreen = document.getElementById("about-screen");
  var aboutButton = document.getElementById("about-button");
  var aboutBack = document.getElementById("about-back");
  var blurSlider = document.getElementById("blur-slider");
  var blurReadout = document.getElementById("blur-readout");
  var specimenText = document.getElementById("specimen-text");
  var sliderTicks = document.getElementById("slider-ticks");
  var wearDisplace = document.getElementById("wear-displace");
  var wearLight = document.getElementById("wear-light");
  var wearBlotches = document.getElementById("wear-blotches");
  var wearSpecks = document.getElementById("wear-specks");
  var crumpleDisplace = document.getElementById("crumple-displace");

  var letters = [];
  var knownIds = {};
  var floats = [];
  var ducks = [];
  var fish = null;
  var nextFishAt = 3 + Math.random() * 4;
  var mode = "landing";
  var returnFocus = writeBottle;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var feedbackTimer = 0;
  var latestCreatedAt = "";
  var sending = false;
  var lettersLoaded = false;

  var sea = { width: 0, height: 0, top: 0, bottom: 0, sizeFactor: 1 };
  // The sea turns slowly around its middle, clockwise or not, chosen per visit.
  var gyreDirection = Math.random() < 0.5 ? -1 : 1;
  var seaTime = 0;
  var rafId = 0;
  var previousFrame = 0;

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
      reads: Math.max(0, Math.floor(finiteOr(raw.reads, 0))),
      blur: normalizeBlur(raw.blur),
      stamps: normalizeStamps(raw.stamps),
      createdAt: typeof raw.created_at === "string" ? raw.created_at : ""
    };
  }

  // How far each character of a letter has washed away (0 = Regular, 400 = Dissolved).
  function normalizeBlur(raw) {
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.map(function (value) {
      return Math.max(0, Math.min(maxBlur, finiteOr(value, 0)));
    });
  }

  // Stamps pressed onto a letter: where (as fractions of the paper), which
  // design, how long it was pressed, and its own ink grain and angle.
  function normalizeStamps(raw) {
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.slice(0, maxStamps).map(function (stamp) {
      if (!stamp || !window.LetterStamps.kinds[stamp.kind]) {
        return null;
      }
      return {
        kind: stamp.kind,
        x: clampNumber(finiteOr(stamp.x, 0.5), 0, 1),
        y: clampNumber(finiteOr(stamp.y, 0.5), 0, 1),
        seconds: clampNumber(finiteOr(stamp.seconds, 0.5), 0.05, maxPressSeconds),
        seed: Math.floor(clampNumber(finiteOr(stamp.seed, 1), 1, 9999)),
        rotation: clampNumber(finiteOr(stamp.rotation, 0), -30, 30)
      };
    }).filter(Boolean);
  }

  function clampNumber(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function makeFirstLetter() {
    var blur = [];
    try {
      blur = JSON.parse(window.localStorage.getItem(firstLetterBlurKey) || "[]");
    } catch (error) {
      console.error("Could not read how the first letter has washed away:", error);
    }
    return normalizeLetter({ id: "first-letter", text: firstLetter, x: 606, size: 68, rotation: -8, blur: blur });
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
      var path = "letters?select=*" +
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
    var body = {
      text: letter.text,
      x: letter.x,
      size: letter.size,
      rotation: letter.rotation,
      vx: letter.vx,
      spin: letter.spin
    };
    if (letter.stamps && letter.stamps.length) {
      body.stamps = letter.stamps;
    }
    return remoteRequest("letters", {
      method: "POST",
      prefer: "return=representation",
      body: body
    }).catch(function (error) {
      // Until supabase/schema.sql has been run again, the database has no
      // stamps column: send the letter without its stamps rather than not at all.
      if (body.stamps && /stamps/.test(error.message)) {
        console.warn("Supabase has no stamps column yet; sending the letter without stamps.", error);
        delete body.stamps;
        return remoteRequest("letters", { method: "POST", prefer: "return=representation", body: body });
      }
      throw error;
    }).then(function (rows) {
      var saved = normalizeLetter(rows[0]);
      if (!saved) {
        throw new Error("Supabase did not return the saved letter.");
      }
      return saved;
    });
  }

  // Counts one more read of a letter and returns its new total.
  function recordRemoteRead(letterId) {
    return remoteRequest("rpc/read_letter", {
      method: "POST",
      body: { letter_id: letterId }
    }).then(function (total) {
      if (!Number.isFinite(total)) {
        throw new Error("Supabase did not return a read count for letter " + letterId + ".");
      }
      return total;
    });
  }

  // The latest wear of one letter, as other readers may have left it.
  function fetchRemoteWear(letterId) {
    return remoteRequest("letters?select=blur,reads&id=eq." + encodeURIComponent(letterId))
      .then(function (rows) {
        if (!rows.length) {
          throw new Error("Supabase has no letter " + letterId + ".");
        }
        return rows[0];
      });
  }

  // Saves how far each character has washed away. The database keeps the most
  // washed-out value for every character, so readers never undo each other.
  function saveRemoteBlur(letterId, levels) {
    return remoteRequest("rpc/blur_letter", {
      method: "POST",
      body: { letter_id: letterId, levels: levels }
    }).then(function (merged) {
      if (!Array.isArray(merged)) {
        throw new Error("Supabase did not return the saved blur for letter " + letterId + ".");
      }
      return normalizeBlur(merged);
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

  function fit() {
    var scale = Math.min(1, window.innerWidth / stageWidth, window.innerHeight / stageHeight);
    var compact = window.innerWidth < 600;
    // The bottle always sits just above the caption, never over it. The caption
    // starts 444 stage units down (28 below the stage's centre); the bottle's
    // bottom stays 18px above that, and it shrinks if the screen is too short.
    var captionTopPx = window.innerHeight / 2 + (444 - 416) * scale;
    var heroGap = 18;
    var heroPhysicalSize = Math.max(30, Math.min(compact ? 60 : 85, (captionTopPx - heroGap - 24) * 85 / 143));
    var heroTop = 444 - (heroGap + heroPhysicalSize * 143 / 85) / scale;
    // The paper (444 x 329) grows up to 1.5x. When writing, the prompt above it
    // and the button and message below it must fit too: 505 units in all.
    // When writing, the stamp tray sits to the right of the paper (the same
    // room is kept on the left so the paper stays centred), or below it on
    // narrow screens.
    var trayBelow = window.innerWidth < 700;
    var trayRoom = mode === "writing" && !trayBelow ? 2 * (64 + 28 + 30) : 0;
    var paperSpan = mode === "reading" ? 329 : (trayBelow ? 600 : 505);
    var paperScale = Math.min(
      1.5,
      Math.max(0.2, (window.innerWidth - 32) / (444 + trayRoom)),
      Math.max(0.2, (window.innerHeight - 40) / paperSpan)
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
    document.documentElement.style.setProperty("--sea-link-size", 16 / scale + "px");
    document.documentElement.style.setProperty("--back-left", (28 - stageLeft) / scale + "px");
    document.documentElement.style.setProperty("--back-top", (28 - stageTop) / scale + "px");
    document.documentElement.style.setProperty("--back-size", 48 / scale + "px");
    document.documentElement.style.setProperty("--back-icon-size", 32 / scale + "px");
    document.documentElement.style.setProperty("--back-stroke-size", 1.5 / scale);
    document.documentElement.style.setProperty("--paper-width", paperWidth + "px");
    document.documentElement.style.setProperty("--paper-height", paperHeight + "px");
    document.documentElement.style.setProperty("--paper-left", 640 - paperWidth / 2 + "px");
    document.documentElement.style.setProperty("--paper-top",
      (mode === "reading" ? 416 - paperHeight / 2 : 416 - (trayBelow ? 238 : 190.5) * paperLayoutScale) + "px");
    scene.classList.toggle("is-tray-below", trayBelow);
    document.documentElement.style.setProperty("--stamp-size", 124 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--tray-item", 64 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--tray-gap", 28 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--tray-spacing", 14 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--tray-below-top", 462 * paperLayoutScale + "px");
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
    document.documentElement.style.setProperty("--prompt-top", -62 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--feedback-top", 423 * paperLayoutScale + "px");
    document.documentElement.style.setProperty("--feedback-width", feedbackWidth + "px");
    document.documentElement.style.setProperty("--feedback-font-size", 16 * paperLayoutScale + "px");
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function createId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }

  // ---- Screens ----

  // ---- Page changes fade out to white and the next page fades in ----

  var fadeLayer = document.getElementById("page-fade");
  var fadeDuration = 300;
  var fadeTimer = 0;

  function isFading() {
    return fadeLayer.classList.contains("is-covering");
  }

  // Covers the page in white, switches screens underneath, runs afterShow
  // (focus, measuring) once the new screen is in place, then uncovers it.
  function setScreen(next, afterShow) {
    if (reduceMotion) {
      showScreen(next);
      if (afterShow) {
        afterShow();
      }
      return;
    }
    window.clearTimeout(fadeTimer);
    fadeLayer.classList.add("is-covering");
    fadeTimer = window.setTimeout(function () {
      showScreen(next);
      if (afterShow) {
        afterShow();
      }
      window.requestAnimationFrame(function () {
        fadeLayer.classList.remove("is-covering");
      });
    }, fadeDuration);
  }

  function showScreen(next) {
    if (mode === "reading" && next !== "reading") {
      finishReading();
    }
    mode = next;
    fit();
    scene.classList.toggle("is-writing", next === "writing");
    scene.classList.toggle("is-reading", next === "reading");
    scene.classList.toggle("is-sea", next === "sea");
    scene.classList.toggle("is-about", next === "about");
    if (next === "about") {
      aboutButton.setAttribute("aria-current", "page");
    } else {
      aboutButton.removeAttribute("aria-current");
    }
    aboutScreen.setAttribute("aria-hidden", String(next !== "about"));
    landingScreen.setAttribute("aria-hidden", String(next !== "landing"));
    letterScreen.setAttribute("aria-hidden", String(next !== "writing" && next !== "reading"));
    seaScreen.setAttribute("aria-hidden", String(next !== "sea"));
    letterScreen.setAttribute("aria-label", next === "reading" ? "Anonymous letter" : "Write an anonymous letter");
    if (next === "sea") {
      measureSea();
      startDrift();
    } else {
      stopDrift();
    }
  }

  function focusQuietly(target) {
    if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }

  function openComposer() {
    var fromSea = mode === "sea";
    returnFocus = fromSea ? seaWrite : writeBottle;
    letterContent.hidden = true;
    letterForm.hidden = false;
    formFeedback.textContent = "";
    setPaperWear(0);
    draftStamps = [];
    renderStamps(draftStamps);
    chooseStamp("");
    backButton.setAttribute("aria-label", fromSea ? "Back to the sea" : "Back to the first page");
    setScreen("writing", function () {
      focusQuietly(letterInput);
    });
  }

  // ---- Stamps: pick one from the tray, then press and hold on the paper ----
  // The longer the press, the thicker and blurrier the ink (see stamps.js).

  var draftStamps = [];
  var chosenStamp = "";
  var pressing = null;
  var stampGhost = null;

  function buildStampTray() {
    window.LetterStamps.order.forEach(function (kind) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "stamp-choice";
      button.dataset.kind = kind;
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", window.LetterStamps.kinds[kind].label + " stamp");
      button.appendChild(window.LetterStamps.make({ kind: kind, seconds: 0.5, seed: 7 }));
      button.addEventListener("click", function () {
        chooseStamp(chosenStamp === kind ? "" : kind);
      });
      stampTray.insertBefore(button, stampUndo);
    });
  }

  function chooseStamp(kind) {
    chosenStamp = kind;
    Array.prototype.forEach.call(stampTray.querySelectorAll(".stamp-choice"), function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
    });
    letterForm.classList.toggle("is-stamping", Boolean(kind));
    if (stampGhost) {
      stampGhost.remove();
      stampGhost = null;
    }
    if (kind) {
      stampGhost = window.LetterStamps.make({ kind: kind, seconds: 0.5, seed: 7 });
      stampGhost.classList.add("stamp-ghost");
      stampGhost.hidden = true;
      stampPad.appendChild(stampGhost);
    }
  }

  function renderStamp(stamp) {
    var element = window.LetterStamps.make(stamp);
    element.style.left = stamp.x * 100 + "%";
    element.style.top = stamp.y * 100 + "%";
    return element;
  }

  function renderStamps(list) {
    stampLayer.textContent = "";
    list.forEach(function (stamp) {
      stampLayer.appendChild(renderStamp(stamp));
    });
    stampUndo.hidden = mode !== "writing" || !draftStamps.length;
  }

  // Where a pointer is on the paper, as fractions, kept far enough in that the
  // stamp's ring (and its postmark lines, lower right) stay on the paper.
  function paperPoint(event) {
    var box = stampLayer.getBoundingClientRect();
    var ringX = 0.15 * box.height / box.width;
    return {
      x: clampNumber((event.clientX - box.left) / box.width, ringX, 1 - 1.35 * ringX),
      y: clampNumber((event.clientY - box.top) / box.height, 0.15, 0.8)
    };
  }

  function moveGhost(event) {
    if (!stampGhost || pressing) {
      return;
    }
    var point = paperPoint(event);
    stampGhost.style.left = point.x * 100 + "%";
    stampGhost.style.top = point.y * 100 + "%";
    stampGhost.hidden = false;
  }

  function startPress(event) {
    if (!chosenStamp || pressing || event.button > 0) {
      return;
    }
    event.preventDefault();
    if (draftStamps.length >= maxStamps) {
      formFeedback.textContent = "That's plenty of stamps for one letter.";
      return;
    }
    var point = paperPoint(event);
    var stamp = {
      kind: chosenStamp,
      x: point.x,
      y: point.y,
      seconds: 0.05,
      seed: Math.floor(randomBetween(1, 9999)),
      rotation: randomBetween(-14, 14)
    };
    var element = renderStamp(stamp);
    stampLayer.appendChild(element);
    stampPad.setPointerCapture(event.pointerId);
    if (stampGhost) {
      stampGhost.hidden = true;
    }
    pressing = { stamp: stamp, element: element, start: performance.now(), pointerId: event.pointerId };
    window.requestAnimationFrame(inkPress);
  }

  // While held, the ink keeps spreading.
  function inkPress() {
    if (!pressing) {
      return;
    }
    pressing.stamp.seconds = Math.min(maxPressSeconds, (performance.now() - pressing.start) / 1000);
    window.LetterStamps.setInk(pressing.element, pressing.stamp.seconds);
    window.requestAnimationFrame(inkPress);
  }

  function endPress(event, keep) {
    if (!pressing || event.pointerId !== pressing.pointerId) {
      return;
    }
    var press = pressing;
    pressing = null;
    press.stamp.seconds = Math.round(
      Math.max(0.05, Math.min(maxPressSeconds, (performance.now() - press.start) / 1000)) * 100) / 100;
    if (!keep) {
      press.element.remove();
      return;
    }
    window.LetterStamps.setInk(press.element, press.stamp.seconds);
    press.stamp.x = Math.round(press.stamp.x * 10000) / 10000;
    press.stamp.y = Math.round(press.stamp.y * 10000) / 10000;
    press.stamp.rotation = Math.round(press.stamp.rotation * 10) / 10;
    draftStamps.push(press.stamp);
    stampUndo.hidden = false;
    moveGhost(event);
  }

  function undoStamp() {
    if (!draftStamps.length) {
      return;
    }
    draftStamps.pop();
    renderStamps(draftStamps);
    formFeedback.textContent = "";
  }

  function openLetter(button) {
    var letter = letters.find(function (item) {
      return item.id === button.dataset.letterId;
    });
    if (!letter) {
      console.error("Bottle references a missing letter:", button.dataset.letterId);
      return;
    }
    returnFocus = button;
    // Every reading wears the paper a little more.
    letter.reads += 1;
    recordRead(letter);
    reading.letter = letter;
    renderLetterText(letter);
    renderStamps(letter.stamps || []);
    setPaperWear(letter.reads);
    letterContent.hidden = false;
    letterForm.hidden = true;
    backButton.setAttribute("aria-label", "Back to the sea");
    setScreen("reading", function () {
      measureLetter();
      refreshWear(letter);
      startBlurLoop();
      focusQuietly(backButton);
    });
  }

  // ---- Reading: hovering washes the words away, for good ----

  var reading = {
    letter: null,
    spans: [],
    centers: [],
    radius: 30,
    inside: false,
    clientX: 0,
    clientY: 0,
    dirty: false,
    lastSave: 0,
    measuredAt: 0,
    rafId: 0,
    previous: 0
  };

  // As a character washes through the masters, only its edges soften into the
  // paper: the letter itself stays solid, with a halo around its outline that
  // fades out. The halo grows from nothing to maxEdgeBlur (5% of the letter
  // size) at the last master. It is drawn from the saved levels, so it stays
  // every time the letter is opened again.
  var maxEdgeBlur = 0.05;

  function setSpanBlur(span, value) {
    span.style.fontVariationSettings = '"BLUR" ' + Math.round(value);
    span.style.textShadow = edgeHalo(value);
  }

  // The soft halo around a character's outline at a given blur level.
  function edgeHalo(value) {
    var edge = maxEdgeBlur * value / maxBlur;
    return edge > 0.001
      ? "0 0 " + edge.toFixed(4) + "em rgba(0, 0, 0, 0.6), 0 0 " + (edge * 2).toFixed(4) + "em rgba(0, 0, 0, 0.3)"
      : "";
  }

  // Each character gets its own span, so each can wash away on its own.
  function renderLetterText(letter) {
    var characters = Array.from(letter.text);
    var fragment = document.createDocumentFragment();
    letter.blur = characters.map(function (character, index) {
      return letter.blur[index] || 0;
    });
    reading.spans = characters.map(function (character, index) {
      if (/\s/.test(character)) {
        fragment.appendChild(document.createTextNode(character));
        return null;
      }
      var span = document.createElement("span");
      span.textContent = character;
      setSpanBlur(span, letter.blur[index]);
      fragment.appendChild(span);
      return span;
    });
    letterContent.textContent = "";
    letterContent.appendChild(fragment);
    letterContent.scrollTop = 0;
  }

  // Character centres, in the text box's own (unscaled, scrolled) coordinates.
  function measureLetter() {
    if (!reading.letter) {
      return;
    }
    reading.centers = reading.spans.map(function (span) {
      return span ? {
        x: span.offsetLeft + span.offsetWidth / 2,
        y: span.offsetTop + span.offsetHeight / 2
      } : null;
    });
    reading.radius = parseFloat(window.getComputedStyle(letterContent).fontSize) * 1.1;
    blurLens.style.width = reading.radius * 2 + "px";
    blurLens.style.height = reading.radius * 2 + "px";
    reading.measuredAt = performance.now();
  }

  function blurFrame(timestamp) {
    var delta = reading.previous ? Math.min((timestamp - reading.previous) / 1000, 0.05) : 0;
    reading.previous = timestamp;
    var letter = reading.letter;

    if (letter && reading.inside) {
      var rect = letterContent.getBoundingClientRect();
      var scale = rect.width / letterContent.offsetWidth || 1;
      var boxX = (reading.clientX - rect.left) / scale;
      var boxY = (reading.clientY - rect.top) / scale;
      var x = boxX + letterContent.scrollLeft;
      var y = boxY + letterContent.scrollTop;
      var radiusSquared = reading.radius * reading.radius;
      var amount = blurPerSecond * delta;
      var changed = false;

      blurLens.style.transform = "translate(" +
        (letterContent.offsetLeft + boxX - reading.radius) + "px," +
        (letterContent.offsetTop + boxY - reading.radius) + "px)";

      reading.centers.forEach(function (center, index) {
        if (!center || letter.blur[index] >= maxBlur) {
          return;
        }
        var dx = center.x - x;
        var dy = center.y - y;
        if (dx * dx + dy * dy <= radiusSquared) {
          var before = Math.round(letter.blur[index]);
          letter.blur[index] = Math.min(maxBlur, letter.blur[index] + amount);
          if (Math.round(letter.blur[index]) !== before) {
            setSpanBlur(reading.spans[index], letter.blur[index]);
            changed = true;
          }
        }
      });

      if (changed) {
        reading.dirty = true;
        // The masters may differ slightly in width, so re-measure now and then.
        if (timestamp - reading.measuredAt > 400) {
          measureLetter();
        }
      }
    }

    if (letter && reading.dirty && timestamp - reading.lastSave > blurSaveInterval) {
      saveBlur(letter);
    }
    reading.rafId = window.requestAnimationFrame(blurFrame);
  }

  function startBlurLoop() {
    if (!reading.rafId) {
      reading.previous = 0;
      reading.rafId = window.requestAnimationFrame(blurFrame);
    }
  }

  function setPointer(event) {
    reading.clientX = event.clientX;
    reading.clientY = event.clientY;
  }

  function enterText(event) {
    setPointer(event);
    reading.inside = true;
    blurLens.classList.add("is-visible");
  }

  function leaveText() {
    reading.inside = false;
    blurLens.classList.remove("is-visible");
    if (reading.letter && reading.dirty) {
      saveBlur(reading.letter);
    }
  }

  function saveBlur(letter) {
    reading.dirty = false;
    reading.lastSave = performance.now();
    var levels = letter.blur.map(function (value) {
      return Math.round(value);
    });
    if (letter.id === "first-letter") {
      try {
        window.localStorage.setItem(firstLetterBlurKey, JSON.stringify(levels));
      } catch (error) {
        console.error("Could not save how the first letter has washed away:", error);
      }
      return;
    }
    if (!shared) {
      writeLocalLetters();
      return;
    }
    saveRemoteBlur(letter.id, levels)
      .then(function (merged) {
        mergeBlur(letter, merged);
      })
      .catch(function (error) {
        console.error("Could not save how this letter has washed away " +
          "(has the blur_letter part of supabase/schema.sql been run?):", error);
      });
  }

  // Keeps the most washed-out value of each character, from here or elsewhere.
  function mergeBlur(letter, incoming) {
    incoming.forEach(function (value, index) {
      if (index < letter.blur.length && value > letter.blur[index]) {
        letter.blur[index] = value;
        if (reading.letter === letter && reading.spans[index]) {
          setSpanBlur(reading.spans[index], value);
        }
      }
    });
    if (reading.letter === letter) {
      measureLetter();
    }
  }

  // Someone else may have washed this letter since the page loaded.
  function refreshWear(letter) {
    if (!shared || letter.id === "first-letter") {
      return;
    }
    fetchRemoteWear(letter.id)
      .then(function (row) {
        mergeBlur(letter, normalizeBlur(row.blur));
      })
      .catch(function (error) {
        console.error("Could not load the latest wear of this letter:", error);
      });
  }

  function finishReading() {
    if (reading.letter && reading.dirty) {
      saveBlur(reading.letter);
    }
    if (reading.rafId) {
      window.cancelAnimationFrame(reading.rafId);
      reading.rafId = 0;
    }
    reading.inside = false;
    reading.letter = null;
    blurLens.classList.remove("is-visible");
  }

  // The paper wrinkles and yellows with every reader.
  function setPaperWear(reads) {
    var wear = Math.pow(Math.max(0, Math.min(1, (reads - 1) / (fullWearReads - 1))), 0.7);
    wearDisplace.setAttribute("scale", (5 * wear).toFixed(2));
    crumpleDisplace.setAttribute("scale", (5 * wear).toFixed(2));
    wearLight.setAttribute("surfaceScale", (2.5 * wear).toFixed(2));
    // Stains spread as the noise threshold drops, and darken as more is read.
    wearBlotches.setAttribute("values", stainMatrix(0.8, 3.6 * wear, 0.63 - 0.07 * wear));
    wearSpecks.setAttribute("values", stainMatrix(0.8, 9 * wear, 0.76 - 0.03 * wear));
  }

  // A solid gray whose opacity ramps up wherever the noise is above threshold:
  // alpha = slope * (noise - threshold), so edges fade out rather than cut off.
  function stainMatrix(gray, slope, threshold) {
    var g = gray.toFixed(3);
    return "0 0 0 0 " + g + "  0 0 0 0 " + g + "  0 0 0 0 " + g + "  " +
      slope.toFixed(3) + " 0 0 0 " + (-slope * threshold).toFixed(3);
  }

  function recordRead(letter) {
    if (!shared) {
      writeLocalLetters();
      return;
    }
    if (letter.id === "first-letter") {
      return;
    }
    recordRemoteRead(letter.id)
      .then(function (total) {
        letter.reads = total;
        // Someone else may have read it at the same moment; show the true wear.
        if (reading.letter === letter) {
          setPaperWear(total);
        }
      })
      .catch(function (error) {
        console.error("Could not record that this letter was read:", error);
      });
  }

  function openSea(focusTarget, afterShow) {
    setScreen("sea", function () {
      if (afterShow) {
        afterShow();
      }
      focusQuietly(focusTarget || seaBack);
    });
  }

  // ---- About the typeface: a slider through the five masters ----

  var masterNames = ["Regular", "Blur", "Soaked", "Drowned", "Dissolved"];
  var aboutReturn = "landing";

  function openAbout() {
    if (mode === "about" || isFading()) {
      return;
    }
    aboutReturn = mode;
    setScreen("about", function () {
      aboutScreen.scrollTop = 0;
      focusQuietly(aboutBack);
    });
  }

  function masterAt(value) {
    return masterNames[Math.round(value / 100)];
  }

  function showSpecimenBlur(value) {
    var settings = '"BLUR" ' + Math.round(value);
    var name = masterAt(value);
    blurSlider.value = String(Math.round(value));
    specimenText.style.fontVariationSettings = settings;
    // The demo text also gets the letters' soft edges.
    specimenText.style.textShadow = edgeHalo(value);
    blurReadout.textContent = name + " · " + Math.round(value);
    blurSlider.setAttribute("aria-valuetext", name + ", " + Math.round(value));
    Array.prototype.forEach.call(sliderTicks.children, function (tick) {
      tick.classList.toggle("is-current", tick.textContent === name);
    });
  }

  function openLanding(focusTarget) {
    setScreen("landing", function () {
      focusQuietly(focusTarget || writeBottle);
    });
  }

  function goBack() {
    if (mode === "about") {
      // Back to the page About was opened from. A letter being read closes,
      // so that returns to the sea; one being written is kept as it was.
      if (aboutReturn === "sea" || aboutReturn === "reading") {
        openSea(aboutButton);
      } else if (aboutReturn === "writing") {
        setScreen("writing", function () {
          focusQuietly(letterInput);
        });
      } else {
        openLanding(aboutButton);
      }
    } else if (mode === "reading" || (mode === "writing" && returnFocus === seaWrite)) {
      openSea(returnFocus);
    } else if (mode === "writing") {
      openLanding(writeBottle);
    } else if (mode === "sea") {
      openLanding(seaLink);
    }
  }

  function showSeaMessage(message) {
    window.clearTimeout(feedbackTimer);
    seaFeedback.textContent = message;
    seaFeedback.classList.add("is-visible");
    feedbackTimer = window.setTimeout(function () {
      seaFeedback.classList.remove("is-visible");
      seaFeedback.textContent = "";
    }, 6000);
  }

  // ---- The sea: bottles drifting on water currents ----

  function measureSea() {
    var oldWidth = sea.width;
    var oldTop = sea.top;
    var oldBottom = sea.bottom;

    sea.width = window.innerWidth;
    sea.height = window.innerHeight;
    sea.sizeFactor = Math.max(0.5, Math.min(1, sea.width / 1100, sea.height / stageHeight));
    // The first wave crest of the ocean line sits 10px below its top edge.
    sea.top = sea.height * oceanTopRatio + 10 + 34 * sea.sizeFactor;
    sea.bottom = sea.height - bottleArtHeight * (1 - bottleWaterline) * sea.sizeFactor - 20;
    if (sea.bottom < sea.top + 40) {
      sea.bottom = sea.top + 40;
    }
    seaScreen.style.setProperty("--ocean-top", sea.height * oceanTopRatio + "px");

    if (oldWidth) {
      floats.forEach(function (bottle) {
        bottle.x = bottle.x / oldWidth * sea.width;
        bottle.y = sea.top + (bottle.y - oldTop) / (oldBottom - oldTop) * (sea.bottom - sea.top);
        keepOnScreen(bottle);
        placeFloater(bottle);
      });
      ducks.forEach(function (duck) {
        duck.x = duck.x / oldWidth * sea.width;
        duck.y = sea.top + (duck.y - oldTop) / (oldBottom - oldTop) * (sea.bottom - sea.top);
        duck.targetY = duck.y;
        placeFloater(duck);
      });
    }
  }

  function depthOf(y) {
    return Math.max(0, Math.min(1, (y - sea.top) / (sea.bottom - sea.top)));
  }

  function scaleAt(y) {
    return sea.sizeFactor * (farScale + (1 - farScale) * depthOf(y));
  }

  // The current is a sum of swirling cells that fit exactly inside the sea:
  // water runs along the edges but never into them, and never bunches up
  // anywhere, so bottles keep circulating over the whole sea instead of
  // collecting against a side. The cells strengthen and fade over time, which
  // keeps the bottles mixing like they are riding shifting currents.
  // Each mode: [cells across, cells down, strength, speed of change].
  var currentModes = [
    [1, 1, 1.0, 0],
    [2, 1, 0.55, 0.050],
    [1, 2, 0.45, 0.037],
    [3, 2, 0.35, 0.061],
    [4, 1, 0.30, 0.043]
  ];
  var modePhases = currentModes.map(function () {
    return Math.random() * Math.PI * 2;
  });

  function currentAt(x, y, t) {
    var strength = 24 * sea.sizeFactor;
    var inset = halfWidthAt(sea.bottom);
    var left = inset;
    var width = Math.max(1, sea.width - inset * 2);
    var height = Math.max(1, sea.bottom - sea.top);
    var X = Math.max(0, Math.min(1, (x - left) / width));
    var Y = Math.max(0, Math.min(1, (y - sea.top) / height));
    var u = 0;
    var v = 0;

    currentModes.forEach(function (mode, index) {
      var m = mode[0];
      var n = mode[1];
      var weight = index === 0
        ? gyreDirection * mode[2]
        : mode[2] * Math.sin(t * mode[3] + modePhases[index]);
      var sx = Math.sin(m * Math.PI * X);
      var cx = Math.cos(m * Math.PI * X);
      var sy = Math.sin(n * Math.PI * Y);
      var cy = Math.cos(n * Math.PI * Y);
      // Stream function psi = sin(m pi X) sin(n pi Y); u = dpsi/dy, v = -dpsi/dx.
      // Horizontal speed is normalised to strength; vertical follows from it.
      u += weight * strength * sx * cy;
      v -= weight * strength * (m * height) / (n * width) * cx * sy;
    });

    return { u: u, v: v };
  }

  // Bottles and ducks: the whole element sits on the water (no tilt), so its
  // ripple stays flat; only the body inside bobs and tilts.
  function placeFloater(item) {
    var scale = scaleAt(item.y) * item.size;
    var bob = reduceMotion ? 0 :
      item.bob * Math.sin(seaTime * 1.2 + item.phase) + item.bob * 0.35 * Math.sin(seaTime * 2.3 + item.phase * 1.7);
    item.element.style.transform =
      "translate3d(" + item.x.toFixed(1) + "px," + item.y.toFixed(1) + "px,0)" +
      " scale(" + scale.toFixed(3) + ")" + (item.facing !== undefined ? " scaleX(" + item.facing.toFixed(3) + ")" : "") +
      " translate(-50%," + (-waterlineFraction * 100).toFixed(2) + "%)";
    item.body.style.transform =
      "translateY(" + (bob + item.dropOffset).toFixed(1) + "px) rotate(" + item.angle.toFixed(2) + "deg)";
    var layer = Math.round(item.y);
    if (layer !== item.layer) {
      item.layer = layer;
      item.element.style.zIndex = String(layer);
    }
  }

  // Body (bobs and tilts) and water (flat ripple, with rings spreading out).
  function addFloaterParts(element, artSrc, glass) {
    var body = document.createElement("span");
    var art = document.createElement("img");
    var water = document.createElement("span");
    var ripple = document.createElement("img");
    body.className = "floater-body";
    if (glass) {
      // Blurs whatever is behind the bottle, inside the glass only.
      var frost = document.createElement("span");
      frost.className = "glass-blur";
      body.appendChild(frost);
    }
    art.src = artSrc;
    art.width = bottleArtWidth;
    art.height = bottleArtHeight;
    art.alt = "";
    body.appendChild(art);
    water.className = "water";
    ripple.src = "assets/ripple.svg";
    ripple.alt = "";
    water.appendChild(ripple);
    for (var ring = 0; ring < 2; ring += 1) {
      var circle = document.createElement("span");
      circle.className = "water__ring";
      water.appendChild(circle);
    }
    element.appendChild(body);
    element.appendChild(water);
    return body;
  }

  function makeSplash(x, y, scale) {
    var splash = document.createElement("div");
    splash.className = "splash";
    splash.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0) scale(" + scale.toFixed(3) + ")";
    splash.style.zIndex = String(Math.round(y) + 2);
    for (var ring = 0; ring < 2; ring += 1) {
      var circle = document.createElement("span");
      circle.className = "splash__ring";
      splash.appendChild(circle);
    }
    for (var drop = 0; drop < 7; drop += 1) {
      var bead = document.createElement("span");
      bead.className = "splash__drop";
      bead.style.setProperty("--dx", randomBetween(-34, 34).toFixed(1) + "px");
      bead.style.setProperty("--dy", randomBetween(-46, -18).toFixed(1) + "px");
      bead.style.animationDelay = randomBetween(0, 0.08).toFixed(2) + "s";
      splash.appendChild(bead);
    }
    driftField.appendChild(splash);
    window.setTimeout(function () {
      splash.remove();
    }, 1400);
  }

  // How far a bottle's centre must stay from the left and right edges so the
  // whole drawing (including a slight tilt) remains on screen.
  function halfWidthAt(y) {
    return bottleArtWidth * scaleAt(y) / 2 + 8;
  }

  function spawnPosition(how) {
    var y = randomBetween(sea.top, sea.bottom);
    if (how === "upstream") {
      // New letters from others appear at the edge the current flows in from.
      var flow = currentAt(sea.width / 2, y, seaTime);
      var half = halfWidthAt(y);
      return { x: flow.u >= 0 ? half : sea.width - half, y: y };
    }
    if (how === "front") {
      return { x: sea.width * randomBetween(0.4, 0.6), y: sea.top + (sea.bottom - sea.top) * 0.7 };
    }
    // Scatter, keeping a little distance from bottles already afloat.
    var best = null;
    for (var attempt = 0; attempt < 12; attempt += 1) {
      var cy = randomBetween(sea.top, sea.bottom);
      var ch = halfWidthAt(cy);
      var candidate = { x: randomBetween(ch, Math.max(ch, sea.width - ch)), y: cy };
      var nearest = Infinity;
      floats.forEach(function (other) {
        nearest = Math.min(nearest, Math.hypot(other.x - candidate.x, (other.y - candidate.y) * 1.6));
      });
      if (!best || nearest > best.distance) {
        best = { x: candidate.x, y: candidate.y, distance: nearest };
      }
    }
    return best;
  }

  function launchBottle(letter, how) {
    var button = document.createElement("button");
    var position = spawnPosition(how);
    var bottle = {
      letter: letter,
      element: button,
      body: null,
      x: position.x,
      y: position.y,
      vx: 0,
      vy: 0,
      angle: randomBetween(-14, 14),
      phase: Math.random() * Math.PI * 2,
      size: 1,
      bob: 7,
      dropOffset: 0,
      drop: null,
      layer: null
    };

    button.className = "drift-bottle";
    button.type = "button";
    button.dataset.letterId = letter.id;
    button.setAttribute("aria-label", "Read an anonymous letter");
    bottle.body = addFloaterParts(button, "assets/bottle-float.svg", true);
    driftField.appendChild(button);

    // A bottle just sent falls in from the sky, splashes, sinks and surfaces.
    if (how === "front" && !reduceMotion) {
      // y is how far above the water (in screen px) the bottle is; it starts
      // fully above the top of the screen. v is its downward speed.
      bottle.drop = {
        t: 0,
        y: -(bottle.y + 200 * scaleAt(bottle.y)),
        v: 0,
        spin: Math.random() < 0.5 ? -1 : 1,
        landed: false
      };
      bottle.dropOffset = bottle.drop.y / scaleAt(bottle.y);
      // "is-dropped" stays on: it keeps the fade-in off, so the bottle is solid
      // the whole way down. "is-falling" hides the water until it lands.
      button.classList.add("is-dropped", "is-falling");
    }

    var flow = currentAt(bottle.x, bottle.y, seaTime);
    bottle.vx = flow.u;
    bottle.vy = flow.v;
    floats.push(bottle);
    placeFloater(bottle);
    return button;
  }

  // A new bottle falls like a real one: gravity speeds it up and air drag
  // caps its speed. The water takes most of that speed on impact, then the
  // bottle sinks, buoyancy pushes it back up, and it bobs to rest.
  // Returns true while the bottle is still in the air.
  function stepDrop(bottle, delta) {
    var drop = bottle.drop;
    var scale = scaleAt(bottle.y);
    // Measured against the design's 832px-tall screen, so the fall feels the
    // same on any screen.
    var unit = sea.height / stageHeight;
    drop.t += delta;

    if (!drop.landed) {
      var gravity = 900 * unit;
      var terminalSpeed = 520 * unit;
      drop.v += (gravity - gravity / terminalSpeed * drop.v) * delta;
      drop.y += drop.v * delta;
      if (drop.y < 0) {
        bottle.dropOffset = drop.y / scale;
        // It sways as it falls, slowly turning end over end a little.
        bottle.angle = drop.spin * (34 * Math.cos(drop.t * 1.7) + 12 * drop.t);
        return true;
      }
      drop.landed = true;
      drop.t = 0;
      drop.y = 0;
      drop.v *= 0.32;
      bottle.element.classList.remove("is-falling");
      makeSplash(bottle.x, bottle.y, scale * 1.6);
    }

    // Under the water: a damped spring, sinking then bobbing back up.
    var stiffness = 4.2;
    var damping = 0.3;
    drop.v += (-stiffness * stiffness * drop.y - 2 * damping * stiffness * drop.v) * delta;
    drop.y += drop.v * delta;
    bottle.dropOffset = drop.y / scale;
    if (drop.t > 5) {
      bottle.drop = null;
      bottle.dropOffset = 0;
    }
    return false;
  }

  function stepDrift(delta) {
    var follow = Math.min(1, delta * 0.8);
    seaTime += delta;

    floats.forEach(function (bottle, index) {
      if (bottle.drop && stepDrop(bottle, delta)) {
        return;
      }
      var flow = currentAt(bottle.x, bottle.y, seaTime);
      var pushX = 0;
      var pushY = 0;
      var reach = bottleArtWidth * scaleAt(bottle.y) * 0.9;

      // Bottles nudge apart instead of piling up on one another.
      for (var other = index + 1; other < floats.length; other += 1) {
        var neighbour = floats[other];
        var dx = bottle.x - neighbour.x;
        var dy = (bottle.y - neighbour.y) * 1.6;
        var distance = Math.hypot(dx, dy);
        if (distance > 0.01 && distance < reach) {
          var force = (reach - distance) / reach * 30;
          dx /= distance;
          dy /= distance;
          pushX += dx * force;
          pushY += dy * force * 0.4;
          neighbour.vx -= dx * force * delta;
          neighbour.vy -= dy * force * 0.4 * delta;
        }
      }

      // Ducks paddle through; bottles bump out of their way.
      ducks.forEach(function (duck) {
        var dx = bottle.x - duck.x;
        var dy = (bottle.y - duck.y) * 1.6;
        var distance = Math.hypot(dx, dy);
        if (distance > 0.01 && distance < reach) {
          var force = (reach - distance) / reach * 40;
          pushX += dx / distance * force;
          pushY += dy / distance * force * 0.4;
        }
      });

      // Keep bottles on screen: soft banks turn them back before any edge.
      var bandTop = sea.top + 14;
      var bandBottom = sea.bottom - 6;
      if (bottle.y < bandTop) {
        pushY += (bandTop - bottle.y) * 0.9;
      } else if (bottle.y > bandBottom) {
        pushY -= (bottle.y - bandBottom) * 0.9;
      }
      var half = halfWidthAt(bottle.y);
      var bank = 20 * sea.sizeFactor;
      if (bottle.x < half + bank) {
        pushX += (half + bank - bottle.x) * 1.2;
      } else if (bottle.x > sea.width - half - bank) {
        pushX -= (bottle.x - (sea.width - half - bank)) * 1.2;
      }

      bottle.vx += (flow.u - bottle.vx) * follow + pushX * delta;
      bottle.vy += (flow.v - bottle.vy) * follow + pushY * delta;
      bottle.x += bottle.vx * delta;
      bottle.y += bottle.vy * delta;
      keepOnScreen(bottle);

      // Lean with the current and rock on the swell, well tilted.
      var lean = Math.max(-14, Math.min(14, bottle.vx * 0.45));
      var rock = 10 * Math.sin(seaTime * 0.9 + bottle.phase) + 3 * Math.sin(seaTime * 2.1 + bottle.phase * 1.3);
      bottle.angle += (lean + rock - bottle.angle) * Math.min(1, delta * 2);
    });

    floats.forEach(placeFloater);
    stepDucks(delta);
    stepFish(delta);
  }

  // ---- Ducks: two of them, paddling their own ways ----

  function makeDucks() {
    [[0.28, 0.72, 1], [0.7, 0.3, -1]].forEach(function (setup) {
      var element = document.createElement("div");
      var wake = document.createElement("span");
      var y = sea.top + (sea.bottom - sea.top) * setup[1];
      var duck = {
        element: element,
        body: null,
        x: sea.width * setup[0],
        y: y,
        targetY: y,
        dir: setup[2],
        facing: setup[2],
        angle: 0,
        phase: Math.random() * Math.PI * 2,
        size: 0.8,
        bob: 3,
        dropOffset: 0,
        dipping: false,
        layer: null
      };
      element.className = "duck";
      element.setAttribute("aria-hidden", "true");
      duck.body = addFloaterParts(element, "assets/duck.svg");
      wake.className = "wake";
      element.appendChild(wake);
      driftField.appendChild(element);
      ducks.push(duck);
      placeFloater(duck);
    });
  }

  function stepDucks(delta) {
    ducks.forEach(function (duck) {
      var scale = scaleAt(duck.y);
      // Each paddle stroke gives a little surge forward.
      var stroke = 1 + 0.5 * Math.sin(seaTime * 6 + duck.phase);
      var flow = currentAt(duck.x, duck.y, seaTime);
      var half = halfWidthAt(duck.y) * duck.size;
      var bank = 30 * sea.sizeFactor;

      duck.x += (duck.dir * 32 * scale * stroke + flow.u * 0.25) * delta;
      if (Math.random() < delta * 0.08) {
        duck.targetY = randomBetween(sea.top + 10, sea.bottom - 10);
      }
      if (Math.random() < delta * 0.02) {
        duck.dir = -duck.dir;
      }
      duck.y += (duck.targetY - duck.y) * Math.min(1, delta * 0.3);
      if (duck.x < half + bank) {
        duck.dir = 1;
      } else if (duck.x > sea.width - half - bank) {
        duck.dir = -1;
      }
      duck.x = Math.max(half, Math.min(sea.width - half, duck.x));
      duck.facing += (duck.dir - duck.facing) * Math.min(1, delta * 3.5);
      duck.angle = 3 * Math.sin(seaTime * 1.5 + duck.phase) - 2 * stroke;
      placeFloater(duck);
    });
  }

  // Ducks duck under when the pointer comes close.
  function poke(clientX, clientY) {
    ducks.forEach(function (duck) {
      var scale = scaleAt(duck.y) * duck.size;
      var reach = 55 * scale;
      if (!duck.dipping && Math.hypot(clientX - duck.x, clientY - (duck.y - 30 * scale)) < reach) {
        duck.dipping = true;
        duck.element.classList.add("is-dipping");
        window.setTimeout(function () {
          duck.element.classList.remove("is-dipping");
          duck.dipping = false;
        }, 1100);
      }
    });
  }

  // ---- Fish: now and then one leaps out and dives back in ----

  function launchFish() {
    var y = randomBetween(sea.top + 20, sea.bottom - 10);
    var scale = scaleAt(y);
    var span = 130;
    var margin = (span / 2 + 50) * scale;
    var element = document.createElement("div");
    var clip = document.createElement("div");
    var image = document.createElement("img");
    var height = randomBetween(90, 140);
    var depth = 26;

    element.className = "fish";
    element.setAttribute("aria-hidden", "true");
    element.style.transform = "translate3d(" + 0 + "px,0,0)";
    clip.className = "fish__clip";
    image.src = "assets/fish.svg";
    image.alt = "";
    clip.appendChild(image);
    element.appendChild(clip);

    fish = {
      element: element,
      image: image,
      x: randomBetween(margin, Math.max(margin, sea.width - margin)),
      y: y,
      scale: scale,
      dir: Math.random() < 0.5 ? -1 : 1,
      span: span,
      height: height,
      depth: depth,
      // Where the arc crosses the water, going out and coming back in.
      cross: (1 - Math.sqrt(1 - depth / (height + depth))) / 2,
      duration: randomBetween(1.2, 1.6),
      t: 0,
      splashedOut: false,
      splashedIn: false
    };
    element.style.transform = "translate3d(" + fish.x.toFixed(1) + "px," + y.toFixed(1) + "px,0) scale(" + scale.toFixed(3) + ")";
    element.style.zIndex = String(Math.round(y) + 1);
    driftField.appendChild(element);
  }

  function fishSplash(p) {
    makeSplash(fish.x + fish.dir * (-fish.span / 2 + fish.span * p) * fish.scale, fish.y, fish.scale * 1.3);
  }

  function stepFish(delta) {
    if (!fish) {
      if (seaTime >= nextFishAt) {
        launchFish();
      }
      return;
    }
    fish.t += delta;
    var p = fish.t / fish.duration;
    if (p >= 1) {
      fish.element.remove();
      fish = null;
      nextFishAt = seaTime + randomBetween(5, 12);
      return;
    }
    if (!fish.splashedOut && p >= fish.cross) {
      fish.splashedOut = true;
      fishSplash(fish.cross);
    }
    if (!fish.splashedIn && p >= 1 - fish.cross) {
      fish.splashedIn = true;
      fishSplash(1 - fish.cross);
    }
    var lift = fish.height + fish.depth;
    var x = 200 + fish.dir * (-fish.span / 2 + fish.span * p);
    var y = 260 + fish.depth - lift * 4 * p * (1 - p);
    var angle = Math.atan2(-lift * 4 * (1 - 2 * p), fish.span) * 180 / Math.PI;
    fish.image.style.transform = "translate(" + (x - 40).toFixed(1) + "px," + (y - 20).toFixed(1) + "px)" +
      " scaleX(" + fish.dir + ") rotate(" + angle.toFixed(1) + "deg)";
  }

  // Hard limit, in case the current or a crowd of bottles pushes past the banks.
  function keepOnScreen(bottle) {
    bottle.y = Math.max(sea.top - 10, Math.min(sea.bottom, bottle.y));
    var half = halfWidthAt(bottle.y);
    var low = half;
    var high = Math.max(half, sea.width - half);
    if (bottle.x < low) {
      bottle.x = low;
      bottle.vx = Math.abs(bottle.vx) * 0.3;
    } else if (bottle.x > high) {
      bottle.x = high;
      bottle.vx = -Math.abs(bottle.vx) * 0.3;
    }
  }

  function driftFrame(timestamp) {
    var delta = previousFrame ? Math.min((timestamp - previousFrame) / 1000, 0.05) : 0;
    previousFrame = timestamp;
    stepDrift(delta);
    rafId = window.requestAnimationFrame(driftFrame);
  }

  function startDrift() {
    if (reduceMotion || rafId || document.hidden) {
      return;
    }
    previousFrame = 0;
    rafId = window.requestAnimationFrame(driftFrame);
  }

  function stopDrift() {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  // ---- Letters ----

  function trackCreatedAt(letter) {
    if (letter.createdAt && letter.createdAt > latestCreatedAt) {
      latestCreatedAt = letter.createdAt;
    }
  }

  function addLetters(newLetters, how) {
    var buttons = [];
    newLetters.forEach(function (letter) {
      trackCreatedAt(letter);
      if (knownIds[letter.id]) {
        return;
      }
      knownIds[letter.id] = true;
      letters.push(letter);
      buttons.push(launchBottle(letter, how));
    });
    return buttons;
  }

  function setSending(isSending) {
    sending = isSending;
    sendButton.disabled = isSending;
    sendButton.textContent = isSending ? "Sending..." : "Send letter";
  }

  function castIntoSea(letter) {
    var button = addLetters([letter], "front")[0];
    // Clear the form only once it has faded out of sight.
    openSea(button, function () {
      letterInput.value = "";
      formFeedback.textContent = "";
    });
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
      vx: 0,
      spin: 0,
      reads: 0,
      stamps: draftStamps.slice(),
      createdAt: ""
    };
    chooseStamp("");

    if (!shared) {
      letters.push(letter);
      var saved = writeLocalLetters();
      letters.pop();
      castIntoSea(letter);
      if (!saved) {
        showSeaMessage("This browser could not save your letter. It will disappear when you close the page.");
      }
      return;
    }

    setSending(true);
    formFeedback.textContent = "";
    insertRemoteLetter(letter)
      .then(castIntoSea)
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
    // letters already afloat are skipped by id.
    var since = latestCreatedAt
      ? new Date(new Date(latestCreatedAt).getTime() - 60000).toISOString()
      : "";
    fetchRemoteLetters(since)
      .then(function (rows) {
        addLetters(rows.map(normalizeLetter).filter(Boolean), "upstream");
      })
      .catch(function (error) {
        console.error("Could not check for new letters:", error);
      });
  }

  function start() {
    measureSea();
    makeDucks();

    if (!shared) {
      lettersLoaded = true;
      addLetters([makeFirstLetter()].concat(readLocalLetters()), "scatter");
      return;
    }

    fetchRemoteLetters("")
      .then(function (rows) {
        var loaded = rows.map(normalizeLetter).filter(Boolean);
        lettersLoaded = true;
        addLetters(loaded.length ? loaded : [makeFirstLetter()], "scatter");
      })
      .catch(function (error) {
        console.error("Could not load letters:", error);
        lettersLoaded = true;
        addLetters([makeFirstLetter()], "scatter");
        showSeaMessage("The other letters could not be loaded right now. Try refreshing the page.");
      })
      .then(function () {
        window.setInterval(pollForNewLetters, pollInterval);
      });
  }

  // ---- Wiring ----

  fit();
  window.addEventListener("resize", function () {
    fit();
    measureSea();
    measureLetter();
  });
  document.fonts.ready.then(measureLetter);

  writeBottle.addEventListener("click", openComposer);
  seaWrite.addEventListener("click", openComposer);
  seaLink.addEventListener("click", function () {
    openSea();
  });
  backButton.addEventListener("click", goBack);
  aboutButton.addEventListener("click", openAbout);
  aboutBack.addEventListener("click", goBack);
  blurSlider.addEventListener("input", function () {
    showSpecimenBlur(Number(blurSlider.value));
  });
  sliderTicks.addEventListener("click", function (event) {
    var tick = event.target.closest("[data-blur]");
    if (tick) {
      showSpecimenBlur(Number(tick.dataset.blur));
    }
  });
  showSpecimenBlur(0);
  seaBack.addEventListener("click", goBack);
  driftField.addEventListener("click", function (event) {
    var button = event.target.closest("[data-letter-id]");
    if (button) {
      openLetter(button);
    }
  });
  driftField.addEventListener("pointermove", function (event) {
    poke(event.clientX, event.clientY);
  });
  letterContent.addEventListener("pointerenter", enterText);
  letterContent.addEventListener("pointerdown", enterText);
  letterContent.addEventListener("pointermove", setPointer);
  letterContent.addEventListener("pointerleave", leaveText);
  letterContent.addEventListener("pointercancel", leaveText);
  letterContent.addEventListener("pointerup", function (event) {
    if (event.pointerType !== "mouse") {
      leaveText();
    }
  });
  letterForm.addEventListener("submit", submitLetter);
  buildStampTray();
  stampPad.addEventListener("pointerdown", startPress);
  stampPad.addEventListener("pointermove", moveGhost);
  stampPad.addEventListener("pointerleave", function () {
    if (stampGhost && !pressing) {
      stampGhost.hidden = true;
    }
  });
  stampPad.addEventListener("pointerup", function (event) {
    endPress(event, true);
  });
  stampPad.addEventListener("pointercancel", function (event) {
    endPress(event, false);
  });
  stampUndo.addEventListener("click", undoStamp);
  letterInput.addEventListener("input", function () {
    formFeedback.textContent = "";
  });
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && mode === "writing" && chosenStamp) {
      // Escape puts the stamp down first, back to writing.
      chooseStamp("");
      return;
    }
    if (event.key === "Escape" && mode !== "landing" && event.target !== specimenText && !isFading()) {
      goBack();
    }
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      stopDrift();
    } else {
      if (mode === "sea") {
        startDrift();
      }
      if (shared && lettersLoaded) {
        pollForNewLetters();
      }
    }
  });

  start();
})();
