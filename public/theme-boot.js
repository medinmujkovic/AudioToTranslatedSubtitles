// Sets the saved look and mode before the app starts, so the page does not flash in the wrong colours.
(function () {
  try {
    var d = document.documentElement, look = localStorage.getItem("ss30_look") || "a", mode = localStorage.getItem("ss30_mode") || "dark";
    if (mode === "auto") mode = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    d.dataset.look = look; d.dataset.mode = mode;
  } catch (e) { /* defaults stay */ }
})();
