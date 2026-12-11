/* ==========================================================================
   GOLSZ — Global Script
   Handles: mobile nav, active link state, scroll reveal, hero region,
   marketing-page prices.

   THERE IS NO FORM HANDLING HERE ANY MORE.
   initForms()/validateForm()/showSuccess() were removed on 2026-09-07 along
   with contact.html's "Join the waitlist" form. They intercepted submission,
   validated, and showed "You're on the list." while sending the data
   nowhere — a fake success state on the only form the marketing site had.
   The form was deleted rather than wired to a provider, because GOLSZ is
   open for signups now and the real call to action is "Start free".
   If a real form is ever added, give it a genuine backend before it ships;
   do not restore a client-only success message.
   ========================================================================== */

(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    initFooterYear();
    initMobileNav();
    initActiveNav();
    initScrollReveal();
    initAnchorLanding();
    initRegion();
  });

  // ANCHORS LAND ON THEIR SECTION. On a phone, sections below the first view
  // carry .cv-auto (css/styles.css): until drawn, each counts as its stand-in
  // height, measured at 390px, so a jump worked out from those heights lands
  // off by whatever they miss at this width (with 900px stand-ins, nav clicks
  // landed 840-990px off). Before any jump to an anchor (a hash on arrival, or
  // a click on a link to an #id on this page) .cv-drawn draws every section
  // once; their real heights then stay, so the page lays out as without it.
  function initAnchorLanding() {
    var root = document.documentElement;
    if (!document.querySelector(".cv-auto")) return;
    if (location.hash) root.classList.add("cv-drawn");
    document.addEventListener("click", function (e) {
      var link = e.target.closest ? e.target.closest("a[href*='#']") : null;
      if (link && link.hash && link.pathname === location.pathname) root.classList.add("cv-drawn");
    });
  }

  // ONE GEO CALL, TWO CONSUMERS, AND NEITHER ONE GATES THE OTHER.
  //
  // The fetch used to live inside initHeroRegion(), after `if (!hero) return;`.
  // index.html has no [data-hero-region] element — only about.html does — so on
  // the landing page that function returned before the fetch, applyCurrency()
  // never ran, and EVERY VISITOR ON EARTH read the hard-coded euro figures in
  // the HTML. One click later the app resolved their real currency, so a
  // Canadian was quoted EUR 6 on the pricing table and CA$9 at signup.
  //
  // Nothing caught it because the currency table itself was correct and
  // tests/test_pricing.cjs diffs it against the catalog — it verified the
  // numbers were right without ever asking whether they reached a page.
  //
  // Prices are the reason this runs; the hero photograph is the optional part,
  // so the hero is now what hangs off the fetch rather than the other way
  // round.
  //
  // The call is a serverless cold start, so it only runs on a page that has a
  // consumer for the answer (a price, a currency label or the hero); privacy,
  // terms, contact and 404 make no request at all.
  function initRegion() {
    if (!document.querySelector("[data-gz-price], [data-gz-currency-label], [data-gz-currency-short], [data-hero-region]")) return;
    fetch("/api/geo")
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        var region = data && data.region;
        applyCurrency(region);
        applyHeroImage(region);
      })
      .catch(function () { /* static EUR stands, gradient fallback stays */ });
  }

  // Swaps the homepage hero's background photo based on the visitor's
  // region (Canada / US / Europe / default), resolved server-side via
  // /api/geo.js so no client-side geo lookup or third-party service is
  // involved. No-op on any page without a [data-hero-region] hero. The
  // CSS gradient fallback already on .hero-mega covers the time between
  // page load and this resolving (or if it fails/no image exists yet for
  // that region), so the hero never shows a broken background.
  function applyHeroImage(region) {
    var hero = document.querySelector("[data-hero-region]");
    if (!hero) return;

    var IMAGE_BY_REGION = {
      ca: "assets/hero-ca.jpg",
      us: "assets/hero-us.jpg",
      eu: "assets/hero-eu.jpg",
    };

    var path = IMAGE_BY_REGION[region];
    if (!path) return;
    var img = new Image();
    img.onload = function () {
      hero.style.backgroundImage = "linear-gradient(100deg, rgba(9,12,10,0.94) 0%, rgba(9,12,10,0.72) 42%, rgba(9,12,10,0.25) 68%, rgba(9,12,10,0.55) 100%), linear-gradient(0deg, rgba(9,12,10,0.9) 0%, transparent 22%), url(" + path + ")";
    };
    // Only swap once the image is actually decoded/loaded — never point
    // background-image at a path that doesn't exist yet, which would just
    // leave the CSS fallback gradients showing anyway, but silently,
    // instead of erroring loudly during development.
    img.src = path;
  }

  // PRICES ON THE MARKETING PAGE
  //
  // The number and the currency WORD come from the same row, deliberately.
  // This page shipped "All prices in CAD" underneath euro figures for weeks
  // — a specific, confident, false claim about money that nothing caught,
  // because the label and the amounts were two independent pieces of text.
  // Reading both from one object is what makes that class of bug impossible
  // rather than merely fixed.
  //
  // Mirrors PLAN_PRICES in golsz-app.html and PLAN_CATALOG in
  // api/_plan-catalog.js; tests/test_pricing.cjs diffs all three.
  var CURRENCIES = {
    eur: { symbol: "\u20AC", label: "euro (EUR)", short: "EUR", free: 0, starter: 6, pro: 15, elite: 30 },
    cad: { symbol: "CA$", label: "Canadian dollars (CAD)", short: "CAD", free: 0, starter: 9, pro: 23, elite: 45 },
    usd: { symbol: "US$", label: "US dollars (USD)", short: "USD", free: 0, starter: 7, pro: 16, elite: 32 }
  };
  var REGION_CURRENCY = { ca: "cad", us: "usd", eu: "eur" };

  function applyCurrency(region) {
    // Rest of world gets USD. The static HTML ships EUR, so a visitor with
    // JavaScript off, or a geo call that fails, still reads a coherent page
    // rather than a blank price.
    var row = CURRENCIES[REGION_CURRENCY[region] || "usd"];
    if (!row) return;
    document.querySelectorAll("[data-gz-price]").forEach(function (el) {
      var plan = el.getAttribute("data-gz-price");
      if (!(plan in row)) return;
      var per = el.querySelector("small");
      el.textContent = row.symbol + row[plan];
      if (per) el.appendChild(per);          // keep the "/mo" that was there
    });
    document.querySelectorAll("[data-gz-currency-label]").forEach(function (el) { el.textContent = row.label; });
    document.querySelectorAll("[data-gz-currency-short]").forEach(function (el) { el.textContent = row.short; });
  }

  function initFooterYear() {
    var yearEls = document.querySelectorAll("[data-year]");
    var year = new Date().getFullYear();
    yearEls.forEach(function (el) {
      el.textContent = year;
    });
  }

  function initMobileNav() {
    var toggle = document.querySelector(".nav-toggle");
    var panel = document.querySelector(".mobile-panel");
    if (!toggle || !panel) return;

    toggle.addEventListener("click", function () {
      var isOpen = panel.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(isOpen));
    });

    panel.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        panel.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  function initActiveNav() {
    var path = window.location.pathname.split("/").pop() || "index.html";
    document.querySelectorAll(".nav-link[data-page]").forEach(function (link) {
      if (link.getAttribute("data-page") === path) {
        link.classList.add("is-active");
        link.setAttribute("aria-current", "page");
      }
    });
  }

  function initScrollReveal() {
    var items = document.querySelectorAll(".reveal");
    if (!items.length) return;

    if (!("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }

    // AN ELEMENT TALLER THAN ABOUT 8 SCREENS CAN NEVER BE 12% VISIBLE, so a
    // 0.12 threshold alone never fires for it and it stays at opacity 0 for
    // good. That is exactly what happened to the terms and privacy bodies:
    // terms.html rendered as a header over an empty page on every screen size
    // (privacy.html on phones), on the one page signup links to for consent.
    // The 0 threshold catches first contact; tall elements reveal on it,
    // everything else still waits for 12%.
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var tall = entry.rootBounds && entry.boundingClientRect.height > entry.rootBounds.height;
          if (tall || entry.intersectionRatio >= 0.12) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: [0, 0.12], rootMargin: "0px 0px -40px 0px" }
    );

    items.forEach(function (el) { observer.observe(el); });
  }

})();
