const mongoose = require("mongoose");

// Either an http(s) URL or a file we stored ourselves under /uploads/
const IMAGE_RE = /^(https?:\/\/.+|\/uploads\/[a-f0-9]{32}\.(jpg|png|gif|webp))$/i;

const campgroundSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 100 },
    price: { type: Number, required: true, min: 0, max: 100000 },
    image: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000,
        validate: {
            validator: (v) => IMAGE_RE.test(v),
            message: "Image must be an uploaded file or an http(s) URL"
        }
    },
    description: { type: String, trim: true, maxlength: 2000 },
    location: { type: String, trim: true, maxlength: 200 },
    lat: { type: Number, min: -90, max: 90 },
    lng: { type: Number, min: -180, max: 180 },
    ratingAvg: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
    author: {
        id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        username: String
    },
    comments: [{ type: mongoose.Schema.Types.ObjectId, ref: "Comment" }]
});

// Recompute the cached average rating from the campground's comments.
campgroundSchema.statics.refreshRating = async function (id) {
    const campground = await this.findById(id).select("comments");
    if (!campground) return;
    const [agg] = await mongoose.model("Comment").aggregate([
        { $match: { _id: { $in: campground.comments }, rating: { $gte: 1 } } },
        { $group: { _id: null, avg: { $avg: "$rating" }, n: { $sum: 1 } } }
    ]);
    await this.updateOne({ _id: id }, {
        ratingAvg: agg ? Math.round(agg.avg * 10) / 10 : 0,
        ratingCount: agg ? agg.n : 0
    });
};

module.exports = mongoose.model("Campground", campgroundSchema);
