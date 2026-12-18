const Campground = require("../models/campground");
const Comment = require("../models/comment");

const middlewareObj = {};

// Express 5 removed res.redirect("back"). Only follow a same-host Referer, else fall back.
middlewareObj.back = function (req, res, fallback) {
    let target = fallback || "/campgrounds";
    const referer = req.get("Referer");
    if (referer) {
        try {
            const url = new URL(referer);
            if (url.host === req.get("Host")) {
                target = url.pathname + url.search;
            }
        } catch {
            // malformed Referer: use fallback
        }
    }
    res.redirect(target);
};

function ownerCheck(Model, idParam, label) {
    return async function (req, res, next) {
        if (!req.isAuthenticated()) {
            req.flash("error", "You need to be logged in to do that");
            return middlewareObj.back(req, res);
        }
        try {
            const found = await Model.findById(req.params[idParam]);
            if (found && found.author.id && found.author.id.equals(req.user._id)) {
                return next();
            }
            req.flash("error", found ? "You don't have permission to do that" : label + " not found");
        } catch {
            req.flash("error", label + " not found");
        }
        middlewareObj.back(req, res);
    };
}

middlewareObj.checkCampgroundOwnership = ownerCheck(Campground, "id", "Campground");
middlewareObj.checkCommentOwnership = ownerCheck(Comment, "comment_id", "Comment");

middlewareObj.isLoggedIn = function (req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    req.flash("error", "You need to be logged in to do that");
    res.redirect("/login");
};

module.exports = middlewareObj;
