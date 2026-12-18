(function () {
    var el = document.getElementById("map");
    if (!el || !window.L) return;
    var lat = parseFloat(el.dataset.lat);
    var lng = parseFloat(el.dataset.lng);
    if (!isFinite(lat) || !isFinite(lng)) return;
    var map = L.map(el).setView([lat, lng], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
    // Pass a DOM node, not a string: Leaflet treats strings as HTML
    var label = document.createElement("div");
    label.textContent = el.dataset.name;
    L.marker([lat, lng]).addTo(map).bindPopup(label);
})();
