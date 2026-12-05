/* Mode jour / nuit — partagé par l'administration et l'espace employé. Choix mémorisé sur l'appareil. */
(function () {
  var KEY = "rh_theme", root = document.documentElement;
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function sys() { return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; }
  function cur() { return root.getAttribute("data-theme") || sys(); }
  var SUN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z"/></svg>';
  function paint() {
    var d = cur() === "dark";
    document.querySelectorAll("[data-theme-btn]").forEach(function (b) { b.innerHTML = d ? SUN : MOON; b.title = d ? "Passer en mode jour" : "Passer en mode nuit"; b.setAttribute("aria-label", b.title); });
    var m = document.querySelector("meta[name=theme-color]"); if (m) m.setAttribute("content", d ? "#202020" : "#0067c0");
  }
  function apply(t) { root.setAttribute("data-theme", t); try { localStorage.setItem(KEY, t); } catch (e) {} paint(); }
  var s = stored(); if (s) root.setAttribute("data-theme", s);
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-theme-btn]"); if (b) apply(cur() === "dark" ? "light" : "dark"); });
  document.addEventListener("DOMContentLoaded", paint);
  if (window.matchMedia) { var q = matchMedia("(prefers-color-scheme: dark)"); if (q.addEventListener) q.addEventListener("change", function () { if (!stored()) paint(); }); }
  window.RHTheme = { paint: paint };
})();
