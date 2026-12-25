
"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const $ = id => document.getElementById(id);
    const q = selector => document.querySelector(selector);

    const API = ["localhost", "127.0.0.1"].includes(location.hostname)
        ? `http://${location.hostname}:5000/api`
        : "/api";

    const sidebar = $("dashboardSidebar");
    const overlay = $("sidebarOverlay");
    const menu = $("dashboardMenuToggle");
    const notifications = $("notificationPanel");
    const profile = $("profilePanel");
    const upcoming = $("upcomingModal");
    const logout = $("logoutModal");

    const mobile = window.matchMedia("(max-width: 950px)");

    let authorized = false;
    let signingOut = false;
    let generation = 0;
    let refreshController;

    function setText(target, value) {
        const element = typeof target === "string"
            ? $(target)
            : target;

        if (element) {
            element.textContent = String(value);
        }
    }

    function notice(message) {
        setText(q(".dashboard-demo-notice p"), message);
    }

    function icons() {
        window.lucide?.createIcons();
    }

    async function request(endpoint, options = {}) {

        const response = await fetch(`${API}${endpoint}`, {
            credentials: "include",
            cache: "no-store",
            ...options
        });

        if (!response.ok) {
            const error = new Error("Request unsuccessful");
            error.status = response.status;
            throw error;
        }

        const result = await response.json();

        if (result.success !== true) {
            throw new Error("Invalid API response");
        }

        return result;
    }

    function closeDropdowns() {

        if (notifications) notifications.hidden = true;
        if (profile) profile.hidden = true;

        $("notificationButton")?.setAttribute(
            "aria-expanded", "false"
        );

        $("profileButton")?.setAttribute(
            "aria-expanded", "false"
        );
    }

    function closeSidebar(restoreFocus = true) {

        const wasOpen = sidebar?.classList.contains("open");

        sidebar?.classList.remove("open", "show");
        document.body.classList.remove("sidebar-open");

        if (overlay) overlay.hidden = true;

        menu?.setAttribute("aria-expanded", "false");

        if (wasOpen && restoreFocus && mobile.matches) {
            menu?.focus();
        }
    }

    menu?.addEventListener("click", () => {

        if (!mobile.matches) return;

        if (sidebar.classList.contains("open")) {
            closeSidebar();
            return;
        }

        closeDropdowns();

        sidebar.classList.add("open");
        document.body.classList.add("sidebar-open");

        if (overlay) overlay.hidden = false;

        menu.setAttribute("aria-expanded", "true");
        $("sidebarClose")?.focus();
    });

    $("sidebarClose")?.addEventListener("click", () => {
        closeSidebar();
    });

    overlay?.addEventListener("click", () => {
        closeSidebar();
    });

    mobile.addEventListener("change", () => {
        if (!mobile.matches) closeSidebar(false);
    });

    function toggleDropdown(button, panel) {

        if (!button || !panel) return;

        const open = panel.hidden;

        closeDropdowns();

        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
    }

    $("notificationButton")?.addEventListener("click", event => {

        event.stopPropagation();

        toggleDropdown(
            $("notificationButton"),
            notifications
        );
    });

    $("profileButton")?.addEventListener("click", event => {

        event.stopPropagation();

        toggleDropdown(
            $("profileButton"),
            profile
        );
    });

    document.addEventListener("click", event => {

        const inside = [
            notifications,
            profile,
            $("notificationButton"),
            $("profileButton")
        ].some(element => element?.contains(event.target));

        if (!inside) closeDropdowns();
    });

    function updateDate() {

        setText(
            "dashboardDate",
            new Date().toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric"
            })
        );
    }

    updateDate();
    setInterval(updateDate, 60000);

    setText(
        "dashboardShortcut",
        /Mac|iPhone|iPad/i.test(navigator.platform)
            ? "⌘ K"
            : "Ctrl K"
    );

    function count(value) {

        return Number.isSafeInteger(value) && value >= 0
            ? value
            : "—";
    }

    function renderIdentity(user) {

        const name =
            typeof user.name === "string" && user.name.trim()
                ? user.name.trim()
                : "Uprevix Member";

        setText("sidebarUserName", name);
        setText(q(".welcome-content h1 span"), `${name}!`);
        setText(q("#profilePanel .dropdown-heading h3"), name);

        setText(
            q("#profilePanel .dropdown-heading p"),
            "Signed-in account"
        );
    }

    const panels = [...document.querySelectorAll(".dashboard-panel")];

    const progressPanel = panels.find(panel =>
        panel.querySelector("#learningProgress")
    );

    const sessionsPanel = panels.find(panel =>
        panel.querySelector(".panel-heading h2")
            ?.textContent.trim() === "Upcoming Sessions"
    );

    const activityPanel = panels.find(panel =>
        panel.querySelector(".panel-heading h2")
            ?.textContent.trim() === "Recent Activity"
    );

    function renderCollection(panel, items, emptyTitle, formatter) {

        const container = panel?.querySelector(
            ".dashboard-empty-state"
        );

        if (!container) return;

        container.querySelector(".live-dashboard-list")?.remove();

        setText(
            container.querySelector("h3"),
            items.length ? `${items.length} recent items` : emptyTitle
        );

        setText(
            container.querySelector("p"),
            items.length ? "" : "No records to display."
        );

        if (!items.length) return;

        const list = document.createElement("div");

        list.className = "live-dashboard-list";

        items.forEach(item => {

            const row = document.createElement("div");
            const title = document.createElement("strong");
            const detail = document.createElement("p");

            const content = formatter(item);

            title.textContent = content.title;
            detail.textContent = content.detail;

            row.append(title, detail);
            list.append(row);

        });

        container.append(list);
    }

    function formatDate(value) {

        const date = new Date(value);

        return Number.isNaN(date.getTime())
            ? "Date unavailable"
            : date.toLocaleString("en-IN");
    }

    function renderProgress(data) {

        const valid = Number.isFinite(data?.percentage)
            && data.percentage >= 0
            && data.percentage <= 100;

        const value = valid ? data.percentage : null;
        const circle = $("learningProgress");

        setText(
            "progressValue",
            value === null ? "—" : `${value}%`
        );

        circle?.style.setProperty(
            "--progress",
            `${value ?? 0}%`
        );

        circle?.setAttribute(
            "aria-label", "Profile completion"
        );

        if (value === null) {
            circle?.removeAttribute("aria-valuenow");
        } else {
            circle?.setAttribute(
                "aria-valuenow", String(value)
            );
        }

        setText(
            progressPanel?.querySelector(".panel-heading h2"),
            "Profile Completion"
        );

        setText(
            progressPanel?.querySelector(".panel-heading p"),
            "Track your profile setup."
        );

        const missing = Array.isArray(data?.missingFieldLabels)
            ? data.missingFieldLabels.join(", ")
            : "";

        setText(
            q(".progress-description h3"),
            value === null
                ? "Progress unavailable"
                : data.isComplete
                    ? "Your profile is complete!"
                    : "Complete your profile"
        );

        setText(
            q(".progress-description p"),
            value === null
                ? "Profile completion data is not available."
                : missing
                    ? `Remaining: ${missing}`
                    : "Keep your profile up to date."
        );

        const link = q(".progress-description a");

        if (link) {
            link.href = "profile.html";
            link.textContent = "View Profile";
        }
    }

    function clearDashboard() {

        [
            "learningCount",
            "teachingCount",
            "sessionCount",
            "matchCount",
            "dashboardSavedCount"
        ].forEach(id => setText(id, "—"));

        renderProgress(null);

        renderCollection(
            sessionsPanel, [], "Sessions unavailable"
        );

        renderCollection(
            activityPanel, [], "Activity unavailable"
        );

        setText(
            q("#notificationPanel .dropdown-empty p"),
            "Notifications unavailable"
        );

        setText(
            q("#notificationPanel .dropdown-empty span"),
            "Waiting for dashboard data."
        );
    }

    async function loadDashboard() {

        if (signingOut) return;

        refreshController?.abort();

        const controller = new AbortController();

        refreshController = controller;

        const current = ++generation;

        authorized = false;

        clearDashboard();

        notice("Connecting to your Uprevix account...");

        try {

            const auth = await request("/auth/me", {
                signal: controller.signal
            });

            if (current !== generation) return;

            if (!auth.user || !auth.user.id) {
                throw new Error("Account unavailable");
            }

            renderIdentity(auth.user);

            const endpoints = [
                "stats",
                "matches",
                "sessions",
                "exchanges",
                "activity",
                "profile-completion"
            ];

            const results = await Promise.allSettled(
                endpoints.map(endpoint =>
                    request(`/dashboard/${endpoint}`, {
                        signal: controller.signal
                    })
                )
            );

            if (current !== generation) return;

            const failures = results.filter(
                result => result.status === "rejected"
            );

            if (failures.some(result => result.reason.status === 401)) {

                location.replace("login.html");
                return;
            }

            if (failures.some(result => result.reason.status === 403)) {

                notice(
                    "Your account is signed in. Live dashboard data is " +
                    "currently restricted to authorized local demo accounts."
                );

                return;
            }

            if (failures.length) {
                throw new Error("Dashboard data unavailable");
            }

            const [
                stats,
                matches,
                sessions,
                exchanges,
                activity,
                completion
            ] = results.map(result => result.value);

            const data = stats.data;

            setText("learningCount", count(data.learningSkills));
            setText("teachingCount", count(data.teachingSkills));
            setText("sessionCount", count(data.completedSessions));
            setText("matchCount", count(matches.total));

            setText(
                "dashboardSavedCount",
                count(data.savedSkills)
            );

            renderProgress(completion.data);

            renderCollection(
                sessionsPanel,
                sessions.data,
                "No upcoming sessions",
                session => ({
                    title: session.skillName,
                    detail:
                        `${session.type} · ` +
                        `${formatDate(session.scheduledAt)} · ` +
                        `${session.durationMinutes} min`
                })
            );

            renderCollection(
                activityPanel,
                activity.data,
                "No recent activity",
                item => ({
                    title: item.title,
                    detail:
                        `${item.description} · ` +
                        formatDate(item.createdAt)
                })
            );

            setText(
                q("#notificationPanel .dropdown-empty p"),
                `${count(data.unreadNotifications)} unread notifications`
            );

            setText(
                q("#notificationPanel .dropdown-empty span"),
                "Notification count from your account."
            );

            authorized = true;

            notice(
                `Live dashboard connected. ` +
                `Pending exchanges: ${count(exchanges.summary.pendingCount)}. ` +
                `Active exchanges: ${count(data.activeExchanges)}. ` +
                `Other workspace pages may still be previews.`
            );

            console.log("UPREVIX LIVE DASHBOARD READY");

        } catch (error) {

            if (current !== generation) return;

            if (error.status === 401) {
                location.replace("login.html");
                return;
            }

            clearDashboard();

            notice(
                "Unable to load dashboard. Check that the backend " +
                "and MySQL are running, then refresh this page."
            );
        }
    }

    const routes = {
        "My Profile": "profile.html",
        "My Skills": "skills.html",
        "Skill Matches": "matches.html",
        "Sessions": "sessions.html",
        "Session Booking": "sessions.html",
        "Messages": "messages.html",
        "Notifications": "notifications.html",
        "Settings": "settings.html"
    };

    document.querySelectorAll("[data-upcoming]").forEach(button => {

        button.addEventListener("click", () => {

            const feature = button.dataset.upcoming;

            if (authorized && routes[feature]) {

                location.assign(routes[feature]);
                return;
            }

            closeSidebar(false);
            closeDropdowns();

            setText("upcomingTitle", feature);

            setText(
                "upcomingMessage",
                "This workspace feature is not connected " +
                "for your account yet."
            );

            if (!upcoming?.open) upcoming?.showModal();
        });
    });

    $("closeUpcomingModal")?.addEventListener("click", () => {
        upcoming?.close();
    });

    $("upcomingOkay")?.addEventListener("click", () => {
        upcoming?.close();
    });

    function openLogout() {

        closeSidebar(false);
        closeDropdowns();

        setText("logoutTitle", "Log out of Uprevix?");

        setText(
            logout?.querySelector("p"),
            "You will be signed out of your current session."
        );

        if (!logout?.open) logout?.showModal();
    }

    $("logoutButton")?.addEventListener("click", openLogout);
    $("profileLogout")?.addEventListener("click", openLogout);

    $("cancelLogout")?.addEventListener("click", () => {
        logout?.close();
    });

    const confirmLogout = logout?.querySelector(".btn-primary");

    confirmLogout?.addEventListener("click", async event => {

        event.preventDefault();

        if (signingOut) return;

        signingOut = true;
        authorized = false;

        refreshController?.abort();
        generation++;

        confirmLogout.setAttribute("aria-disabled", "true");

        try {

            await request("/auth/logout", {
                method: "POST"
            });

            clearDashboard();

            location.replace("login.html");

        } catch (error) {

            if (error.status === 401) {
                location.replace("login.html");
                return;
            }

            setText(
                logout.querySelector("p"),
                "Logout failed. Please try again."
            );

        } finally {

            signingOut = false;

            confirmLogout.removeAttribute("aria-disabled");
        }
    });

    document.addEventListener("keydown", event => {

        if (event.key !== "Escape") return;

        if (upcoming?.open || logout?.open) return;

        closeDropdowns();
        closeSidebar();
    });

    sidebar?.addEventListener("keydown", event => {

        if (
            event.key !== "Tab" ||
            !mobile.matches ||
            !sidebar.classList.contains("open")
        ) return;

        const items = [...sidebar.querySelectorAll(
            "a[href], button:not([disabled])"
        )].filter(element => element.getClientRects().length);

        if (!items.length) return;

        const first = items[0];
        const last = items[items.length - 1];

        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    window.addEventListener("pageshow", event => {
        if (event.persisted) loadDashboard();
    });

    icons();
    loadDashboard();
});
