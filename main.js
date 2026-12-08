(function () {
  var config = window.LETTER_BOTTLE_CONFIG || {};
  var supabaseUrl = String(config.supabaseUrl || "").replace(/\/+$/, "");
  var supabaseKey = String(config.supabaseAnonKey || "");
  var shared = Boolean(supabaseUrl && supabaseKey);
  var localStorageKey = "anonymous-drift-bottles-v2";
  var pollInterval = 15000;
  var maxLetterLength = 2000;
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
  // The font's blur masters: Regular, Blur, Soaked, Drowned, Dissolved.
  var blurMasters = [0, 100, 200, 300, 400];

  var scene = document.getElementById("scene");
  var landingScreen = document.getElementById("landing-screen");
  var letterScreen = document.getElementById("letter-screen");
  var seaScreen = document.getElementById("sea-screen");
  var writeBottle = document.getElementById("write-bottle");
  var seaLink = document.getElementById("sea-link");
  var backButton = document.getElementById("back-button");
  var seaBack = document.getElementById("sea-back");
  var seaWrite = document.getElementById("sea-write");
  var seaTitle = document.getElementById("sea-title");
  var seaFeedback = document.getElementById("sea-feedback");
  var driftField = document.getElementById("drift-field");
  var letterContent = document.getElementById("letter-content");
  var letterForm = document.getElementById("letter-form");
  var letterInput = document.getElementById("letter-input");
  var sendButton = letterForm.querySelector(".send-button");
  var formFeedback = document.getElementById("form-feedback");

  var letters = [];
  var knownIds = {};
  var floats = [];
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
    document.documentElement.style.setProperty("--sea-link-size", 16 / scale + "px");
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

  function setScreen(next) {
    mode = next;
    scene.classList.toggle("is-writing", next === "writing");
    scene.classList.toggle("is-reading", next === "reading");
    scene.classList.toggle("is-sea", next === "sea");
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
    backButton.setAttribute("aria-label", fromSea ? "Back to the sea" : "Back to the first page");
    setScreen("writing");
    focusQuietly(letterInput);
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
    // The first reader sees the letter clear; each later reading shows it in the
    // next, blurrier master of the font, and it stays at the last one after that.
    letter.reads += 1;
    showLetterBlur(letter.reads);
    recordRead(letter);
    letterContent.textContent = letter.text;
    letterContent.hidden = false;
    letterForm.hidden = true;
    backButton.setAttribute("aria-label", "Back to the sea");
    setScreen("reading");
    focusQuietly(backButton);
  }

  function showLetterBlur(readNumber) {
    var level = Math.min(Math.max(readNumber, 1) - 1, blurMasters.length - 1);
    letterContent.style.fontVariationSettings = '"BLUR" ' + blurMasters[level];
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
        // Someone else may have read it at the same moment; show the true count.
        if (mode === "reading" && letterContent.textContent === letter.text) {
          showLetterBlur(total);
        }
      })
      .catch(function (error) {
        console.error("Could not record that this letter was read:", error);
      });
  }

  function openSea(focusTarget) {
    setScreen("sea");
    focusQuietly(focusTarget || seaBack);
  }

  function openLanding(focusTarget) {
    setScreen("landing");
    focusQuietly(focusTarget || writeBottle);
  }

  function goBack() {
    if (mode === "reading" || (mode === "writing" && returnFocus === seaWrite)) {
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

  var numberWords = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"];

  function updateSeaTitle() {
    var count = floats.length;
    if (!lettersLoaded) {
      seaTitle.textContent = "Looking out to sea...";
    } else if (count === 0) {
      seaTitle.textContent = "The sea is quiet today";
    } else if (count === 1) {
      seaTitle.textContent = "One drift bottle is floating by — catch it";
    } else {
      seaTitle.textContent = (numberWords[count] || count) + " drift bottles are floating by — catch one";
    }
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
        placeBottle(bottle);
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

  function placeBottle(bottle) {
    var scale = scaleAt(bottle.y);
    var bob = reduceMotion ? 0 : 3 * scale * Math.sin(seaTime * 1.3 + bottle.phase);
    bottle.element.style.transform =
      "translate3d(" + bottle.x.toFixed(1) + "px," + (bottle.y + bob).toFixed(1) + "px,0)" +
      " rotate(" + bottle.angle.toFixed(2) + "deg) scale(" + scale.toFixed(3) + ")" +
      " translate(-50%," + (-bottleWaterline * 100) + "%)";
    var layer = Math.round(bottle.y);
    if (layer !== bottle.layer) {
      bottle.layer = layer;
      bottle.element.style.zIndex = String(layer);
    }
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
    var image = document.createElement("img");
    var position = spawnPosition(how);
    var bottle = {
      letter: letter,
      element: button,
      x: position.x,
      y: position.y,
      vx: 0,
      vy: 0,
      angle: randomBetween(-10, 10),
      phase: Math.random() * Math.PI * 2,
      layer: null
    };

    button.className = "drift-bottle" + (how === "front" ? " is-new" : "");
    button.type = "button";
    button.dataset.letterId = letter.id;
    button.setAttribute("aria-label", "Read an anonymous letter");
    image.src = "assets/bottle-float.svg";
    image.width = bottleArtWidth;
    image.height = bottleArtHeight;
    image.alt = "";
    button.appendChild(image);
    driftField.appendChild(button);

    var flow = currentAt(bottle.x, bottle.y, seaTime);
    bottle.vx = flow.u;
    bottle.vy = flow.v;
    floats.push(bottle);
    placeBottle(bottle);
    return button;
  }

  function stepDrift(delta) {
    var follow = Math.min(1, delta * 0.8);
    seaTime += delta;

    floats.forEach(function (bottle, index) {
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

      var lean = Math.max(-8, Math.min(8, bottle.vx * 0.25));
      var rock = 5 * Math.sin(seaTime * 0.9 + bottle.phase);
      bottle.angle += (lean + rock - bottle.angle) * Math.min(1, delta * 2);
    });

    floats.forEach(placeBottle);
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
    updateSeaTitle();
    return buttons;
  }

  function setSending(isSending) {
    sending = isSending;
    sendButton.disabled = isSending;
    sendButton.textContent = isSending ? "Sending..." : "Send letter";
  }

  function castIntoSea(letter) {
    var button = addLetters([letter], "front")[0];
    letterInput.value = "";
    formFeedback.textContent = "";
    openSea(button);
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
      createdAt: ""
    };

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
    updateSeaTitle();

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
  });

  writeBottle.addEventListener("click", openComposer);
  seaWrite.addEventListener("click", openComposer);
  seaLink.addEventListener("click", function () {
    openSea();
  });
  backButton.addEventListener("click", goBack);
  seaBack.addEventListener("click", goBack);
  driftField.addEventListener("click", function (event) {
    var button = event.target.closest("[data-letter-id]");
    if (button) {
      openLetter(button);
    }
  });
  letterForm.addEventListener("submit", submitLetter);
  letterInput.addEventListener("input", function () {
    formFeedback.textContent = "";
  });
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && mode !== "landing") {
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
