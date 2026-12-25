"use strict";

document.addEventListener("DOMContentLoaded", async () => {

    const L = window.UprevixLive;

    if (!L) {
        console.error("Live API helper missing");
        return;
    }

    const $ = id => document.getElementById(id);

    const text = (id, value) => {
        if ($(id)) $(id).textContent = value;
    };

    const node = (tag, className, value) => {
        const el = document.createElement(tag);
        el.className = className;
        if (value !== undefined) {
            el.textContent = String(value);
        }
        return el;
    };

    let matches = [];
    let exchanges = [];
    let ready = false;
    let busy = false;
    let filter = "all";

    const grid = $("matchesGrid");

    if (!grid) return;

    const banner = node(
        "div",
        "stat-card",
        "Connecting to your account..."
    );

    banner.setAttribute("role", "status");

    document.querySelector(".matches-content")
        ?.prepend(banner);

    L.workspace(() => busy);

    const disable = id => {
        if ($(id)) $(id).disabled = true;
    };

    [
        "requestMatchExchange",
        "reportMatchProfile",
        "hideMatchProfile",
        "manageBlockedProfiles",
        "exchangeRequestFields",
        "reportMatchFields"
    ].forEach(disable);

    function unavailable(message) {

        ready = false;
        matches = [];
        exchanges = [];

        banner.textContent = message;

        [
            "totalMatchesCount",
            "mutualMatchesCount",
            "exchangeRequestsCount"
        ].forEach(id => text(id, "—"));

        text("matchResultsCount", "Matches unavailable");
        text("matchesEmptyTitle", "Matches unavailable");
        text("matchesEmptyMessage", message);

        grid.replaceChildren();

        if ($("matchesEmpty")) {
            $("matchesEmpty").hidden = false;
        }

        disable("refreshMatches");
    }

    function render() {

        if (!ready) return;

        const search = (
            $("matchSearch")?.value || ""
        ).trim().toLowerCase();

        const score = Number(
            $("matchScoreFilter")?.value || 0
        );

        const requested = new Set(
            exchanges.map(item => Number(item.partnerId))
        );

        const result = matches.filter(item => {

            const skills = [
                ...(item.learningMatches || []),
                ...(item.teachingMatches || [])
            ];

            const searchable = [
                item.name,
                item.headline,
                ...skills.map(skill => skill.name)
            ].join(" ").toLowerCase();

            return searchable.includes(search)
                && Number(item.matchPercentage) >= score
                && (
                    filter === "all" ||
                    (filter === "mutual" && item.isMutual) ||
                    (filter === "requested" &&
                        requested.has(Number(item.id)))
                );
        });

        const sort = $("matchSort")?.value;

        result.sort((a, b) => {

            if (sort === "az") {
                return String(a.name).localeCompare(
                    String(b.name)
                );
            }

            if (sort === "mutual") {
                return Number(b.isMutual) -
                    Number(a.isMutual) ||
                    b.matchPercentage - a.matchPercentage;
            }

            return b.matchPercentage - a.matchPercentage;
        });

        grid.replaceChildren();

        for (const item of result) {

            const card = node("article", "match-card");

            card.append(
                node("h3", "", item.name),
                node(
                    "p",
                    "",
                    item.headline || "Uprevix demo member"
                ),
                node(
                    "h2",
                    "",
                    `${item.matchPercentage}% Match`
                ),
                node(
                    "p",
                    "",
                    "Learn: " +
                    (item.learningMatches || [])
                        .map(skill => skill.name)
                        .join(", ")
                ),
                node(
                    "p",
                    "",
                    "Teach: " +
                    (item.teachingMatches || [])
                        .map(skill => skill.name)
                        .join(", ")
                )
            );

            grid.append(card);
        }

        text(
            "matchResultsCount",
            `${result.length} matches found`
        );

        if ($("matchesEmpty")) {
            $("matchesEmpty").hidden = result.length > 0;
        }

        text("matchesEmptyTitle", "No matches found");

        text(
            "matchesEmptyMessage",
            "Add skills or change your filters."
        );
    }

    async function load() {

        if (busy) return;

        busy = true;

        try {

            const [matchResponse, exchangeResponse] =
                await Promise.all([
                    L.request("/matches"),
                    L.request("/exchanges")
                ]);

            matches = Array.isArray(matchResponse)
                ? matchResponse
                : matchResponse.data;

            exchanges = Array.isArray(exchangeResponse)
                ? exchangeResponse
                : exchangeResponse.data;

            if (
                !Array.isArray(matches) ||
                !Array.isArray(exchanges)
            ) {
                throw new Error("Invalid API response");
            }

            ready = true;

            banner.textContent =
                "Live demo matches connected. " +
                "Exchange actions are pending verification.";

            text("totalMatchesCount", matches.length);

            text(
                "mutualMatchesCount",
                matches.filter(item => item.isMutual).length
            );

            text("exchangeRequestsCount", exchanges.length);

            if ($("refreshMatches")) {
                $("refreshMatches").disabled = false;
            }

            render();

        } catch (error) {

            if (Number(error.status || error.statusCode) === 401) {
                L.login();
                return;
            }

            unavailable(
                "Live matches are unavailable for this account. " +
                "Access is restricted to authorized local demo accounts."
            );

        } finally {
            busy = false;
        }
    }

    $("refreshMatches")?.addEventListener("click", load);

    ["matchSearch", "matchScoreFilter", "matchSort"]
        .forEach(id => {
            $(id)?.addEventListener("input", render);
            $(id)?.addEventListener("change", render);
        });

    document.querySelectorAll("[data-match-filter]")
        .forEach(button => {

            button.addEventListener("click", () => {

                filter = button.dataset.matchFilter;

                document.querySelectorAll("[data-match-filter]")
                    .forEach(item => {

                        item.classList.toggle(
                            "active",
                            item === button
                        );

                        item.setAttribute(
                            "aria-pressed",
                            String(item === button)
                        );
                    });

                render();
            });
        });

    $("resetMatchFilters")?.addEventListener("click", () => {

        if ($("matchSearch")) $("matchSearch").value = "";
        if ($("matchScoreFilter")) $("matchScoreFilter").value = "0";
        if ($("matchSort")) $("matchSort").value = "score";

        document.querySelector('[data-match-filter="all"]')
            ?.click();
    });

    $("clearMatchSearch")?.addEventListener("click", () => {
        $("matchSearch").value = "";
        render();
    });

    $("matchingInfoButton")?.addEventListener("click", () => {
        $("matchingInfoModal")?.showModal();
    });

    $("closeMatchingInfo")?.addEventListener("click", () => {
        $("matchingInfoModal")?.close();
    });

    try {

        const response = await L.request("/auth/me");

        const user =
            response.user ||
            response.data?.user ||
            response.data ||
            response;

        L.account(user);

        await load();

    } catch {

        unavailable("Unable to verify your account.");

    }

    console.log("UPREVIX LIVE MATCHES READY");
});
