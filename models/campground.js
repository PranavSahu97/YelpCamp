var mongoose = require("mongoose");

//Schema Setup
var campgroundSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 100 },
    price: { type: String, trim: true, maxlength: 20 },
    image: {
        type: String,
        trim: true,
        maxlength: 2000,
        // only http(s) URLs; blocks javascript:/data: URLs
        validate: {
            validator: function (v) { return !v || /^https?:\/\//i.test(v); },
            message: "Image must be an http(s) URL"
        }
    },
    description: { type: String, trim: true, maxlength: 2000 },
    cost: Number,
    createdAt: { type : Date, default : Date.now },
    author: {
        id: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },
        username:String
    },
    comments: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref:"Comment"
        }
    ]
});
module.exports = mongoose.model("Campground", campgroundSchema);
