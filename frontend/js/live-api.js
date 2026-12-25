"use strict";

window.UprevixLive = (() => {

    const $ = id => document.getElementById(id);

    const API = ["localhost", "127.0.0.1"].includes(location.hostname)
        ? `http://${location.hostname}:5000/api`
        : "/api";

    async function request(endpoint, method = "GET", body) {

        const options = {
            method,
            credentials: "include",
            cache: "no-store",
            signal: AbortSignal.timeout(15000)
        };

        if (body !== undefined) {

            options.headers = {
                "Content-Type": "application/json"
            };

            options.body = JSON.stringify(body);
        }

        const response = await fetch(API + endpoint, options);

        if (!response.ok) {

            const error = new Error("API request failed");

            error.status = response.status;

            throw error;
        }

        const data = await response.json();

        if (data.success !== true) {
            throw new Error("Invalid API response");
        }

        return data;
    }

    function element(tag, className, value) {

        const node = document.createElement(tag);

        if (className) node.className = className;
        if (value !== undefined) node.textContent = value;

        return node;
    }

    function icon(name) {

        const node = document.createElement("i");

        node.setAttribute("data-lucide", name);
        node.setAttribute("aria-hidden", "true");

        return node;
    }

    function text(id, value) {

        if ($(id)) $(id).textContent = String(value);
    }

    function refreshIcons() {
        window.lucide?.createIcons();
    }

    function login() {
        location.replace("login.html");
    }

    function capitalize(value) {

        value = String(value || "");

        return value.charAt(0).toUpperCase() + value.slice(1);
    }

    function account(user) {

        const name = user.name || "Uprevix Member";

        const words = name.trim().split(/\s+/);

        const initials = words.length > 1
            ? [...words[0]][0] + [...words.at(-1)][0]
            : [...words[0]].slice(0, 2).join("");

        text("sidebarUserName", name);
        text("dropdownUserName", name);

        text("sidebarAvatar", initials.toUpperCase());
        text("headerAvatar", initials.toUpperCase());

        const heading = document.querySelector(
            "#profilePanel .dropdown-heading p"
        );

        if (heading) heading.textContent = "Signed-in account";
    }

    function workspace(isBusy = () => false) {

        const menu = $("dashboardMenuToggle");
        const sidebar = $("dashboardSidebar");
        const overlay = $("sidebarOverlay");
        const mobile = matchMedia("(max-width: 950px)");

        function closeDropdowns() {

            ["notificationPanel", "profilePanel"].forEach(id => {
                if ($(id)) $(id).hidden = true;
            });

            ["notificationButton", "profileButton"].forEach(id => {
                $(id)?.setAttribute("aria-expanded", "false");
            });
        }

        function closeSidebar() {

            const open = sidebar.classList.contains("open");

            sidebar.classList.remove("open", "show");

            document.body.classList.remove("sidebar-open");

            overlay.hidden = true;

            menu.setAttribute("aria-expanded", "false");

            if (open && mobile.matches) menu.focus();
        }

        menu.addEventListener("click", () => {

            if (!mobile.matches) return;

            if (sidebar.classList.contains("open")) {

                closeSidebar();

                return;
            }

            closeDropdowns();

            sidebar.classList.add("open");
            document.body.classList.add("sidebar-open");

            overlay.hidden = false;

            menu.setAttribute("aria-expanded", "true");

            $("sidebarClose")?.focus();
        });

        $("sidebarClose")?.addEventListener("click", closeSidebar);

        overlay.addEventListener("click", closeSidebar);

        mobile.addEventListener("change", () => {
            if (!mobile.matches) closeSidebar();
        });

        for (const [buttonId, panelId] of [
            ["notificationButton", "notificationPanel"],
            ["profileButton", "profilePanel"]
        ]) {

            $(buttonId)?.addEventListener("click", event => {

                event.stopPropagation();

                const open = $(panelId).hidden;

                closeDropdowns();

                $(panelId).hidden = !open;

                $(buttonId).setAttribute(
                    "aria-expanded", String(open)
                );
            });
        }

        document.addEventListener("click", event => {

            if (!event.target.closest(
                "#notificationPanel, #profilePanel, " +
                "#notificationButton, #profileButton"
            )) closeDropdowns();

            const button = event.target.closest("[data-upcoming]");

            if (!button) return;

            closeDropdowns();
            closeSidebar();

            text("upcomingTitle", button.dataset.upcoming);
            text("upcomingMessage", "Live integration is pending.");

            if (!$("upcomingModal").open) {
                $("upcomingModal").showModal();
            }
        });

        ["closeUpcomingModal", "upcomingOkay"].forEach(id => {

            $(id)?.addEventListener("click", () => {
                $("upcomingModal")?.close();
            });
        });

        function openLogout() {

            if (isBusy()) return;

            closeDropdowns();
            closeSidebar();

            text("logoutTitle", "Log out of Uprevix?");

            $("logoutModal").querySelector("p").textContent =
                "Your current session will end.";

            if (!$("logoutModal").open) {
                $("logoutModal").showModal();
            }
        }

        $("logoutButton")?.addEventListener("click", openLogout);
        $("profileLogout")?.addEventListener("click", openLogout);

        $("cancelLogout")?.addEventListener("click", () => {
            $("logoutModal").close();
        });

        let signingOut = false;

        $("logoutModal").querySelector(".btn-primary")
            .addEventListener("click", async event => {

                event.preventDefault();

                if (signingOut || isBusy()) return;

                signingOut = true;

                try {

                    await request("/auth/logout", "POST");

                    login();

                } catch (error) {

                    if (error.status === 401) {

                        login();

                        return;
                    }

                    $("logoutModal").querySelector("p").textContent =
                        "Logout failed. Please retry.";

                } finally {

                    signingOut = false;
                }
            });

        document.addEventListener("keydown", event => {

            if (
                event.key === "Escape" &&
                !document.querySelector("dialog[open]")
            ) {
                closeDropdowns();
                closeSidebar();
            }
        });

        sidebar.addEventListener("keydown", event => {

            if (
                event.key !== "Tab" ||
                !mobile.matches ||
                !sidebar.classList.contains("open")
            ) return;

            const items = [...sidebar.querySelectorAll(
                "a[href], button:not([disabled])"
            )].filter(node => node.getClientRects().length);

            if (!items.length) return;

            if (event.shiftKey && document.activeElement === items[0]) {

                event.preventDefault();
                items.at(-1).focus();

            } else if (
                !event.shiftKey &&
                document.activeElement === items.at(-1)
            ) {

                event.preventDefault();
                items[0].focus();
            }
        });

        const message = document.querySelector(
            "#notificationPanel .dropdown-empty p"
        );

        if (message) {
            message.textContent = "Notification integration pending";
        }

        const detail = document.querySelector(
            "#notificationPanel .dropdown-empty span"
        );

        if (detail) detail.textContent = "";

        text(
            "dashboardShortcut",
            /Mac|iPhone|iPad/i.test(navigator.platform)
                ? "⌘ K" : "Ctrl K"
        );
    }

    return Object.freeze({
        $,
        request,
        element,
        icon,
        text,
        refreshIcons,
        login,
        capitalize,
        account,
        workspace
    });

})();
