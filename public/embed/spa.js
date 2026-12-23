/*
 * Taventra Hub: spa booking on a business's own website.
 *   <div data-taventra-spa="page-name"></div>
 *   <script src="https://.../embed/spa.js" async></script>
 * Adds the booking screen to each box and keeps the frame as tall as its content. It reads
 * nothing from the page, sets no cookies and sends nothing anywhere.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  if (!script || !script.src) return;
  var hub = new URL(script.src).origin;
  var frames = [];

  function add(box) {
    var name = box.getAttribute("data-taventra-spa") || "";
    if (box.getAttribute("data-taventra-ready") || !/^[a-z0-9][a-z0-9-]*$/.test(name)) return;
    box.setAttribute("data-taventra-ready", "1");
    var frame = document.createElement("iframe");
    frame.src = hub + "/embed/spa/" + name + "?site=" + encodeURIComponent(window.location.origin);
    frame.title = "Spa booking";
    frame.allow = "clipboard-write";
    frame.style.width = "100%";
    frame.style.height = "700px";
    frame.style.border = "0";
    frames.push(frame);
    box.appendChild(frame);
  }

  function start() {
    var boxes = document.querySelectorAll("[data-taventra-spa]");
    for (var i = 0; i < boxes.length; i++) add(boxes[i]);
  }

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (event.origin !== hub || !data || data.type !== "taventra-spa-height") return;
    if (typeof data.height !== "number" || !isFinite(data.height)) return;
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow === event.source) {
        frames[i].style.height = Math.min(5000, Math.max(200, Math.ceil(data.height))) + "px";
      }
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
