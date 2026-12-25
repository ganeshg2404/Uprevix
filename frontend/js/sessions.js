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

    let sessions = [];
    let ready = false;
    let filter = "upcoming";
    let month = new Date();
    let selected = new Date();

    const grid = $("sessionsGrid");

    if (!grid) return;

    const banner = node(
        "div",
        "stat-card",
        "Connecting to your account..."
    );

    banner.setAttribute("role", "status");

    document.querySelector(".sessions-content")
        ?.prepend(banner);

    L.workspace();

    [
        "bookSessionButton",
        "bookSelectedDate",
        "bookSessionFields",
        "cancelSelectedSession",
        "rescheduleSelectedSession",
        "completeSelectedSession"
    ].forEach(id => {
        if ($(id)) $(id).disabled = true;
    });

    const statIds = [
        "upcomingSessionsCount",
        "completedSessionsCount",
        "totalLearningHours",
        "cancelledSessionsCount"
    ];

    statIds.forEach(id => text(id, "—"));

    function dateKey(date) {

        return [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, "0"),
            String(date.getDate()).padStart(2, "0")
        ].join("-");
    }

    function formatDate(value) {

        const date = new Date(value);

        return Number.isNaN(date.getTime())
            ? "Unavailable"
            : date.toLocaleString("en-IN");
    }

    function renderCalendar() {

        const calendar = $("calendarDays");

        if (!calendar) return;

        calendar.replaceChildren();

        const year = month.getFullYear();
        const m = month.getMonth();

        text(
            "calendarMonth",
            month.toLocaleDateString("en-IN", {
                month: "long",
                year: "numeric"
            })
        );

        const offset =
            (new Date(year, m, 1).getDay() + 6) % 7;

        const days = new Date(year, m + 1, 0).getDate();

        const cells =
            Math.ceil((offset + days) / 7) * 7;

        for (let i = 0; i < cells; i++) {

            const date = new Date(
                year, m, i - offset + 1
            );

            const button = node(
                "button",
                "calendar-day",
                date.getDate()
            );

            button.type = "button";

            button.classList.toggle(
                "other-month",
                date.getMonth() !== m
            );

            button.classList.toggle(
                "today",
                dateKey(date) === dateKey(new Date())
            );

            button.classList.toggle(
                "selected",
                dateKey(date) === dateKey(selected)
            );

            button.setAttribute(
                "aria-label",
                date.toLocaleDateString("en-IN")
            );

            button.addEventListener("click", () => {
                selected = date;
                renderCalendar();
                renderDaily();
            });

            calendar.append(button);
        }
    }

    function renderDaily() {

        text(
            "selectedCalendarDate",
            selected.toLocaleDateString("en-IN")
        );

        const list = $("dailySessionsList");

        if (!list) return;

        list.replaceChildren();

        if (!ready) {

            list.append(node(
                "p",
                "",
                "Session information unavailable."
            ));

            return;
        }

        const result = sessions.filter(item =>
            dateKey(new Date(item.scheduledAt)) ===
                dateKey(selected)
        );

        if (!result.length) {

            list.append(node(
                "p", "", "No sessions on this date."
            ));
        }

        for (const item of result) {

            list.append(node(
                "p",
                "",
                `${item.skillName} — ${formatDate(item.scheduledAt)}`
            ));
        }
    }

    function render() {

        if (!ready) return;

        const search = (
            $("sessionSearch")?.value || ""
        ).toLowerCase();

        const type = $("sessionTypeFilter")?.value || "all";

        const result = sessions.filter(item =>

            (filter === "all" || item.status === filter)

            && (type === "all" || item.type === type)

            && [
                item.skillName,
                item.partnerName
            ].join(" ").toLowerCase().includes(search)
        );

        const sort = $("sessionSort")?.value;

        result.sort((a, b) => {

            if (sort === "az") {
                return String(a.skillName).localeCompare(
                    String(b.skillName)
                );
            }

            return sort === "latest"
                ? new Date(b.scheduledAt) - new Date(a.scheduledAt)
                : new Date(a.scheduledAt) - new Date(b.scheduledAt);
        });

        grid.replaceChildren();

        for (const item of result) {

            const card = node("article", "session-card");

            card.append(
                node("h3", "", item.skillName),
                node("p", "", item.partnerName),
                node("p", "", formatDate(item.scheduledAt)),
                node("p", "", `${item.durationMinutes} minutes`),
                node("p", "", item.status)
            );

            grid.append(card);
        }

        grid.hidden = result.length === 0;

        if ($("sessionsEmpty")) {
            $("sessionsEmpty").hidden = result.length > 0;
        }

        text(
            "sessionResultsCount",
            `${result.length} sessions found`
        );

        renderDaily();
    }

    function unavailable() {

        ready = false;
        sessions = [];

        banner.textContent =
            "Live sessions are unavailable for this account. " +
            "Access is restricted to authorized local demo accounts.";

        statIds.forEach(id => text(id, "—"));

        grid.replaceChildren();
        grid.hidden = true;

        text("sessionResultsCount", "Sessions unavailable");
        text("sessionsEmptyTitle", "Sessions unavailable");

        text(
            "sessionsEmptyMessage",
            "Authorized demo access is required."
        );

        text(
            "sessionExchangeList",
            "Exchange information unavailable."
        );

        renderDaily();
    }

    $("previousMonth")?.addEventListener("click", () => {
        month = new Date(
            month.getFullYear(),
            month.getMonth() - 1, 1
        );
        renderCalendar();
    });

    $("nextMonth")?.addEventListener("click", () => {
        month = new Date(
            month.getFullYear(),
            month.getMonth() + 1, 1
        );
        renderCalendar();
    });

    $("calendarToday")?.addEventListener("click", () => {
        month = new Date();
        selected = new Date();
        renderCalendar();
        renderDaily();
    });

    document.querySelectorAll("[data-session-filter]")
        .forEach(button => {

            button.addEventListener("click", () => {

                filter = button.dataset.sessionFilter;

                document.querySelectorAll("[data-session-filter]")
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

    ["sessionSearch", "sessionTypeFilter", "sessionSort"]
        .forEach(id => {
            $(id)?.addEventListener("input", render);
            $(id)?.addEventListener("change", render);
        });

    $("clearSessionSearch")?.addEventListener("click", () => {
        $("sessionSearch").value = "";
        render();
    });

    $("resetSessionFilters")?.addEventListener("click", () => {

        if ($("sessionSearch")) $("sessionSearch").value = "";
        if ($("sessionTypeFilter")) $("sessionTypeFilter").value = "all";
        if ($("sessionSort")) $("sessionSort").value = "nearest";

        document.querySelector('[data-session-filter="upcoming"]')
            ?.click();
    });

    renderCalendar();

    try {

        const authResponse = await L.request("/auth/me");

        const user =
            authResponse.user ||
            authResponse.data?.user ||
            authResponse.data ||
            authResponse;

        L.account(user);

        const [sessionResponse, statResponse, exchangeResponse] =
            await Promise.all([
                L.request("/sessions"),
                L.request("/sessions/stats"),
                L.request("/exchanges")
            ]);

        sessions = sessionResponse.data;

        const stats = statResponse.data;
        const exchanges = exchangeResponse.data;

        if (
            !Array.isArray(sessions) ||
            !Array.isArray(exchanges) ||
            !stats
        ) {
            throw new Error("Invalid API response");
        }

        ready = true;

        for (const id of statIds) {
            const key = id.replace(/Count$/, "");
            text(id, stats[key] ?? "—");
        }

        banner.textContent =
            "Live demo sessions connected. " +
            "Booking actions are pending verification.";

        const list = $("sessionExchangeList");

        if (list) {

            list.replaceChildren();

            for (const item of exchanges) {

                list.append(node(
                    "p",
                    "",
                    `${item.partnerName} — ${item.status}`
                ));
            }

            if (!exchanges.length) {
                list.textContent = "No exchange requests.";
            }
        }

        render();

    } catch (error) {

        if (Number(error.status || error.statusCode) === 401) {
            L.login();
        }

        unavailable();
    }

    console.log("UPREVIX LIVE SESSIONS READY");

});
