const mongoose = require("mongoose");

const commentSchema = new mongoose.Schema({
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    createdAt: { type: Date, default: Date.now },
    author: {
        id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        username: String
    }
});

module.exports = mongoose.model("Comment", commentSchema);
