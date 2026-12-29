// Small progressive enhancements. Every page works without this file.
(function () {
  "use strict";

  // ---- Mobile navigation --------------------------------------------------
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");

  function setNav(open) {
    if (!toggle || !nav) return;
    toggle.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  }

  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      setNav(toggle.getAttribute("aria-expanded") !== "true");
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) setNav(false);
    });
    window.matchMedia("(min-width: 821px)").addEventListener("change", function (e) {
      if (e.matches) setNav(false);
    });
  }

  // ---- Close open menus on outside click / Escape ---------------------------
  document.addEventListener("click", function (e) {
    document.querySelectorAll("details.lang-menu[open]").forEach(function (d) {
      if (!d.contains(e.target)) d.removeAttribute("open");
    });
    if (toggle && nav && toggle.getAttribute("aria-expanded") === "true" &&
        !nav.contains(e.target) && !toggle.contains(e.target)) {
      setNav(false);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    document.querySelectorAll("details.lang-menu[open]").forEach(function (d) {
      d.removeAttribute("open");
      d.querySelector("summary").focus();
    });
    if (toggle && toggle.getAttribute("aria-expanded") === "true") {
      setNav(false);
      toggle.focus();
    }
  });

  // Collapse the mobile table of contents after picking a section.
  document.querySelectorAll(".toc-mobile a").forEach(function (a) {
    a.addEventListener("click", function () {
      a.closest("details").removeAttribute("open");
    });
  });

  // ---- Highlight the current section in the desktop table of contents ------
  var tocLinks = document.querySelectorAll(".toc-desktop a");
  if (tocLinks.length && "IntersectionObserver" in window) {
    var byId = {};
    tocLinks.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var headings = Array.prototype.map.call(tocLinks, function (a) {
      return document.getElementById(a.getAttribute("href").slice(1));
    }).filter(Boolean);
    var current = null;
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) current = entry.target.id;
      });
      tocLinks.forEach(function (a) { a.classList.remove("is-active"); });
      if (current && byId[current]) byId[current].classList.add("is-active");
    }, { rootMargin: "-80px 0px -70% 0px" });
    headings.forEach(function (h) { observer.observe(h); });
  }

  // ---- Toast ----------------------------------------------------------------
  var toastEl = document.querySelector(".toast");
  var toastTimer;
  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy") ? resolve() : reject(); } catch (err) { reject(err); }
      document.body.removeChild(ta);
    });
  }

  // ---- Share buttons on the apps page --------------------------------------
  document.querySelectorAll("[data-share]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var url = location.origin + location.pathname + "#" + btn.dataset.share;
      var title = btn.dataset.shareTitle;
      if (navigator.share) {
        navigator.share({ title: title, text: "Check out " + title, url: url }).catch(function () {});
      } else {
        copyText(url).then(function () { toast("Link copied"); }, function () { prompt("Copy this link:", url); });
      }
    });
  });

  // ---- Screenshot viewer --------------------------------------------------
  var lb = document.querySelector("dialog.lightbox");
  if (lb && typeof lb.showModal === "function") {
    var lbImg = lb.querySelector("img"), group = [], idx = 0;
    var prev = lb.querySelector(".lb-prev"), next = lb.querySelector(".lb-next");
    function show(i) {
      idx = (i + group.length) % group.length;
      lbImg.src = group[idx].dataset.full;
      lbImg.alt = group[idx].querySelector("img").alt;
      prev.hidden = next.hidden = group.length < 2;
    }
    document.querySelectorAll(".shots").forEach(function (g) {
      var links = Array.prototype.slice.call(g.querySelectorAll(".shot"));
      links.forEach(function (a, i) {
        a.addEventListener("click", function (e) {
          e.preventDefault();
          group = links; show(i); lb.showModal();
        });
      });
    });
    prev.addEventListener("click", function () { show(idx - 1); });
    next.addEventListener("click", function () { show(idx + 1); });
    lb.querySelector(".lb-close").addEventListener("click", function () { lb.close(); });
    lb.addEventListener("click", function (e) { if (e.target === lb) lb.close(); });
    lb.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") show(idx - 1);
      if (e.key === "ArrowRight") show(idx + 1);
    });
  }

  // ---- Email address -------------------------------------------------------
  // The address is written as "support [at] brainservice.ca" in the HTML so
  // simple scrapers can't harvest it. These buttons assemble it in the browser.
  document.querySelectorAll("[data-mailto]").forEach(function (a) {
    a.href = "mailto:" + a.dataset.user + "@" + a.dataset.domain;
    a.hidden = false;
  });
  document.querySelectorAll("[data-copy-email]").forEach(function (btn) {
    btn.hidden = false;
    btn.addEventListener("click", function () {
      copyText(btn.dataset.user + "@" + btn.dataset.domain).then(
        function () { toast("Email address copied"); },
        function () { toast("Couldn't copy, please select the address instead"); }
      );
    });
  });
})();
