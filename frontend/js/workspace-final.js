"use strict";

window.UprevixFinalWorkspace = (() => {

    const L = window.UprevixLive;

    const $ = id => document.getElementById(id);

    function text(id, value) {
        if ($(id)) $(id).textContent = String(value);
    }

    function node(tag, className, value) {

        const element = document.createElement(tag);

        if (className) element.className = className;

        if (value !== undefined) {
            element.textContent = String(value);
        }

        return element;
    }

    function on(id, event, handler) {
        $(id)?.addEventListener(event, handler);
    }

    function disable(ids) {

        ids.forEach(id => {
            if ($(id)) $(id).disabled = true;
        });
    }

    function notice(message) {

        const element = document.querySelector(
            ".dashboard-demo-notice p"
        );

        if (element) {

            element.setAttribute("role", "status");

            element.textContent = message;
        }
    }

    function initials(name) {

        return String(name || "Member")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(word => word.charAt(0))
            .join("")
            .toUpperCase();
    }

    function date(value) {

        if (!value) return "";

        const parsed = new Date(value);

        return Number.isNaN(parsed.getTime())
            ? ""
            : parsed.toLocaleString("en-IN");
    }

    function handleError(error, feature) {

        if (error.status === 401) {
            L.login();
            return;
        }

        if (error.status === 403) {

            notice(
                `${feature} access is restricted to ` +
                "authorized local demo accounts."
            );

            return;
        }

        notice(
            `${feature} is currently unavailable. ` +
            "Please try again later."
        );
    }

    function activateTabs(selector, callback) {

        const tabs = document.querySelectorAll(selector);

        tabs.forEach(button => {

            button.addEventListener("click", () => {

                tabs.forEach(item => {

                    item.classList.toggle(
                        "active",
                        item === button
                    );

                    item.setAttribute(
                        "aria-pressed",
                        String(item === button)
                    );
                });

                callback(button);
            });
        });
    }

    // ========================================
    // MESSAGES INTEGRATION
    // ========================================

    async function messages() {

        let conversations = [];
        let active = null;
        let history = [];
        let filter = "all";
        let ready = false;
        let generation = 0;

        disable([
            "newConversationButton",
            "composeButton",
            "emptyChatCompose",
            "messageInput",
            "sendMessageButton",
            "reportChatFields",
            "chatOptionsButton"
        ]);

        const archived = document.querySelector(
            '[data-conversation-filter="archived"]'
        );

        if (archived) archived.disabled = true;

        text("conversationCount", "Unavailable");
        text("unreadCount", "—");

        $("conversationList")?.replaceChildren();

        if ($("activeChat")) $("activeChat").hidden = true;
        if ($("chatEmpty")) $("chatEmpty").hidden = false;

        on("chatComposer", "submit", event => {
            event.preventDefault();
        });

        function renderConversations() {

            if (!ready) return;

            const query = (
                $("conversationSearch")?.value || ""
            ).toLowerCase();

            const result = conversations.filter(item => {

                const content = [
                    item.partnerName,
                    item.learnSkill,
                    item.teachSkill
                ].join(" ").toLowerCase();

                return content.includes(query) &&
                    (
                        filter === "all" ||
                        (
                            filter === "unread" &&
                            item.unreadCount > 0
                        )
                    );
            });

            const list = $("conversationList");

            list.replaceChildren();

            for (const item of result) {

                const button = node(
                    "button",
                    "conversation-item"
                );

                button.type = "button";

                button.classList.toggle(
                    "active",
                    active?.id === item.id
                );

                button.classList.toggle(
                    "unread",
                    item.unreadCount > 0
                );

                const info = node(
                    "div",
                    "conversation-info"
                );

                info.append(
                    node("h3", "", item.partnerName),
                    node(
                        "p",
                        "",
                        item.lastMessage || "No messages yet"
                    )
                );

                button.append(
                    node(
                        "div",
                        "conversation-avatar",
                        initials(item.partnerName)
                    ),
                    info
                );

                button.addEventListener("click", () => {
                    openConversation(item);
                });

                list.append(button);
            }

            if (!result.length) {

                list.append(
                    node("p", "", "No conversations found.")
                );
            }

            text(
                "conversationCount",
                `${result.length} conversations shown`
            );
        }

        function renderHistory() {

            const list = $("chatMessageList");

            if (!list) return;

            list.replaceChildren();

            const query = (
                $("chatMessageSearch")?.value || ""
            ).toLowerCase();

            for (const item of history) {

                if (
                    !String(item.message)
                        .toLowerCase()
                        .includes(query)
                ) continue;

                const wrapper = node(
                    "div",
                    item.direction === "sent"
                        ? "chat-message sent"
                        : "chat-message received"
                );

                const content = node(
                    "div",
                    "message-content"
                );

                content.append(
                    node(
                        "div",
                        "message-bubble",
                        item.message
                    ),
                    node(
                        "div",
                        "message-meta",
                        date(item.createdAt)
                    )
                );

                wrapper.append(content);

                list.append(wrapper);
            }

            if (!list.children.length) {

                list.append(
                    node("p", "", "No messages to display.")
                );
            }

            text(
                "chatSearchResults",
                `${list.children.length} results`
            );
        }

        async function openConversation(item) {

            if (!ready) return;

            const version = ++generation;

            active = item;
            history = [];

            text("chatPartnerName", item.partnerName);

            text(
                "chatPartnerAvatar",
                initials(item.partnerName)
            );

            text("chatPartnerStatus", "Local demo conversation");

            text(
                "chatExchangeSkills",
                `${item.learnSkill} / ${item.teachSkill}`
            );

            $("chatEmpty").hidden = true;
            $("activeChat").hidden = false;

            $("messagingWorkspace")
                ?.classList.add("chat-open");

            $("chatQuickReplies")?.replaceChildren();

            const list = $("chatMessageList");

            list.replaceChildren(
                node("p", "", "Loading messages...")
            );

            const systemMessage = document.querySelector(
                ".chat-system-message p"
            );

            if (systemMessage) {

                systemMessage.textContent =
                    "Read-only local demo conversation.";
            }

            try {

                const response = await L.request(
                    `/messages/conversations/${item.id}/messages?limit=100`
                );

                if (version !== generation) return;

                if (!Array.isArray(response.data)) {
                    throw new Error("Invalid response");
                }

                history = response.data;

                renderHistory();
                renderConversations();

            } catch (error) {

                if (version !== generation) return;

                list.replaceChildren(
                    node("p", "", "Message history unavailable.")
                );

                handleError(error, "Messages");
            }
        }

        activateTabs(
            "[data-conversation-filter]",
            button => {

                filter = button.dataset.conversationFilter;

                renderConversations();
            }
        );

        on(
            "conversationSearch",
            "input",
            renderConversations
        );

        on("clearConversationSearch", "click", () => {

            $("conversationSearch").value = "";

            renderConversations();
        });

        on("chatBackButton", "click", () => {

            generation++;

            active = null;
            history = [];

            $("chatMessageList")?.replaceChildren();

            $("activeChat").hidden = true;
            $("chatEmpty").hidden = false;

            $("messagingWorkspace")
                ?.classList.remove("chat-open");

            renderConversations();
        });

        on("chatSearchButton", "click", () => {

            const panel = $("chatSearchPanel");

            panel.hidden = !panel.hidden;
        });

        on("closeChatSearch", "click", () => {

            $("chatSearchPanel").hidden = true;

            $("chatMessageSearch").value = "";

            renderHistory();
        });

        on("chatMessageSearch", "input", renderHistory);

        if ($("chatInfoButton")) {
            $("chatInfoButton").disabled = true;
        }

        try {

            const [response, unread] = await Promise.all([

                L.request("/messages/conversations?limit=100"),

                L.request("/messages/unread-count")

            ]);

            if (!Array.isArray(response.data)) {
                throw new Error("Invalid response");
            }

            conversations = response.data;

            ready = true;

            text(
                "unreadCount",
                unread.data.unreadMessages
            );

            notice(
                "Live demo conversations connected. " +
                "Message sending is pending verification."
            );

            renderConversations();

        } catch (error) {

            $("conversationList")?.replaceChildren(
                node("p", "", "Conversations unavailable.")
            );

            handleError(error, "Messages");
        }
    }

    // ========================================
    // NOTIFICATIONS INTEGRATION
    // ========================================

    async function notifications() {

        let items = [];
        let filter = "all";
        let ready = false;
        let loading = false;

        const countIds = [

            "totalNotificationsCount",
            "unreadNotificationsCount",
            "sessionNotificationsCount",
            "readNotificationsCount",
            "allNotificationTabCount",
            "unreadNotificationTabCount"

        ];

        countIds.forEach(id => text(id, "—"));

        disable([
            "markAllRead",
            "clearAllNotifications"
        ]);

        function render() {

            if (!ready) return;

            const query = (
                $("notificationSearch")?.value || ""
            ).toLowerCase();

            const result = items.filter(item =>

                (
                    filter === "all" ||
                    (
                        filter === "unread" &&
                        !item.isRead
                    ) ||
                    item.category === filter
                )

                && [
                    item.title,
                    item.message
                ].join(" ").toLowerCase().includes(query)
            );

            const sort = $("notificationSort")?.value;

            result.sort((a, b) => {

                if (sort === "unread") {
                    return Number(a.isRead) - Number(b.isRead);
                }

                return sort === "oldest"
                    ? new Date(a.createdAt) - new Date(b.createdAt)
                    : new Date(b.createdAt) - new Date(a.createdAt);
            });

            const list = $("notificationList");

            list.replaceChildren();

            for (const item of result) {

                const card = node(
                    "article",
                    "notification-item" +
                    (item.isRead ? "" : " unread")
                );

                const info = node(
                    "div",
                    "notification-info"
                );

                info.append(
                    node("h3", "", item.title),
                    node("p", "", item.message),
                    node(
                        "span",
                        "notification-category",
                        item.category
                    ),
                    node(
                        "p",
                        "notification-time",
                        date(item.createdAt)
                    )
                );

                card.append(info);

                list.append(card);
            }

            list.hidden = result.length === 0;

            $("notificationEmpty").hidden =
                result.length > 0;

            text(
                "notificationResultsCount",
                `${result.length} notifications shown`
            );

            text(
                "notificationEmptyTitle",
                "No notifications found"
            );

            text(
                "notificationEmptyMessage",
                "New notifications will appear here."
            );
        }

        async function load() {

            if (loading) return;

            loading = true;

            try {

                const [response, unread, session] =
                    await Promise.all([

                        L.request("/notifications?limit=100"),

                        L.request("/notifications/unread-count"),

                        L.request(
                            "/notifications?category=session&limit=1"
                        )

                    ]);

                if (!Array.isArray(response.data)) {
                    throw new Error("Invalid response");
                }

                items = response.data;

                const total = response.pagination.total;

                const unreadCount =
                    unread.data.unreadCount;

                text("totalNotificationsCount", total);

                text(
                    "unreadNotificationsCount",
                    unreadCount
                );

                text(
                    "sessionNotificationsCount",
                    session.pagination.total
                );

                text(
                    "readNotificationsCount",
                    total - unreadCount
                );

                text("allNotificationTabCount", total);

                text(
                    "unreadNotificationTabCount",
                    unreadCount
                );

                text(
                    "headerNotificationSummary",
                    `${unreadCount} unread notifications`
                );

                ready = true;

                $("refreshNotifications").disabled = false;

                notice(
                    "Live demo notifications connected. " +
                    "Showing the latest 100 notifications."
                );

                render();

            } catch (error) {

                ready = false;

                items = [];

                countIds.forEach(id => text(id, "—"));

                $("notificationList").replaceChildren();

                $("notificationList").hidden = true;

                $("notificationEmpty").hidden = false;

                text(
                    "notificationResultsCount",
                    "Notifications unavailable"
                );

                text(
                    "notificationEmptyTitle",
                    "Notifications unavailable"
                );

                text(
                    "notificationEmptyMessage",
                    "Live notification data is not available."
                );

                handleError(error, "Notifications");

            } finally {

                loading = false;
            }
        }

        activateTabs(
            "[data-notification-filter]",
            button => {

                filter = button.dataset.notificationFilter;

                render();
            }
        );

        on("notificationSearch", "input", render);

        on("notificationSort", "change", render);

        on("refreshNotifications", "click", load);

        on("clearNotificationSearch", "click", () => {

            $("notificationSearch").value = "";

            render();
        });

        on("resetNotificationFilters", "click", () => {

            $("notificationSearch").value = "";

            $("notificationSort").value = "newest";

            document.querySelector(
                '[data-notification-filter="all"]'
            )?.click();
        });

        await load();
    }

    // ========================================
    // SETTINGS AND PRIVACY INTEGRATION
    // ========================================

    async function settings(user) {

        const fields = [

            "exchangeNotifications",
            "sessionNotifications",
            "sessionReminders",
            "messageNotifications",
            "systemNotifications",
            "reduceMotion"

        ];

        disable([

            ...fields,

            "saveNotificationPreferences",
            "saveAppearancePreferences",
            "exportDemoData",
            "resetDemoData",
            "resetDataFields",
            "manageHiddenProfiles"

        ]);

        for (const id of fields) {

            if ($(id)) {

                $(id).checked = false;

                $(id).indeterminate = true;
            }
        }

        text("settingsUserName", user.name || "Member");

        text("settingsAvatar", initials(user.name));

        text("settingsLearningGoal", "—");

        text("hiddenProfilesCount", "—");

        text("localStorageSize", "—");

        text("localStorageItems", "Local data tools disabled");

        try {

            const response = await L.request("/profile/me");

            text(
                "settingsLearningGoal",
                response.profile?.goal || "Not configured"
            );

        } catch {
            text("settingsLearningGoal", "Unavailable");
        }

        try {

            const [preferences, hidden, blocked] =
                await Promise.all([

                    L.request("/settings"),

                    L.request("/privacy/hidden?limit=100"),

                    L.request("/privacy/blocked?limit=100")

                ]);

            for (const id of fields) {

                if ($(id) && typeof preferences.data[id] === "boolean") {

                    $(id).indeterminate = false;

                    $(id).checked = preferences.data[id];
                }
            }

            text(
                "hiddenProfilesCount",
                hidden.pagination.total
            );

            const list = $("settingsHiddenProfilesList");

            list.replaceChildren();

            for (const item of hidden.data) {

                list.append(
                    node(
                        "div",
                        "settings-hidden-item",
                        item.name
                    )
                );
            }

            if (!hidden.data.length) {

                list.append(node(
                    "p",
                    "",
                    "No hidden profiles."
                ));
            }

            list.append(node(
                "p",
                "",
                `Blocked profiles: ${blocked.pagination.total}`
            ));

            $("manageHiddenProfiles").disabled = false;

            notice(
                "Live demo settings connected. " +
                "Preferences and privacy lists are read-only for now."
            );

            on("manageHiddenProfiles", "click", () => {

                $("hiddenProfilesModal").showModal();
            });

            [
                "closeHiddenProfiles",
                "closeHiddenProfilesBottom"
            ].forEach(id => {

                on(id, "click", () => {

                    $("hiddenProfilesModal").close();
                });
            });

        } catch (error) {

            handleError(error, "Settings and privacy");
        }
    }

    // ========================================
    // AUTHENTICATED PAGE INITIALIZATION
    // ========================================

    async function start(page) {

        if (!L) {

            notice("Live API helper is missing.");

            return;
        }

        L.workspace();

        notice("Connecting to your account...");

        try {

            const response = await L.request("/auth/me");

            const user =
                response.user ||
                response.data?.user ||
                response.data ||
                response;

            if (!user.name) {

                throw new Error("Invalid account response");
            }

            L.account(user);

            if (page === "messages") {
                await messages();
            }

            if (page === "notifications") {
                await notifications();
            }

            if (page === "settings") {
                await settings(user);
            }

            L.refreshIcons();

            console.log(
                "UPREVIX FINAL WORKSPACE READY:",
                page
            );

        } catch (error) {

            handleError(error, "Workspace");
        }
    }

    return Object.freeze({ start });

})();
