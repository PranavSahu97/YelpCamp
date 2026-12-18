var Campground = require("../models/campground");
var Comment = require("../models/comment");

//all the middleware goes here
var middlewareObj = {};

// Express 5 removed res.redirect("back"). Only follow a same-host Referer, else fall back.
middlewareObj.back = function(req, res, fallback) {
    var target = fallback || "/campgrounds";
    var referer = req.get("Referer");
    if (referer) {
        try {
            var url = new URL(referer);
            if (url.host === req.get("Host")) {
                target = url.pathname + url.search;
            }
        } catch (err) {
            // malformed Referer: use fallback
        }
    }
    res.redirect(target);
};

middlewareObj.checkCampgroundOwnership = async function(req,res,next) {
    if (!req.isAuthenticated()) {
        req.flash("error", "You need to be logged in to do that");
        return middlewareObj.back(req, res);
    }
    try {
        const foundCampground = await Campground.findById(req.params.id);
        if (foundCampground && foundCampground.author.id && foundCampground.author.id.equals(req.user._id)) {
            return next();
        }
        req.flash("error", foundCampground ? "You don't have the permission to do that" : "Campground not found");
    } catch (err) {
        req.flash("error", "Campground not found");
    }
    middlewareObj.back(req, res);
}

middlewareObj.checkCommentOwnership = async function(req,res,next) {
    if (!req.isAuthenticated()) {
        req.flash("error", "You need to be logged in to do that");
        return middlewareObj.back(req, res);
    }
    try {
        const foundComment = await Comment.findById(req.params.comment_id);
        if (foundComment && foundComment.author.id && foundComment.author.id.equals(req.user._id)) {
            return next();
        }
        req.flash("error", foundComment ? "You don't have permission to do that" : "Comment not found");
    } catch (err) {
        req.flash("error", "Comment not found");
    }
    middlewareObj.back(req, res);
}

middlewareObj.isLoggedIn = function(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    req.flash("error", "You need to be logged in to do that");
    res.redirect("/login");
}

module.exports = middlewareObj;
