"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const $ = id => document.getElementById(id);
    const q = selector => document.querySelector(selector);

    const API = ["localhost", "127.0.0.1"].includes(location.hostname)
        ? `http://${location.hostname}:5000/api`
        : "/api";

    let profile = null;
    let saving = false;
    let signingOut = false;
    let revision = 0;
    let toastTimer;

    const editModal = $("editProfileModal");
    const editForm = $("editProfileForm");
    const fields = $("editProfileFields");
    const logoutModal = $("logoutModal");
    const sidebar = $("dashboardSidebar");
    const overlay = $("sidebarOverlay");
    const menu = $("dashboardMenuToggle");

    const mobile = window.matchMedia("(max-width: 950px)");

    const fieldIds = {
        name: "editName",
        headline: "editHeadline",
        bio: "editBio",
        experience: "editExperience",
        goal: "editGoal",
        availability: "editAvailability"
    };

    $("editName").maxLength = 100;
    $("editHeadline").maxLength = 150;
    $("editBio").maxLength = 1000;

    function setText(target, value) {
        const element = typeof target === "string" ? $(target) : target;
        if (element) element.textContent = String(value);
    }

    function icons() {
        window.lucide?.createIcons();
    }

    function notice(message) {
        setText(q(".dashboard-demo-notice p"), message);
    }

    function toast(message, error = false) {

        const element = $("profileToast");

        clearTimeout(toastTimer);

        setText("profileToastMessage", message);

        element.classList.toggle("error", error);
        element.hidden = false;

        toastTimer = setTimeout(() => {
            element.hidden = true;
        }, 4000);
    }

    function node(tag, className, value) {

        const element = document.createElement(tag);

        if (className) element.className = className;
        if (value !== undefined) element.textContent = value;

        return element;
    }

    function icon(name) {

        const element = document.createElement("i");

        element.setAttribute("data-lucide", name);
        element.setAttribute("aria-hidden", "true");

        return element;
    }

    async function request(endpoint, options = {}) {

        const response = await fetch(`${API}${endpoint}`, {
            credentials: "include",
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
            ...options
        });

        if (!response.ok) {

            const error = new Error("Request failed");

            error.status = response.status;

            throw error;
        }

        const result = await response.json();

        if (result.success !== true) {
            throw new Error("Invalid API response");
        }

        return result;
    }

    function initials(name) {

        const words = String(name || "").trim().split(/\s+/);

        return words.length > 1
            ? [...words[0]][0] + [...words.at(-1)][0]
            : [...words[0]].slice(0, 2).join("");
    }

    function renderSkills(id, skills, type) {

        const container = $(id);

        container.replaceChildren();

        if (!skills.length) {

            container.append(
                node("p", "profile-empty", "No skills added yet.")
            );
        }

        skills.forEach(skill => {

            const card = node("div", "profile-skill-item");
            const image = node("div", "profile-skill-icon");
            const info = node("div", "profile-skill-info");

            image.append(
                icon(type === "learning"
                    ? "book-open"
                    : "graduation-cap")
            );

            info.append(
                node("h3", "", skill.name),
                node("p", "", skill.level || "")
            );

            card.append(image, info);
            container.append(card);
        });

        const button = node(
            "button",
            "btn btn-outline",
            "Manage Skills"
        );

        button.type = "button";
        button.dataset.addSkill = type;

        container.append(button);
    }

    function renderProfile() {

        if (!profile) return;

        const name = profile.name || "Uprevix Member";

        ["profileName", "sidebarUserName", "dropdownUserName"]
            .forEach(id => setText(id, name));

        ["profileAvatar", "sidebarAvatar", "headerAvatar"]
            .forEach(id => setText(id, initials(name).toUpperCase()));

        setText(
            q("#profilePanel .dropdown-heading p"),
            profile.email || "Signed-in account"
        );

        setText("profileHeadline", profile.headline || "Uprevix Member");
        setText("profileBio", profile.bio || "No bio added yet.");
        setText("profileExperience", profile.experience || "Not selected");
        setText("profileGoal", profile.goal || "Not selected");
        setText("profileAvailability", profile.availability || "Not selected");

        const learning = Array.isArray(profile.learningSkills)
            ? profile.learningSkills : [];

        const teaching = Array.isArray(profile.teachingSkills)
            ? profile.teachingSkills : [];

        const interests = Array.isArray(profile.interests)
            ? profile.interests : [];

        setText("profileLearningCount", learning.length);
        setText("profileTeachingCount", teaching.length);

        const interestContainer = $("profileInterests");

        interestContainer.replaceChildren();

        if (!interests.length) {
            interestContainer.append(
                node("p", "profile-empty", "No interests added yet.")
            );
        }

        interests.forEach(interest => {

            const tag = node("span", "profile-interest-tag");

            tag.append(
                icon("check"),
                document.createTextNode(interest)
            );

            interestContainer.append(tag);
        });

        renderSkills("learningSkillsList", learning, "learning");
        renderSkills("teachingSkillsList", teaching, "teaching");

        const completion = profile.completion;
        const percentage = completion?.percentage;

        const valid = Number.isFinite(percentage)
            && percentage >= 0
            && percentage <= 100;

        setText(
            "completionPercentage",
            valid ? `${percentage}%` : "—"
        );

        $("completionFill").style.width =
            valid ? `${percentage}%` : "0%";

        if (valid) {

            $("completionTrack").setAttribute(
                "aria-valuenow", String(percentage)
            );

            setText(
                "completionMessage",
                `${completion.completedFields} of ` +
                `${completion.totalFields} profile sections completed.`
            );

        } else {

            $("completionTrack").removeAttribute("aria-valuenow");
            setText("completionMessage", "Completion unavailable.");
        }

        fields.disabled = false;

        icons();
    }

    function clearProfile() {

        profile = null;
        fields.disabled = true;

        [
            "profileName",
            "sidebarUserName",
            "dropdownUserName",
            "profileHeadline",
            "profileBio",
            "profileExperience",
            "profileGoal",
            "profileAvailability",
            "completionPercentage",
            "profileLearningCount",
            "profileTeachingCount"
        ].forEach(id => setText(id, "—"));

        ["profileAvatar", "sidebarAvatar", "headerAvatar"]
            .forEach(id => setText(id, "•"));

        setText(
            q("#profilePanel .dropdown-heading p"),
            "Account unavailable"
        );

        document.querySelectorAll(".profile-statistics strong")
            .forEach(element => setText(element, "—"));

        [
            "profileInterests",
            "learningSkillsList",
            "teachingSkillsList"
        ].forEach(id => $(id).replaceChildren());

        $("completionFill").style.width = "0%";
        $("completionTrack").removeAttribute("aria-valuenow");

        setText("completionMessage", "Waiting for profile data.");

        setText(
            q("#notificationPanel .dropdown-empty p"),
            "Notification integration pending"
        );

        setText(
            q("#notificationPanel .dropdown-empty span"),
            ""
        );
    }

    async function loadProfile() {

        if (saving || signingOut) return;

        const current = ++revision;

        clearProfile();

        notice("Connecting to your profile...");

        try {

            const result = await request("/profile/me");

            if (current !== revision) return;

            if (!result.profile?.id) {
                throw new Error("Profile unavailable");
            }

            profile = result.profile;

            renderProfile();

            notice(
                "Live profile connected. Skill management and " +
                "other workspace integrations are still pending."
            );

            console.log("UPREVIX LIVE PROFILE READY");

        } catch (error) {

            if (current !== revision) return;

            if (error.status === 401) {
                location.replace("login.html");
                return;
            }

            notice(
                "Profile unavailable. Check the backend " +
                "and refresh this page."
            );
        }
    }

    function closeDropdowns() {

        ["notificationPanel", "profilePanel"].forEach(id => {
            $(id).hidden = true;
        });

        ["notificationButton", "profileButton"].forEach(id => {
            $(id).setAttribute("aria-expanded", "false");
        });
    }

    function toggleDropdown(buttonId, panelId) {

        const panel = $(panelId);
        const open = panel.hidden;

        closeDropdowns();

        panel.hidden = !open;

        $(buttonId).setAttribute(
            "aria-expanded", String(open)
        );
    }

    $("notificationButton").addEventListener("click", event => {

        event.stopPropagation();

        toggleDropdown("notificationButton", "notificationPanel");
    });

    $("profileButton").addEventListener("click", event => {

        event.stopPropagation();

        toggleDropdown("profileButton", "profilePanel");
    });

    document.addEventListener("click", event => {

        if (!event.target.closest(
            "#notificationPanel, #profilePanel, " +
            "#notificationButton, #profileButton"
        )) {
            closeDropdowns();
        }
    });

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

        $("sidebarClose").focus();
    });

    $("sidebarClose").addEventListener("click", closeSidebar);
    overlay.addEventListener("click", closeSidebar);

    mobile.addEventListener("change", () => {
        if (!mobile.matches) closeSidebar();
    });

    sidebar.addEventListener("keydown", event => {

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
        const last = items.at(-1);

        if (event.shiftKey && document.activeElement === first) {

            event.preventDefault();
            last.focus();

        } else if (!event.shiftKey && document.activeElement === last) {

            event.preventDefault();
            first.focus();
        }
    });

    function updateBioCount() {
        setText("bioCount", $("editBio").value.length);
    }

    $("editBio").addEventListener("input", updateBioCount);

    function openEdit() {

        if (!profile || saving || signingOut) {

            toast("Profile is not available yet.", true);

            return;
        }

        closeDropdowns();
        closeSidebar();

        for (const [key, id] of Object.entries(fieldIds)) {

            const element = $(id);
            const value = profile[key] || "";

            if (element.tagName === "SELECT") {

                element.querySelectorAll("[data-live-option]")
                    .forEach(option => option.remove());

                if (
                    value &&
                    ![...element.options].some(option => option.value === value)
                ) {

                    const option = new Option(value, value);

                    option.dataset.liveOption = "true";

                    element.add(option);
                }
            }

            element.value = value;
        }

        const interestContainer = q(".interest-options");

        interestContainer.querySelectorAll("[data-live-interest]")
            .forEach(element => element.remove());

        const interests = profile.interests || [];

        interests.forEach(value => {

            const exists = [
                ...document.querySelectorAll('input[name="interests"]')
            ].some(input => input.value === value);

            if (exists) return;

            const label = node("label", "interest-option");
            const input = document.createElement("input");

            label.dataset.liveInterest = "true";

            input.type = "checkbox";
            input.name = "interests";
            input.value = value;

            label.append(input, node("span", "", value));
            interestContainer.append(label);
        });

        document.querySelectorAll('input[name="interests"]')
            .forEach(input => {
                input.checked = interests.includes(input.value);
            });

        updateBioCount();

        fields.disabled = false;

        if (!editModal.open) editModal.showModal();
    }

    editForm.addEventListener("submit", async event => {

        event.preventDefault();

        if (!profile || saving || signingOut) return;

        if (!editForm.reportValidity()) return;

        const values = {};

        for (const [key, id] of Object.entries(fieldIds)) {
            values[key] = $(id).value.trim();
        }

        values.interests = [
            ...document.querySelectorAll('input[name="interests"]:checked')
        ].map(input => input.value);

        if (values.name.length < 2 || values.interests.length > 15) {

            toast("Check your name and selected interests.", true);
            return;
        }

        const changes = {};

        for (const [key, value] of Object.entries(values)) {

            const previous = profile[key] ??
                (key === "interests" ? [] : "");

            if (JSON.stringify(previous) !== JSON.stringify(value)) {
                changes[key] = value;
            }
        }

        if (!Object.keys(changes).length) {

            editModal.close();
            toast("No changes to save.");

            return;
        }

        saving = true;
        fields.disabled = true;

        try {

            const result = await request("/profile/me", {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(changes)
            });

            if (!result.profile?.id) {
                throw new Error("Profile update unavailable");
            }

            profile = result.profile;

            renderProfile();

            editModal.close();

            toast("Profile saved successfully.");

        } catch (error) {

            if (error.status === 401) {

                location.replace("login.html");
                return;
            }

            toast(
                "Unable to confirm profile update. Refresh before retrying.",
                true
            );

        } finally {

            saving = false;
            fields.disabled = !profile;
        }
    });

    function upcoming(feature) {

        closeDropdowns();
        closeSidebar();

        setText("upcomingTitle", feature);

        setText(
            "upcomingMessage",
            "Live integration for this feature is pending."
        );

        if (!$("upcomingModal").open) {
            $("upcomingModal").showModal();
        }
    }

    document.addEventListener("click", event => {

        if (event.target.closest("[data-edit-profile]")) {

            openEdit();
            return;
        }

        if (event.target.closest("[data-add-skill]")) {

            location.assign("skills.html");
            return;
        }

        const button = event.target.closest("[data-upcoming]");

        if (button) upcoming(button.dataset.upcoming);
    });

    ["closeEditProfile", "cancelEditProfile"].forEach(id => {

        $(id).addEventListener("click", () => {
            if (!saving) editModal.close();
        });
    });

    editModal.addEventListener("cancel", event => {
        if (saving) event.preventDefault();
    });

    ["closeUpcomingModal", "upcomingOkay"].forEach(id => {

        $(id).addEventListener("click", () => {
            $("upcomingModal").close();
        });
    });

    function openLogout() {

        if (saving || signingOut) return;

        closeDropdowns();
        closeSidebar();

        setText("logoutTitle", "Log out of Uprevix?");

        setText(
            logoutModal.querySelector("p"),
            "Your current session will end."
        );

        if (!logoutModal.open) logoutModal.showModal();
    }

    $("logoutButton").addEventListener("click", openLogout);
    $("profileLogout").addEventListener("click", openLogout);

    $("cancelLogout").addEventListener("click", () => {
        if (!signingOut) logoutModal.close();
    });

    logoutModal.querySelector(".btn-primary")
        .addEventListener("click", async event => {

            event.preventDefault();

            if (signingOut || saving) return;

            signingOut = true;
            revision++;

            try {

                await request("/auth/logout", {
                    method: "POST"
                });

                clearProfile();

                location.replace("login.html");

            } catch (error) {

                if (error.status === 401) {

                    location.replace("login.html");
                    return;
                }

                setText(
                    logoutModal.querySelector("p"),
                    "Logout failed. Please try again."
                );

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

    setText(
        "dashboardShortcut",
        /Mac|iPhone|iPad/i.test(navigator.platform)
            ? "⌘ K" : "Ctrl K"
    );

    window.addEventListener("pageshow", event => {
        if (event.persisted) loadProfile();
    });

    icons();

    loadProfile();
});
