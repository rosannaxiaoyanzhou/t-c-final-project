// Rubber stamps for the letters. Each stamp is drawn as an SVG with its own
// ink filter: the longer it is pressed, the thicker and blurrier the lines and
// the fewer gaps in the ink. Half a second gives a clean, crisp impression.
(function () {
  var svgNS = "http://www.w3.org/2000/svg";
  var filterCount = 0;

  // The ring is 100 units in radius around (0, 0). Icons sit inside radius 50.
  var kinds = {
    love: {
      label: "Made with love",
      top: "MADE",
      bottom: "WITH LOVE",
      icon:
        '<path d="M0 30C-12 21-36 6-34-12C-33-25-21-31-11-27C-5-25-2-20 0-15C2-20 5-25 11-27C21-31 33-25 34-12C36 6 12 21 0 30Z"/>'
    },
    voyage: {
      label: "Bon voyage",
      top: "BON",
      bottom: "VOYAGE",
      icon:
        // Hull, mast, two sails, a flag, and a wave under the ship.
        '<path d="M-38 10L38 10L27 26L-27 26Z"/>' +
        '<path d="M0 10L0-36"/>' +
        '<path d="M4-32L27 4L4 4Z"/>' +
        '<path d="M-4-24L-22 4L-4 4Z"/>' +
        '<path d="M0-36L11-32L0-28"/>' +
        '<path d="M-40 35C-34 30-27 30-20 35C-13 40-7 40 0 35C7 30 13 30 20 35C27 40 34 40 40 35"/>'
    },
    due: {
      label: "Long past due",
      top: "LONG",
      bottom: "PAST DUE",
      icon:
        // A clock face with hour marks, its hands at ten past ten.
        '<circle cx="0" cy="0" r="40"/>' +
        '<path d="M0.0 -34.0L0.0 -28.0"/><path d="M17.0 -29.4L15.2 -26.4"/><path d="M29.4 -17.0L26.4 -15.3"/><path d="M34.0 -0.0L28.0 -0.0"/><path d="M29.4 17.0L26.4 15.2"/><path d="M17.0 29.4L15.2 26.4"/><path d="M0.0 34.0L0.0 28.0"/><path d="M-17.0 29.4L-15.2 26.4"/><path d="M-29.4 17.0L-26.4 15.3"/><path d="M-34.0 0.0L-28.0 0.0"/><path d="M-29.4 -17.0L-26.4 -15.3"/><path d="M-17.0 -29.4L-15.3 -26.4"/>' +
        '<path d="M0 0L-15-9"/>' +
        '<path d="M0 0L13-20"/>' +
        '<circle cx="0" cy="0" r="2.5"/>'
    },
    sea: {
      label: "Ocean spirit",
      top: "OCEAN",
      bottom: "SPIRIT",
      icon:
        // An anchor: ring, stock, shank and curved arms with barbs.
        '<circle cx="0" cy="-34" r="6"/>' +
        '<path d="M-15-20L15-20"/>' +
        '<path d="M0-28L0 36"/>' +
        '<path d="M-30 12C-28 28-14 36 0 36C14 36 28 28 30 12"/>' +
        '<path d="M-37 18L-30 9L-22 17"/>' +
        '<path d="M37 18L30 9L22 17"/>'
    }
  };

  var order = ["love", "voyage", "due", "sea"];

  // A small five-pointed star centred on (x, y).
  function star(x, y, size) {
    var points = [];
    for (var i = 0; i < 10; i++) {
      var angle = -Math.PI / 2 + i * Math.PI / 5;
      var radius = i % 2 ? size * 0.42 : size;
      points.push((x + radius * Math.cos(angle)).toFixed(2) + "," + (y + radius * Math.sin(angle)).toFixed(2));
    }
    return '<polygon points="' + points.join(" ") + '"/>';
  }

  function stars() {
    var out = "";
    [-24, 0, 24].forEach(function (degrees) {
      var a = degrees * Math.PI / 180;
      out += star(-72 * Math.cos(a), 72 * Math.sin(a), 4.5);
      out += star(72 * Math.cos(a), 72 * Math.sin(a), 4.5);
    });
    return out;
  }

  // Wavy postmark lines that run out past the ring, lower right.
  function postmark() {
    var out = "";
    for (var i = 0; i < 3; i++) {
      var y = 96 + i * 11;
      out += '<path d="M54 ' + y + "C66 " + (y - 9) + " 78 " + (y - 9) + " 90 " + y +
        "S114 " + (y + 9) + " 126 " + y + '"/>';
    }
    return '<g transform="rotate(-28 90 100)">' + out + "</g>";
  }

  function artwork(kind, id) {
    var design = kinds[kind];
    return (
      '<defs>' +
        '<path id="' + id + '-top" d="M-63 0A63 63 0 0 1 63 0"/>' +
        '<path id="' + id + '-bottom" d="M-83 0A83 83 0 0 0 83 0"/>' +
      "</defs>" +
      '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle r="96" stroke-width="5"/>' +
        '<circle r="89" stroke-width="1.8"/>' +
        '<circle r="54" stroke-width="2.6"/>' +
        '<g stroke-width="4.2">' + design.icon + "</g>" +
        '<g stroke-width="3">' + postmark() + "</g>" +
      "</g>" +
      '<g fill="#000">' + stars() + "</g>" +
      '<text class="stamp__words" fill="#000" text-anchor="middle">' +
        '<textPath href="#' + id + '-top" startOffset="50%">' + design.top + "</textPath>" +
      "</text>" +
      '<text class="stamp__words" fill="#000" text-anchor="middle">' +
        '<textPath href="#' + id + '-bottom" startOffset="50%">' + design.bottom + "</textPath>" +
      "</text>"
    );
  }

  // The ink filter: spread (thickness), blur, and specks of missing ink.
  function inkFilter(id, seed) {
    return (
      '<filter id="' + id + '" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">' +
        '<feMorphology data-ink="spread" operator="dilate" radius="0" result="thick"/>' +
        '<feGaussianBlur data-ink="blur" in="thick" stdDeviation="0.4" result="soft"/>' +
        '<feTurbulence type="fractalNoise" baseFrequency="0.3" numOctaves="2" seed="' + seed + '" result="grain"/>' +
        '<feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="grainAlpha"/>' +
        '<feComponentTransfer data-ink="gaps" in="grainAlpha" result="gaps">' +
          '<feFuncA type="linear" slope="9" intercept="-5"/>' +
        "</feComponentTransfer>" +
        '<feComposite in="soft" in2="gaps" operator="out"/>' +
      "</filter>"
    );
  }

  // How the ink looks after pressing for `seconds`.
  function inkFor(seconds) {
    var t = Math.max(0.05, Math.min(4, seconds));
    var longer = Math.max(0, t - 0.5);
    // Where the noise is above `threshold`, the ink is missing.
    var threshold = 0.56 + 0.1 * Math.min(t, 2.2);
    return {
      spread: Math.min(4, longer * 1.3),
      blur: 0.4 + Math.min(4, longer * 1.3),
      gapSlope: 9,
      gapIntercept: -9 * threshold,
      opacity: Math.min(1, 0.4 + t * 1.25)
    };
  }

  function setInk(element, seconds) {
    var ink = inkFor(seconds);
    var svg = element.querySelector("svg");
    svg.querySelector('[data-ink="spread"]').setAttribute("radius", ink.spread.toFixed(2));
    svg.querySelector('[data-ink="blur"]').setAttribute("stdDeviation", ink.blur.toFixed(2));
    var gaps = svg.querySelector('[data-ink="gaps"] feFuncA');
    gaps.setAttribute("slope", ink.gapSlope);
    gaps.setAttribute("intercept", ink.gapIntercept.toFixed(3));
    element.style.opacity = ink.opacity.toFixed(3);
  }

  // A stamp impression: { kind, seconds, seed, rotation }.
  function make(options) {
    var kind = kinds[options.kind] ? options.kind : "love";
    var id = "stamp-" + (++filterCount);
    var element = document.createElement("span");
    element.className = "stamp";
    element.dataset.kind = kind;
    var svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "-104 -104 240 240");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = inkFilter(id + "-ink", options.seed || 1) +
      '<g filter="url(#' + id + '-ink)">' + artwork(kind, id) + "</g>";
    element.appendChild(svg);
    if (options.rotation) {
      element.style.setProperty("--stamp-rotation", options.rotation + "deg");
    }
    setInk(element, options.seconds === undefined ? 0.5 : options.seconds);
    return element;
  }

  window.LetterStamps = {
    kinds: kinds,
    order: order,
    make: make,
    setInk: setInk,
    // Where the ring's centre sits in the drawing, as a fraction of its size.
    centre: 104 / 240
  };
})();
