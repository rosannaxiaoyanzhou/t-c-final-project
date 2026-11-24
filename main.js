(function () {
  var scene = document.getElementById("scene");
  var stage = scene.querySelector(".stage");
  var bottle = document.getElementById("bottle");
  var figmaLetter = document.getElementById("rolled-letter");
  var layer = document.getElementById("unroll");
  var paper = scene.querySelector(".paper");
  var textarea = document.getElementById("letter");

  // Scale the 1280 × 832 design canvas down to fit smaller windows.
  function fit() {
    var scale = Math.min(1, window.innerWidth / 1280, window.innerHeight / 832);
    stage.style.setProperty("--stage-scale", scale);
  }
  window.addEventListener("resize", fit);
  fit();

  // ---------- Geometry (design px) ----------
  // Opened bottle: button top-left, pivot, and tilt (see style.css).
  var BOTTLE_POS = { x: 344.64, y: 216.74 };
  var PIVOT = { x: 29.5, y: 36.65 };
  var TILT = 28.41;
  // Figma letter drawing: its centre inside the bottle button.
  var LETTER_CENTER = { x: 26.89, y: 72.0 };
  var LETTER_BASE_SCALE = 0.6925;
  // Paper box (Figma "MacBook Air - 2").
  var PAPER = { x: 418, y: 251, w: 444.15, h: 329 };

  // The letter is untied and unrolled at its original size (as drawn on the
  // home page). Raise this to make that part of the animation bigger.
  var LETTER_SCALE = 1;
  var S = LETTER_SCALE;
  var L = 62 * S;                          // roll length = width of the opened letter
  var H = L * (PAPER.h / PAPER.w);         // height of the opened letter
  var R0 = 11 * S;                         // radius of the tied roll
  var RMIN = 1.8 * S;                      // the little curl left at the bottom edge
  var CX = PAPER.x + PAPER.w / 2;          // everything happens over the paper's centre
  var TOP = PAPER.y + PAPER.h / 2 - H / 2; // the letter's top edge (point 1)
  var LEFT = CX - L / 2;
  var RIGHT = CX + L / 2;
  var LINE_SMALL = 1.5;                    // ≈ the Figma letter's line weight
  var LINE_PAPER = 2.5;                    // ≈ the paper drawing's line weight

  // ---------- Timeline (seconds, at the default 1.6s bottle duration) ----------
  var T = {
    bottle: 1.6,       // 0 – 1.6   bottle moves + cap opens; letter slides out of the neck
    arrive: 2.4,       // 1.6 – 2.4 letter flies to the middle, lying horizontal
    swap: 2.65,        //           Figma drawing → drawn copy we can animate
    untieStart: 2.75,  // 2.75 – 3.75 one end of the string is pulled, bow comes undone,
    untieEnd: 3.75,    //             string slides off the end of the roll
    unrollStart: 3.85, // 3.85 – 5.45 paper unrolls top → bottom
    unrollEnd: 5.45,
    growStart: 5.7,    // 5.7 – 6.5 the opened letter grows to the paper's size
    growEnd: 6.5,
    fadeStart: 6.5,    // 6.5 – 6.8 crossfade to the Figma paper drawing
    end: 6.8
  };
  var EASE = "cubic-bezier(0.65, 0, 0.35, 1)";

  // ---------- Small maths helpers ----------
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function progress(t, a, b) { return clamp01((t - a) / (b - a)); }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function f(n) { return Math.round(n * 100) / 100; }

  // A slightly wobbly hand-drawn line from (x1,y1) to (x2,y2), as "L" segments.
  var wobble = 0.35;
  function wob(x1, y1, x2, y2, seed) {
    var dx = x2 - x1, dy = y2 - y1;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len, ny = dx / len;
    var n = Math.max(2, Math.round(len / 10));
    var out = "";
    for (var i = 1; i <= n; i++) {
      var p = i / n;
      var o = wobble * Math.sin(p * Math.PI) * Math.sin(seed + p * 7.3);
      out += " L" + f(x1 + dx * p + nx * o) + " " + f(y1 + dy * p + ny * o);
    }
    return out;
  }

  // ---------- Drawing layer ----------
  var NS = "http://www.w3.org/2000/svg";
  function make(fill) {
    var p = document.createElementNS(NS, "path");
    p.setAttribute("fill", fill);
    layer.appendChild(p);
    return p;
  }
  var sheet = make("#fff");     // the flat, already-unrolled part
  var rollBody = make("#fff");  // the cylinder still rolled up
  var rollFace = make("#fff");  // its left end (point 2 side)
  var spiral = make("none");    // the paper's spiral seen at that end
  var band = make("none");      // string around the roll
  var loopA = make("none");     // bow loops
  var loopB = make("none");
  var tailA = make("none");     // string ends
  var tailB = make("none");     // ← the end that gets pulled
  var stringParts = [band, loopA, loopB, tailA, tailB];

  function setLine(w) {
    [sheet, rollBody, rollFace, spiral].forEach(function (p) { p.setAttribute("stroke-width", w); });
    stringParts.forEach(function (p) { p.setAttribute("stroke-width", w * 0.8); });
  }

  // A bow loop leaving the knot (kx, ky): dx sets its side, h its height, s its size (0–1).
  function loop(kx, ky, dx, h, s) {
    if (s <= 0.02) return "";
    dx *= s; h *= s;
    return "M" + f(kx) + " " + f(ky) +
      " C" + f(kx + dx * 0.1) + " " + f(ky - h) + " " + f(kx + dx * 1.1) + " " + f(ky - h * 1.2) + " " + f(kx + dx) + " " + f(ky - h * 0.45) +
      " C" + f(kx + dx * 0.95) + " " + f(ky - h * 0.1) + " " + f(kx + dx * 0.4) + " " + f(ky) + " " + f(kx) + " " + f(ky);
  }

  // Draw the letter.
  //   top      y of the top edge (point 1), fixed while it unrolls
  //   cy, r    centre and radius of the part still rolled up (point 2 at its end)
  //   left/right  x of the letter's sides
  //   turn     how far the roll has turned (radians), for the spiral
  //   rolledFrac  share of the paper still on the roll (0–1), for the spiral
  //   untie    0 = tied, 1 = string gone; null hides the string
  function draw(s) {
    var left = s.left, right = s.right, top = s.top, cy = s.cy, r = s.r;

    // Flat part: from the top edge down to where the roll sits.
    if (cy - top > 0.5) {
      sheet.setAttribute("d",
        "M" + f(left) + " " + f(top) + wob(left, top, right, top, 1) +
        wob(right, top, right, cy, 2) + " L" + f(left) + " " + f(cy) +
        wob(left, cy, left, top, 3) + " Z");
    } else {
      sheet.setAttribute("d", "");
    }

    // The roll: a cylinder lying along the bottom of the flat part.
    if (r > 0.3) {
      var ex = r * 0.4; // how much of the end faces we see
      rollBody.setAttribute("d",
        "M" + f(left) + " " + f(cy - r) + wob(left, cy - r, right, cy - r, 4) +
        " A" + f(ex) + " " + f(r) + " 0 0 1 " + f(right) + " " + f(cy + r) +
        wob(right, cy + r, left, cy + r, 5) + " Z");
      rollFace.setAttribute("d",
        "M" + f(left) + " " + f(cy - r) +
        " A" + f(ex) + " " + f(r) + " 0 1 0 " + f(left) + " " + f(cy + r) +
        " A" + f(ex) + " " + f(r) + " 0 1 0 " + f(left) + " " + f(cy - r) + " Z");
      // Spiral of paper inside the end face; fewer turns as it unrolls.
      var turns = 0.6 + 1.6 * s.rolledFrac;
      var steps = 60, d = "";
      for (var i = 0; i <= steps; i++) {
        var p = i / steps;
        var a = s.turn - p * turns * 2 * Math.PI - Math.PI / 2;
        var rho = 0.92 - 0.75 * p;
        d += (i ? " L" : "M") + f(left + ex * rho * Math.cos(a)) + " " + f(cy + r * rho * Math.sin(a));
      }
      spiral.setAttribute("d", r > 1 ? d : "");
    } else {
      rollBody.setAttribute("d", "");
      rollFace.setAttribute("d", "");
      spiral.setAttribute("d", "");
    }

    // String, tied around the roll a little left of centre.
    if (s.untie === null || s.untie >= 1) {
      stringParts.forEach(function (p) { p.setAttribute("d", ""); });
    } else {
      var u = s.untie;
      var slide = smooth(progress(u, 0.55, 1)) * (right - left) * 0.75; // slides off the right end
      var alpha = 1 - smooth(progress(u, 0.7, 1));
      var xs = left + L * 0.55 + slide;
      var kx = xs, ky = cy - r;                         // knot on top of the roll
      // Band: an almost straight line down the front of the roll.
      band.setAttribute("d", "M" + f(kx) + " " + f(ky) + " Q" + f(xs + 0.6 * S) + " " + f(cy) + " " + f(xs) + " " + f(cy + r));
      // A small, upright bow: two matching loops above the knot.
      loopA.setAttribute("d", loop(kx, ky, -4.5 * S, 5.5 * S, 1 - smooth(progress(u, 0.25, 0.55))));
      loopB.setAttribute("d", loop(kx, ky, 4.5 * S, 5.5 * S, 1 - smooth(progress(u, 0, 0.4))));
      // Two short tails splaying down from the knot.
      tailA.setAttribute("d", "M" + f(kx) + " " + f(ky) + " Q" + f(kx - 1.2 * S) + " " + f(ky + 2.5 * S) + " " + f(kx - 2.8 * S) + " " + f(ky + 5.5 * S));
      // The pulled end: drawn out to the upper right, getting longer and straighter.
      var pull = easeInOut(progress(u, 0, 0.45));
      var endX = kx + lerp(2.8 * S, 30 * S, pull), endY = lerp(ky + 5.5 * S, ky - 12 * S, pull);
      var midX = lerp(kx + 1.2 * S, (kx + endX) / 2, pull), midY = lerp(ky + 2.5 * S, (ky + endY) / 2, pull);
      tailB.setAttribute("d", "M" + f(kx) + " " + f(ky) + " Q" + f(midX) + " " + f(midY) + " " + f(endX) + " " + f(endY));
      stringParts.forEach(function (p) { p.setAttribute("opacity", alpha); });
    }
  }

  // State of the letter at timeline time t (seconds), from arrival to the end.
  function stateAt(t) {
    var st = {
      left: LEFT, right: RIGHT, top: TOP, cy: TOP, r: R0,
      turn: 0, rolledFrac: 1, untie: progress(t, T.untieStart, T.untieEnd)
    };
    if (t <= T.untieEnd) return st;

    st.untie = null;
    // Unroll: the top edge stays put while the roll travels down. The paper
    // coming off the roll shrinks it (area of a cross-section ∝ paper left),
    // and the roll turns as it moves (rolling without slipping).
    var u = easeInOut(progress(t, T.unrollStart, T.unrollEnd));
    var unrolled = u * H;
    var left = 1 - u;
    st.rolledFrac = left;
    st.r = Math.sqrt(RMIN * RMIN + (R0 * R0 - RMIN * RMIN) * left);
    st.cy = TOP + unrolled;
    st.turn = unrolled / ((R0 + st.r) / 2);

    // Grow: the opened letter scales up to the paper box; the curl flattens.
    var g = easeInOut(progress(t, T.growStart, T.growEnd));
    if (g > 0) {
      st.left = lerp(LEFT, PAPER.x, g);
      st.right = lerp(RIGHT, PAPER.x + PAPER.w, g);
      st.top = lerp(TOP, PAPER.y, g);
      st.cy = lerp(TOP + H, PAPER.y + PAPER.h, g);
      st.r = RMIN * (1 - g);
    }
    return st;
  }

  // ---------- Bottle → letter in the middle (Figma drawing) ----------
  // The letter lives inside the (rotated) bottle, so to place it on the page
  // after the bottle has landed we undo the bottle's tilt around its pivot.
  function onPage(cx, cy, rotate, s) {
    var a = (-TILT * Math.PI) / 180;
    var dx = cx - BOTTLE_POS.x - PIVOT.x;
    var dy = cy - BOTTLE_POS.y - PIVOT.y;
    var lx = PIVOT.x + dx * Math.cos(a) - dy * Math.sin(a);
    var ly = PIVOT.y + dx * Math.sin(a) + dy * Math.cos(a);
    return inBottle(lx - LETTER_CENTER.x, ly - LETTER_CENTER.y, rotate - TILT, s);
  }

  function inBottle(tx, ty, rotate, s) {
    return "translate(" + tx + "px," + ty + "px) rotate(" + rotate + "deg) scale(" + s + ")";
  }

  function finish() {
    layer.style.opacity = "0";
    figmaLetter.style.opacity = "0";
    paper.style.opacity = "1";
    textarea.focus({ preventScroll: true });
  }

  function openBottle() {
    if (scene.classList.contains("is-open")) return;
    scene.classList.add("is-open");
    bottle.setAttribute("aria-label", "Opened bottle");
    bottle.tabIndex = -1;

    var bottleSecs = parseFloat(getComputedStyle(stage).getPropertyValue("--open-duration")) || 0;
    if (!bottleSecs || !figmaLetter.animate) return finish();

    var k = (bottleSecs / T.bottle) * 1000; // ms per timeline second

    // Figma letter: out of the neck as the cap lifts, then to the middle of the
    // paper, turned to lie horizontal with its curled end on the left.
    // -98° = the drawing's own -8° lean plus a quarter turn.
    figmaLetter.animate(
      [
        { offset: 0, transform: inBottle(0, 0, 0, LETTER_BASE_SCALE), opacity: 1, easing: EASE },
        { offset: 0.32 / T.swap, transform: inBottle(0, 0, 0, LETTER_BASE_SCALE), opacity: 1, easing: EASE },
        { offset: T.bottle / T.swap, transform: inBottle(8, -62, 0, LETTER_BASE_SCALE * 0.85), opacity: 1, easing: EASE },
        { offset: T.arrive / T.swap, transform: onPage(CX, TOP, -98, S), opacity: 1 },
        { offset: 1, transform: onPage(CX, TOP, -98, S), opacity: 0 }
      ],
      { duration: T.swap * k, fill: "forwards" }
    );

    // Drawn letter, rendered each frame from the timeline.
    layer.style.opacity = "0";
    var start = performance.now();
    function frame() {
      var t = (performance.now() - start) / k;
      if (t >= T.arrive) {
        var st = stateAt(t);
        var g = progress(t, T.growStart, T.growEnd);
        wobble = lerp(0.35, 1.1, g);
        setLine(lerp(LINE_SMALL, LINE_PAPER, easeInOut(g)));
        draw(st);
        layer.style.opacity = smooth(progress(t, T.arrive, T.swap)) * (1 - smooth(progress(t, T.fadeStart, T.end)));
        paper.style.opacity = smooth(progress(t, T.fadeStart, T.end));
      }
      if (t < T.end) requestAnimationFrame(frame);
      else finish();
    }
    requestAnimationFrame(frame);
  }

  bottle.addEventListener("click", openBottle);

  // Capitals only: store what's typed in uppercase too, not just display it.
  textarea.addEventListener("input", function () {
    var upper = textarea.value.toUpperCase();
    if (upper === textarea.value) return;
    var a = textarea.selectionStart, b = textarea.selectionEnd;
    textarea.value = upper;
    textarea.setSelectionRange(a, b);
  });
})();
