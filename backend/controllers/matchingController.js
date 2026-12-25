const {
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");

const {
    fetchSkillMatches,
    sortMatches
} = require("../services/matchingService");

async function getMatches(req, res) {

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        const userId = Number(req.user?.id);

        if (
            !isLocalSettingsEnvironment() ||

            ![
                "127.0.0.1",
                "::1",
                "::ffff:127.0.0.1"
            ].includes(req.socket?.remoteAddress) ||

            !isValidUserId(userId) ||

            !isNotificationDemoAccount(req.user)
        ) {

            return res.status(403).json({
                success: false,
                message: "Matching access is restricted"
            });
        }

        let matches = await fetchSkillMatches(userId);

        const search = String(
            req.query.search || ""
        ).trim().toLowerCase();

        const type = req.query.type || "all";

        const minScore = Number(
            req.query.minScore || 0
        );

        const sort = req.query.sort || "highest";

        // Search filter

        if (search) {

            matches = matches.filter(match => {

                const searchableText = [

                    match.name,
                    match.headline,
                    match.experience,

                    ...match.learningMatches.map(
                        skill => skill.name
                    ),

                    ...match.teachingMatches.map(
                        skill => skill.name
                    )

                ].filter(Boolean)
                    .join(" ")
                    .toLowerCase();

                return searchableText.includes(search);
            });
        }

        // Match type filter

        if (type !== "all") {

            matches = matches.filter(
                match => match.matchType === type
            );
        }

        // Minimum score filter

        matches = matches.filter(
            match => match.matchPercentage >= minScore
        );

        matches = sortMatches(matches, sort);

        return res.status(200).json({

            success: true,

            total: matches.length,

            mutualCount: matches.filter(
                match => match.matchType === "mutual"
            ).length,

            learningCount: matches.filter(
                match => match.matchType === "learning"
            ).length,

            teachingCount: matches.filter(
                match => match.matchType === "teaching"
            ).length,

            data: matches
        });

    } catch (error) {

        console.error(
            "Matching error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch skill matches"
        });
    }
}

module.exports = {
    getMatches
};