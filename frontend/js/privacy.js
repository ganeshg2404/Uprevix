
/* ========================================
   UPREVIX - GLOBAL PRIVACY SYSTEM
======================================== */

(function () {

    function readData(key, fallback) {

        try {

            const value = localStorage.getItem(key);

            return value
                ? JSON.parse(value)
                : fallback;

        } catch {

            return fallback;

        }

    }

    function getHiddenProfiles() {

        const profiles = readData(
            "uprevix_hidden_profiles", []
        );

        return new Set(
            Array.isArray(profiles)
                ? profiles.map(String)
                : []
        );

    }

    function getBlockedProfiles() {

        const conversations = readData(
            "uprevix_conversations", []
        );

        if (!Array.isArray(conversations)) {
            return new Set();
        }

        return new Set(
            conversations
                .filter(chat =>
                    chat &&
                    chat.blocked === true &&
                    chat.partnerId != null
                )
                .map(chat => String(chat.partnerId))
        );

    }

    function isHidden(partnerId) {

        return getHiddenProfiles().has(
            String(partnerId)
        );

    }

    function isBlocked(partnerId) {

        return getBlockedProfiles().has(
            String(partnerId)
        );

    }

    function canInteract(partnerId) {

        if (
            partnerId == null ||
            String(partnerId).trim() === ""
        ) {
            return false;
        }

        return (
            !isHidden(partnerId) &&
            !isBlocked(partnerId)
        );

    }

    function filterPartners(partners) {

        if (!Array.isArray(partners)) {
            return [];
        }

        return partners.filter(partner => {

            if (!partner) return false;

            const id =
                partner.partnerId ?? partner.id;

            return canInteract(id);

        });

    }

    window.UprevixPrivacy = Object.freeze({

        isHidden,
        isBlocked,
        canInteract,
        filterPartners

    });

})();
