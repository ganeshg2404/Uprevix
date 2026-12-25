
// ========================================
// UPREVIX - PREMIUM 3D COSMIC ANIMATION
// ========================================

document.addEventListener("DOMContentLoaded", () => {

    const system = document.querySelector(".orbit-system");
    const visual = document.querySelector(".hero-visual");

    if (!system || !visual) return;

    const items = [...system.querySelectorAll(".orbit-item")];

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    );

    function motionDisabled() {
        return reducedMotion.matches || document.documentElement.classList.contains("reduce-motion");
    }

    let elapsed = 0;
    let lastTime = null;

    let hovered = false;
    let focused = false;
    let manuallyPaused = false;
    let visible = true;

    // ========================================
    // ORBIT CONFIGURATION
    // ========================================

    const orbit = {
        radiusX: 0.43,
        radiusY: 0.34,
        tilt: -28,
        duration: 26
    };

    const speed = (Math.PI * 2) / orbit.duration;

    const angleGap = (Math.PI * 2) / items.length;

    // ========================================
    // CREATE COSMIC PARTICLES
    // ========================================

    const particleLayer = document.createElement("div");

    particleLayer.className = "cosmic-particles";

    particleLayer.setAttribute("aria-hidden", "true");

    for (let i = 0; i < 45; i++) {

        const particle = document.createElement("span");

        particle.className = "cosmic-particle";

        particle.style.left =
            `${Math.random() * 100}%`;

        particle.style.top =
            `${Math.random() * 100}%`;

        particle.style.setProperty(
            "--size",
            `${Math.random() * 2 + 1}px`
        );

        particle.style.setProperty(
            "--duration",
            `${Math.random() * 4 + 2}s`
        );

        particle.style.setProperty(
            "--delay",
            `${-Math.random() * 5}s`
        );

        particleLayer.appendChild(particle);

    }

    system.prepend(particleLayer);

    const particles = [
        ...particleLayer.querySelectorAll(".cosmic-particle")
    ];

    // ========================================
    // ANIMATION PAUSE / RESUME BUTTON
    // ========================================

    const control = document.createElement("button");

    control.type = "button";
    control.className = "orbit-control tooltip";

    visual.appendChild(control);

    function updateControl() {

        control.innerHTML = manuallyPaused
            ? '<i data-lucide="play"></i>'
            : '<i data-lucide="pause"></i>';

        const label = manuallyPaused
            ? "Resume animation"
            : "Pause animation";

        control.dataset.tooltip = label;

        control.setAttribute("aria-label", label);

        control.setAttribute(
            "aria-pressed",
            String(manuallyPaused)
        );

        control.hidden = motionDisabled();

        if (window.lucide) {
            lucide.createIcons();
        }

    }

    control.addEventListener("click", () => {

        manuallyPaused = !manuallyPaused;

        updateControl();

    });

    updateControl();

    // ========================================
    // PAUSE ON ICON HOVER
    // ========================================

    items.forEach(item => {

        const icon = item.querySelector(".skill-icon");

        if (!icon) return;

        icon.addEventListener("mouseenter", () => {

            hovered = true;

        });

        icon.addEventListener("mouseleave", () => {

            hovered = false;

        });

    });

    // ========================================
    // KEYBOARD ACCESSIBILITY
    // ========================================

    system.addEventListener("focusin", () => {

        focused = true;

    });

    system.addEventListener("focusout", event => {

        focused = system.contains(event.relatedTarget);

    });

    // ========================================
    // VIEWPORT PERFORMANCE
    // ========================================

    if ("IntersectionObserver" in window) {

        const observer = new IntersectionObserver(
            entries => {

                visible = entries[0].isIntersecting;

            },
            {
                threshold: 0.1
            }
        );

        observer.observe(system);

    }

    document.addEventListener("visibilitychange", () => {

        lastTime = null;

    });

    // ========================================
    // MAIN 3D COSMIC ORBIT ENGINE
    // ========================================

    let previousPaused = null;

    function render(time) {

        if (lastTime === null) {
            lastTime = time;
        }

        const delta = Math.min(
            (time - lastTime) / 1000,
            0.05
        );

        lastTime = time;

        control.hidden = motionDisabled();
        const paused =
            hovered ||
            focused ||
            manuallyPaused ||
            document.hidden ||
            !visible ||
            motionDisabled();

        if (!paused) {

            elapsed += delta;

        }

        const width = system.clientWidth;
        const height = system.clientHeight;

        const tilt = orbit.tilt * Math.PI / 180;

        const cosTilt = Math.cos(tilt);
        const sinTilt = Math.sin(tilt);

        // ========================================
        // SYNCHRONIZED ICON MOVEMENT
        // ========================================

        items.forEach((item, index) => {

            // Maintain equal spacing between icons

            const angle =
                elapsed * speed
                - Math.PI / 2
                + index * angleGap;

            // Elliptical movement

            const x =
                Math.cos(angle)
                * width
                * orbit.radiusX;

            const y =
                Math.sin(angle)
                * height
                * orbit.radiusY;

            // Tilted orbital plane

            const rotatedX =
                x * cosTilt -
                y * sinTilt;

            const rotatedY =
                x * sinTilt +
                y * cosTilt;

            // ========================================
            // SIMULATED 3D DEPTH
            // ========================================

            const depth =
                (Math.sin(angle) + 1) / 2;

            // Icons become slightly larger in front

            const scale =
                0.85 + depth * 0.20;

            // Subtle natural floating movement

            const floatY =
                Math.sin(elapsed * 1.2 + index) * 3;

            // Gentle icon tilting

            const rotation =
                Math.sin(angle + index) * 10;

            // Final icon position

            const posX =
                width / 2 + rotatedX;

            const posY =
                height / 2 + rotatedY + floatY;

            // Apply smooth 3D transformation

            item.style.transform = `
                translate3d(
                    ${posX}px,
                    ${posY}px,
                    0
                )
                scale(${scale})
                rotate(${rotation}deg)
            `;

            // ========================================
            // FRONT AND BACK DEPTH EFFECT
            // ========================================

            item.style.zIndex =
                depth > 0.48 ? 8 : 3;

            item.style.opacity =
                0.82 + depth * 0.18;

        });

        // ========================================
        // COSMIC PARTICLE CONTROLLER
        // ========================================

        if (paused !== previousPaused) {

            particles.forEach(particle => {

                particle.style.animationPlayState =
                    paused ? "paused" : "running";

            });

            previousPaused = paused;

        }

        particleLayer.style.visibility =
            motionDisabled()
                ? "hidden"
                : "visible";

        requestAnimationFrame(render);

    }

    // ========================================
    // REDUCED MOTION ACCESSIBILITY
    // ========================================

    reducedMotion.addEventListener("change", () => {

        updateControl();

    });

    // ========================================
    // START ANIMATION
    // ========================================

    requestAnimationFrame(render);

});

/* ========================================
   REDUCED MOTION PREFERENCE
======================================== */

(function () {

    function updateMotionPreference() {

        let settings = {};

        try {

            settings = JSON.parse(
                localStorage.getItem(
                    "uprevix_settings"
                ) || "{}"
            ) || {};

        } catch {

            settings = {};

        }

        const systemPreference = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches;

        const reduceMotion =
            settings.reduceMotion === true ||
            systemPreference;

        document.documentElement.classList.toggle(
            "reduce-motion",
            reduceMotion
        );

    }

    updateMotionPreference();

    window.addEventListener(
        "storage",
        updateMotionPreference
    );

    window.addEventListener(
        "pageshow",
        updateMotionPreference
    );

    window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).addEventListener(
        "change",
        updateMotionPreference
    );

})();
