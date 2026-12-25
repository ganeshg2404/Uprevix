
// ========================================
// UPREVIX - MAIN JAVASCRIPT
// ========================================

document.addEventListener("DOMContentLoaded", () => {

    // ========================================
    // 1. INITIALIZE LUCIDE ICONS
    // ========================================

    if (window.lucide) {
        lucide.createIcons();
    }

    // ========================================
    // 2. MOBILE NAVIGATION
    // ========================================

    const menuToggle = document.getElementById("menuToggle");
    const navLinks = document.getElementById("navLinks");

    function closeMenu() {

        if (!menuToggle || !navLinks) return;

        navLinks.classList.remove("show");

        menuToggle.setAttribute("aria-expanded", "false");
        menuToggle.setAttribute("aria-label", "Open navigation");

        menuToggle.innerHTML = '<i data-lucide="menu"></i>';

        if (window.lucide) {
            lucide.createIcons();
        }
    }

    if (menuToggle && navLinks) {

        menuToggle.addEventListener("click", () => {

            const isOpen = navLinks.classList.toggle("show");

            menuToggle.setAttribute(
                "aria-expanded",
                String(isOpen)
            );

            menuToggle.setAttribute(
                "aria-label",
                isOpen ? "Close navigation" : "Open navigation"
            );

            menuToggle.innerHTML = isOpen
                ? '<i data-lucide="x"></i>'
                : '<i data-lucide="menu"></i>';

            if (window.lucide) {
                lucide.createIcons();
            }

        });

        // Close menu after selecting a link

        navLinks.querySelectorAll("a").forEach(link => {

            link.addEventListener("click", closeMenu);

        });

        // Close menu when clicking outside

        document.addEventListener("click", event => {

            if (
                !navLinks.contains(event.target) &&
                !menuToggle.contains(event.target)
            ) {
                if (navLinks.classList.contains("show")) {
                    closeMenu();
                }
            }

        });

        // Close menu using Escape

        document.addEventListener("keydown", event => {

            if (
                event.key === "Escape" &&
                navLinks.classList.contains("show")
            ) {
                closeMenu();
                menuToggle.focus();
            }

        });

        // Reset mobile menu on desktop

        window.addEventListener("resize", () => {

            if (window.innerWidth > 800 &&
                navLinks.classList.contains("show")) {
                closeMenu();
            }

        });

    }

    // ========================================
    // 3. ACTIVE NAVIGATION LINK
    // ========================================

    const currentPage =
        window.location.pathname.split("/").pop()
        || "index.html";

    document.querySelectorAll(".nav-links a").forEach(link => {

        const linkPage = new URL(
            link.href,
            window.location.href
        ).pathname.split("/").pop();

        const isActive = linkPage === currentPage;

        link.classList.toggle("active", isActive);

        if (isActive) {
            link.setAttribute("aria-current", "page");
        } else {
            link.removeAttribute("aria-current");
        }

    });

    // ========================================
    // 4. NAVBAR SCROLL EFFECT
    // ========================================

    const header = document.querySelector(".header");

    function updateNavbar() {

        if (!header) return;

        if (window.scrollY > 30) {

            header.style.background =
                "rgba(11, 16, 25, 0.98)";

            header.style.boxShadow =
                "0 5px 25px rgba(0, 0, 0, 0.20)";

        } else {

            header.style.background =
                "rgba(11, 16, 25, 0.96)";

            header.style.boxShadow = "none";

        }

    }

    window.addEventListener(
        "scroll",
        updateNavbar,
        { passive: true }
    );

    updateNavbar();

    // ========================================
    // 5. SMOOTH INTERNAL SCROLLING
    // ========================================

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    );

    document.querySelectorAll('a[href^="#"]').forEach(link => {

        link.addEventListener("click", event => {

            const targetId = link.getAttribute("href");

            if (!targetId || targetId === "#") return;

            const target = document.getElementById(
                targetId.substring(1)
            );

            if (!target) return;

            event.preventDefault();

            target.scrollIntoView({
                behavior: reducedMotion.matches
                    ? "instant"
                    : "smooth",
                block: "start"
            });

        });

    });

    // ========================================
    // 6. PREVENT IMAGE DRAGGING
    // ========================================

    document.querySelectorAll(
        ".graduation-books, .skill-icon img, .brand img"
    ).forEach(image => {

        image.setAttribute("draggable", "false");

    });

    // ========================================
    // 7. UPREVIX CONSOLE BRANDING
    // ========================================

    console.log(
        "%cUPREVIX",
        "color:#607BB8;font-size:28px;font-weight:bold;"
    );

    console.log(
        "%cLearn. Exchange. Elevate.",
        "color:#B9C1CF;font-size:13px;"
    );

});

/* ========================================
   GLOBAL APPEARANCE PREFERENCES
======================================== */

function applyUprevixAppearance() {

    try {

        const settings = JSON.parse(

            localStorage.getItem(
                "uprevix_settings"
            ) || "{}"

        );

        document.documentElement.classList.toggle(

            "reduce-motion",

            settings?.reduceMotion === true

        );

    } catch {

        document.documentElement.classList.remove(
            "reduce-motion"
        );

    }

}

applyUprevixAppearance();

window.addEventListener(
    "pageshow",
    applyUprevixAppearance
);

window.addEventListener("storage", event => {

    if (
        event.key === "uprevix_settings" ||
        event.key === null
    ) {

        applyUprevixAppearance();

    }

});
