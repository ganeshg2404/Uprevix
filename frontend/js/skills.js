"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const {
        $, request, element, icon, text,
        refreshIcons, login, capitalize, account, workspace
    } = window.UprevixLive;

    const grid = $("mySkillsGrid");
    const modal = $("manageSkillModal");
    const fields = $("manageSkillFields");
    const name = $("manageSkillName");

    const levels = ["beginner", "intermediate", "advanced"];

    let catalog = [];
    let skills = [];
    let active = "all";
    let selected = null;
    let deleting = null;
    let loaded = false;
    let busy = false;
    let toastTimer;

    workspace(() => busy);

    function notice(message) {

        document.querySelector(".dashboard-demo-notice p")
            .textContent = message;
    }

    function toast(message, error = false) {

        clearTimeout(toastTimer);

        text("skillsToastMessage", message);

        $("skillsToast").classList.toggle("error", error);
        $("skillsToast").hidden = false;

        toastTimer = setTimeout(() => {
            $("skillsToast").hidden = true;
        }, 4000);
    }

    function errorMessage(message) {

        text("skillFormError", message);

        $("skillFormError").hidden = !message;
    }

    function action(actionName, skill) {

        const button = element(
            "button",
            `skill-action-btn tooltip ${actionName}`
        );

        button.type = "button";
        button.dataset.skillAction = actionName;
        button.dataset.recordId = String(skill.id);

        button.setAttribute(
            "aria-label",
            `${actionName} ${skill.name}`
        );

        button.disabled = busy;

        button.append(
            icon(actionName === "edit" ? "pencil" : "trash-2")
        );

        return button;
    }

    function card(skill) {

        const node = element("article", "my-skill-card");
        const top = element("div", "my-skill-card-top");
        const image = element("div", "my-skill-icon");
        const actions = element("div", "my-skill-actions");
        const proficiency = element("div", "skill-proficiency");
        const bars = element("div", "proficiency-bars");
        const footer = element("div", "my-skill-card-footer");

        image.append(
            icon(skill.type === "learning"
                ? "book-open"
                : "graduation-cap")
        );

        actions.append(
            action("edit", skill),
            action("delete", skill)
        );

        top.append(image, actions);

        for (let i = 0; i < 3; i++) {

            const bar = element("span");

            if (i <= levels.indexOf(skill.level)) {
                bar.classList.add("filled");
            }

            bars.append(bar);
        }

        proficiency.append(
            bars,
            element("span", "proficiency-label", capitalize(skill.level))
        );

        footer.append(
            element(
                "span",
                `skill-type-tag ${skill.type}`,
                capitalize(skill.type)
            )
        );

        node.append(
            top,
            element("h3", "", skill.name),
            proficiency,
            footer
        );

        return node;
    }

    function render() {

        const learning = skills.filter(s => s.type === "learning").length;
        const teaching = skills.filter(s => s.type === "teaching").length;

        for (const [id, value] of Object.entries({

            totalSkillsCount: skills.length,
            learningSkillsCount: learning,
            teachingSkillsCount: teaching,
            allTabCount: skills.length,
            learningTabCount: learning,
            teachingTabCount: teaching

        })) {

            text(id, loaded ? value : "—");
        }

        const query = $("mySkillsSearch").value.trim().toLowerCase();
        const level = $("skillsLevelFilter").value.toLowerCase();

        let filtered = skills.filter(skill => {

            return (
                skill.name.toLowerCase().includes(query) &&
                (active === "all" || skill.type === active) &&
                (level === "all" || skill.level === level)
            );
        });

        const sort = $("skillsSort").value;

        if (sort === "az" || sort === "za") {

            filtered.sort((a, b) =>
                (sort === "az" ? 1 : -1) *
                a.name.localeCompare(b.name)
            );
        }

        if (sort === "level") {

            filtered.sort((a, b) =>
                levels.indexOf(b.level) - levels.indexOf(a.level)
            );
        }

        grid.replaceChildren();

        if (loaded) filtered.forEach(skill => grid.append(card(skill)));

        grid.hidden = !loaded || !filtered.length;

        $("mySkillsEmpty").hidden =
            loaded && filtered.length > 0;

        $("skillsEmptyAction").hidden =
            !loaded || busy || skills.length > 0;

        text(
            "skillsResultsCount",
            loaded
                ? `Showing ${filtered.length} of ${skills.length} skills`
                : "Skill data unavailable"
        );

        text(
            "skillsEmptyTitle",
            !loaded
                ? "Loading skills"
                : skills.length
                    ? "No Matching Skills"
                    : "Start Building Your Skillset"
        );

        text(
            "skillsEmptyMessage",
            !loaded
                ? "Waiting for your account data."
                : skills.length
                    ? "Try changing your filters."
                    : "Add a skill from the database catalog."
        );

        document.querySelectorAll("[data-open-skill]")
            .forEach(button => {
                button.disabled = !loaded || busy;
            });

        $("clearSkillsSearch").hidden = !query;

        document.querySelectorAll("[data-skill-filter]")
            .forEach(button => {

                const current = button.dataset.skillFilter === active;

                button.classList.toggle("active", current);
                button.setAttribute("aria-pressed", String(current));
            });

        refreshIcons();
    }

    async function load() {

        loaded = false;
        skills = [];

        render();

        try {

            const [auth, result, available] = await Promise.all([
                request("/auth/me"),
                request("/skills/my"),
                request("/skills")
            ]);

            if (
                !auth.user ||
                !Array.isArray(result.learningSkills) ||
                !Array.isArray(result.teachingSkills) ||
                !Array.isArray(available.data)
            ) {
                throw new Error("Invalid API data");
            }

            account(auth.user);

            catalog = available.data;

            skills = [
                ...result.learningSkills,
                ...result.teachingSkills
            ];

            loaded = true;

            notice("Live skill management connected to your account.");

            render();

            console.log("UPREVIX LIVE SKILLS READY");

        } catch (error) {

            if (error.status === 401) {

                login();

                return;
            }

            notice("Unable to load skills. Check the backend and refresh.");

            text("skillsEmptyTitle", "Skills unavailable");
        }
    }

    function openEditor(skill = null, preset = null) {

        if (!loaded || busy) return;

        selected = skill;

        fields.disabled = false;

        name.replaceChildren(new Option("Select a skill", ""));

        catalog.forEach(item => {
            name.add(new Option(item.name, String(item.id)));
        });

        name.value = skill
            ? String(skill.skillId)
            : preset || "";

        name.disabled = Boolean(skill);

        $("manageSkillType").value =
            skill?.type || (active === "teaching" ? "teaching" : "learning");

        $("manageSkillLevel").value =
            capitalize(skill?.level || "beginner");

        text("manageSkillTitle", skill ? "Edit Skill" : "Add New Skill");

        text("saveSkillLabel", skill ? "Save Changes" : "Add Skill");

        errorMessage("");

        if (!modal.open) modal.showModal();
    }

    $("manageSkillForm").addEventListener("submit", async event => {

        event.preventDefault();

        if (!loaded || busy) return;

        const skillId = Number(name.value);

        const type = $("manageSkillType").value;

        const level = $("manageSkillLevel").value.toLowerCase();

        if (
            !["learning", "teaching"].includes(type) ||
            !levels.includes(level) ||
            (!selected && !catalog.some(item => Number(item.id) === skillId))
        ) {

            errorMessage("Select a valid skill, type and level.");

            return;
        }

        if (
            selected &&
            selected.type === type &&
            selected.level === level
        ) {

            modal.close();

            toast("No changes to save.");

            return;
        }

        busy = true;

        fields.disabled = true;

        errorMessage("");

        try {

            if (selected) {

                await request(
                    `/skills/my/${selected.id}`,
                    "PATCH",
                    { type, level }
                );

            } else {

                await request(
                    "/skills/my",
                    "POST",
                    { skillId, type, level }
                );
            }

            modal.close();

            toast("Skill saved successfully.");

            await load();

        } catch (error) {

            if (error.status === 401) {

                login();

                return;
            }

            errorMessage(
                error.status === 409
                    ? "This skill and type already exist."
                    : "Unable to confirm the change. Refresh before retrying."
            );

        } finally {

            busy = false;
            fields.disabled = false;

            render();
        }
    });

    document.addEventListener("click", event => {

        if (event.target.closest("[data-open-skill]")) {

            openEditor();

            return;
        }

        const button = event.target.closest("[data-skill-action]");

        if (!button || busy) return;

        const skill = skills.find(
            item => String(item.id) === button.dataset.recordId
        );

        if (!skill) return;

        if (button.dataset.skillAction === "edit") {

            openEditor(skill);

        } else {

            deleting = skill;

            text(
                "deleteSkillMessage",
                `Remove ${skill.name} from your ${skill.type} skills?`
            );

            $("deleteSkillModal").showModal();
        }
    });

    $("confirmDeleteSkill").addEventListener("click", async () => {

        if (!deleting || busy) return;

        busy = true;

        $("confirmDeleteSkill").disabled = true;

        try {

            await request(
                `/skills/my/${deleting.id}`,
                "DELETE"
            );

            $("deleteSkillModal").close();

            deleting = null;

            toast("Skill removed successfully.");

            await load();

        } catch (error) {

            if (error.status === 401) {

                login();

                return;
            }

            text(
                "deleteSkillMessage",
                "Unable to confirm removal. Refresh before retrying."
            );

        } finally {

            busy = false;

            $("confirmDeleteSkill").disabled = false;

            render();
        }
    });

    ["closeManageSkill", "cancelManageSkill"].forEach(id => {

        $(id).addEventListener("click", () => {

            if (!busy) modal.close();
        });
    });

    $("cancelDeleteSkill").addEventListener("click", () => {

        if (!busy) $("deleteSkillModal").close();
    });

    [modal, $("deleteSkillModal")].forEach(dialog => {

        dialog.addEventListener("cancel", event => {

            if (busy) event.preventDefault();
        });
    });

    $("mySkillsSearch").addEventListener("input", render);
    $("skillsSort").addEventListener("change", render);
    $("skillsLevelFilter").addEventListener("change", render);

    $("clearSkillsSearch").addEventListener("click", () => {

        $("mySkillsSearch").value = "";

        render();
    });

    document.querySelectorAll("[data-skill-filter]").forEach(button => {

        button.addEventListener("click", () => {

            active = button.dataset.skillFilter;

            render();
        });
    });

    $("resetSkillsFilters").addEventListener("click", () => {

        active = "all";

        $("mySkillsSearch").value = "";
        $("skillsLevelFilter").value = "all";
        $("skillsSort").value = "default";

        render();
    });

    window.addEventListener("pageshow", event => {

        if (event.persisted && !busy) load();
    });

    load().then(() => {

        const url = new URL(location.href);

        const preset = url.searchParams.get("add");

        if (
            loaded &&
            preset &&
            catalog.some(item => String(item.id) === preset)
        ) {

            openEditor(null, preset);

            url.searchParams.delete("add");

            history.replaceState(null, "", url);
        }
    });

});
