"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const {
        $, request, element, icon, text,
        refreshIcons, login, capitalize
    } = window.UprevixLive;

    let catalog = [];
    let saved = new Set();
    let auth = "loading";
    let category = "all";
    let savedOnly = false;
    let busy = false;
    let selected = null;
    let catalogReady = false;
    let toastTimer;

    const grid = $("skillsGrid");
    const modal = $("skillModal");

    function toast(message) {

        clearTimeout(toastTimer);

        text("toastMessage", message);

        $("exploreToast").hidden = false;

        toastTimer = setTimeout(() => {
            $("exploreToast").hidden = true;
        }, 4000);
    }

    function key(value) {
        return String(value || "").trim().toLowerCase();
    }

    function updateCategories() {

        const container = document.querySelector(".category-filters");

        const categories = new Map([["all", "All Skills"]]);

        catalog.forEach(skill => {

            if (skill.category) {
                categories.set(key(skill.category), skill.category);
            }
        });

        container.replaceChildren();

        if (!categories.has(category)) category = "all";

        categories.forEach((label, value) => {

            const button = element(
                "button",
                `category-btn ${category === value ? "active" : ""}`,
                label
            );

            button.type = "button";
            button.dataset.category = value;

            button.setAttribute(
                "aria-pressed", String(category === value)
            );

            button.addEventListener("click", () => {

                category = value;

                render();
            });

            container.append(button);
        });
    }

    function bookmarkButton(skill) {

        const marked = saved.has(Number(skill.id));

        const button = element(
            "button",
            `bookmark-btn tooltip ${marked ? "saved" : ""}`
        );

        button.type = "button";

        button.disabled = busy || auth === "loading";

        button.setAttribute("aria-pressed", String(marked));

        button.setAttribute(
            "aria-label",
            marked ? "Remove saved skill" : "Save skill"
        );

        button.dataset.tooltip =
            marked ? "Remove saved skill" : "Save skill";

        button.append(icon(marked ? "bookmark-check" : "bookmark"));

        button.addEventListener("click", () => toggleSaved(skill.id));

        return button;
    }

    function card(skill) {

        const node = element("article", "skill-card");
        const header = element("div", "skill-card-header");
        const image = element("div", "skill-card-icon");
        const footer = element("div", "skill-card-footer");

        image.append(icon("book-open"));

        header.append(image, bookmarkButton(skill));

        const details = element(
            "button",
            "skill-details-btn",
            "View Details"
        );

        details.type = "button";

        details.append(icon("arrow-up-right"));

        details.addEventListener("click", () => openDetails(skill));

        footer.append(details);

        node.append(
            header,
            element("span", "skill-category", capitalize(skill.category)),
            element("h3", "", skill.name),
            element("p", "", skill.description || "No description available."),
            footer
        );

        return node;
    }

    function render() {

        const query = key($("skillSearch").value);

        let result = catalog.filter(skill => {

            const value = key(
                `${skill.name} ${skill.category} ${skill.description || ""}`
            );

            return (
                value.includes(query) &&
                (category === "all" || key(skill.category) === category) &&
                (!savedOnly || saved.has(Number(skill.id)))
            );
        });

        const sort = $("sortFilter").value;

        if (sort === "az" || sort === "za") {

            result.sort((a, b) =>
                (sort === "az" ? 1 : -1) *
                a.name.localeCompare(b.name)
            );
        }

        grid.replaceChildren();

        if (catalogReady) {

            result.forEach(item => grid.append(card(item)));
        }

        grid.hidden = !catalogReady || !result.length;

        $("emptyState").hidden = !catalogReady || result.length > 0;

        text(
            "resultsCount",
            catalogReady
                ? `${result.length} skills found`
                : "Skill catalog unavailable"
        );

        text("savedCount", auth === "signed-in" ? saved.size : "—");

        $("savedFilter").classList.toggle("active", savedOnly);

        $("savedFilter").setAttribute(
            "aria-pressed", String(savedOnly)
        );

        $("clearSearch").hidden = !query;

        updateCategories();

        refreshIcons();
    }

    function updateModalSave() {

        if (!selected) return;

        const marked = saved.has(Number(selected.id));

        const button = $("modalSave");

        button.replaceChildren(
            icon(marked ? "bookmark-check" : "bookmark"),
            document.createTextNode(
                marked ? "Remove Saved Skill" : "Save Skill"
            )
        );

        button.disabled = busy || auth === "loading";

        refreshIcons();
    }

    function openDetails(skill) {

        selected = skill;

        $("modalIcon").replaceChildren(icon("book-open"));

        text("modalTitle", skill.name);
        text("modalCategory", capitalize(skill.category));

        text(
            "modalDescription",
            skill.description || "No description available."
        );

        text("modalLevel", "Not specified");

        $("modalTopics").closest(".modal-topics").hidden = true;

        $("modalLearn").href = auth === "signed-in"
            ? `skills.html?add=${encodeURIComponent(skill.id)}`
            : "login.html";

        updateModalSave();

        if (!modal.open) modal.showModal();
    }

    async function toggleSaved(id) {

        id = Number(id);

        if (auth === "guest") {

            login();

            return;
        }

        if (auth !== "signed-in" || busy) {

            toast("Account data unavailable. Refresh and retry.");

            return;
        }

        if (!catalog.some(skill => Number(skill.id) === id)) return;

        busy = true;

        render();

        updateModalSave();

        try {

            const result = await request(
                `/skills/saved/${id}`,
                saved.has(id) ? "DELETE" : "POST"
            );

            if (result.saved === true) {

                saved.add(id);

                toast("Skill saved to your account.");

            } else if (result.saved === false) {

                saved.delete(id);

                toast("Skill removed from saved list.");

            } else {

                throw new Error("Unexpected response");
            }

        } catch (error) {

            if (error.status === 401) {

                login();

                return;
            }

            toast("Unable to confirm bookmark change. Refresh before retrying.");

        } finally {

            busy = false;

            render();

            updateModalSave();
        }
    }

    async function load() {

        catalogReady = false;
        auth = "loading";
        saved.clear();

        render();

        try {

            const result = await request("/skills");

            if (!Array.isArray(result.data)) {
                throw new Error("Catalog unavailable");
            }

            catalog = result.data;

            catalogReady = true;

            const initial = new URLSearchParams(location.search)
                .get("category");

            if (initial) category = key(initial);

        } catch {

            toast("Unable to retrieve skill catalog.");
        }

        try {

            const result = await request("/auth/me");

            if (!result.user?.id) throw new Error("Unknown account");

            const bookmarks = await request("/skills/saved");

            if (!Array.isArray(bookmarks.data)) {
                throw new Error("Bookmarks unavailable");
            }

            saved = new Set(bookmarks.data.map(skill => Number(skill.id)));

            auth = "signed-in";

            const actions = document.querySelector(".nav-actions");

            const dashboard = element("a", "btn btn-outline", "Dashboard");
            const skills = element("a", "btn btn-primary", "My Skills");

            dashboard.href = "dashboard.html";
            skills.href = "skills.html";

            actions.replaceChildren(dashboard, skills);

        } catch (error) {

            auth = error.status === 401 ? "guest" : "unavailable";
        }

        if (catalogReady) {

            console.log("UPREVIX LIVE EXPLORE READY");
        }

        render();
    }

    $("levelFilter").closest(".filter-select").hidden = true;

    $("sortFilter").options[0].textContent = "Catalog Order";

    $("skillSearch").addEventListener("input", render);

    $("sortFilter").addEventListener("change", render);

    $("clearSearch").addEventListener("click", () => {

        $("skillSearch").value = "";

        render();
    });

    $("savedFilter").addEventListener("click", () => {

        if (auth === "guest") {

            login();

            return;
        }

        if (auth !== "signed-in") {

            toast("Saved skills are unavailable.");

            return;
        }

        savedOnly = !savedOnly;

        render();
    });

    $("resetFilters").addEventListener("click", () => {

        category = "all";
        savedOnly = false;

        $("skillSearch").value = "";
        $("sortFilter").value = "default";

        render();
    });

    $("closeModal").addEventListener("click", () => modal.close());

    $("modalSave").addEventListener("click", () => {

        if (selected) toggleSaved(selected.id);
    });

    window.addEventListener("pageshow", event => {

        if (event.persisted && !busy) load();
    });

    if (new URLSearchParams(location.search).get("focus") === "search") {
        $("skillSearch").focus();
    }

    load();
});
