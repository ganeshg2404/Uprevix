
/* ========================================
   UPREVIX - WORKSPACE INTEGRATION
======================================== */

document.addEventListener("DOMContentLoaded", () => {

    "use strict";

    const STORAGE_KEY = "uprevix_user_profile";

    const $ = (id) => document.getElementById(id);

    const isDashboard = Boolean(
        document.getElementById("learningCount")
    );


    /* ========================================
       DEFAULT PROFILE
    ======================================== */

    function defaultProfile() {

        return {

            name: "Demo User",

            headline: "",

            learningSkills: [],

            teachingSkills: []

        };

    }


    /* ========================================
       VALIDATE SKILLS
    ======================================== */

    function validateSkills(skills) {

        if (!Array.isArray(skills)) {

            return [];

        }

        const uniqueSkills = new Map();

        skills.forEach(skill => {

            if (

                !skill ||

                typeof skill.name !== "string"

            ) return;

            const name = skill.name.trim().slice(0, 60);

            if (name.length < 2) return;

            uniqueSkills.set(

                name.toLowerCase(),

                {

                    name,

                    level: [

                        "Beginner",

                        "Intermediate",

                        "Advanced"

                    ].includes(skill.level)

                        ? skill.level

                        : "Beginner"

                }

            );

        });

        return [...uniqueSkills.values()].slice(0, 50);

    }


    /* ========================================
       READ SAVED PROFILE
    ======================================== */

    function getProfile() {

        try {

            const data = JSON.parse(

                localStorage.getItem(STORAGE_KEY)

                || "null"

            );

            if (!data || typeof data !== "object") {

                return defaultProfile();

            }

            return {

                name:

                    typeof data.name === "string"

                        ? data.name.trim().slice(0, 40)

                            || "Demo User"

                        : "Demo User",

                headline:

                    typeof data.headline === "string"

                        ? data.headline.trim().slice(0, 80)

                        : "",

                learningSkills:

                    validateSkills(data.learningSkills),

                teachingSkills:

                    validateSkills(data.teachingSkills)

            };

        } catch (error) {

            console.warn(

                "Unable to load workspace profile."

            );

            return defaultProfile();

        }

    }


    /* ========================================
       AVATAR INITIALS
    ======================================== */

    function getInitials(name) {

        const words = name

            .trim()

            .split(/\s+/)

            .filter(Boolean);

        if (!words.length) return "DU";

        if (words.length === 1) {

            return Array.from(words[0])

                .slice(0, 2)

                .join("")

                .toUpperCase();

        }

        return (

            Array.from(words[0])[0] +

            Array.from(words[words.length - 1])[0]

        ).toUpperCase();

    }


    /* ========================================
       UPDATE TEXT HELPER
    ======================================== */

    function setText(id, value) {

        const element = $(id);

        if (element) {

            element.textContent = value;

        }

    }


    /* ========================================
       UPDATE DASHBOARD AVATARS
    ======================================== */

    function updateAvatars(initials) {

        const sidebarAvatar =

            document.querySelector(

                ".sidebar-user .user-avatar"

            );

        if (sidebarAvatar) {

            sidebarAvatar.textContent = initials;

            sidebarAvatar.classList.add(

                "workspace-initials"

            );

        }

        const headerAvatar = $("profileButton");

        if (headerAvatar) {

            headerAvatar.textContent = initials;

            headerAvatar.classList.add(

                "workspace-initials"

            );

        }

    }


    /* ========================================
       PERSONALIZED WELCOME MESSAGE
    ======================================== */

    function updateWelcome(profile) {

        const welcomeHeading =

            document.querySelector(

                ".welcome-content h1"

            );

        if (!welcomeHeading) return;

        if (profile.name === "Demo User") {

            const brand = document.createElement("span");

            brand.textContent = "Uprevix!";

            welcomeHeading.replaceChildren(

                document.createTextNode("Welcome to "),

                brand

            );

            return;

        }

        const firstName = profile.name.split(/\s+/)[0];

        const nameSpan = document.createElement("span");

        nameSpan.textContent = `${firstName}!`;

        welcomeHeading.replaceChildren(

            document.createTextNode("Welcome, "),

            nameSpan

        );

    }


    /* ========================================
       SYNC DASHBOARD DATA
    ======================================== */

    function syncWorkspace() {

        if (!isDashboard) return;

        const profile = getProfile();

        const initials = getInitials(profile.name);


        /* USER NAME */

        setText(

            "sidebarUserName",

            profile.name

        );


        /* PROFILE DROPDOWN */

        const dropdownName =

            document.querySelector(

                "#profilePanel .dropdown-heading h3"

            );

        if (dropdownName) {

            dropdownName.textContent = profile.name;

        }


        /* AVATARS */

        updateAvatars(initials);


        /* LEARNING AND TEACHING COUNTS */

        setText(

            "learningCount",

            profile.learningSkills.length

        );

        setText(

            "teachingCount",

            profile.teachingSkills.length

        );


        /* WELCOME BANNER */

        updateWelcome(profile);

    }


    /* ========================================
       ENABLE MY PROFILE NAVIGATION
    ======================================== */

    document.addEventListener("click", event => {

        const profileLink = event.target.closest(

            '[data-upcoming="My Profile"]'

        );

        if (!profileLink) return;

        event.preventDefault();

        event.stopImmediatePropagation();

        window.location.href = "profile.html";

    }, true);


    /* ========================================
       SYNC BETWEEN TABS
    ======================================== */

    window.addEventListener("storage", event => {

        if (

            event.key === STORAGE_KEY ||

            event.key === null

        ) {

            syncWorkspace();

        }

    });


    /* ========================================
       REFRESH WHEN RETURNING TO DASHBOARD
    ======================================== */

    window.addEventListener(

        "pageshow",

        syncWorkspace

    );

    window.addEventListener(

        "focus",

        syncWorkspace

    );


    /* ========================================
       INITIALIZE WORKSPACE
    ======================================== */

    syncWorkspace();

    console.log(

        "%c UPREVIX WORKSPACE CONNECTED ",

        "background:#202B3D;" +

        "color:#DCE0E8;" +

        "padding:8px 12px;" +

        "border-radius:5px;"

    );

});
/* ========================================
   MY SKILLS NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const skillsLink = event.target.closest(
        '[data-upcoming="My Skills"]'
    );

    if (!skillsLink) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "skills.html";

}, true);
/* ========================================
   SKILL MATCHES NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const link = event.target.closest(
        '[data-upcoming="Skill Matches"]'
    );

    if (!link) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "matches.html";

}, true);

/* ========================================
   SESSION PAGE NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const button = event.target.closest(
        '[data-upcoming="Sessions"], ' +
        '[data-upcoming="Session Booking"]'
    );

    if (!button) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "sessions.html";

}, true);

/* ========================================
   MESSAGES PAGE NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const button = event.target.closest(
        '[data-upcoming="Messages"]'
    );

    if (!button) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "messages.html";

}, true);

/* ========================================
   NOTIFICATIONS PAGE NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const button = event.target.closest(
        '[data-upcoming="Notifications"]'
    );

    if (!button) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "notifications.html";

}, true);

/* ========================================
   SETTINGS PAGE NAVIGATION
======================================== */

document.addEventListener("click", event => {

    const button = event.target.closest(
        '[data-upcoming="Settings"]'
    );

    if (!button) return;

    event.preventDefault();

    event.stopImmediatePropagation();

    window.location.href = "settings.html";

}, true);

/* ========================================
   UPREVIX - DASHBOARD DATA INTEGRATION
======================================== */

(function () {

    function readData(key, fallback) {
        try {
            const data = localStorage.getItem(key);
            return data ? JSON.parse(data) : fallback;
        } catch {
            return fallback;
        }
    }

    function updateCounter(id, value) {
        const element = document.getElementById(id);

        if (element) {
            element.textContent = value;
        }
    }

    function updateDashboard() {

        if (!document.getElementById("learningCount")) {
            return;
        }

        const profile =
            readData("uprevix_user_profile", {}) || {};

        const savedSkills =
            readData("uprevix_saved_skills", []);

        const sessions =
            readData("uprevix_sessions", []);

        const learningSkills =
            Array.isArray(profile.learningSkills)
                ? profile.learningSkills : [];

        const teachingSkills =
            Array.isArray(profile.teachingSkills)
                ? profile.teachingSkills : [];

        const upcomingSessions =
            Array.isArray(sessions)
                ? sessions.filter(session =>
                    session &&
                    session.status === "upcoming"
                )
                : [];

        updateCounter(
            "learningCount",
            learningSkills.length
        );

        updateCounter(
            "teachingCount",
            teachingSkills.length
        );

        updateCounter(
            "sessionCount",
            upcomingSessions.length
        );

        updateCounter(
            "dashboardSavedCount",
            Array.isArray(savedSkills)
                ? savedSkills.length : 0
        );

    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            updateDashboard
        );
    } else {
        updateDashboard();
    }

    window.addEventListener(
        "storage",
        updateDashboard
    );

    window.addEventListener(
        "pageshow",
        updateDashboard
    );

    window.addEventListener(
        "focus",
        updateDashboard
    );

})();

/* ========================================
   UPREVIX - MATCHING & LEARNING PROGRESS
======================================== */

(function () {

    function readData(key, fallback) {
        try {
            const data = localStorage.getItem(key);
            return data ? JSON.parse(data) : fallback;
        } catch {
            return fallback;
        }
    }

    const aliases = {
        "react": "react development",
        "reactjs": "react development",
        "react.js": "react development",
        "python": "python programming",
        "java": "java programming",
        "js": "javascript",
        "html css": "html & css",
        "html and css": "html & css",
        "html/css": "html & css",
        "ui ux": "ui/ux design",
        "ui/ux": "ui/ux design",
        "nodejs": "node.js",
        "node js": "node.js",
        "ai": "ai & machine learning",
        "ai/ml": "ai & machine learning",
        "ai ml": "ai & machine learning",
        "english": "english communication"
    };

    function normalizeSkill(value) {

        const skill = String(value || "")
            .trim()
            .toLowerCase().replace(/\s+/g, " ");

        return Object.hasOwn(aliases, skill) ? aliases[skill] : skill;
    }

    const partners = [

        {
            id: 1,
            teaches: [
                "React Development",
                "Python Programming",
                "Web Development"
            ],
            learns: [
                "HTML & CSS",
                "JavaScript",
                "UI/UX Design"
            ]
        },

        {
            id: 2,
            teaches: [
                "Python Programming",
                "Data Science",
                "AI & Machine Learning"
            ],
            learns: [
                "JavaScript",
                "Database Management",
                "Web Development"
            ]
        },

        {
            id: 3,
            teaches: [
                "UI/UX Design",
                "Graphic Design",
                "Figma"
            ],
            learns: [
                "React Development",
                "HTML & CSS",
                "Python Programming"
            ]
        },

        {
            id: 4,
            teaches: [
                "JavaScript",
                "React Development",
                "Node.js"
            ],
            learns: [
                "Python Programming",
                "Java Programming",
                "Database Management"
            ]
        },

        {
            id: 5,
            teaches: [
                "Java Programming",
                "Database Management",
                "SQL"
            ],
            learns: [
                "Web Development",
                "JavaScript",
                "UI/UX Design"
            ]
        },

        {
            id: 6,
            teaches: [
                "Photography",
                "Video Editing",
                "Graphic Design"
            ],
            learns: [
                "English Communication",
                "Web Development",
                "Python Programming"
            ]
        },

        {
            id: 7,
            teaches: [
                "English Communication",
                "Creative Writing",
                "Spanish Language"
            ],
            learns: [
                "Photography",
                "Music Production",
                "Graphic Design"
            ]
        },

        {
            id: 8,
            teaches: [
                "Cloud Computing",
                "AWS",
                "DevOps Fundamentals"
            ],
            learns: [
                "Python Programming",
                "React Development",
                "AI & Machine Learning"
            ]
        },

        {
            id: 9,
            teaches: [
                "Guitar",
                "Piano",
                "Music Production"
            ],
            learns: [
                "Photography",
                "Video Editing",
                "English Communication"
            ]
        },

        {
            id: 10,
            teaches: [
                "Yoga & Mindfulness",
                "Sports Fundamentals",
                "English Communication"
            ],
            learns: [
                "Graphic Design",
                "Creative Writing",
                "Web Development"
            ]
        }

    ];


    /* SKILL MATCH COUNTER */

    function updateSkillMatches() {

        const counter =
            document.getElementById("matchCount");

        if (!counter) return;

        const profile =
            readData("uprevix_user_profile", {}) || {};

        const hiddenData =
            readData("uprevix_hidden_profiles", []);

        const hiddenProfiles = new Set(
            Array.isArray(hiddenData)
                ? hiddenData.map(String)
                : []
        );

        const learningSkills = (
            Array.isArray(profile.learningSkills)
                ? profile.learningSkills
                : []
        ).map(skill => normalizeSkill(skill?.name))
         .filter(Boolean);

        const teachingSkills = (
            Array.isArray(profile.teachingSkills)
                ? profile.teachingSkills
                : []
        ).map(skill => normalizeSkill(skill?.name))
         .filter(Boolean);

        const matches = partners.filter(partner => {

            if (hiddenProfiles.has(String(partner.id)) || !window.UprevixPrivacy?.canInteract(partner.id)) {
                return false;
            }

            const partnerTeaching =
                partner.teaches.map(normalizeSkill);

            const partnerLearning =
                partner.learns.map(normalizeSkill);

            const learningMatch = learningSkills.some(
                skill => partnerTeaching.includes(skill)
            );

            const teachingMatch = teachingSkills.some(
                skill => partnerLearning.includes(skill)
            );

            const requests = readData("uprevix_exchange_requests", []);
            const requested = Array.isArray(requests) && requests.some(r => r && r.partnerId === partner.id && r.status === "demo-pending" && typeof r.learnSkill === "string" && typeof r.teachSkill === "string");
            return learningMatch || teachingMatch || requested;

        });

        counter.textContent = matches.length;

    }


    /* LEARNING SESSION PROGRESS */

    function updateLearningProgress() {

        const progressBar =
            document.getElementById("learningProgress");

        const progressValue =
            document.getElementById("progressValue");

        if (!progressBar && !progressValue) return;

        const storedSessions =
            readData("uprevix_sessions", []);

        const sessions = Array.isArray(storedSessions)
            ? storedSessions
            : [];

        const learningSessions = sessions.filter(
            session =>
                session &&
                session.type === "learning" &&
                (
                    session.status === "upcoming" ||
                    session.status === "completed"
                )
        );

        const completedSessions =
            learningSessions.filter(
                session => session.status === "completed"
            );

        const percentage = learningSessions.length > 0
            ? Math.round(
                completedSessions.length /
                learningSessions.length * 100
            )
            : 0;

        if (progressBar) {

            progressBar.style.setProperty(
                "--progress",
                `${percentage}%`
            );

            progressBar.setAttribute(
                "aria-valuenow",
                String(percentage)
            );

            progressBar.setAttribute(
                "aria-label",
                "Learning session completion"
            );

        }

        if (progressValue) {

            progressValue.textContent =
                `${percentage}%`;

        }

    }


    /* AUTOMATIC SYNCHRONIZATION */

    function synchronizeProgress() {

        updateSkillMatches();
        updateLearningProgress();

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            synchronizeProgress
        );

    } else {

        synchronizeProgress();

    }

    window.addEventListener(
        "storage",
        synchronizeProgress
    );

    window.addEventListener(
        "pageshow",
        synchronizeProgress
    );

    window.addEventListener(
        "focus",
        synchronizeProgress
    );

})();

/* ========================================
   UPREVIX - GLOBAL NOTIFICATION BADGES
======================================== */

(function () {

    function readData(key, fallback) {
        try {
            const data = localStorage.getItem(key);
            return data ? JSON.parse(data) : fallback;
        } catch {
            return fallback;
        }
    }

    function getUnreadCount() {

        const notifications = readData(
            "uprevix_notifications", []
        );

        const deleted = readData(
            "uprevix_deleted_notifications", []
        );

        const deletedIds = new Set(
            Array.isArray(deleted) ? deleted : []
        );

        if (!Array.isArray(notifications)) {
            return 0;
        }

        return new Set(
            notifications
                .filter(item =>
                    item &&
                    typeof item.id === "string" &&
                    item.read === false &&
                    !deletedIds.has(item.id)
                )
                .map(item => item.id)
        ).size;

    }

    function createBadge(parent, className) {

        if (!parent) return null;

        let badge = parent.querySelector(
            "." + className
        );

        if (!badge) {

            badge = document.createElement("span");

            badge.className = className;
            badge.hidden = true;

            badge.setAttribute(
                "aria-hidden", "true"
            );

            parent.appendChild(badge);

        }

        return badge;

    }

    function updateBadge(badge, count) {

        if (!badge) return;

        badge.textContent =
            count > 99 ? "99+" : String(count);

        badge.hidden = count === 0;

    }

    function syncNotificationBadges() {

        const count = getUnreadCount();

        const notificationButton =
            document.getElementById(
                "notificationButton"
            );

        if (notificationButton) {

            const badge = createBadge(
                notificationButton,
                "global-notification-badge"
            );

            updateBadge(badge, count);

            notificationButton.setAttribute(
                "aria-label",
                `Notifications, ${count} unread`
            );

        }

        const sidebarLink = document.querySelector(
            '.dashboard-sidebar a[href="notifications.html"],' +
            '.dashboard-sidebar [data-upcoming="Notifications"]'
        );

        if (sidebarLink) {

            let badge = document.getElementById(
                "sidebarNotificationCount"
            );

            if (!badge) {

                badge = createBadge(
                    sidebarLink,
                    "global-sidebar-badge"
                );

            }

            updateBadge(badge, count);

            sidebarLink.setAttribute(
                "aria-label",
                `Notifications, ${count} unread`
            );

        }

    }

    function initializeNotifications() {

        syncNotificationBadges();

        window.addEventListener(
            "storage",
            syncNotificationBadges
        );

        window.addEventListener(
            "pageshow",
            syncNotificationBadges
        );

        window.addEventListener(
            "focus",
            syncNotificationBadges
        );

        document.addEventListener(
            "visibilitychange",
            function () {

                if (!document.hidden) {
                    syncNotificationBadges();
                }

            }
        );

        // Refresh badges after same-page changes.

        setInterval(function () {

            if (!document.hidden) {
                syncNotificationBadges();
            }

        }, 1000);

    }

    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initializeNotifications
        );

    } else {

        initializeNotifications();

    }

})();
