var express = require("express");
var mongoose = require("mongoose");
var router = express.Router();
var Campground = require("../models/campground");
var Comment = require("../models/comment");
var middleware = require("../middleware");

// Define escapeRegex function for search feature
function escapeRegex(text) {
    return String(text).replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
};

// Only these fields may be set from a form (prevents mass assignment, e.g. of author)
function pickCampgroundFields(body) {
    return {
        name: String(body.name || ""),
        price: String(body.price || ""),
        image: String(body.image || ""),
        description: String(body.description || "")
    };
}

//INDEX - show all campgrounds
router.get("/", async function (req, res) {
    var noMatch = null;
    var filter = {};
    if (req.query.search) {
        filter.name = new RegExp(escapeRegex(String(req.query.search).slice(0, 100)), 'i');
    }
    const allCampgrounds = await Campground.find(filter);
    if (req.query.search && allCampgrounds.length < 1) {
        noMatch = "No campgrounds matched your search, please try again.";
    }
    res.render("campgrounds/index.ejs", { campgrounds: allCampgrounds, noMatch: noMatch });
});

//CREATE - add new campgrounds to DB
router.post("/", middleware.isLoggedIn, async function (req, res) {
    var newCampground = pickCampgroundFields(req.body);
    newCampground.author = {
        id: req.user._id,
        username: req.user.username
    };
    try {
        await Campground.create(newCampground);
        res.redirect("/campgrounds");
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", err.message);
        res.redirect("/campgrounds/new");
    }
});


//NEW - show form to create campground
router.get("/new", middleware.isLoggedIn,function (req, res) {
    res.render("campgrounds/new.ejs");
});


//SHOW-  shows more info about one campground
router.get("/:id", async function (req, res) {
    const foundCampground = await Campground.findById(req.params.id).populate("comments");
    if (!foundCampground) {
        return res.status(404).render("error.ejs", { status: 404, message: "Campground not found" });
    }
    res.render("campgrounds/show.ejs", { campground: foundCampground });
});

//EDIT CAMPGROUND ROUTE
router.get("/:id/edit", middleware.checkCampgroundOwnership, async function (req, res) {
    const foundCampground = await Campground.findById(req.params.id);
    res.render("campgrounds/edit.ejs", {campground: foundCampground});
});

//UPDATE CAMPGROUND ROUTE
router.put("/:id", middleware.checkCampgroundOwnership, async function (req, res) {
    try {
        await Campground.findByIdAndUpdate(req.params.id, pickCampgroundFields(req.body.campground || {}), { runValidators: true });
        res.redirect("/campgrounds/" + req.params.id);
    } catch (err) {
        if (err.name !== "ValidationError") throw err;
        req.flash("error", err.message);
        res.redirect("/campgrounds/" + req.params.id + "/edit");
    }
});

//DESTROY CAMPGROUND ROUTE
router.delete("/:id", middleware.checkCampgroundOwnership, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (campground) {
        // trusted(): developer-built operator, exempt from sanitizeFilter
        await Comment.deleteMany({ _id: mongoose.trusted({ $in: campground.comments }) });
        await campground.deleteOne();
    }
    res.redirect("/campgrounds");
});


module.exports = router;
