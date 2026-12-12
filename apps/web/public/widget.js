/*
 * Get A Lawyer booking button.
 * <script src="https://…/widget.js" data-firm="your-firm" async></script>
 * Adds a "Book online" button where the script tag sits. It opens the firm's own booking
 * page in a new tab, so nothing about the visitor or the page is read or sent.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var firm = script.getAttribute("data-firm") || "";
  if (!/^[a-z0-9-]+$/.test(firm)) return;

  var link = document.createElement("a");
  link.href = new URL("/f/" + firm + "/book", script.src).href;
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = script.getAttribute("data-label") || "Book online";
  link.style.cssText =
    "display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:10px;" +
    "background:#0f5257;color:#fff;font:600 16px/1 system-ui,sans-serif;text-decoration:none";
  script.parentNode.insertBefore(link, script);
})();
