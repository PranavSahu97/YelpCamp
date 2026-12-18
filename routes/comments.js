const express = require("express");
const router = express.Router({ mergeParams: true });
const Campground = require("../models/campground");
const Comment = require("../models/comment");
const middleware = require("../middleware");

function notFound(res) {
    return res.status(404).render("error.ejs", { status: 404, message: "Campground not found" });
}

function pickFields(body) {
    const c = body.comment || {};
    return { text: String(c.text || ""), rating: Number(c.rating) };
}

//Comments new
router.get("/new", middleware.isLoggedIn, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (!campground) return notFound(res);
    res.render("comments/new.ejs", { campground });
});

//Comments Create
router.post("/", middleware.isLoggedIn, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (!campground) return notFound(res);
    try {
        const comment = await Comment.create({
            ...pickFields(req.body),
            author: { id: req.user._id, username: req.user.username }
        });
        campground.comments.push(comment);
        await campground.save();
        await Campground.refreshRating(campground._id);
        req.flash("success", "Successfully added comment");
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", "A rating (1-5) and comment text (max 1000 characters) are required");
    }
    res.redirect("/campgrounds/" + campground._id);
});

//COMMENT EDIT
router.get("/:comment_id/edit", middleware.checkCommentOwnership, async function (req, res) {
    const comment = await Comment.findById(req.params.comment_id);
    res.render("comments/edit.ejs", { campground_id: req.params.id, comment });
});

//COMMENT UPDATE
router.put("/:comment_id", middleware.checkCommentOwnership, async function (req, res) {
    try {
        await Comment.findByIdAndUpdate(req.params.comment_id, pickFields(req.body), { runValidators: true });
        await Campground.refreshRating(req.params.id);
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", "A rating (1-5) and comment text (max 1000 characters) are required");
    }
    res.redirect("/campgrounds/" + req.params.id);
});

//COMMENT DESTROY
router.delete("/:comment_id", middleware.checkCommentOwnership, async function (req, res) {
    await Comment.findByIdAndDelete(req.params.comment_id);
    await Campground.findByIdAndUpdate(req.params.id, { $pull: { comments: req.params.comment_id } });
    await Campground.refreshRating(req.params.id);
    req.flash("success", "Comment deleted");
    res.redirect("/campgrounds/" + req.params.id);
});

module.exports = router;
