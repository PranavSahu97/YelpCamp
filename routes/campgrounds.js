const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Campground = require("../models/campground");
const Comment = require("../models/comment");
const middleware = require("../middleware");
const upload = require("../middleware/upload");
const storage = require("../lib/storage");
const geocode = require("../lib/geocode");

const PER_PAGE = 12;

function escapeRegex(text) {
    return String(text).replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

// Only these fields may be set from a form (prevents mass assignment, e.g. of author)
function pickFields(body) {
    return {
        name: String(body.name || ""),
        price: body.price === undefined || body.price === "" ? undefined : Number(body.price),
        // Only http(s) URLs come from the form. /uploads/ paths are set solely from storage.save(),
        // otherwise a user could point at (and later delete) someone else's uploaded file.
        image: /^https?:\/\//i.test(String(body.image || "").trim()) ? String(body.image).trim() : "",
        description: String(body.description || ""),
        location: String(body.location || "")
    };
}

// Stores an uploaded file (if any) and returns its URL; throws storage.UploadError for bad files.
async function storeUpload(req) {
    return req.file ? storage.save(req.file.buffer) : null;
}

//INDEX - list campgrounds, paginated, optional name search
router.get("/", async function (req, res) {
    const filter = {};
    const search = req.query.search ? String(req.query.search).slice(0, 100) : "";
    if (search) {
        filter.name = new RegExp(escapeRegex(search), "i");
    }
    const total = await Campground.countDocuments(filter);
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
    const campgrounds = await Campground.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PER_PAGE)
        .limit(PER_PAGE);
    res.render("campgrounds/index.ejs", {
        campgrounds,
        page: "campgrounds",
        currentPage: page,
        pages,
        search,
        noMatch: search && total < 1 ? "No campgrounds matched your search, please try again." : null
    });
});

//CREATE
router.post("/", middleware.isLoggedIn, upload, async function (req, res) {
    const data = pickFields(req.body);
    let uploaded = null;
    try {
        uploaded = await storeUpload(req);
        if (uploaded) data.image = uploaded;
        const coords = await geocode(data.location);
        if (coords) Object.assign(data, coords);
        data.author = { id: req.user._id, username: req.user.username };
        await Campground.create(data);
        res.redirect("/campgrounds");
    } catch (err) {
        if (uploaded) await storage.remove(uploaded);
        if (err.name !== "ValidationError" && !(err instanceof storage.UploadError)) throw err;
        req.flash("error", err.message);
        res.redirect("/campgrounds/new");
    }
});

//NEW
router.get("/new", middleware.isLoggedIn, function (req, res) {
    res.render("campgrounds/new.ejs");
});

//SHOW
router.get("/:id", async function (req, res) {
    const campground = await Campground.findById(req.params.id).populate("comments");
    if (!campground) {
        return res.status(404).render("error.ejs", { status: 404, message: "Campground not found" });
    }
    res.render("campgrounds/show.ejs", { campground, title: campground.name });
});

//EDIT
router.get("/:id/edit", middleware.checkCampgroundOwnership, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    res.render("campgrounds/edit.ejs", { campground });
});

//UPDATE
router.put("/:id", middleware.checkCampgroundOwnership, upload, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    const data = pickFields(req.body);
    let uploaded = null;
    try {
        uploaded = await storeUpload(req);
        if (uploaded) data.image = uploaded;
        else if (!data.image) data.image = campground.image;   // keep current image
        if (data.location !== (campground.location || "")) {
            const coords = await geocode(data.location);
            data.lat = coords ? coords.lat : undefined;
            data.lng = coords ? coords.lng : undefined;
        }
        const oldImage = campground.image;
        campground.set(data);
        await campground.save();
        if (data.image !== oldImage) await storage.remove(oldImage);
        res.redirect("/campgrounds/" + campground._id);
    } catch (err) {
        if (uploaded) await storage.remove(uploaded);
        if (err.name !== "ValidationError" && !(err instanceof storage.UploadError)) throw err;
        req.flash("error", err.message);
        res.redirect("/campgrounds/" + campground._id + "/edit");
    }
});

//DESTROY
router.delete("/:id", middleware.checkCampgroundOwnership, async function (req, res) {
    const campground = await Campground.findById(req.params.id);
    if (campground) {
        // trusted(): developer-built operator, exempt from sanitizeFilter
        await Comment.deleteMany({ _id: mongoose.trusted({ $in: campground.comments }) });
        await campground.deleteOne();
        await storage.remove(campground.image);
    }
    res.redirect("/campgrounds");
});

module.exports = router;
