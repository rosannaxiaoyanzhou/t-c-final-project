(function () {
  var scene = document.getElementById("scene");
  var stage = scene.querySelector(".stage");
  var bottle = document.getElementById("bottle");
  var textarea = document.getElementById("letter");
  var sendButton = document.getElementById("send-bottle");
  var waterScreen = document.getElementById("water-screen");
  var restartButton = document.getElementById("add-bottle");

  function fit() {
    var scale = Math.min(1, window.innerWidth / 1280, window.innerHeight / 832);
    stage.style.setProperty("--stage-scale", scale);
  }

  function updateSendButton() {
    sendButton.disabled = textarea.value.trim().length === 0;
  }

  function showWritingPage() {
    scene.classList.add("is-writing");
    textarea.focus({ preventScroll: true });
  }

  function sendBottle() {
    if (sendButton.disabled) return;

    scene.classList.remove("is-writing");
    scene.classList.add("is-sending");
    waterScreen.setAttribute("aria-hidden", "false");
  }

  function restart() {
    scene.classList.remove("is-writing", "is-sending");
    waterScreen.setAttribute("aria-hidden", "true");
    textarea.value = "";
    updateSendButton();
    bottle.focus({ preventScroll: true });
  }

  window.addEventListener("resize", fit);
  fit();

  bottle.addEventListener("click", showWritingPage);
  textarea.addEventListener("input", updateSendButton);
  sendButton.addEventListener("click", sendBottle);
  restartButton.addEventListener("click", restart);
})();
