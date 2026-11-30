(function () {
  var storageKey = "anonymous-drift-bottles-v1";
  var firstLetter = "Hi friend, this is the first letter in the bottle for this project. Hope you like it. Nice to meet you stranger.";
  var stageWidth = 1280;
  var stageHeight = 832;
  var scene = document.getElementById("scene");
  var landingScreen = document.getElementById("landing-screen");
  var letterScreen = document.getElementById("letter-screen");
  var fallingField = document.getElementById("falling-field");
  var writeBottle = document.getElementById("write-bottle");
  var backButton = document.getElementById("back-button");
  var letterContent = document.getElementById("letter-content");
  var letterForm = document.getElementById("letter-form");
  var letterInput = document.getElementById("letter-input");
  var formFeedback = document.getElementById("form-feedback");
  var landingFeedback = document.getElementById("landing-feedback");
  var letters = [];
  var physics = [];
  var storageReady = true;
  var storageWarning = "";
  var returnFocus = writeBottle;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var rafRunning = false;
  var previousFrame = 0;
  var feedbackTimer = 0;

  function makeFirstLetter() {
    return {
      id: "first-letter",
      text: firstLetter,
      x: 606,
      size: 68,
      rotation: -8
    };
  }

  function setStorageUnavailable(error) {
    storageReady = false;
    storageWarning = "Saved letters are unavailable in this browser. New bottles will only remain until you close this page.";
    console.error("Could not access saved letters:", error);
  }

  function saveLetters() {
    if (!storageReady) {
      return false;
    }

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(letters));
      return true;
    } catch (error) {
      setStorageUnavailable(error);
      return false;
    }
  }

  function loadLetters() {
    var saved;
    try {
      saved = window.localStorage.getItem(storageKey);
    } catch (error) {
      setStorageUnavailable(error);
      letters = [makeFirstLetter()];
      return { initialFall: true };
    }

    if (saved === null) {
      letters = [makeFirstLetter()];
      saveLetters();
      return { initialFall: true };
    }

    var parsed;
    try {
      parsed = JSON.parse(saved);
    } catch (error) {
      setStorageUnavailable(error);
      letters = [makeFirstLetter()];
      return { initialFall: true };
    }

    if (!Array.isArray(parsed) || parsed.some(function (letter) {
      return !letter || typeof letter.id !== "string" || typeof letter.text !== "string";
    })) {
      setStorageUnavailable(new Error("Saved letter data has an invalid format."));
      letters = [makeFirstLetter()];
      return { initialFall: true };
    }

    if (parsed.length === 0) {
      letters = [makeFirstLetter()];
      saveLetters();
      return { initialFall: true };
    }

    letters = parsed;
    return { initialFall: false };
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

  function createBottleElement(letter, shouldFall, index) {
    var button = document.createElement("button");
    var image = document.createElement("img");
    var size = Number.isFinite(letter.size) ? letter.size : randomBetween(54, 76);
    var height = size * 143 / 85;
    var falling = shouldFall && !reduceMotion;
    var x = Number.isFinite(letter.x)
      ? letter.x
      : (stageWidth - size) * ((index + 1) / (letters.length + 1));
    var rotation = Number.isFinite(letter.rotation) ? letter.rotation : randomBetween(-22, 22);
    var y = falling ? -height - randomBetween(40, 240) : stageHeight - height;

    x = Math.max(0, Math.min(stageWidth - size, x));
    button.className = "falling-bottle";
    button.type = "button";
    button.dataset.letterId = letter.id;
    button.setAttribute("aria-label", "Read an anonymous letter");
    button.style.width = size + "px";

    image.src = "assets/bottle.svg";
    image.width = 85;
    image.height = 143;
    image.alt = "";
    button.appendChild(image);
    fallingField.appendChild(button);
    button.style.transform = "translate3d(" + x + "px, " + y + "px, 0) rotate(" + rotation + "deg)";

    if (falling) {
      var state = {
        element: button,
        letter: letter,
        x: x,
        y: y,
        width: size,
        height: height,
        vx: randomBetween(-170, 170),
        vy: 0,
        angle: rotation,
        angularVelocity: randomBetween(-55, 55)
      };
      physics.push(state);
      startPhysics();
    }

    return button;
  }

  function settleBottle(state) {
    state.letter.x = Math.round(state.x);
    state.letter.size = state.width;
    state.letter.rotation = Math.round(state.angle);
    saveLetters();
  }

  function updateBottle(state, delta) {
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

    state.element.style.transform =
      "translate3d(" + state.x + "px, " + state.y + "px, 0) rotate(" + state.angle + "deg)";

    return state.y >= floor && state.vy === 0 && state.vx === 0 && state.angularVelocity === 0;
  }

  function physicsFrame(timestamp) {
    if (physics.length === 0) {
      rafRunning = false;
      previousFrame = 0;
      return;
    }

    var delta = previousFrame === 0 ? 0 : Math.min((timestamp - previousFrame) / 1000, 0.05);
    previousFrame = timestamp;

    for (var index = physics.length - 1; index >= 0; index -= 1) {
      if (updateBottle(physics[index], delta)) {
        settleBottle(physics[index]);
        physics.splice(index, 1);
      }
    }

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

  function submitLetter(event) {
    event.preventDefault();
    var text = letterInput.value.trim();
    if (!text) {
      formFeedback.textContent = "Write something before sending your letter.";
      letterInput.focus();
      return;
    }

    var letter = {
      id: createId(),
      text: text,
      x: randomBetween(0, stageWidth - 68),
      size: randomBetween(54, 76),
      rotation: randomBetween(-22, 22)
    };
    letters.push(letter);
    var saved = saveLetters();
    var bottle = createBottleElement(letter, true, letters.length - 1);

    letterInput.value = "";
    formFeedback.textContent = "";
    returnToLanding(bottle);
    if (!saved) {
      showLandingMessage(storageWarning);
    }
  }

  var initialState = loadLetters();
  letters.forEach(function (letter, index) {
    createBottleElement(letter, initialState.initialFall, index);
  });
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

  if (storageWarning) {
    showLandingMessage(storageWarning);
  }
})();
