const multer = require("multer");
const { back } = require("./index");

const MAX_BYTES = 5 * 1024 * 1024;

// Parses one optional "image" file into req.file (memory); validation of the bytes happens in lib/storage.
const single = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 20, fieldSize: 10 * 1024 }
}).single("image");

module.exports = function upload(req, res, next) {
    single(req, res, function (err) {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
            req.flash("error", err.code === "LIMIT_FILE_SIZE" ? "Image must be under 5MB" : "Invalid upload");
            return back(req, res);
        }
        next(err);
    });
};
