const allowedOrigins = new Set([

    "http://localhost:5500",

    "http://127.0.0.1:5500",

    "http://localhost:5000",

    "http://127.0.0.1:5000"

]);

function validateDashboardOrigin(req, res, next) {

    const origin = req.get("Origin");

    const fetchSite = req.get("Sec-Fetch-Site");

    if (

        (origin && !allowedOrigins.has(origin)) ||

        fetchSite === "cross-site"

    ) {

        return res.status(403).json({

            success: false,

            message: "Dashboard origin restricted"

        });
    }

    next();
}

function validateDashboardQuery(req, res, next) {

    if (Object.keys(req.query || {}).length > 0) {

        return res.status(400).json({

            success: false,

            message: "Dashboard query parameters are not supported"

        });
    }

    next();
}

module.exports = {

    validateDashboardOrigin,

    validateDashboardQuery

};