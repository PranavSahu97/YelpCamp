"use strict";

// Sends mail via SMTP_URL (e.g. smtps://user:pass@smtp.example.com). Without SMTP_URL the
// message is kept in `outbox` (tests) and, outside production, printed to the console.
const nodemailer = require("nodemailer");

const outbox = [];
let transport;

async function sendMail({ to, subject, text }) {
    if (process.env.SMTP_URL) {
        transport = transport || nodemailer.createTransport(process.env.SMTP_URL);
        await transport.sendMail({ from: process.env.MAIL_FROM || "YelpCamp <no-reply@localhost>", to, subject, text });
        return;
    }
    outbox.push({ to, subject, text });
    if (process.env.NODE_ENV === "production") {
        console.error("SMTP_URL is not set: email to user was not sent");
    } else if (process.env.NODE_ENV !== "test") {
        console.log("[mail] to=%s subject=%s\n%s", to, subject, text);
    }
}

module.exports = { sendMail, outbox };
