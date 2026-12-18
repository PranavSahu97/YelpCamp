var express = require("express");
var router = express.Router({mergeParams: true}); //solves the undefinded problem
var Campground = require("../models/campground");
var Comment = require("../models/comment");
var middleware = require("../middleware");

function notFound(res) {
    return res.status(404).render("error.ejs", { status: 404, message: "Campground not found" });
}

//===============
//COMMENTS ROUTES
//==============

//Comments new
router.get("/new", middleware.isLoggedIn, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (!campground) return notFound(res);
    res.render("comments/new.ejs", {campground: campground});
});


//Comments Create
router.post("/", middleware.isLoggedIn, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (!campground) return notFound(res);
    try {
        const comment = await Comment.create({
            text: String((req.body.comment || {}).text || ""),
            author: { id: req.user._id, username: req.user.username }
        });
        campground.comments.push(comment);
        await campground.save();
        req.flash("success", "Successfully added comment");
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", "Comment text is required (max 1000 characters)");
    }
    res.redirect("/campgrounds/" + campground._id);
});

//COMMENT EDIT
router.get("/:comment_id/edit", middleware.checkCommentOwnership, async function (req, res) {
    const foundComment = await Comment.findById(req.params.comment_id);
    res.render("comments/edit.ejs", { campground_id: req.params.id, comment: foundComment });
});

//COMMENT UPDATE
router.put("/:comment_id", middleware.checkCommentOwnership, async function (req, res) {
    try {
        await Comment.findByIdAndUpdate(req.params.comment_id,
            { text: String((req.body.comment || {}).text || "") }, { runValidators: true });
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", "Comment text is required (max 1000 characters)");
    }
    res.redirect("/campgrounds/" + req.params.id);
});

//COMMENT DESTROY ROUTE
router.delete("/:comment_id", middleware.checkCommentOwnership, async function (req, res) {
    await Comment.findByIdAndDelete(req.params.comment_id);
    await Campground.findByIdAndUpdate(req.params.id, { $pull: { comments: req.params.comment_id } });
    req.flash("success", "Comments deleted");
    res.redirect("/campgrounds/" + req.params.id);
});


module.exports = router;
