
document.addEventListener("DOMContentLoaded", () => {

    /* ========================================
       UPREVIX - CONTACT PAGE
    ======================================== */

    const contactForm =
        document.getElementById("contactForm");

    const contactName =
        document.getElementById("contactName");

    const contactEmail =
        document.getElementById("contactEmail");

    const contactSubject =
        document.getElementById("contactSubject");

    const contactMessage =
        document.getElementById("contactMessage");

    const contactSubmit =
        document.getElementById("contactSubmit");

    const contactStatus =
        document.getElementById("contactStatus");

    const messageCount =
        document.getElementById("messageCount");

    const contactShortcut =
        document.getElementById("contactShortcut");

    const contactOptions =
        document.querySelectorAll(".contact-option");

    const faqItems =
        document.querySelectorAll(".faq-item");

    const characterCounter =
        document.querySelector(".character-counter");

    if (!contactForm) return;


    /* ========================================
       LUCIDE ICONS
    ======================================== */

    function refreshIcons() {

        if (window.lucide) {

            window.lucide.createIcons();

        }

    }


    /* ========================================
       CHARACTER COUNTER
    ======================================== */

    function updateCharacterCount() {

        const length = contactMessage.value.length;

        messageCount.textContent = length;

        characterCounter.classList.toggle(
            "limit-reached",
            length >= 1000
        );

    }

    contactMessage.addEventListener(
        "input",
        updateCharacterCount
    );


    /* ========================================
       CONTACT OPTION SELECTION
    ======================================== */

    function updateActiveOption() {

        contactOptions.forEach(option => {

            const active =
                option.dataset.subject ===
                contactSubject.value;

            option.classList.toggle(
                "active",
                active
            );

            option.setAttribute(
                "aria-pressed",
                String(active)
            );

        });

    }


    contactOptions.forEach(option => {

        option.addEventListener("click", () => {

            const subject = option.dataset.subject;

            contactSubject.value = subject;

            updateActiveOption();

            hideStatus();

            const reducedMotion =
                window.matchMedia(
                    "(prefers-reduced-motion: reduce)"
                ).matches;

            document.querySelector(
                ".contact-form-card"
            ).scrollIntoView({

                behavior: reducedMotion
                    ? "auto"
                    : "smooth",

                block: "center"

            });

            contactSubject.focus({
                preventScroll: true
            });

        });

    });


    contactSubject.addEventListener("change", () => {

        updateActiveOption();

        hideStatus();

    });


    /* ========================================
       FORM STATUS MESSAGE
    ======================================== */

    function showStatus(message, type = "info") {

        contactStatus.hidden = false;

        contactStatus.className =
            `contact-status ${type}`;

        contactStatus.textContent = message;

    }


    function hideStatus() {

        contactStatus.hidden = true;

        contactStatus.textContent = "";

        contactStatus.className =
            "contact-status";

    }


    /* ========================================
       FORM VALIDATION
    ======================================== */

    function validateForm() {

        const name = contactName.value.trim();

        const email = contactEmail.value.trim();

        const subject = contactSubject.value;

        const message = contactMessage.value.trim();


        if (name.length < 2 || name.length > 80) {

            showStatus(
                "Please enter a valid name between 2 and 80 characters.",
                "error"
            );

            contactName.focus();

            return false;

        }


        if (
            !email ||
            !contactEmail.validity.valid
        ) {

            showStatus(
                "Please enter a valid email address.",
                "error"
            );

            contactEmail.focus();

            return false;

        }


        const allowedSubjects = [

            "general",
            "technical",
            "feedback",
            "report",
            "account",
            "other"

        ];


        if (!allowedSubjects.includes(subject)) {

            showStatus(
                "Please select a subject.",
                "error"
            );

            contactSubject.focus();

            return false;

        }


        if (message.length < 10) {

            showStatus(
                "Your message must contain at least 10 characters.",
                "error"
            );

            contactMessage.focus();

            return false;

        }


        if (message.length > 1000) {

            showStatus(
                "Your message cannot exceed 1000 characters.",
                "error"
            );

            contactMessage.focus();

            return false;

        }

        return true;

    }


    /* ========================================
       CONTACT FORM SUBMISSION
       FRONTEND DEMO MODE
    ======================================== */

    contactForm.addEventListener(
        "submit",
        event => {

            event.preventDefault();

            hideStatus();

            if (!validateForm()) return;


            /*
                BACKEND CONNECTION WILL BE ADDED
                DURING THE BACKEND DEVELOPMENT PHASE.

                Future API:
                POST /api/contact

                No personal information is currently
                transmitted or saved by this script.
            */


            showStatus(

                "Your message has passed validation. " +
                "Uprevix is currently in demo mode, " +
                "so your message has not been sent. " +
                "Message delivery will be available " +
                "after backend integration.",

                "info"

            );

        }

    );


    /* ========================================
       CLEAR STATUS WHILE EDITING
    ======================================== */

    [

        contactName,
        contactEmail,
        contactMessage

    ].forEach(input => {

        input.addEventListener("input", () => {

            hideStatus();

        });

    });


    /* ========================================
       FAQ ACCORDION
       ONLY ONE QUESTION OPEN AT A TIME
    ======================================== */

    faqItems.forEach(item => {

        item.addEventListener("toggle", () => {

            if (!item.open) return;

            faqItems.forEach(otherItem => {

                if (
                    otherItem !== item &&
                    otherItem.open
                ) {

                    otherItem.open = false;

                }

            });

        });

    });


    /* ========================================
       KEYBOARD SHORTCUT LABEL
    ======================================== */

    const isMac = /Mac|iPhone|iPad/.test(

        navigator.platform

    );

    if (contactShortcut) {

        contactShortcut.textContent = isMac

            ? "⌘ + Enter to submit"

            : "Ctrl + Enter to submit";

    }


    /*
        Ctrl/Cmd + Enter functionality is already
        handled by the existing shortcuts.js file.

        No duplicate keyboard listener required.
    */


    /* ========================================
       PREVENT SUBMISSION BEFORE JS IS READY
    ======================================== */

    contactSubmit.disabled = false;


    /* ========================================
       INITIALIZE CONTACT PAGE
    ======================================== */

    updateCharacterCount();

    updateActiveOption();

    refreshIcons();

});
