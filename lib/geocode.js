"use strict";

// Address -> { lat, lng } using OpenStreetMap Nominatim. Returns null on any failure.
// Public Nominatim allows ~1 request/second with an identifying User-Agent.
async function geocode(query) {
    if (!query) return null;
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=" + encodeURIComponent(query);
    try {
        const res = await fetch(url, {
            headers: { "User-Agent": "YelpCamp/2.0", "Accept-Language": "en" },
            signal: AbortSignal.timeout(4000)
        });
        if (!res.ok) return null;
        const results = await res.json();
        if (!Array.isArray(results) || !results.length) return null;
        const lat = Number(results[0].lat);
        const lng = Number(results[0].lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
        return { lat, lng };
    } catch {
        return null;
    }
}

module.exports = geocode;
